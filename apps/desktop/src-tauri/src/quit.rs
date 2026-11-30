// A quit while a solve is being timed (DESIGN.md section 18). Every way of quitting asks
// the page first: on a Mac Cmd+Q, the app menu's Quit, the Dock's Quit and a logout or
// shutdown (each is `terminate:`, answered later here, see `mac`); everywhere, closing the
// window, which is the last one. The page stops a running clock at that moment, as a press
// would, waits until the solve is in the file, and answers (`quit_settled`); the quit goes
// on then. A page that does not answer within WAIT is not waited for any longer, so a quit
// never hangs. A page that has not said it follows quits (`quit_watch`: it has not loaded,
// or it is a failure screen) is not asked, and the quit goes on at once, as before.
//
// Not reached: Windows' shutdown (the window system ends the app from its own message,
// tao gives no say) and a Linux session's end (the process is told to end, no window
// closes). There the attempt on the clock is lost, as before; anything already stopped is
// in the file, which the exit closes.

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
            None => {}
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
}
