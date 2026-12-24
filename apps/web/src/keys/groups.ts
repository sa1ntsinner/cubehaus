// The commands grouped by what a person is doing (DESIGN.md section 18): the key list
// and Settings › Shortcuts read in these groups, the most used first. Each command has a
// short name for these lists (the palette keeps the full one, which it searches); two
// commands that are one gesture's two ways (← →, ↑ ↓, [ ]) share a row in the key list.

type Words = { en: string; ru: string };

export type KeyGroupId =
  | "timing"
  | "after"
  | "browse"
  | "sessions"
  | "scramble"
  | "look";

export const KEY_GROUPS: readonly { id: KeyGroupId; title: Words }[] = [
  { id: "timing", title: { en: "Timing a solve", ru: "Сборка" } },
  { id: "after", title: { en: "After a solve", ru: "После сборки" } },
  { id: "browse", title: { en: "Moving around", ru: "Переходы" } },
  { id: "sessions", title: { en: "Sessions", ru: "Сессии" } },
  { id: "scramble", title: { en: "Scramble", ru: "Скрамбл" } },
  { id: "look", title: { en: "Look", ru: "Вид" } },
];

const byPrefix: readonly [RegExp, KeyGroupId][] = [
  [/^(timer\.|inspection\.|escape$|entry\.)/, "timing"],
  [
    /^(solve\.(plus2|dnf|delete|comment|mark\.|f2lCase|open|repeat|reconstruct|copy)|undo$|average\.)/,
    "after",
  ],
  [
    /^(solve\.(earlier|later|select)|progress|practice|today$|competition$|chart\.|help$|palette|settings\.|tour$|view\.|stat-picker\.)/,
    "browse",
  ],
  [/^(session\.|solve\.(move|split)|sheet)/, "sessions"],
  [/^(scramble\.|picture\.|zoom\.|drill\.|cross\.|recon\.)/, "scramble"],
  [/^(theme\.|layout\.|record\.|size\.)/, "look"],
];

/** The group a command belongs to; `null` for a screen's own keys (a trainer's). */
export function groupOf(id: string): KeyGroupId | null {
  for (const [pattern, group] of byPrefix) if (pattern.test(id)) return group;
  return null;
}

/** Kept behind "All shortcuts" in the key list: set once, or rarely reached for. */
const rare =
  /^(solve\.(reconstruct|copy|select|move|split)|average\.inspect|recon\.own|view\.|settings\.open|tour$|session\.(rename|history|\d)|drill\.solution|cross\.lengths|size\.|theme\.|layout\.|record\.)/;
export const isRare = (id: string) => rare.test(id);

const short: Record<string, Words> = {
  "timer.start": {
    en: "Start · any key stops",
    ru: "Старт · стоп любой клавишей",
  },
  "inspection.toggle": { en: "Inspection", ru: "Инспекция" },
  "solve.repeat": { en: "Same scramble again", ru: "Этот скрамбл ещё раз" },
  "recon.own": { en: "Own scramble", ru: "Свой скрамбл" },
  "average.inspect": { en: "Solves in the average", ru: "Сборки среднего" },
  "solve.move": { en: "Move to session", ru: "Перенести в сессию" },
  "session.switch": { en: "All sessions", ru: "Все сессии" },
  "session.history": { en: "All solves", ru: "Все сборки" },
  "picture.toggle": {
    en: "Show or hide picture",
    ru: "Показать или скрыть картинку",
  },
  "drill.open": { en: "Kind of scramble", ru: "Вид скрамблов" },
  "drill.solution": { en: "Cross solution", ru: "Решение креста" },
  "cross.lengths": { en: "Shortest crosses", ru: "Кратчайшие кресты" },
};

/** A command's name in these lists. */
export function shortTitle(id: string, title: Words): Words {
  return short[id] ?? title;
}

/** Two commands that share a row in the key list, and the row's name. */
const pairs: readonly [string, string, Words][] = [
  [
    "timer.handLeft",
    "timer.handRight",
    { en: "Two-hand start", ru: "Старт двумя руками" },
  ],
  [
    "solve.earlier",
    "solve.later",
    { en: "Earlier or later solve", ru: "Предыдущая или следующая сборка" },
  ],
  [
    "solve.selectEarlier",
    "solve.selectLater",
    { en: "Select solves", ru: "Выделить сборки" },
  ],
  [
    "session.previous",
    "session.next",
    { en: "Previous or next session", ru: "Предыдущая или следующая сессия" },
  ],
  [
    "scramble.previous",
    "scramble.next",
    { en: "Previous or next scramble", ru: "Предыдущий или следующий скрамбл" },
  ],
  [
    "size.larger",
    "size.smaller",
    { en: "Larger or smaller", ru: "Крупнее или мельче" },
  ],
];

export type KeyRow = {
  /** The commands on the row: one, or the two of a pair, or sessions 1–9. */
  ids: readonly string[];
  title: Words;
  bindings: readonly string[];
  rare: boolean;
};
export type KeyGroup = {
  id: KeyGroupId | null;
  title: Words | null;
  rows: KeyRow[];
};

/**
 * The key list's rows in their groups, in the groups' order, each group in the order the
 * commands came. A pair shares a row when both have keys; sessions 1–9 share one when each
 * is still on ⌥ and its digit. Commands of no group (a trainer's own keys) form one
 * group with no name, first.
 */
export function groupRows(
  entries: readonly { id: string; title: Words; keys: readonly string[] }[],
): KeyGroup[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const taken = new Set<string>();
  const rows: { group: KeyGroupId | null; row: KeyRow }[] = [];
  const sessions = Array.from({ length: 9 }, (_, i) =>
    byId.get(`session.${i + 1}`),
  );
  const allSessions = sessions.every(
    (entry, i) =>
      entry && entry.keys.length === 1 && entry.keys[0] === `Alt+Digit${i + 1}`,
  );
  for (const entry of entries) {
    if (taken.has(entry.id)) continue;
    const group = groupOf(entry.id);
    if (allSessions && /^session\.\d$/.test(entry.id)) {
      for (let i = 1; i <= 9; i++) taken.add(`session.${i}`);
      rows.push({
        group,
        row: {
          ids: sessions.map((s) => s?.id ?? ""),
          title: { en: "Session 1–9", ru: "Сессия 1–9" },
          bindings: ["Alt+Digit1-9"],
          rare: false,
        },
      });
      continue;
    }
    const pair = pairs.find(([a, b]) => a === entry.id || b === entry.id);
    const other = pair && byId.get(pair[0] === entry.id ? pair[1] : pair[0]);
    if (pair && other && other.keys.length > 0 && entry.keys.length > 0) {
      const [first, second] =
        pair[0] === entry.id ? [entry, other] : [other, entry];
      taken.add(first.id);
      taken.add(second.id);
      rows.push({
        group,
        row: {
          ids: [first.id, second.id],
          title: pair[2],
          bindings: [...first.keys, ...second.keys],
          rare: isRare(first.id),
        },
      });
      continue;
    }
    taken.add(entry.id);
    rows.push({
      group,
      row: {
        ids: [entry.id],
        title: shortTitle(entry.id, entry.title),
        bindings: entry.keys,
        rare: isRare(entry.id),
      },
    });
  }
  const own = rows.filter((r) => r.group === null).map((r) => r.row);
  return [
    ...(own.length ? [{ id: null, title: null, rows: own }] : []),
    ...KEY_GROUPS.map((group) => ({
      id: group.id,
      title: group.title,
      rows: rows.filter((r) => r.group === group.id).map((r) => r.row),
    })).filter((group) => group.rows.length > 0),
  ];
}
