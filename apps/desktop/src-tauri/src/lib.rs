// The desktop app is the web build in a window. Native parts, each with its reason:
// the solve history as a file in the app's data directory (database.rs), so it does
// not live in the webview's storage; whole copies of that file, kept a week
// (backup.rs), so a broken disk or a bad restore loses at most a day; signed updates,
// installed only while the timer is idle and off unless a release build is given a key
// (update.rs); on a Mac, the widgets' snapshot and a widget's link (widgets.rs); the
// account's requests and its token in the OS keyring, signed in through the system's
// browser and `cubehaus://auth` (account.rs); the page's language for the menu and the
// error texts (words.rs); the page's theme for the title bar (appearance.rs); a quit that
// first lets the page stop a running solve and write it (quit.rs).
pub mod account;
pub mod ai;
pub mod appearance;
pub mod backup;
pub mod database;
#[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
mod download;
#[cfg(target_os = "macos")]
mod menu;
pub mod quit;
pub mod update;
pub mod widgets;
pub mod words;

use backup::{BackupMeta, RestoreError, RestoreSource};
use database::{Database, Error, InstanceLock, Statement};
use serde_json::{Map, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use words::Text;

#[derive(Default)]
struct Native {
    /// This process's hold on the data directory, taken before the file is first opened
    /// and kept until the app ends (database::lock).
    instance: Mutex<Option<InstanceLock>>,
    database: Mutex<Option<Arc<Database>>>,
    /// One backup or restore at a time, held on the blocking thread that does it.
    backups: Arc<Mutex<()>>,
    /// Whether this build carries an updater key (update::configured); else it is off.
    updater: bool,
    /// A newer release, downloaded and verified, waiting for an idle moment.
    update: Arc<Mutex<Option<update::Downloaded>>>,
    /// A widget's link that came while the page was loading, for when it has loaded.
    route: Mutex<Option<String>>,
    /// Whether the page has finished loading (so a route can be set on it now).
    loaded: AtomicBool,
}

/// Where the owner's choice of backup folder is kept (one line: the path).
const FOLDER_FILE: &str = "backup-folder.txt";

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, Error> {
    app.path()
        .app_data_dir()
        .map_err(|error| Error(error.to_string()))
}

/// The folder the owner picked, else `Backups` in the app's data directory.
fn backup_dir(app: &tauri::AppHandle) -> Result<PathBuf, Error> {
    let data = data_dir(app)?;
    Ok(std::fs::read_to_string(data.join(FOLDER_FILE))
        .ok()
        .map(|text| PathBuf::from(text.trim_end_matches('\n')))
        .filter(|path| path.is_absolute())
        .unwrap_or_else(|| data.join("Backups")))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as i64)
}

/// The app's own pages: `tauri://localhost` on a Mac and Linux, `http://tauri.localhost`
/// on Windows, and the dev server in a debug build.
fn own_page(url: &tauri::Url) -> bool {
    matches!(url.scheme(), "tauri")
        || matches!(url.host_str(), Some("tauri.localhost"))
        || (cfg!(debug_assertions) && matches!(url.host_str(), Some("localhost" | "127.0.0.1")))
}

