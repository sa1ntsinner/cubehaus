import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { keepFocusInside } from "../input/tab-loop";
import type { EarlyKeys } from "./early";
import type { Action } from "./engine";
import { Keycaps } from "./Keycaps";
import { actionKey, type Keymap } from "./keymap";
import "../design/sheet.css";
import "../design/palette.css";
import { Back } from "../screens/Back";
import {
  actionHints,
  findSettings,
  normalize,
  settingRoute,
} from "../screens/settings-find";
import { textFor } from "../text";

// Find an action by its title in the current language and run it with Enter.
export function matchActions(
  actions: readonly Action[],
  query: string,
  language: "en" | "ru",
): Action[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return actions.filter((action) => {
    const title = normalize(action.title[language]);
    const hints = normalize(actionHints(action.id));
    if (words.length > 1 && hints.includes(words.join(" "))) return true;
    const titleWords = title.split(/[^\p{L}\p{N}+]+/u).filter(Boolean);
    return words.every(
      (word) =>
        title.includes(word) ||
        (word.length >= 3 && hints.includes(word)) ||
        titleWords.some((titleWord) => sameStem(word, titleWord)),
    );
  });
}

/**
 * Another ending or a slip at the end of a word still finds it: `отмена` finds
 * `Отменить`, `undp` finds `Undo`. The two share all but the query's last two letters,
 * and at least three.
 */
function sameStem(word: string, titleWord: string): boolean {
  const need = Math.max(3, word.length - 2);
  if (word.length < 4 || titleWord.length < need) return false;
  return word.slice(0, need) === titleWord.slice(0, need);
}

// Offer only controls that always exist here. Settings itself filters the full
// index using the current session, device capabilities and theme.
const direct = new Set([
  "account",
  "usage",
  "activity",
  "menus",
  "minimalToolbar",
  "theme",
  "accent",
  "layout",
  "language",
  "today",
  "recordCue",
  "advice",
  "running",
  "calls",
  "holdMs",
  "precision",
  "algorithms",
  "holdingTop",
  "holdingFront",
  "backup",
  "restore",
  "import",
  "export-cstimer",
  "export-csv",
  "support",
  "reset-all",
]);
export function paletteMatches(
  actions: readonly Action[],
  query: string,
  language: "ru" | "en",
  algorithms: boolean,
  navigate: (hash: string) => void,
  timed = false,
): Action[] {
  const matches = matchActions(actions, query, language);
  const needle = normalize(query);
  const settings = actions.find((a) => a.id === "settings.open");
  if (!settings || needle.length < 2) return matches;
  const words = textFor(language);
  const open = (id: string, title: string, route: string): Action => ({
    id,
    title: { en: title, ru: title },
    when: settings.when,
    keys: [],
    run: () => navigate(route),
  });
  const set = /^(oll|ollcp|pll|coll|cmll|f2l|ls|wv|vls|zbll|sb)$/.exec(
    needle,
  )?.[1];
  const word =
    set === "sb"
      ? words.train.setWords.sb
      : set === "ls"
        ? "WV"
        : set?.toUpperCase();
  if (algorithms && set)
    matches.unshift(
      open(
        `library.${set}`,
        `${words.train.trainers} · ${word}`,
        `#/train/${set === "ls" || set === "wv" ? "ls-right" : set}/learn`,
      ),
    );
  if (algorithms && ["slow", "медленно", "медленная сборка"].includes(needle))
    matches.unshift(
      open(
        "practice.slow",
        words.settings.trainerMenus.slow,
        "#/trainers/slow/practice",
      ),
    );
  // Its names in the older builds: two places that are one now.
  const practice = actions.find((a) => a.id === "practice");
  if (
    practice &&
    !matches.includes(practice) &&
    /^(практика|тренажеры|trainers|algorithms|алгоритмы|learn|учить)$/.test(
      needle,
    )
  )
    matches.unshift(practice);
  for (const item of findSettings(words, needle, { bindings: false })) {
    if (
      !(timed && ["timerInput", "entry"].includes(item.key)) &&
      !direct.has(item.key) &&
      !item.key.startsWith("size-") &&
      !/^menu-(oll|pll|coll|f2l|ls|more|slow)$/.test(item.key)
    )
      continue;
    const prefix = item.key.startsWith("menu-")
      ? words.settings.pages.shown
      : words.settings.title;
    matches.push(
      open(
        `setting.${item.key}`,
        `${prefix} · ${item.label}`,
        item.key === "account" ? "#/settings/account" : settingRoute(item.key),
      ),
    );
  }
  return matches;
}

