import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { keepFocusInside } from "../input/tab-loop";
import type { GestureMark } from "../text";
import type { Action } from "./engine";
import { groupRows, type KeyRow } from "./groups";
import { Keyboard } from "./Keyboard";
import { codesOf, Keycaps } from "./Keycaps";
import { isMacPlatform, keyParts } from "./label";
import "../design/sheet.css";
import "../design/keys-help.css";
import { Back } from "../screens/Back";

const listWords = {
  en: {
    search: "Search",
    all: "All shortcuts",
    fewer: "Fewer shortcuts",
    none: (q: string) => `No shortcut for “${q}”`,
  },
  ru: {
    search: "Поиск",
    all: "Все клавиши",
    fewer: "Меньше клавиш",
    none: (q: string) => `Нет клавиш для «${q}»`,
  },
};

/**
 * The keys that work right now, in the current state (DESIGN.md section 18): keycaps by
 * what a person is doing, the most used group first and larger, the rare ones behind
 * "All shortcuts", a field that narrows the list as one types, and from a tablet's width a
 * drawn keyboard whose keys light with the rows. On a touch screen, the gestures, each
 * with a small drawn mark, under what they act on.
 */
export function Help({
  bindings,
  language,
  title,
  closeLabel,
  commandsLabel,
  onCommands,
  tourLabel,
  onTour,
  onClose,
  gestures,
  marks,
  markGroups,
}: {
  bindings: readonly { action: Action; keys: readonly string[] }[];
  language: "en" | "ru";
  title: string;
  closeLabel: string;
  /** Where the key list has a command palette beside it. */
  commandsLabel?: string;
  onCommands?(): void;
  /** The tour again, from its foot. */
  tourLabel?: string;
  onTour?(): void;
  onClose(): void;
  /** A touch screen has no keys to list: what to do, and what it does. */
  gestures?: readonly (readonly [string, string])[] | undefined;
  /** Each gesture's mark and what it acts on, in the order of `gestures`. */
  marks?: readonly GestureMark[];
  /** The names of what gestures act on. */
  markGroups?: Record<GestureMark["on"], string>;
}) {
  // The list takes focus as it opens, so the keyboard is in it and Escape gives focus
  // back to what opened it; the list itself, not its first button, so Space closes nothing.
  const sheet = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    sheet.current?.focus({ preventScroll: true });
  }, []);
  return (
    <dialog
      ref={sheet}
      data-part="keys-help"
      data-no-timer
      data-level=""
      // The browser's Back, by input/window-levels.ts.
      onCancel={(cancel) => {
        cancel.preventDefault();
        onClose();
      }}
      data-kind={gestures ? "gestures" : "keys"}
      open
      aria-modal="true"
      aria-labelledby={heading}
      tabIndex={-1}
      onBlur={keepFocusInside}
      onKeyDown={(event) => {
        if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          setQuery("");
          search.current?.focus();
        }
      }}
    >
      <Back data-action="dialog-close" onClick={onClose}>
        {closeLabel}
      </Back>
      {gestures ? (
        <>
          <h1 id={heading} data-look="title">
            {title}
          </h1>
          <GestureList gestures={gestures} marks={marks} groups={markGroups} />
        </>
      ) : (
        <KeyList
          query={query}
          setQuery={setQuery}
          search={search}
          bindings={bindings}
          language={language}
          title={title}
          heading={heading}
          commandsLabel={commandsLabel}
          onCommands={onCommands}
        />
      )}
      {tourLabel && onTour && (
        <p data-part="keys-help-tour">
          <button
            type="button"
            data-action="tour-open"
            data-look="plate"
            data-size="compact"
            onClick={onTour}
          >
            {tourLabel}
          </button>
        </p>
      )}
    </dialog>
  );
}