/// Where the main window may go. Its own pages, and a blob (a file being saved, which the
/// download handler takes); a link to anywhere else opens in the system's browser (https
/// and mail only) and the window stays where it is. Without this, a plain link on the
/// privacy page loaded GitHub into the app's window, with no way back.
fn navigation(app: &tauri::AppHandle, url: &tauri::Url) -> bool {
    if own_page(url) || matches!(url.scheme(), "blob" | "about") {
        return true;
    }
    if matches!(url.scheme(), "https" | "mailto") {
        use tauri_plugin_opener::OpenerExt;
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
    false
}

/// Runs in the page before its own scripts (page.js): no browser menu on the page itself,
/// and no reload from the keyboard (F5, Ctrl+R, Ctrl+Shift+R), which would throw away a
/// running solve.
const PAGE_SCRIPT: &str = include_str!("page.js");

/// The page's ground (`--ground` in apps/web/src/design/tokens.css) for the system's
/// appearance: what the window shows until the page has painted. The system's own window
/// grey stood there for a frame or two at every launch, lighter than the dark ground.
fn ground(theme: tauri::Theme) -> tauri::window::Color {
    match theme {
        tauri::Theme::Dark => tauri::window::Color(0, 0, 0, 255),
        _ => tauri::window::Color(255, 255, 255, 255),
    }
}

/// The window takes the page's ground: its own fill (what shows until the page has
/// painted) and, on Windows 11, the title bar, which is otherwise the system's dark grey
/// over a black page. Windows 10 has no such colour and refuses the call; nothing is lost.
fn set_ground(window: &WebviewWindow, theme: tauri::Theme) {
    let colour = ground(theme);
    let _ = window.set_background_color(Some(colour));
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        const DWMWA_CAPTION_COLOR: u32 = 35;
        #[link(name = "dwmapi")]
        unsafe extern "system" {
            fn DwmSetWindowAttribute(
                hwnd: *mut std::ffi::c_void,
                attribute: u32,
                value: *const std::ffi::c_void,
                size: u32,
            ) -> i32;
        }
        // A COLORREF: 0x00BBGGRR.
        let tauri::window::Color(r, g, b, _) = colour;
        let value = u32::from(r) | u32::from(g) << 8 | u32::from(b) << 16;
        // SAFETY: the handle is this live window's; the value is four bytes, as said.
        unsafe {
            DwmSetWindowAttribute(
                hwnd.0,
                DWMWA_CAPTION_COLOR,
                std::ptr::from_ref(&value).cast(),
                4,
            );
        }
    }
}

/// Inside a Flatpak the sandbox's exported desktop file registers `cubehaus://` with the
/// system (apps/desktop/flatpak); a handler written from inside would land in the
/// sandbox's own data folder, and `xdg-mime` is not in the runtime.
#[cfg(target_os = "linux")]
fn in_flatpak() -> bool {
    std::path::Path::new("/.flatpak-info").exists()
}

/// WebKitGTK keeps `getUserMedia` off unless the web view's settings turn it on, and wry
/// does not: without it a wired Stackmat cannot be heard through the microphone input. On
/// for the main window; the permission itself is given to the app's own page only
/// (`microphone` below).
#[cfg(target_os = "linux")]
fn media_stream_on(window: &WebviewWindow) {
    let _ = window.with_webview(|page| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        if let Some(settings) = WebViewExt::settings(&page.inner()) {
            settings.set_enable_media_stream(true);
        }
    });
}

/// On Linux the web view asks the app for the microphone (WebKitGTK shows no question of
/// its own and refuses what nobody answers): yes for the app's own page in the main
/// window, no for anything else; every other kind is left as it was.
#[cfg(target_os = "linux")]
fn microphone(
    webview: tauri::Webview,
    kind: tauri::webview::PermissionKind,
) -> tauri::webview::PermissionResponse {
    use tauri::webview::{PermissionKind, PermissionResponse};
    if !matches!(kind, PermissionKind::Microphone) {
        return PermissionResponse::Default;
    }
    let local = webview.url().is_ok_and(|url| own_page(&url));
    if webview.label() == "main" && local {
        PermissionResponse::Allow
    } else {
        PermissionResponse::Deny
    }
}

/// Makes the web view the window's first responder again. Leaving full screen can leave the
/// window itself holding the keys (seen on macOS 27.2, every other time): Space then timed
/// nothing until a click on the page.
#[cfg(target_os = "macos")]
fn keys_to_page(window: &WebviewWindow) {
    let page: &tauri::Webview = window.as_ref();
    let _ = page.set_focus();
}

/// Only the app's own page in the main window may touch the database.
fn trusted(window: &WebviewWindow) -> Result<(), Error> {
    let local = window.url().is_ok_and(|url| own_page(&url));
    if window.label() == "main" && local {
        Ok(())
    } else {
        Err(Error("Not allowed from this page".into()))
    }
}

