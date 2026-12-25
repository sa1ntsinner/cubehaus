import { accountWords } from "../account/words";
import { hardwareWords } from "../hardware/words";
import { ACTIONS } from "../keys/actions";
import { padWords } from "../pad/words";
import type { Text } from "../text";
import { tourWords } from "../tour-words";
import { VIEW_PARTS } from "../view-size";

export const normalize = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/\+\s+2/g, "+2")
    .replace(/\s+/g, " ");
const aliases: Record<string, string> = {
  "solve.plus2": "штраф плюс два плюс 2 penalty plus two plus 2 +2",
  "solve.dnf": "не собрал незачет did not finish",
  "solve.delete": "remove erase стереть убрать",
  "solve.repeat": "повторить скрамбл repeat scramble retry",
  "session.switch": "сменить сессию switch session",
  progress: "статистика графики stats statistics charts",
  "inspection.toggle": "осмотр инспекция wca inspection",
  "settings.open": "настройки preferences options",
  undo: "отмена вернуть восстановить undo",
  "drill.open": "тренировка скрамбл упражнения practice",
};
export function actionHints(id: string) {
  return aliases[id] ?? "";
}
export function settingRoute(key: string) {
  return `#/settings/find/${key}`;
}

/** A page behind a row of its section (Settings.tsx). */
export type SettingsPage = "device" | "shown" | "sizes" | "about";
function pageOf(key: string): SettingsPage | undefined {
  if (key.startsWith("size-")) return "sizes";
  if (key.startsWith("menu-")) return "shown";
  switch (key) {
    case "vibration":
    case "awake":
    case "timer-button":
    case "smartCube":
      return "device";
    case "minimalToolbar":
    case "recordCue":
    case "today":
    case "advice":
    case "algorithms":
    case "reset-averages":
      return "shown";
    case "phone-app":
    case "privacy":
    case "rules":
    case "licences":
    case "version":
    case "support":
      return "about";
  }
}