export function Palette({
  algorithms = false,
  timed = false,
  actions,
  language,
  keymap,
  title,
  placeholder,
  closeLabel,
  emptyLabel,
  early,
  byAddress = false,
  onClose,
}: {
  /** Opened by its own address: that entry is its Back. */
  byAddress?: boolean;
  algorithms?: boolean;
  timed?: boolean;
  actions: readonly Action[];
  language: "en" | "ru";
  keymap: Keymap;
  title: string;
  placeholder: string;
  closeLabel: string;
  emptyLabel: string;
  /** What was typed before this code was here (keys/early.ts). */
  early?: EarlyKeys | undefined;
  onClose(): void;
}) {
  const [query, setQuery] = useState(() => early?.text ?? "");
  const [selected, setSelected] = useState(0);
  // The query takes the focus as the palette opens, without scrolling it: on a touch
  // screen the sheet is still rising from the foot (design/motion.css).
  const queryField = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => queryField.current?.focus({ preventScroll: true }), []);
  const found = useMemo(
    () =>
      paletteMatches(
        actions,
        query,
        language,
        algorithms,
        (hash) => {
          location.hash = hash;
        },
        timed,
      ),
    [actions, query, language, algorithms, timed],
  );
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const run = (action: Action | undefined) => {
    if (!action) return;
    onClose();
    void action.run();
  };
  // Its name and Enter were typed already: it is run as if the list had been there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it opens.
  useEffect(() => {
    if (!early) return;
    const entered = early.entered;
    early.text = "";
    early.entered = false;
    if (entered) run(found[0]);
  }, []);
  return (
    <dialog
      data-part="palette"
      tabIndex={-1}
      data-no-timer
      data-level={byAddress ? undefined : ""}
      // The browser's Back, by input/window-levels.ts.
      onCancel={(cancel) => {
        cancel.preventDefault();
        onClose();
      }}
      open
      aria-modal="true"
      aria-label={title}
      onBlur={keepFocusInside}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (actionKey(keymap, "palette.run", event)) {
          if (
            event.code === "Enter" &&
            (event.target as Element).closest("button")
          )
            return;
          event.preventDefault();
          run(found[selected]);
        } else if (actionKey(keymap, "palette.next", event)) {
          event.preventDefault();
          setSelected((i) => Math.max(0, Math.min(i + 1, found.length - 1)));
        } else if (actionKey(keymap, "palette.previous", event)) {
          event.preventDefault();
          setSelected((i) => Math.max(i - 1, 0));
        } else if (actionKey(keymap, "palette.close", event)) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <Back data-action="dialog-close" onClick={onClose}>
        {closeLabel}
      </Back>
      <label data-part="palette-find" data-look="field">
        <span aria-hidden="true">›</span>
        <input
          type="search"
          data-part="palette-query"
          aria-label={placeholder}
          placeholder={placeholder}
          ref={queryField}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
        />
      </label>
      {/* The arrows move a highlight the field's reader cannot see: the command Enter
          would run is said as it changes. */}
      <p data-heard role="status">
        {found[selected]?.title[language] ??
          (query.trim() ? emptyLabel : undefined)}
      </p>
      {found.length === 0 && query.trim() && (
        <p data-part="palette-empty">{emptyLabel}</p>
      )}
      <ul ref={list} data-part="palette-results">
        {found.map((action, index) => (
          <li
            key={action.id}
            data-action-id={action.id}
            data-selected={index === selected || undefined}
          >
            <button type="button" onClick={() => run(action)}>
              {action.title[language]}
            </button>
            {action.keys[0] && (
              <Keycaps bindings={[action.keys[0]]} language={language} />
            )}
          </li>
        ))}
      </ul>
    </dialog>
  );
}