fn open_database(state: &State<'_, Native>) -> Result<Arc<Database>, Error> {
    state
        .database
        .lock()
        .map_err(|_| Error(Text::DatabaseUnavailable.into()))?
        .clone()
        .ok_or_else(|| Error(Text::DatabaseNotOpen.into()))
}

async fn blocking<T: Send + 'static>(
    run: impl FnOnce() -> Result<T, Error> + Send + 'static,
) -> Result<T, Error> {
    tauri::async_runtime::spawn_blocking(run)
        .await
        .map_err(|error| Error(error.to_string()))?
}

/// Takes the data directory for this process, once; a second copy of the app is refused.
async fn hold_data_dir(dir: PathBuf, state: &State<'_, Native>) -> Result<(), Error> {
    let held = state
        .instance
        .lock()
        .map_err(|_| Error(Text::DatabaseUnavailable.into()))?
        .is_some();
    if held {
        return Ok(());
    }
    // A relaunch after an update can start while the old process is still ending: its
    // hold is let go just before, so a short wait covers the overlap.
    let lock = blocking(move || {
        let mut tries = 0;
        loop {
            match database::lock(&dir) {
                Err(_) if tries < 20 => {
                    tries += 1;
                    std::thread::sleep(std::time::Duration::from_millis(100));
                }
                held => return held,
            }
        }
    })
    .await?;
    let mut slot = state
        .instance
        .lock()
        .map_err(|_| Error(Text::DatabaseUnavailable.into()))?;
    slot.get_or_insert(lock);
    Ok(())
}

/// Takes the data directory before the window is made. Two copies started at the same
/// moment both get past the single-instance plugin on a Mac (each finds no socket and
/// removes the other's), and the second showed the history as one that would not open,
/// with a restore offered. A copy that finds the directory held by a running one ends here:
/// that one's window is the app. The wait covers a relaunch after an update, as in
/// hold_data_dir; any other failure is left to the page, which says so when it opens.
fn hold_at_start(app: &tauri::AppHandle) {
    let Ok(dir) = data_dir(app) else {
        return;
    };
    let mut tries = 0;
    loop {
        match database::lock_if_free(&dir) {
            Ok(Some(lock)) => {
                if let Ok(mut slot) = app.state::<Native>().instance.lock() {
                    slot.get_or_insert(lock);
                }
                return;
            }
            Ok(None) if tries < 20 => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            Ok(None) => std::process::exit(0),
            Err(_) => return,
        }
    }
}

/// Opens the file once; later calls return the same file's path.
#[tauri::command]
async fn db_open(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, Native>,
) -> Result<String, Error> {
    trusted(&window)?;
    if let Ok(db) = open_database(&state) {
        return Ok(db.path().display().to_string());
    }
    let dir = data_dir(&app)?;
    hold_data_dir(dir.clone(), &state).await?;
    let db = Arc::new(blocking(move || Database::open(&dir)).await?);
    let path = db.path().display().to_string();
    *state
        .database
        .lock()
        .map_err(|_| Error(Text::DatabaseUnavailable.into()))? = Some(db);
    Ok(path)
}

#[tauri::command]
async fn db_all(
    window: WebviewWindow,
    state: State<'_, Native>,
    sql: String,
    params: Vec<Value>,
) -> Result<Vec<Map<String, Value>>, Error> {
    trusted(&window)?;
    let db = open_database(&state)?;
    blocking(move || db.all(&sql, params)).await
}

#[tauri::command]
async fn db_columns(
    window: WebviewWindow,
    state: State<'_, Native>,
    sql: String,
    params: Vec<Value>,
) -> Result<tauri::ipc::Response, Error> {
    trusted(&window)?;
    let db = open_database(&state)?;
    let payload = blocking(move || db.columns(&sql, params)).await?;
    Ok(tauri::ipc::Response::new(payload))
}

#[tauri::command]
async fn db_batch(
    window: WebviewWindow,
    state: State<'_, Native>,
    statements: Vec<Statement>,
) -> Result<(), Error> {
    trusted(&window)?;
    let db = open_database(&state)?;
    blocking(move || db.batch(statements)).await
}