export function findSettings(
  words: Text,
  query: string,
  { phone = false, bindings = true } = {},
) {
  const needle = normalize(query);
  if (!needle) return [];
  const terms = needle.split(/\s+/);
  const t = words.settings;
  const items: {
    section: "look" | "data" | "timer" | "keys";
    page?: SettingsPage | undefined;
    key: string;
    label: string;
    rank: number;
  }[] = [];
  function add(
    section: (typeof items)[number]["section"],
    key: string,
    label: string,
    hints: string,
  ) {
    const name = normalize(label);
    const fields = normalize(
      [label, t.sections[section], key, hints].join(" "),
    );
    if (terms.every((part) => fields.includes(part)))
      items.push({
        section,
        page: pageOf(key),
        key,
        label,
        rank:
          name === needle
            ? -1
            : name.startsWith(needle)
              ? 0
              : name.includes(needle)
                ? 1
                : 2,
      });
  }
  add(
    "timer",
    "training",
    words.drill.setting,
    "drill scramble тренировка скрамбл",
  );
  add("timer", "splits", words.splits.title, "этапы сплиты cfop splits");
  add("timer", "cross", t.cross, "cross color цвет креста");
  add(
    "timer",
    "timerInput",
    words.language === "ru" ? "Устройство · таймер" : "Input · timer",
    "bluetooth stackmat gan halo qiyi timer таймер подключить блютуз",
  );
  if (import.meta.env.VITE_SMART_CUBE !== "0")
    add(
      "timer",
      "smartCube",
      words.language === "ru"
        ? "Смарт-куб · тренировка 3×3"
        : "Smart cube · 3×3 practice",
      "bluetooth gan giiker smart cube смарт куб блютуз",
    );
  add("timer", "entry", t.entry, "manual ввод вручную");
  add("timer", "inspection", t.inspection, "wca осмотр инспекция");
  add("timer", "calls", t.calls, "voice sound 8 12 голос звук");
  add(
    "timer",
    "holdMs",
    t.holdMs,
    "hold delay space задержка пробел удержание",
  );
  add("timer", "running", t.running, "digits time скрыть время цифры");
  add("timer", "precision", t.precision, "точность сотые тысячные decimals");
  add(
    "look",
    "algorithms",
    t.algorithmsRow,
    "алгоритмы тренажеры algorithms trainers practice тренировка",
  );
  add("timer", "timer-button", t.timerButton, "кнопка удержание hold button");
  add("look", "theme", t.groups.theme, "тема черный dark light black");
  add("look", "accent", t.accent, "цвет color");
  add("look", "layout", t.layout, "расположение focus фокус");
  add(
    "look",
    "minimalToolbar",
    t.minimalToolbar,
    "minimal toolbar минимум кнопок панель timer only только таймер",
  );
  add(
    "look",
    "shown",
    t.pages.shown,
    "скрыть показать меню разделы тренажеры алгоритмы oll pll f2l coll hide show customize",
  );
  add("look", "language", t.language, "язык русский english");
  add("look", "today", t.today, "план сегодня");
  add("look", "recordCue", t.recordCue, "рекорд pb");
  add(
    "data",
    "import",
    t.importFrom,
    "импорт перенос восстановить копия restore backup cstimer cubedesk csv json",
  );
  add("data", "export-cstimer", t.exportCsTimer, "экспорт cstimer");
  add("data", "export-csv", t.exportCsv, "экспорт csv excel");
  add("data", "backup", t.backup, "копия бэкап backup json");
  add("data", "reset-all", t.resetAll, "сбросить reset");
  add("timer", "apart", t.apart, "отдельная сессия own settings session");
  add(
    "timer",
    "crossColours",
    t.crossColours,
    "цвета креста cross colours colors",
  );
  add(
    "timer",
    "startMode",
    t.startMode,
    "two hands space две руки двумя руками пробел",
  );
  add("look", "advice", t.advice, "подсказки hints tips");
  add("timer", "awake", t.awake, "не гасить экран sleep screen lock");
  add("timer", "vibration", t.vibration, "вибрация haptics");
  add(
    "timer",
    "hardware",
    hardwareWords(words.language).timer,
    "устройство соединение connect device",
  );
  add(
    "timer",
    "phone-pad",
    padWords(words.language).title,
    "qr подключить телефон remote pad",
  );
  add("look", "holdingTop", t.holdingTop, "ориентация верх цвет top color");
  add(
    "look",
    "holdingFront",
    t.holdingFront,
    "ориентация перед цвет front color",
  );
  add(
    "look",
    "reset-averages",
    t.statsLabel,
    "сбросить средние reset averages ao5 ao12",
  );
  for (const part of VIEW_PARTS)
    add(
      "look",
      `size-${part}`,
      words.sizes.part[part],
      `${words.sizes.title} шрифт размер увеличить масштаб font size scale`,
    );
  const menus = {
    pll: "PLL",
    oll: "OLL",
    coll: "COLL",
    f2l: "F2L",
    ls: "LS",
    trainers: words.train.trainers,
    today: words.mark.today,
    progress: words.progress.title,
    ...t.trainerMenus,
  };
  for (const [id, label] of Object.entries(menus))
    add(
      "look",
      `menu-${id}`,
      label,
      `показать скрыть меню закрепить pin show hide menu ${id === "oll" ? "ollcp" : id === "coll" ? "cmll" : id === "ls" ? "ls winter variation" : ""}`,
    );
  const theme = words.themeEditor;
  for (const [token, label] of Object.entries({
    ...theme.token,
    base: theme.base,
    picture: theme.picture,
    strength: theme.strength,
    file: theme.file,
  }))
    add(
      "look",
      `theme-${token}`,
      label,
      `${theme.title} тема цвет theme custom`,
    );
  add(
    "keys",
    "tour",
    tourWords[words.language].open,
    "обзор обучение tour guide",
  );
  add(
    "keys",
    "gestures",
    words.gestures.guide,
    `жесты свайп gestures swipe ${phone || !bindings ? `${actionHints("solve.plus2")} dnf` : ""}`,
  );
  if (!phone) {
    add(
      "keys",
      "commands",
      words.paletteTitle,
      "палитра команды palette commands",
    );
    add(
      "keys",
      "keyboard-reset",
      t.keysAll,
      "сбросить сочетания клавиши reset shortcuts",
    );
    if (bindings)
      for (const action of ACTIONS) {
        add(
          "keys",
          `binding-${action.id}`,
          action.title[words.language],
          `${action.title.ru} ${action.title.en} ${actionHints(action.id)} клавиши shortcuts`,
        );
      }
  }
  add(
    "data",
    "account",
    accountWords(words.language).title,
    "профиль аккаунт войти вход синхронизация account sign in login profile sync",
  );
  add(
    "data",
    "activity",
    words.language === "ru" ? "Записывать занятия" : "Record practice",
    "история активности учитывать активность activity history tracking privacy",
  );
  add(
    "data",
    "usage",
    words.language === "ru"
      ? "Отправлять статистику использования"
      : "Share usage statistics",
    "телеметрия аналитика privacy analytics telemetry",
  );
  add("data", "earlier", t.earlier, "перенос earlier");
  add(
    "data",
    "backup-folder",
    t.backupFolder,
    "папка резервная копия backup folder",
  );
  add("data", "backup-last", t.backupLast, "последняя копия latest backup");
  add("data", "support", t.support, "поддержка помощь support help");
  add("data", "phone-app", t.phoneApp, "ios iphone app");
  add("data", "privacy", t.privacy, "privacy конфиденциальность");
  add("data", "rules", t.rules, "условия terms");
  add("data", "licences", t.licences, "лицензии licenses");
  add("data", "version", t.version, "версия version");
  return items.sort((a, b) => a.rank - b.rank);
}
