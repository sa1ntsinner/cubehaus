// A quit while a solve is being timed (DESIGN.md section 18). Every way of quitting asks
// the page first: on a Mac Cmd+Q, the app menu's Quit, the Dock's Quit and a logout or
// shutdown (each is `terminate:`, answered later here, see `mac`); on Windows a shutdown,
// restart or logoff (the session's end, see `windows`); everywhere, closing the window,
// which is the last one. The page stops a running clock at that moment, as a press would,
// waits until the solve is in the file, and answers (`quit_settled`); the quit goes on
// then. A page that does not answer within WAIT is not waited for any longer, so a quit
// never hangs. A page that has not said it follows quits (`quit_watch`: it has not loaded,
// or it is a failure screen) is not asked, and the quit goes on at once, as before.
//
// Not reached: a Linux session's end (the process is told to end, no window closes).
// There the attempt on the clock is lost, as before; anything already stopped is in the
// file, which the exit closes.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// How long a quit waits for the page at most. Writing a solve takes milliseconds.
pub const WAIT: Duration = Duration::from_millis(1500);

/// What the page hears when a quit waits for it (apps/web/src/desktop-quit.ts).
pub const EVENT: &str = "quit-requested";

/// How a waiting quit ends once the page has answered.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ending {
    /// The system's quit (`terminate:` on a Mac), answered now.
    Terminate,
    /// The window's close, done now.
    Close,
    /// Windows ending the session: the system ends the app itself once it is let go on.
    Session,
}

/// What became of a request to quit.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Asked {
    /// Nothing to wait for: the quit goes on at once.
    Go,
    /// The page was asked; the quit waits for its answer.
    Waiting,
    /// Another quit is already waiting; this one is not needed.
    Already,
}

#[derive(Default)]
pub struct Quit {
    /// The page follows quits.
    watching: AtomicBool,
    /// The quit waiting for the page, if one is.
    waiting: Mutex<Option<Ending>>,
    /// A quit has gone on: whatever comes after it (the window's close, the exit) is not
    /// asked about again.
    through: AtomicBool,
}

impl Quit {
    pub fn watch(&self, on: bool) {
        self.watching.store(on, Ordering::SeqCst);
    }

    /// A quit is asked for. Waiting: the page has been asked, and `settled` ends the quit,
    /// when the page answers or after WAIT, whichever is first.
    pub fn ask<R: Runtime>(&self, app: &AppHandle<R>, ending: Ending) -> Asked {
        let asked = self.claim(ending);
        if asked == Asked::Waiting {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = handle.emit_to("main", EVENT, ());
                tokio::time::sleep(WAIT).await;
                handle.state::<Quit>().settled(&handle);
            });
        }
        asked
    }

    fn claim(&self, ending: Ending) -> Asked {
        if self.through.load(Ordering::SeqCst) || !self.watching.load(Ordering::SeqCst) {
            return Asked::Go;
        }
        let Ok(mut waiting) = self.waiting.lock() else {
            return Asked::Go;
        };
        if waiting.is_some() {
            return Asked::Already;
        }
        *waiting = Some(ending);
        Asked::Waiting
    }

    /// The quit that waits goes on (the first call; later ones find nothing to do).
    pub fn settled<R: Runtime>(&self, app: &AppHandle<R>) {
        match self.take() {
            Some(Ending::Terminate) => {
                #[cfg(target_os = "macos")]
                mac::go_on();
            }
            Some(Ending::Close) => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.destroy();
                }
            }
            Some(Ending::Session) | None => {}
        }
    }

    /// A quit is waiting for the page.
    pub fn is_waiting(&self) -> bool {
        self.waiting
            .lock()
            .map(|waiting| waiting.is_some())
            .unwrap_or(false)
    }

    /// A session's end that was asked about did not happen after all (another program
    /// refused the shutdown): the app lives on, and its next quit is asked about again.
    pub fn resume(&self) {
        if !self.is_waiting() {
            self.through.store(false, Ordering::SeqCst);
        }
    }

    fn take(&self) -> Option<Ending> {
        let ending = self.waiting.lock().ok()?.take()?;
        self.through.store(true, Ordering::SeqCst);
        Some(ending)
    }
}

/// The Mac's quit. AppKit asks the application's delegate `applicationShouldTerminate:`
/// before it ends the app; tao's delegate has no such method, so AppKit ends it at once.
/// The method is added to that delegate's class: it answers "later" (NSTerminateLater)
/// while the page is asked, and the answer "yes" follows from the main run loop, outside
/// tao's event handler (tao's exit runs inside the answer).
#[cfg(target_os = "macos")]
pub mod mac {
    use super::{Asked, Ending, Quit};
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    use objc2::{class, msg_send, sel};
    use std::ffi::c_void;
    use std::sync::OnceLock;
    use tauri::{AppHandle, Manager};