/// Keeps the webview's history, carried into the file, as a backup file beside it.
#[tauri::command]
async fn db_keep_source(
    window: WebviewWindow,
    state: State<'_, Native>,
    text: String,
) -> Result<String, Error> {
    trusted(&window)?;
    let db = open_database(&state)?;
    blocking(move || db.keep_source(&text).map(|path| path.display().to_string())).await
}

#[tauri::command]
async fn db_close(window: WebviewWindow, state: State<'_, Native>) -> Result<(), Error> {
    trusted(&window)?;
    let db = state
        .database
        .lock()
        .map_err(|_| Error(Text::DatabaseUnavailable.into()))?
        .take();
    match db {
        Some(db) => blocking(move || db.close()).await,
        None => Ok(()),
    }
}

/// A copy of the database now, into the backup folder.
#[tauri::command]
async fn backup_now(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, Native>,
) -> Result<BackupMeta, Error> {
    trusted(&window)?;
    let db = open_database(&state)?;
    let dir = backup_dir(&app)?;
    let gate = state.backups.clone();
    blocking(move || {
        let _one = gate
            .lock()
            .map_err(|_| Error(Text::BackupsUnavailable.into()))?;
        backup::create(&db, &dir, now_ms())
    })
    .await
}

/// The copies in the backup folder, newest first.
#[tauri::command]
async fn list_backups(
    app: tauri::AppHandle,
    window: WebviewWindow,
) -> Result<Vec<BackupMeta>, Error> {
    trusted(&window)?;
    let dir = backup_dir(&app)?;
    blocking(move || backup::list(&dir)).await
}

/// Where the copies go.
#[tauri::command]
async fn backup_folder(app: tauri::AppHandle, window: WebviewWindow) -> Result<String, Error> {
    trusted(&window)?;
    Ok(backup_dir(&app)?.display().to_string())
}

/// Puts copy `id` in place of the database: the current file is copied first (or, when it
/// does not open at all, set aside), every command waits meanwhile (the database is out of
/// the state), the connection closes so its WAL is folded in, the checked copy replaces
/// the file, and the file opens again (backup::restore). The page reloads after it, so its
/// journal replays anything timed meanwhile.
#[tauri::command]
async fn restore_backup(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, Native>,
    id: String,
) -> Result<(), RestoreError> {
    trusted(&window)?;
    let dir = backup_dir(&app)?;
    let data = data_dir(&app)?;
    let file = backup::file_of(&dir, &id)?;
    let source = blocking(move || Ok(RestoreSource::read(&file))).await??;
    hold_data_dir(data.clone(), &state).await?;
    let gate = state.backups.clone();
    let current = state
        .database
        .lock()
        .map_err(|_| Error(Text::DatabaseUnavailable.into()))?
        .take();
    let (db, restored) = blocking(move || {
        let _one = gate
            .lock()
            .map_err(|_| Error(Text::BackupsUnavailable.into()))?;
        Ok(backup::restore_checked(
            current,
            source,
            &dir,
            &data,
            now_ms(),
        ))
    })
    .await?;
    *state
        .database
        .lock()
        .map_err(|_| Error(Text::DatabaseUnavailable.into()))? = db;
    restored
}

/// The native folder picker; the folder chosen is where copies go from now on.
#[tauri::command]
async fn choose_backup_directory(
    app: tauri::AppHandle,
    window: WebviewWindow,
) -> Result<Option<PathBuf>, Error> {
    trusted(&window)?;
    let data = data_dir(&app)?;
    let start = backup_dir(&app)?;
    blocking(move || {
        let Some(picked) = app
            .dialog()
            .file()
            .set_parent(&window)
            .set_directory(&start)
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        let folder = picked
            .into_path()
            .map_err(|error| Error(error.to_string()))?;
        std::fs::create_dir_all(&data).map_err(|error| Error(error.to_string()))?;
        let staging = data.join(format!("{FOLDER_FILE}.partial"));
        std::fs::write(&staging, folder.display().to_string())
            .and_then(|()| std::fs::rename(&staging, data.join(FOLDER_FILE)))
            .map_err(|error| Error(error.to_string()))?;
        Ok(Some(folder))
    })
    .await
}

