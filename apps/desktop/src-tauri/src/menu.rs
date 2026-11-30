// The macOS menu bar. Tauri's default menu has no Settings item and an About panel with
// only the name and version; this one adds Settings (Cmd+,) and puts the licence and the
// source address in the About panel. Edit keeps the standard items, so Cmd+C, Cmd+V and
// Cmd+Z work in text fields; Window is the system's window list. Windows and Linux get no
// menu bar: the page has its own way to Settings.
//
// The page's language names the items (words.rs); lib.rs builds the menu again when it
// changes. Every standard item stays the system's own (PredefinedMenuItem), with only its
// title given in Russian, so its selector, shortcut and behaviour are the system's. In
// English the system's own titles are kept.

use tauri::menu::{
    AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Manager, Runtime};

use crate::words::{Language, Text, language};

/// The id of the Settings item.
pub const SETTINGS: &str = "settings";

/// Where the source is.
pub const SOURCE: &str = "https://github.com/sa1ntsinner/cubehaus";

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let info = app.package_info();
    let russian = language() == Language::Russian;
    // A standard item's title: the system's in English, the catalogue's in Russian.
    let own = |text: Text| russian.then(|| text.get());
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        // Empty: the panel shows the version once, not "0.0.5 (0.0.5)" with the build.
        short_version: Some(String::new()),
        // The small grey lines under the version; credits would be a large text block.
        copyright: Some(format!("{}\n{SOURCE}", Text::Licence.get())),
        ..Default::default()
    };
    let separator = || PredefinedMenuItem::separator(app);
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                info.name.clone(),
                true,
                &[
                    &PredefinedMenuItem::about(app, own(Text::About), Some(about))?,
                    &separator()?,
                    &MenuItem::with_id(app, SETTINGS, Text::Settings.get(), true, Some("CmdOrCtrl+,"))?,
                    &separator()?,
                    &PredefinedMenuItem::services(app, own(Text::Services))?,
                    &separator()?,
                    &PredefinedMenuItem::hide(app, own(Text::Hide))?,
                    &PredefinedMenuItem::hide_others(app, own(Text::HideOthers))?,
                    &PredefinedMenuItem::show_all(app, own(Text::ShowAll))?,
                    &separator()?,
                    &PredefinedMenuItem::quit(app, own(Text::Quit))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                Text::Edit.get(),
                true,
                &[
                    &PredefinedMenuItem::undo(app, own(Text::Undo))?,
                    &PredefinedMenuItem::redo(app, own(Text::Redo))?,
                    &separator()?,
                    &PredefinedMenuItem::cut(app, own(Text::Cut))?,
                    &PredefinedMenuItem::copy(app, own(Text::Copy))?,
                    &PredefinedMenuItem::paste(app, own(Text::Paste))?,
                    &PredefinedMenuItem::select_all(app, own(Text::SelectAll))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                Text::View.get(),
                true,
                &[&PredefinedMenuItem::fullscreen(app, own(Text::FullScreen))?],
            )?,
            &Submenu::with_id_and_items(
                app,
                WINDOW_SUBMENU_ID,
                Text::Window.get(),
                true,
                &[
                    &PredefinedMenuItem::minimize(app, own(Text::Minimize))?,
                    &PredefinedMenuItem::maximize(app, own(Text::Zoom))?,
                    &separator()?,
                    &PredefinedMenuItem::close_window(app, own(Text::CloseWindow))?,
                ],
            )?,
        ],
    )
}

/// Settings opens the page's Settings screen in the main window.
pub fn handle<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if id != SETTINGS {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.eval("location.hash = '#/settings'");
    }
}