    // NSApplicationTerminateReply.
    const CANCEL: usize = 0;
    const NOW: usize = 1;
    const LATER: usize = 2;

    static APP: OnceLock<AppHandle> = OnceLock::new();

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        static kCFRunLoopCommonModes: *const c_void;
        fn CFRunLoopGetMain() -> *mut c_void;
        fn CFAbsoluteTimeGetCurrent() -> f64;
        fn CFRunLoopTimerCreate(
            allocator: *const c_void,
            fire: f64,
            interval: f64,
            flags: usize,
            order: isize,
            callout: extern "C" fn(*mut c_void, *mut c_void),
            context: *mut c_void,
        ) -> *mut c_void;
        fn CFRunLoopAddTimer(run_loop: *mut c_void, timer: *mut c_void, mode: *const c_void);
        fn CFRelease(object: *const c_void);
    }

    extern "C-unwind" fn should_terminate(_: &AnyObject, _: Sel, _: *mut AnyObject) -> usize {
        let Some(app) = APP.get() else {
            return NOW;
        };
        match app.state::<Quit>().ask(app, Ending::Terminate) {
            Asked::Go => NOW,
            Asked::Waiting => LATER,
            Asked::Already => CANCEL,
        }
    }

    extern "C" fn reply(_: *mut c_void, _: *mut c_void) {
        // SAFETY: on the main thread (the main run loop's timer), with the shared
        // application, the only object that answers.
        unsafe {
            let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
            let _: () = msg_send![ns_app, replyToApplicationShouldTerminate: Bool::YES];
        }
    }

    /// Answers the waiting `terminate:` with yes, from the main run loop in every mode
    /// (AppKit runs it in the modal panel mode while it waits).
    pub fn go_on() {
        // SAFETY: CoreFoundation's run loops take timers from any thread; the run loop keeps
        // the timer until it has fired once, so this reference is let go at once.
        unsafe {
            let timer = CFRunLoopTimerCreate(
                std::ptr::null(),
                CFAbsoluteTimeGetCurrent(),
                0.0,
                0,
                0,
                reply,
                std::ptr::null_mut(),
            );
            if timer.is_null() {
                return;
            }
            CFRunLoopAddTimer(CFRunLoopGetMain(), timer, kCFRunLoopCommonModes);
            CFRelease(timer);
        }
    }

    /// Gives the app's delegate `applicationShouldTerminate:`. On the main thread, once the
    /// app has launched (tao sets its delegate when the event loop is made).
    pub fn install(app: &AppHandle) {
        if APP.set(app.clone()).is_err() {
            return;
        }
        // SAFETY: the main thread; the method's types match `usize (id, SEL, id)`, which is
        // "Q@:@" on a 64-bit Mac; a class that already has the method is left as it is.
        unsafe {
            let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
            let delegate: *mut AnyObject = msg_send![ns_app, delegate];
            if delegate.is_null() {
                return;
            }
            let class = (*delegate).class() as *const AnyClass as *mut AnyClass;
            let imp: Imp = std::mem::transmute::<
                extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize,
                Imp,
            >(should_terminate);
            objc2::ffi::class_addMethod(
                class,
                sel!(applicationShouldTerminate:),
                imp,
                c"Q@:@".as_ptr(),
            );
            // AppKit may note what a delegate answers when it is set: set it again.
            let _: () = msg_send![ns_app, setDelegate: delegate];
        }
    }
}