/// Looks for a newer release and downloads it (verified against the build's key); its
/// version, or None. Off (None at once, nothing fetched) without a configured key.
#[tauri::command]
async fn check_update(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, Native>,
) -> Result<Option<String>, Error> {
    trusted(&window)?;
    if !state.updater {
        return Ok(None);
    }
    if let Some(waiting) = state
        .update
        .lock()
        .map_err(|_| Error(Text::UpdateUnavailable.into()))?
        .as_ref()
    {
        return Ok(Some(waiting.version.clone()));
    }
    use tauri_plugin_updater::UpdaterExt;
    let updater = update::bounded(app.updater_builder(), update::CHECK_TIMEOUT)
        .build()
        .map_err(|error| Error(error.to_string()))?;
    let Some(downloaded) = update::fetch(Some(&updater)).await? else {
        return Ok(None);
    };
    let version = downloaded.version.clone();
    *state
        .update
        .lock()
        .map_err(|_| Error(Text::UpdateUnavailable.into()))? = Some(downloaded);
    Ok(Some(version))
}

/// Installs the waiting update when `ready` (the page's word that the timer is idle and
/// nothing is left to write) and no command is using the database; the app then
/// relaunches. See update::apply_when_idle.
#[tauri::command]
async fn apply_update_when_idle(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, Native>,
    ready: bool,
) -> Result<update::UpdateState, Error> {
    trusted(&window)?;
    if !state.updater {
        return Ok(update::UpdateState::Current);
    }
    let data = data_dir(&app)?;
    let dir = backup_dir(&app)?;
    let pending = state.update.clone();
    let gate = state.backups.clone();
    // The database slot is borrowed on the blocking thread through the app's state.
    let handle = app.clone();
    let applied = blocking(move || {
        let _one = gate
            .lock()
            .map_err(|_| Error(Text::BackupsUnavailable.into()))?;
        let native = handle.state::<Native>();
        update::apply_when_idle(ready, &pending, &native.database, &data, &dir, now_ms())
    })
    .await?;
    if applied == update::UpdateState::Applied {
        // The file is closed; the new process takes the data directory as it starts.
        if let Ok(mut instance) = state.instance.lock() {
            instance.take();
        }
        app.restart();
    }
    Ok(applied)
}

/// The page's snapshot for the Mac widgets: written where they read it, then redrawn.
#[tauri::command]
async fn widget_snapshot(window: WebviewWindow, json: String) -> Result<(), Error> {
    trusted(&window)?;
    blocking(move || widgets::publish(&json)).await
}

/// An account request to https://cubehaus.app/api, with the keyring's token (account.rs).
#[tauri::command]
async fn auth_request(
    window: WebviewWindow,
    account: State<'_, account::Account>,
    ask: account::Ask,
) -> Result<account::Answer, Error> {
    trusted(&window)?;
    account.request(ask).await
}

/// Ask AI: whether a `claude` command is on this machine, and which keys are kept.
#[tauri::command]
async fn ai_status(window: WebviewWindow) -> Result<ai::Status, Error> {
    trusted(&window)?;
    blocking(|| Ok(ai::status())).await
}

/// Keeps a provider's key in the OS keyring, or with none removes it.
#[tauri::command]
async fn ai_set_key(
    window: WebviewWindow,
    provider: String,
    key: Option<String>,
) -> Result<(), Error> {
    trusted(&window)?;
    blocking(move || ai::set_key(&provider, key.as_deref())).await
}