function KeyList({
  query,
  setQuery,
  search,
  bindings,
  language,
  title,
  heading,
  commandsLabel,
  onCommands,
}: {
  bindings: readonly { action: Action; keys: readonly string[] }[];
  language: "en" | "ru";
  title: string;
  heading: string;
  query: string;
  setQuery(value: string): void;
  search: React.RefObject<HTMLInputElement | null>;
  commandsLabel?: string | undefined;
  onCommands?: (() => void) | undefined;
}) {
  const words = listWords[language];
  const mac = isMacPlatform();
  const [all, setAll] = useState(false);
  const [tabRow, setTabRow] = useState<string>();
  // The keys of the row under the pointer or the keys; the rows of the key under the pointer.
  const [hotRow, setHotRow] = useState<KeyRow | null>(null);
  const [hotKey, setHotKey] = useState<string | null>(null);
  const groups = useMemo(
    () =>
      groupRows(
        bindings.map(({ action, keys }) => ({
          id: action.id,
          title: action.title,
          keys,
        })),
      ),
    [bindings],
  );
  const fullTitles = useMemo(
    () => new Map(bindings.map(({ action }) => [action.id, action.title])),
    [bindings],
  );
  const q = query.trim().toLowerCase();
  const matches = (row: KeyRow) => {
    if (!q) return all || !row.rare;
    const names = [
      row.title[language],
      ...row.ids.map((id) => fullTitles.get(id)?.[language] ?? ""),
    ].map((name) => name.toLowerCase());
    if (names.some((name) => name.includes(q))) return true;
    return row.bindings.some((binding) =>
      keyParts(binding, mac, language).some(
        (part) => part.label.toLowerCase() === q,
      ),
    );
  };
  const shown = groups
    .map((group) => ({ ...group, rows: group.rows.filter(matches) }))
    .filter((group) => group.rows.length > 0);
  const tabId = shown.some((group) =>
    group.rows.some((row) => row.ids[0] === tabRow),
  )
    ? tabRow
    : shown[0]?.rows[0]?.ids[0];
  const anyRare = groups.some((group) => group.rows.some((row) => row.rare));
  const used = new Set(
    shown.flatMap((group) =>
      group.rows.flatMap((row) => row.bindings.flatMap(codesOf)),
    ),
  );
  const hot = new Set(hotRow ? hotRow.bindings.flatMap(codesOf) : []);
  const lit = (row: KeyRow) =>
    row === hotRow ||
    (hotKey !== null && row.bindings.flatMap(codesOf).includes(hotKey));

  // One Tab stop in the list; ↑ ↓ walk its rows, Home and End its ends.
  const list = useRef<HTMLDivElement>(null);
  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (!target.matches("li[data-action-id]")) return;
    const rows = [
      ...(list.current?.querySelectorAll<HTMLElement>("li[data-action-id]") ??
        []),
    ];
    const at = rows.indexOf(target);
    const next =
      event.key === "ArrowDown"
        ? rows[at + 1]
        : event.key === "ArrowUp"
          ? rows[at - 1]
          : event.key === "Home"
            ? rows[0]
            : event.key === "End"
              ? rows[rows.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
  const row = (each: KeyRow, large: boolean) => {
    const id = each.ids[0];
    return (
      <li
        key={each.ids.join(" ")}
        data-action-id={id}
        data-action-ids={each.ids.join(" ")}
        data-lit={lit(each) || undefined}
        tabIndex={id === tabId ? 0 : -1}
        onPointerEnter={() => setHotRow(each)}
        onPointerLeave={() => setHotRow(null)}
        onFocus={() => {
          setTabRow(id);
          setHotRow(each);
        }}
        onBlur={() => setHotRow(null)}
      >
        <span data-part="key-name">{each.title[language]}</span>
        <Keycaps
          bindings={each.bindings}
          language={language}
          size={large ? "large" : undefined}
          lit={lit(each)}
        />
      </li>
    );
  };
  const [lead, ...rest] = shown;
  const leadLarge = lead?.id === "timing";
  return (
    <>
      <header data-part="keys-head">
        <h1 id={heading} data-look="title">
          {title}
        </h1>
        <div data-part="keys-tools">
          <label data-look="field" data-part="keys-search">
            <svg width="24" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6" />
              <path d="M15 15l5 5" />
            </svg>
            <input
              type="search"
              value={query}
              placeholder={words.search}
              aria-label={words.search}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setQuery(event.currentTarget.value)}
              ref={search}
            />
          </label>
          {commandsLabel && onCommands && (
            <button
              type="button"
              data-action="commands-open"
              data-look="plate"
              data-size="compact"
              onClick={onCommands}
            >
              {commandsLabel}
            </button>
          )}
        </div>
      </header>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: ↑ ↓ walk the rows inside. */}
      <div ref={list} data-part="keys-body" onKeyDown={walk}>
        <div data-part="keys-top" data-lead={leadLarge ? "" : undefined}>
          <div data-part="keys-board-frame">
            <Keyboard used={used} hot={hot} onPoint={setHotKey} />
          </div>
          {lead && (
            <KeyBlock
              key={lead.id ?? "own"}
              title={lead.title?.[language]}
              id={lead.id}
              large={leadLarge}
            >
              {lead.rows.map((each) => row(each, leadLarge))}
            </KeyBlock>
          )}
        </div>
        {rest.length > 0 && (
          <div data-part="keys-groups">
            {rest.map((group) => (
              <KeyBlock
                key={group.id ?? "own"}
                title={group.title?.[language]}
                id={group.id}
              >
                {group.rows.map((each) => row(each, false))}
              </KeyBlock>
            ))}
          </div>
        )}
        {shown.length === 0 && (
          <p data-part="keys-empty" role="status">
            {words.none(query.trim())}
          </p>
        )}
      </div>
      {anyRare && !q && (
        <p data-part="keys-more">
          <button
            type="button"
            data-action="keys-all"
            data-look="plate"
            data-size="compact"
            aria-expanded={all}
            onClick={() => setAll((open) => !open)}
          >
            {all ? words.fewer : words.all}
          </button>
        </p>
      )}
    </>
  );
}

