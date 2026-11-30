// The window's appearance: the title bar, the traffic lights and the system's own controls
// in the page's theme rather than the system's. The page owns the setting; it sends the
// theme it resolved with `set_appearance` at start and on every change (none: the system
// decides, as with the System theme), and it is kept in the data directory so the window
// is made in it before the page has loaded.

use std::path::Path;

/// Where the appearance is kept (one word: `dark` or `light`); absent, the system's.
pub const APPEARANCE_FILE: &str = "appearance.txt";

/// `dark` or `light`; anything else (`system`, nothing) leaves it to the system.
pub fn parse(code: Option<&str>) -> Option<tauri::Theme> {
    match code.map(str::trim) {
        Some("dark") => Some(tauri::Theme::Dark),
        Some("light") => Some(tauri::Theme::Light),
        _ => None,
    }
}

fn code(theme: Option<tauri::Theme>) -> Option<&'static str> {
    match theme {
        Some(tauri::Theme::Dark) => Some("dark"),
        Some(tauri::Theme::Light) => Some("light"),
        _ => None,
    }
}

/// The appearance kept in `dir`, if any.
pub fn load(dir: &Path) -> Option<tauri::Theme> {
    parse(
        std::fs::read_to_string(dir.join(APPEARANCE_FILE))
            .ok()
            .as_deref(),
    )
}

/// Keeps the appearance in `dir` for the next start (none: the file goes).
pub fn save(dir: &Path, theme: Option<tauri::Theme>) -> std::io::Result<()> {
    let path = dir.join(APPEARANCE_FILE);
    let Some(code) = code(theme) else {
        return match std::fs::remove_file(path) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        };
    };
    std::fs::create_dir_all(dir)?;
    let staging = dir.join(format!("{APPEARANCE_FILE}.partial"));
    std::fs::write(&staging, code)?;
    std::fs::rename(staging, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_dark_and_light_are_kept() {
        assert_eq!(parse(Some("dark")), Some(tauri::Theme::Dark));
        assert_eq!(parse(Some("light\n")), Some(tauri::Theme::Light));
        assert_eq!(parse(Some("system")), None);
        assert_eq!(parse(None), None);
    }

    #[test]
    fn the_choice_survives_a_restart_and_system_forgets_it() {
        let dir = std::env::temp_dir().join(format!("cubehaus-appearance-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(load(&dir), None);
        save(&dir, None).unwrap();
        save(&dir, Some(tauri::Theme::Dark)).unwrap();
        assert_eq!(load(&dir), Some(tauri::Theme::Dark));
        save(&dir, Some(tauri::Theme::Light)).unwrap();
        assert_eq!(load(&dir), Some(tauri::Theme::Light));
        save(&dir, None).unwrap();
        assert_eq!(load(&dir), None);
        assert!(!dir.join(APPEARANCE_FILE).exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