/// One question to the person's own provider or `claude` command (ai.rs); the answer
/// comes back over the channel as it arrives, and `End` is its last event.
#[tauri::command]
async fn ai_ask(
    window: WebviewWindow,
    state: State<'_, ai::Ai>,
    ask: ai::Ask,
    events: tauri::ipc::Channel<ai::Event>,
) -> Result<(), Error> {
    trusted(&window)?;
    let cancelled = state.start(&ask.id);
    let id = ask.id.clone();
    let emit = {
        let events = events.clone();
        move |event: ai::Event| {
            let _ = events.send(event);
        }
    };
    if ask.provider == "claude-cli" {
        let cancelled = cancelled.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            match ai::find_cli(std::env::var_os("PATH"), ai::home()) {
                Some(program) => ai::ask_cli(&program, &ask, ai::TIMEOUT, &cancelled, &emit),
                None => emit(ai::Event::Error { failure: "cli", detail: None }),
            }
        })
        .await;
    } else {
        let provider = ask.provider.clone();
        let key = blocking(move || Ok(ai::read_key(&provider))).await?;
        ai::ask_http(&ask, key, ai::TIMEOUT, &cancelled, &emit).await;
    }
    state.finish(&id);
    let _ = events.send(ai::Event::End);
    Ok(())
}

/// Stops a question under way.
#[tauri::command]
fn ai_cancel(window: WebviewWindow, state: State<'_, ai::Ai>, id: String) -> Result<(), Error> {
    trusted(&window)?;
    state.cancel(&id);
    Ok(())
}

/// Signs in in the system's browser; resolves with what came back through
/// `cubehaus://auth` (ok, linked, confirm, taken, failed, cancelled, unavailable).
#[tauri::command]
async fn auth_browser(
    app: tauri::AppHandle,
    window: WebviewWindow,
    account: State<'_, account::Account>,
    provider: String,
    link: bool,
    device: Option<String>,
    name: String,
) -> Result<String, Error> {
    trusted(&window)?;
    let (url, wait) = match account.start_browser(&provider, link, device, &name).await? {
        Ok(started) => started,
        Err(result) => return Ok(result),
    };
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| Error(error.to_string()))?;
    Ok(account::wait(wait).await)
}

/// Forgets the token: signed out, or the account was deleted.
#[tauri::command]
async fn auth_forget(
    window: WebviewWindow,
    account: State<'_, account::Account>,
) -> Result<(), Error> {
    trusted(&window)?;
    account.forget();
    Ok(())
}

