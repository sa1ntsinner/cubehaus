import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GEAR } from "../gear/routes";
import { keepFocusInside } from "../input/tab-loop";
import type { MenuId } from "../menu-visibility";
import { openStack } from "../navigation";
import { parentsOf } from "../places";
import type { EarlyKeys } from "./early";
import type { Action } from "./engine";
import { everythingToFind, type Found } from "./everything";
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
 * How well a title answers what was typed: it begins with it, a word in it does, it is
 * somewhere in it, only a hint or a slip found it. `Settings · Theme` begins with `Theme`.
 */
function rank(title: string, needle: string): number {
  const said = normalize(title);
  if (said.split(" · ").some((part) => part.startsWith(needle))) return 0;
  if (said.split(/[^\p{L}\p{N}+]+/u).some((word) => word.startsWith(needle)))
    return 1;
  return said.includes(needle) ? 2 : 3;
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
  "myCube",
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
  rest: readonly Found[] = [],
  openSession: (id: string) => void = () => {},
): Action[] {
  const needle = normalize(query);
  const best = (from: readonly Action[]) =>
    needle
      ? from
          .map((action) => ({
            action,
            at: rank(action.title[language], needle),
          }))
          .sort((a, b) => a.at - b.at)
          .map(({ action }) => action)
      : [...from];
  const matches = best(matchActions(actions, query, language));
  const settings = actions.find((a) => a.id === "settings.open");
  if (!settings || needle.length < 2) return matches;
  /** What its very name asks for, before all that is found. */
  const named: Action[] = [];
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
    named.push(
      open(
        `library.${set}`,
        `${words.train.trainers} · ${word}`,
        `#/train/${set === "ls" || set === "wv" ? "ls-right" : set}/learn`,
      ),
    );
  if (algorithms && ["slow", "медленно", "медленная сборка"].includes(needle))
    named.push(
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
    named.push(practice);
  // What there is to open, before the settings that speak of it.
  const terms = needle.split(" ");
  for (const each of rest) {
    const says = normalize(`${each.title} ${each.hints}`);
    if (!terms.every((term) => says.includes(term))) continue;
    matches.push({
      ...open(each.id, each.title, "route" in each ? each.route : ""),
      ...("session" in each && { run: () => openSession(each.session) }),
    });
  }
  for (const item of findSettings(words, needle, { bindings: false })) {
    if (
      !(timed && ["timerInput", "entry", "smartCube"].includes(item.key)) &&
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
  return [...named.reverse(), ...best(matches)];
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
  hidden = [],
  sessions = [],
  onSession,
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
  hidden?: readonly MenuId[];
  sessions?: readonly { id: string; name: string; archived: boolean }[];
  onSession?: ((id: string) => void) | undefined;
  /** `next`: a command was chosen; it leads on, once this has closed, instead of back. */
  onClose(next?: () => void): void;
}) {
  const [query, setQuery] = useState(() => early?.text ?? "");
  // The first of what was typed for; with nothing typed, none until an arrow chooses it.
  const [selected, setSelected] = useState(() => (early?.text ? 0 : -1));
  // The query takes the focus as the palette opens, without scrolling it: on a touch
  // screen the sheet is still rising from the foot (design/motion.css).
  const queryField = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => queryField.current?.focus({ preventScroll: true }), []);
  const rest = useMemo(
    () => everythingToFind(textFor(language), hidden, sessions),
    [language, hidden, sessions],
  );
  const found = useMemo(
    () =>
      paletteMatches(
        actions,
        query,
        language,
        algorithms,
        (hash) => {
          // Find leaves the previous place. Keep Settings under the guide.
          if (hash === GEAR) openStack([...parentsOf(hash), hash]);
          else location.hash = hash;
        },
        timed,
        rest,
        onSession,
      ),
    [actions, query, language, algorithms, timed, rest, onSession],
  );
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const run = (action: Action | undefined) => {
    if (!action) return;
    // A colour theme is seen where one stands: that screen again, not the timer.
    if (action.id.startsWith("theme.")) {
      void action.run();
      onClose();
    } else onClose(() => void action.run());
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
      <Back data-action="dialog-close" onClick={() => onClose()}>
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
            setSelected(event.target.value.trim() ? 0 : -1);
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