/// Windows' shutdown, restart and logoff. The system asks every top-level window
/// (WM_QUERYENDSESSION) and then tells it (WM_ENDSESSION); tao answers the first with yes
/// at once and exits the process on the second, so a solve on the clock was lost. The main
/// window's messages are looked at before tao sees them: on the question the page is asked
/// as for any quit, and the answer waits, with the window's messages still running (the
/// page's answer and its write come through them), until the page has settled or WAIT has
/// passed. Windows allows a window five seconds here; WAIT is 1.5. Then tao goes on as
/// before: yes, and on WM_ENDSESSION its exit, which closes the file.
#[cfg(windows)]
pub mod windows {
    use super::{Asked, Ending, Quit, WAIT};
    use std::ffi::c_void;
    use std::sync::OnceLock;
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Manager, WebviewWindow};

    const WM_QUERYENDSESSION: u32 = 0x0011;
    const WM_QUIT: u32 = 0x0012;
    const WM_ENDSESSION: u32 = 0x0016;
    const PM_REMOVE: u32 = 0x0001;
    const QS_ALLINPUT: u32 = 0x04FF;
    /// This subclass among the window's others ("cube").
    const SUBCLASS: usize = 0x6375_6265;
    /// How often the wait looks whether the page has answered when no message comes.
    const LOOK: Duration = Duration::from_millis(15);
    /// Past WAIT, for the timer that gives up on the page to have run.
    const SLACK: Duration = Duration::from_millis(250);

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: *mut c_void,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt: Point,
    }

    type SubclassProc =
        unsafe extern "system" fn(*mut c_void, u32, usize, isize, usize, usize) -> isize;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn PeekMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32, remove: u32) -> i32;
        fn TranslateMessage(msg: *const Msg) -> i32;
        fn DispatchMessageW(msg: *const Msg) -> isize;
        fn MsgWaitForMultipleObjects(
            count: u32,
            handles: *const *mut c_void,
            wait_all: i32,
            milliseconds: u32,
            wake_mask: u32,
        ) -> u32;
        fn PostQuitMessage(code: i32);
    }

    #[link(name = "comctl32")]
    unsafe extern "system" {
        fn SetWindowSubclass(hwnd: *mut c_void, proc: SubclassProc, id: usize, data: usize) -> i32;
        fn DefSubclassProc(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> isize;
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();

    /// Runs the thread's messages until the waiting quit has settled, or for WAIT and a
    /// little more. On the main thread, from the window's own message.
    fn wait_for_page(quit: &Quit) {
        let deadline = Instant::now() + WAIT + SLACK;
        while quit.is_waiting() {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return;
            }
            // SAFETY: the main thread's own message queue; `message` is written by
            // PeekMessageW before it is read.
            unsafe {
                let mut message: Msg = std::mem::zeroed();
                while PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                    if message.message == WM_QUIT {
                        // The app's own loop ends on it: handed back, and no more waiting.
                        PostQuitMessage(message.wparam as i32);
                        return;
                    }
                    TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
                MsgWaitForMultipleObjects(
                    0,
                    std::ptr::null(),
                    0,
                    left.min(LOOK).as_millis() as u32,
                    QS_ALLINPUT,
                );
            }
        }
    }

    /// The page is asked, and the session's end waits for it.
    fn hold(app: &AppHandle) {
        let Some(quit) = app.try_state::<Quit>() else {
            return;
        };
        if quit.ask(app, Ending::Session) != Asked::Go {
            wait_for_page(&quit);
        }
    }

    unsafe extern "system" fn session(
        hwnd: *mut c_void,
        msg: u32,
        wparam: usize,
        lparam: isize,
        _id: usize,
        _data: usize,
    ) -> isize {
        if let Some(app) = APP.get() {
            match msg {
                WM_QUERYENDSESSION => hold(app),
                // The end itself, should the question not have come to this window.
                WM_ENDSESSION if wparam != 0 => hold(app),
                // The shutdown was called off: the app lives on.
                WM_ENDSESSION => {
                    if let Some(quit) = app.try_state::<Quit>() {
                        quit.resume();
                    }
                }
                _ => {}
            }
        }
        // SAFETY: the message goes on to the window's own procedure (tao's) unchanged.
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }

    /// Looks at the main window's messages for the session's end. On the main thread, once
    /// the window is made.
    pub fn install(app: &AppHandle, window: &WebviewWindow) {
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        if APP.set(app.clone()).is_err() {
            return;
        }
        // SAFETY: the window belongs to this thread and lives as long as the app; the
        // procedure is a plain function that outlives it.
        unsafe {
            SetWindowSubclass(hwnd.0 as *mut c_void, session, SUBCLASS, 0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_only_a_page_that_follows_and_only_once() {
        let quit = Quit::default();
        assert_eq!(quit.claim(Ending::Terminate), Asked::Go);
        quit.watch(true);
        assert_eq!(quit.claim(Ending::Terminate), Asked::Waiting);
        assert_eq!(quit.claim(Ending::Close), Asked::Already);
        assert_eq!(quit.take(), Some(Ending::Terminate));
        assert_eq!(quit.take(), None);
        // The quit went on: the window's close and the exit after it are not held.
        assert_eq!(quit.claim(Ending::Close), Asked::Go);
    }

    #[test]
    fn a_session_end_called_off_is_asked_about_again() {
        let quit = Quit::default();
        quit.watch(true);
        assert!(!quit.is_waiting());
        assert_eq!(quit.claim(Ending::Session), Asked::Waiting);
        assert!(quit.is_waiting());
        // Not while the page is still being waited for.
        quit.resume();
        assert_eq!(quit.claim(Ending::Close), Asked::Already);
        assert_eq!(quit.take(), Some(Ending::Session));
        assert!(!quit.is_waiting());
        assert_eq!(quit.claim(Ending::Close), Asked::Go);
        // The shutdown did not happen: the next quit asks the page again.
        quit.resume();
        assert_eq!(quit.claim(Ending::Close), Asked::Waiting);
    }
}