/// The page's language (`en` or `ru`): kept for the next start, and the menu bar is built
/// again in it when it changed.
#[tauri::command]
async fn set_language(
    app: tauri::AppHandle,
    window: WebviewWindow,
    language: String,
) -> Result<(), Error> {
    trusted(&window)?;
    let language =
        words::Language::parse(&language).ok_or_else(|| Error("Not a language".into()))?;
    let changed = words::set(language);
    let dir = data_dir(&app)?;
    let kept = std::fs::read_to_string(dir.join(words::LANGUAGE_FILE)).ok();
    if kept.as_deref() != Some(language.code()) {
        blocking(move || words::save(&dir, language).map_err(|error| Error(error.to_string())))
            .await?;
    }
    #[cfg(target_os = "macos")]
    if changed {
        let handle = app.clone();
        app.run_on_main_thread(move || {
            if let Ok(menu) = menu::build(&handle) {
                let _ = handle.set_menu(menu);
            }
        })
        .map_err(|error| Error(error.to_string()))?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = changed;
    Ok(())
}

/// The theme the page resolved (`dark` or `light`; none for the System theme): the title
/// bar and the window's ground follow it at once, and it is kept for the next start.
#[tauri::command]
async fn set_appearance(
    app: tauri::AppHandle,
    window: WebviewWindow,
    theme: Option<String>,
) -> Result<(), Error> {
    trusted(&window)?;
    let theme = appearance::parse(theme.as_deref());
    window
        .set_theme(theme)
        .map_err(|error| Error(error.to_string()))?;
    if let Ok(now) = window.theme() {
        set_ground(&window, now);
    }
    let dir = data_dir(&app)?;
    if appearance::load(&dir) != theme {
        blocking(move || appearance::save(&dir, theme).map_err(|error| Error(error.to_string())))
            .await?;
    }
    Ok(())
}

/// The page follows quits (quit.rs): it is asked before the app ends.
#[tauri::command]
async fn quit_watch(
    window: WebviewWindow,
    quit: State<'_, quit::Quit>,
    on: bool,
) -> Result<(), Error> {
    trusted(&window)?;
    quit.watch(on);
    Ok(())
}

/// The page has stopped a running clock and written what was waiting: the quit goes on.
#[tauri::command]
async fn quit_settled(
    app: tauri::AppHandle,
    window: WebviewWindow,
    quit: State<'_, quit::Quit>,
) -> Result<(), Error> {
    trusted(&window)?;
    quit.settled(&app);
    Ok(())
}

/// The browser came back from a sign-in: finish it and bring the window forward.
fn auth_returned(app: &tauri::AppHandle, url: String) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        handle.state::<account::Account>().returned(&url).await;
    });
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Sets the page's route (one widgets::drill_route made, so plain characters only) and
/// brings the window forward; kept until the page has loaded when it has not yet.
#[cfg(target_os = "macos")]
fn open_route(app: &tauri::AppHandle, route: String) {
    // At a launch by the link the window may not exist yet.
    let native = app.state::<Native>();
    let window = app.get_webview_window("main");
    match &window {
        Some(window) if native.loaded.load(Ordering::SeqCst) => {
            let _ = window.eval(format!("location.hash = {route:?}"));
        }
        _ => {
            if let Ok(mut pending) = native.route.lock() {
                *pending = Some(route);
            }
        }
    }
    let Some(window) = window else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let updater = update::configured(context.config().plugins.0.get("updater")).is_some();
    // A second launch hands over to the running copy (its window comes to the front) and
    // ends; should that hand-over fail, it ends at hold_at_start, before it has a window.
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        // `cubehaus://auth`, handed over by the single-instance plugin on Windows and Linux.
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        // Only the Rust side opens links (on_new_window below): no script, no command
        // the page may call.
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        // Size, place, maximised and full screen; not visibility or decorations.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED
                        | tauri_plugin_window_state::StateFlags::FULLSCREEN,
                )
                .build(),
        );
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .menu(|app| {
                // The language the page last chose, before the menu is first built.
                if let Ok(dir) = app.path().app_data_dir() {
                    words::load(&dir);
                }
                menu::build(app)
            })
            .on_menu_event(|app, event| menu::handle(app, event.id().as_ref()));
    }
    if updater {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .setup(|app| {
            use tauri_plugin_deep_link::DeepLinkExt;
            // Installers register the scheme; a build run in place (an AppImage, a
            // portable copy) registers it here. A Flatpak's desktop file registers it.
            #[cfg(target_os = "windows")]
            let _ = app.deep_link().register_all();
            #[cfg(target_os = "linux")]
            if !in_flatpak() {
                let _ = app.deep_link().register_all();
            }
            let links = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    if url.as_str().starts_with("cubehaus://auth?") {
                        auth_returned(&links, url.to_string());
                    }
                }
            });
            let config = app
                .config()
                .app
                .windows
                .first()
                .ok_or("tauri.conf.json has no window")?
                .clone();
            let mut theme = None;
            if let Ok(dir) = app.path().app_data_dir() {
                words::load(&dir);
                theme = appearance::load(&dir);
            }
            hold_at_start(app.handle());
            let handle = app.handle().clone();
            let navigating = app.handle().clone();
            let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
                // The page's theme from the last run: its title bar from the first frame.
                .theme(theme)
                .initialization_script(PAGE_SCRIPT)
                .on_navigation(move |url| navigation(&navigating, url))
                // A link that opens a new window (Support, the pairing page) goes to the
                // system's browser; only https leaves the app, and no window opens here.
                .on_new_window(move |url, _features| {
                    if url.scheme() == "https" {
                        use tauri_plugin_opener::OpenerExt;
                        let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    tauri::webview::NewWindowResponse::Deny
                })
                .on_page_load(|webview, payload| {
                    let native = webview.state::<Native>();
                    let finished = payload.event() == tauri::webview::PageLoadEvent::Finished;
                    native.loaded.store(finished, Ordering::SeqCst);
                    if !finished {
                        // The page that followed quits is going; the next one says so again.
                        webview.state::<quit::Quit>().watch(false);
                        return;
                    }
                    let pending = native.route.lock().ok().and_then(|mut slot| slot.take());
                    if let Some(route) = pending {
                        let _ = webview.eval(format!("location.hash = {route:?}"));
                    }
                });
            #[cfg(any(target_os = "macos", target_os = "windows", target_os = "linux"))]
            let window = {
                let downloads = download::Downloads::default();
                window.on_download(move |webview, event| downloads.handle(webview, event))
            };
            #[cfg(target_os = "linux")]
            let window = window.on_permission_request(microphone);
            let window = window.build()?;
            #[cfg(target_os = "linux")]
            media_stream_on(&window);
            // In the same turn of the event loop as the window's making, so its first
            // frame already has the ground.
            if let Ok(theme) = window.theme() {
                set_ground(&window, theme);
            }
            // The system's appearance changed under the System theme: the ground follows.
            let grounded = window.clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::ThemeChanged(theme) = event {
                    set_ground(&grounded, *theme);
                }
            });
            // Closing the window ends the app (it is the only one): the page is asked
            // first, and the window goes once it has answered (quit.rs).
            let closing = app.handle().clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event
                    && closing
                        .state::<quit::Quit>()
                        .ask(&closing, quit::Ending::Close)
                        != quit::Asked::Go
                {
                    api.prevent_close();
                }
            });
            // Windows shutting down or the person logging off: the same question.
            #[cfg(windows)]
            quit::windows::install(app.handle(), &window);
            // Cmd+Q, the menu's and the Dock's Quit, a logout: the same question.
            #[cfg(target_os = "macos")]
            quit::mac::install(app.handle());
            #[cfg(target_os = "macos")]
            {
                // Resized is the only event a change of full screen sends. The keys are
                // handed back at the change and twice more while the system's animation
                // ends: the moment they go was not found.
                let page = window.clone();
                let full = AtomicBool::new(window.is_fullscreen().unwrap_or(false));
                window.on_window_event(move |event| {
                    if !matches!(event, tauri::WindowEvent::Resized(_)) {
                        return;
                    }
                    let now = page.is_fullscreen().unwrap_or(false);
                    if full.swap(now, Ordering::SeqCst) == now {
                        return;
                    }
                    keys_to_page(&page);
                    let later = page.clone();
                    tauri::async_runtime::spawn(async move {
                        for wait in [300, 700] {
                            tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
                            let page = later.clone();
                            let _ = later.run_on_main_thread(move || keys_to_page(&page));
                        }
                    });
                });
            }
            Ok(())
        })
        .manage(Native {
            updater,
            ..Native::default()
        })
        .manage(account::Account::default())
        .manage(quit::Quit::default())
        .manage(ai::Ai::default())
        .invoke_handler(tauri::generate_handler![
            db_open,
            db_all,
            db_columns,
            db_batch,
            db_keep_source,
            db_close,
            backup_now,
            list_backups,
            backup_folder,
            restore_backup,
            choose_backup_directory,
            check_update,
            apply_update_when_idle,
            widget_snapshot,
            auth_request,
            auth_browser,
            auth_forget,
            set_language,
            set_appearance,
            quit_watch,
            quit_settled,
            ai_status,
            ai_set_key,
            ai_ask,
            ai_cancel
        ])
        .build(context)
        .expect("error while running cubehaus")
        .run(|app, event| {
            // A widget's link (Drill), at launch or while running.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = &event
                && let Some(route) = urls
                    .iter()
                    .find_map(|url| widgets::drill_route(url.as_str()))
            {
                open_route(app, route);
            }
            // A quit folds the WAL into the file and closes it, so the history is one file
            // again (what a copy by hand or a sync tool expects). A crash or a kill skips
            // this; SQLite then replays the WAL on the next start.
            if let tauri::RunEvent::Exit = event {
                let open = app
                    .state::<Native>()
                    .database
                    .lock()
                    .ok()
                    .and_then(|mut slot| slot.take());
                if let Some(db) = open {
                    let _ = db.close();
                }
            }
        });
}