function KeyBlock({
  title,
  id,
  large,
  children,
}: {
  title: string | undefined;
  id: string | null;
  large?: boolean;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <section
      data-part="keys-group"
      data-group={id ?? undefined}
      data-size={large ? "large" : undefined}
      aria-labelledby={title ? heading : undefined}
    >
      {title && <h2 id={heading}>{title}</h2>}
      <ul data-look="group">{children}</ul>
    </section>
  );
}

/** A touch screen's list: each gesture's mark and what it does, under what it acts on. */
function GestureList({
  gestures,
  marks,
  groups,
}: {
  gestures: readonly (readonly [string, string])[];
  marks: readonly GestureMark[] | undefined;
  groups: Record<GestureMark["on"], string> | undefined;
}) {
  const lines = gestures.map(([how, does], i) => ({
    how,
    does,
    mark: marks?.[i],
  }));
  const order: GestureMark["on"][] = [];
  for (const line of lines) {
    const on = line.mark?.on ?? "screen";
    if (!order.includes(on)) order.push(on);
  }
  return (
    <div data-part="gestures">
      {order.map((on) => (
        <section key={on} data-part="keys-group" data-group={on}>
          {groups && marks && <h2>{groups[on]}</h2>}
          <ul data-look="group" data-list="gestures">
            {lines
              .filter((line) => (line.mark?.on ?? "screen") === on)
              .map((line) => (
                <li key={`${line.how}|${line.does}`}>
                  {line.mark && <GestureGlyph kind={line.mark.kind} />}
                  <span data-part="gesture-does">{line.does}</span>
                  <span data-part="gesture-how">{line.how}</span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * A gesture as a small drawing in the status line's family (24 grid, 1.5 stroke, round
 * caps): the finger's dot, a ring for a tap, two for a hold, a trail and a head for a
 * swipe the way it goes, a dashed trail for a slide along the moves.
 */
function GestureGlyph({ kind }: { kind: GestureMark["kind"] }) {
  const arrow = {
    left: { dot: [17, 12], path: "M15 12H5M8 9l-3 3 3 3" },
    right: { dot: [7, 12], path: "M9 12h10M16 9l3 3-3 3" },
    up: { dot: [12, 17], path: "M12 15V5M9 8l3-3 3 3" },
    down: { dot: [12, 7], path: "M12 9v10M9 16l3 3 3-3" },
    sideways: {
      dot: [12, 12],
      path: "M9 12H3.5M6 9.5L3.5 12 6 14.5M15 12h5.5M18 9.5l2.5 2.5-2.5 2.5",
    },
  } as const;
  return (
    <svg
      data-part="gesture-mark"
      width="24"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      {kind === "tap" || kind === "hold" ? (
        <>
          <circle data-part="finger" cx="12" cy="12" r="3.25" />
          <circle cx="12" cy="12" r="6.5" />
          {kind === "hold" && <circle cx="12" cy="12" r="9.75" />}
        </>
      ) : kind === "slide" ? (
        <>
          <circle data-part="finger" cx="5.5" cy="12" r="3.25" />
          <path d="M10 12h10" strokeDasharray="1.5 2.5" />
          <path d="M17.5 9.5L20 12l-2.5 2.5" />
        </>
      ) : (
        <>
          <circle
            data-part="finger"
            cx={arrow[kind].dot[0]}
            cy={arrow[kind].dot[1]}
            r="3.25"
          />
          <path d={arrow[kind].path} />
        </>
      )}
    </svg>
  );
}
