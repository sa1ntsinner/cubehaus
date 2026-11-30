// The language of what the Rust side says: the menu bar and the error texts a person can
// read (the Backups row shows a failed copy's reason). The page owns the setting; it sends
// it with `set_language` at start and on every change, and it is kept in the data
// directory so the menu is in the right language before the page has loaded.
//
// The words are the web catalogue's (apps/web/src/text.ts, keys/actions.ts) where it has
// one for the same thing, and the system's own Russian names for the standard menu items.
// Codes the page matches on ("network", "newer_backup_schema") and errors only a
// programming mistake can cause stay as they are.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

static RUSSIAN: AtomicBool = AtomicBool::new(false);

/// Where the language is kept (one line: `en` or `ru`).
pub const LANGUAGE_FILE: &str = "language.txt";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    English,
    Russian,
}

impl Language {
    pub fn parse(code: &str) -> Option<Self> {
        match code.trim() {
            "en" => Some(Self::English),
            "ru" => Some(Self::Russian),
            _ => None,
        }
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::English => "en",
            Self::Russian => "ru",
        }
    }
}

pub fn language() -> Language {
    if RUSSIAN.load(Ordering::Relaxed) {
        Language::Russian
    } else {
        Language::English
    }
}

/// Sets the language; true when it changed.
pub fn set(language: Language) -> bool {
    RUSSIAN.swap(language == Language::Russian, Ordering::Relaxed)
        != (language == Language::Russian)
}

/// The language kept in `dir`, if any, taken as the current one.
pub fn load(dir: &Path) {
    if let Some(language) = std::fs::read_to_string(dir.join(LANGUAGE_FILE))
        .ok()
        .as_deref()
        .and_then(Language::parse)
    {
        set(language);
    }
}

/// Keeps the language in `dir` for the next start.
pub fn save(dir: &Path, language: Language) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let staging = dir.join(format!("{LANGUAGE_FILE}.partial"));
    std::fs::write(&staging, language.code())?;
    std::fs::rename(staging, dir.join(LANGUAGE_FILE))
}

/// Something the Rust side says.
#[derive(Clone, Copy, Debug)]
pub enum Text {
    AlreadyOpen,
    DatabaseUnavailable,
    DatabaseNotOpen,
    DatabaseNoDirectory,
    BackupsUnavailable,
    NotABackup,
    NoBackup,
    BrokenReferences,
    NoSchema,
    UpdateUnavailable,
    SignInUnavailable,
    // The menu bar.
    About,
    Settings,
    Services,
    Hide,
    HideOthers,
    ShowAll,
    Quit,
    Edit,
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    SelectAll,
    View,
    FullScreen,
    Window,
    Minimize,
    Zoom,
    CloseWindow,
    Licence,
}

impl Text {
    pub fn get(self) -> &'static str {
        self.in_language(language())
    }

    pub fn in_language(self, language: Language) -> &'static str {
        let (en, ru) = match self {
            Self::AlreadyOpen => (
                "cubehaus is already open in another window",
                "cubehaus уже открыт в другом окне",
            ),
            Self::DatabaseUnavailable => {
                ("The database is unavailable", "История сборок недоступна")
            }
            Self::DatabaseNotOpen => ("Database is not open", "История сборок не открыта"),
            Self::DatabaseNoDirectory => (
                "The database has no directory",
                "У истории сборок нет папки",
            ),
            Self::BackupsUnavailable => ("Backups are unavailable", "Копии недоступны"),
            Self::NotABackup => ("Not a backup", "Это не копия"),
            Self::NoBackup => ("No backup", "Нет копии"),
            Self::BrokenReferences => ("broken references", "битых ссылок"),
            Self::NoSchema => ("no schema", "нет схемы"),
            Self::UpdateUnavailable => ("The update is unavailable", "Обновление недоступно"),
            Self::SignInUnavailable => ("The sign-in is unavailable", "Вход недоступен"),
            // English menu items keep the system's own names (None), so only Russian is
            // spelled out; the English here is for the record and the tests.
            Self::About => ("About cubehaus", "О программе cubehaus"),
            Self::Settings => ("Settings…", "Настройки…"),
            Self::Services => ("Services", "Службы"),
            Self::Hide => ("Hide cubehaus", "Скрыть cubehaus"),
            Self::HideOthers => ("Hide Others", "Скрыть остальные"),
            Self::ShowAll => ("Show All", "Показать все"),
            Self::Quit => ("Quit cubehaus", "Завершить cubehaus"),
            Self::Edit => ("Edit", "Правка"),
            Self::Undo => ("Undo", "Отменить"),
            Self::Redo => ("Redo", "Повторить"),
            Self::Cut => ("Cut", "Вырезать"),
            Self::Copy => ("Copy", "Скопировать"),
            Self::Paste => ("Paste", "Вставить"),
            Self::SelectAll => ("Select All", "Выбрать все"),
            Self::View => ("View", "Вид"),
            Self::FullScreen => ("Full screen", "Во весь экран"),
            Self::Window => ("Window", "Окно"),
            Self::Minimize => ("Minimize", "Свернуть"),
            Self::Zoom => ("Zoom", "Изменить масштаб"),
            Self::CloseWindow => ("Close Window", "Закрыть окно"),
            Self::Licence => (
                "Licensed under the Mozilla Public License 2.0",
                "Лицензия: Mozilla Public License 2.0",
            ),
        };
        match language {
            Language::English => en,
            Language::Russian => ru,
        }
    }
}

impl From<Text> for String {
    fn from(text: Text) -> Self {
        text.get().to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_only_the_two_languages() {
        assert_eq!(Language::parse("ru\n"), Some(Language::Russian));
        assert_eq!(Language::parse("en"), Some(Language::English));
        assert_eq!(Language::parse("de"), None);
    }

    #[test]
    fn keeps_the_language_for_the_next_start() {
        let dir = std::env::temp_dir().join(format!("cubehaus-words-{}", std::process::id()));
        save(&dir, Language::Russian).unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.join(LANGUAGE_FILE)).unwrap(),
            "ru"
        );
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn uses_the_catalogue_words() {
        // apps/web/src/keys/actions.ts and text.ts.
        assert_eq!(Text::Settings.in_language(Language::Russian), "Настройки…");
        assert_eq!(Text::Undo.in_language(Language::Russian), "Отменить");
        assert_eq!(
            Text::FullScreen.in_language(Language::Russian),
            "Во весь экран"
        );
    }
}
