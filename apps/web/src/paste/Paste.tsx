import type { TrainerCaseData } from "@cubehaus/algs/trainer";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppView, createAppState } from "../app-state";
import { readAlgChoices, writeAlgChoice } from "../db/alg-choices";
import { ownEntries, savePersonalBatch } from "../db/personal-algs";
import { ROUTE_SETS } from "../learn/sets";
import { Chevron } from "../screens/Chevron";
import { CaseThumb, Held } from "../screens/case-picture";
import { isGrouped, loadWholeSet } from "../screens/grouped-sets";
import { useEscapeBack, WayBack } from "../screens/WayBack";
import type { Text } from "../text";
import { caseLabels, FAMILIES, setWord, type TrainSet } from "../train-state";
import { readPasted } from "./paste-client";
import type { ReadMatch, ReadRow } from "./paste-work";
import {
  alsoOf,
  chooseMain,
  firstPicks,
  type Group,
  groupRows,
  isPlace,
  keepable,
  keepPlan,
  moveRow,
  OTHER,
  type Place,
  rowKey,
  type Shown,
  togglePick,
} from "./rows";
import "../design/safe-area.css";
import "../design/train.css";
import "./paste.css";
import { holdingFaces } from "@cubehaus/cube/holding";

type App = ReturnType<typeof createAppState>;

/** The sets a line is shown under first: the trainer's own (the long ones last), then the rest. */
const ORDER: readonly string[] = [
  ...ROUTE_SETS.filter((s) => !isGrouped(s) && s !== "sb"),
  "ollcp",
  "zbll",
  "zbls",
  "vhls",
  "vls",
  "wv",
];
/**
 * The second block's lines are not read here: its last pair is no F2L pair to the reader.
 * Anti-CLL has no algorithms of its own: a line is read as CLL's or EG-2's.
 */
const choosable = (set: string): set is TrainSet =>
  set !== "sb" &&
  set !== "two-anti" &&
  (ROUTE_SETS as readonly string[]).includes(set);

/** `#/train/paste/<set>/<case>`: the case the screen was opened for, from its algorithm list. */
export function pasteTarget(route: string) {
  const [, , , set, caseId] = route.split("/");
  return set && caseId && choosable(set) ? { set, caseId } : null;
}

/** A set's name as a group's heading: its letters, with the slot, hand or puzzle that tells it apart. */
function setTitle(set: string, words: Text) {
  const t = words.train;
  const slot = (FAMILIES.f2l.members as readonly string[]).indexOf(set);
  if (slot >= 0)
    return `F2L ${t.slots[FAMILIES.f2l.choices[slot] as keyof typeof t.slots]}`;
  if (set.startsWith("oh-"))
    return `OH ${setWord(set.replace(/-right$/, ""))} · ${
      t.memberWords["oh-pll"][set.endsWith("-right") ? "right" : "left"]
    }`;
  if (set.startsWith("ls-"))
    return set === "ls-front" ? `WV · ${t.memberWords.ls.front}` : "WV";
  if (set.startsWith("two-")) return `2×2 ${setWord(set)}`;
  if (set.startsWith("four-"))
    return `4×4 ${(t.setWords as Partial<Record<string, string>>)[set] ?? setWord(set)}`;
  if (set.startsWith("five-")) return `5×5 ${setWord(set)}`;
  return setWord(set);
}

type Cases = ReadonlyMap<
  string,
  {
    byId: ReadonlyMap<string, TrainerCaseData>;
    labels: ReadonlyMap<string, string>;
  }
>;

export function Paste({
  app,
  view,
  words,
  route,
}: {
  app: App;
  view: AppView;
  words: Text;
  route: string;
}) {
  const t = words.paste;
  const stored = app.storedSettings();
  const holding = view.settings.holding;
  const faces = useMemo(() => holdingFaces(holding), [holding]);
  const target = useMemo(() => pasteTarget(route), [route]);
  const fieldId = useId();
  const [text, setText] = useState("");
  const [rows, setRows] = useState<ReadRow[]>([]);
  const [progress, setProgress] = useState<{
    read: number;
    total: number;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [picks, setPicks] = useState<Set<string>>(new Set());
  const [mains, setMains] = useState<Map<string, string>>(new Map());
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [kept, setKept] = useState<{ kept: number; mains: number } | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [cases, setCases] = useState<Cases>(new Map());
  const stop = useRef<(() => void) | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // The page is for one thing: with a keyboard what is typed or pasted goes in at once.
    if (matchMedia("(pointer: fine)").matches)
      field.current?.focus({ preventScroll: true });
  }, []);
  const seen = useRef(new Set<string>());
  useEffect(() => () => stop.current?.(), []);

  // Rows the person moved to a set inside the shown one (`also OLLCP 27-3`), or back.
  const [moved, setMoved] = useState<Map<number, Place>>(new Map());
  const groups = useMemo(
    () => groupRows(rows, ORDER, target, moved),
    [rows, target, moved],
  );
  // A row ticked from the start where it adds something; once shown, the person's ticks rule.
  useEffect(() => {
    const fresh = firstPicks(groups, target);
    const added = [...fresh].filter((key) => !seen.current.has(key));
    for (const g of groups)
      for (const s of g.shown) seen.current.add(rowKey(s));
    if (added.length) setPicks((was) => new Set([...was, ...added]));
  }, [groups, target]);

  // Each set's cases, for the thumbnails and names: the target's at once, others as they come.
  const sets = useMemo(
    () =>
      [
        ...new Set([
          ...(target ? [target.set] : []),
          ...groups.map((g) => g.set),
          ...groups.flatMap((g) =>
            g.shown.flatMap((s) => alsoOf(s.row, s.match).map((m) => m.set)),
          ),
        ]),
      ].filter(choosable),
    [groups, target],
  );
  const skip = words.train.skip;
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const set of sets) {
      if (asked.current.has(set)) continue;
      asked.current.add(set);
      void loadWholeSet(set)
        .then((list) =>
          setCases((was) =>
            new Map(was).set(set, {
              byId: new Map(list.map((c) => [c.id, c])),
              labels: caseLabels(set, list, skip, words.train.noEdges),
            }),
          ),
        )
        .catch(() => asked.current.delete(set));
    }
  }, [sets, skip, words.train.noEdges]);
  const caseOf = (set: string, id: string) => cases.get(set)?.byId.get(id);
  const caseName = (set: string, id: string) => {
    const c = caseOf(set, id);
    return c ? (cases.get(set)?.labels.get(id) ?? c.label) : "";
  };

  const number = (value: number, digits: number) =>
    // A point in both languages, as every time in the app has (DESIGN.md, section 17).
    value.toFixed(digits);
  const seconds = (value: number) => t.seconds(number(value, 2));
  const rankWords = (m: ReadMatch) => {
    // Opened from a case, that case's page shows no place and no time to compare with.
    if (target) return m.rank === 1 ? t.best : null;
    const parts = [m.rank === 1 ? t.best : t.place(m.rank, m.of)];
    if (m.current !== null && !m.mine && !m.main) {
      const gap = m.seconds - m.current;
      const shown = number(Math.abs(gap), Math.abs(gap) < 0.1 ? 2 : 1);
      parts.push(
        Math.abs(gap) < 0.005
          ? t.same
          : gap > 0
            ? t.slower(shown)
            : t.faster(shown),
      );
    }
    return parts.join(" · ");
  };
  const unknownWords = (row: Extract<ReadRow, { status: "unknown" }>) => {
    if (row.crossSolved === false) return `${t.unknown}: ${t.breaksCross}`;
    if (row.crossSolved === null) return t.unknown;
    return `${t.unknown}: ${
      row.affectedSlots.length
        ? t.moves(row.affectedSlots.join(", "))
        : t.keepsAll
    }`;
  };

  /** The reading under way: a text changed meanwhile ends it. */
  const reading = useRef(0);
  const forget = () => {
    reading.current += 1;
    stop.current?.();
    setRows([]);
    setPicks(new Set());
    setMains(new Map());
    setMoved(new Map());
    setKept(null);
    setFailed(false);
    setProgress(null);
    seen.current = new Set();
  };
  const read = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim()) return;
    forget();
    const mine = reading.current;
    setProgress({ read: 0, total: text.split(/\r\n?|\n/).length });
    const [choices, own] = stored
      ? await Promise.all([
          readAlgChoices(stored).catch(() => ({})),
          ownEntries(stored).catch(() => []),
        ])
      : [{}, []];
    if (mine !== reading.current) return;
    stop.current = readPasted(
      { block: text, choices, own },
      {
        rows: (found, done, total) => {
          setRows((was) => [...was, ...found]);
          setProgress({ read: done, total });
        },
        done: () => setProgress(null),
        failed: () => {
          setProgress(null);
          setFailed(true);
        },
      },
    );
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void read();
    }
  };

  const plan = keepPlan(groups, picks, mains);
  const keep = async () => {
    if (!stored || saving) return;
    setSaving(true);
    try {
      const saved = await savePersonalBatch(stored, plan.keep, Date.now());
      for (const m of plan.main) {
        const shipped = caseOf(m.set, m.caseId)?.algs[0]?.moves;
        writeAlgChoice(
          stored,
          `${m.set}/${m.caseId}`,
          m.moves === shipped ? null : m.moves,
        );
      }
      const now = new Set(saved.map((r) => `${r.set}/${r.caseId}/${r.moves}`));
      setRows((was) =>
        was.map((row) =>
          row.status === "recognised"
            ? {
                ...row,
                // Kept lines are the person's now; a case's new main is its main now.
                matches: row.matches.map((m) => {
                  const made = plan.main.find(
                    (x) => x.set === m.set && x.caseId === m.caseId,
                  );
                  return {
                    ...m,
                    mine: m.mine || now.has(`${m.set}/${m.caseId}/${m.moves}`),
                    main: made ? made.moves === m.moves : m.main,
                  };
                }),
              }
            : row,
        ),
      );
      setPicks(new Set());
      setMains(new Map());
      setKept({ kept: saved.length, mains: plan.main.length });
      if (saved.length) app.activity.note("algorithmsMarked");
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  useEscapeBack();
  /** A case as its own page names it, with its slot: `F2L 37 · FR`, `PLL T`. */
  const targetName = (at: { set: string; caseId: string }) => {
    const title = setTitle(at.set, words);
    const name = caseName(at.set, at.caseId);
    if (!name) return title;
    if (at.set.startsWith("f2l")) return `${name} · ${title.slice(4)}`;
    const last = title.split(" ").at(-1) ?? "";
    return name.startsWith(`${last} `)
      ? title.slice(0, -last.length) + name
      : `${title} ${name}`;
  };
  const targetCase = target ? caseOf(target.set, target.caseId) : undefined;
  const anyKeepable = groups.some((g) => g.shown.some(keepable));
  const anyMain = groups.some((g) =>
    g.shown.some(
      (s) => s.match && s.repeatOf === null && choosable(s.match.set),
    ),
  );

  const row = (s: Shown) => {
    const key = rowKey(s);
    const line = (
      <span data-part="paste-line" aria-hidden="true">
        {s.row.line}
      </span>
    );
    if (!s.match || s.repeatOf !== null)
      return (
        <li
          key={key}
          data-part="paste-row"
          data-quiet=""
          data-line={s.row.line}
        >
          {line}
          <span data-part="paste-body">
            <code data-part="paste-text">
              {s.row.status === "unknown" ? s.row.moves : s.row.text.trim()}
            </code>
            <span data-part="paste-facts">
              {s.repeatOf !== null
                ? t.repeat(s.repeatOf)
                : s.row.status === "unknown"
                  ? unknownWords(s.row)
                  : t.unreadable}
            </span>
          </span>
        </li>
      );
    const m = s.match;
    const c = caseOf(m.set, m.caseId);
    const name = caseName(m.set, m.caseId);
    const named = name || setTitle(m.set, words);
    const can = keepable(s);
    const on = picks.has(key);
    const main = mains.get(`${m.set}/${m.caseId}`) === key;
    const note = m.main
      ? t.yourMain
      : m.mine
        ? t.mine
        : m.known
          ? t.known
          : m.fresh
            ? t.fresh
            : null;
    return (
      <li
        key={key}
        data-part="paste-row"
        data-line={s.row.line}
        data-set={m.set}
        data-case-id={m.caseId}
        data-on={on || undefined}
      >
        {line}
        {can ? (
          <label data-part="paste-check">
            <input
              type="checkbox"
              checked={on}
              data-action="paste-pick"
              aria-label={`${t.keep}: ${named}, ${m.moves}`}
              onChange={() => {
                const next = togglePick(mains, picks, s);
                setPicks(next.picks);
                setMains(next.mains);
              }}
            />
            <svg
              aria-hidden="true"
              width="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3.75" y="3.75" width="16.5" height="16.5" rx="4" />
              <path pathLength="1" d="m7.75 12.25 2.75 2.75 5.75-6" />
            </svg>
          </label>
        ) : (
          <span data-part="paste-check" />
        )}
        <span data-part="paste-thumb" aria-hidden="true">
          {c && choosable(m.set) && <CaseThumb set={m.set} c={c} />}
        </span>
        <span data-part="paste-body">
          <span data-part="paste-name">
            {named}
            {m.slot && !named.includes(m.slot) ? ` · ${m.slot}` : ""}
          </span>
          <code data-part="paste-moves">{m.moves}</code>
          <span data-part="paste-facts">
            {target && !isPlace(m, target) && (
              <>
                <b>{t.notFor(caseName(target.set, target.caseId))}</b>
                {" · "}
              </>
            )}
            {[
              words.train.moves(m.moveCount),
              seconds(m.seconds),
              rankWords(m),
              note,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {s.repeatOf === null &&
            alsoOf(s.row, m).map((other) => (
              <button
                key={other.set}
                type="button"
                data-look="word"
                data-action="paste-also"
                data-set={other.set}
                onClick={() => {
                  const next = moveRow(moved, mains, picks, s, other);
                  setMoved(next.moved);
                  setMains(next.mains);
                  setPicks(next.picks);
                }}
              >
                {t.also(
                  `${setTitle(other.set, words)} ${caseName(other.set, other.caseId).replace(/^OLL (?=\d)/, "")}`.trim(),
                )}
              </button>
            ))}
        </span>
        {choosable(m.set) && c && !m.main && (
          <button
            type="button"
            data-look="toggle"
            data-size="compact"
            data-action="paste-main"
            data-label={t.main}
            aria-pressed={main}
            aria-label={`${t.main}: ${name}, ${m.moves}`}
            onClick={() => {
              const next = chooseMain(mains, picks, s);
              setPicks(next.picks);
              setMains(next.mains);
            }}
          >
            {t.main}
          </button>
        )}
      </li>
    );
  };

  const group = (g: Group) => {
    const open = !folded.has(g.set);
    const listId = `${fieldId}-${g.set}`;
    const ticked = g.shown.filter((s) => picks.has(rowKey(s))).length;
    return (
      <section key={g.set} data-part="paste-group" data-set={g.set}>
        <h2>
          <button
            type="button"
            data-action="paste-fold"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() =>
              setFolded((was) => {
                const next = new Set(was);
                if (!next.delete(g.set)) next.add(g.set);
                return next;
              })
            }
          >
            <span data-part="paste-group-name">
              {g.set === OTHER ? t.other : setTitle(g.set, words)}
            </span>
            <span data-part="paste-group-count">
              {[t.lines(g.shown.length), ticked ? t.picked(ticked) : ""]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span data-part="paste-fold">
              <Chevron down />
            </span>
          </button>
        </h2>
        {open && (
          <ul id={listId} data-part="paste-rows">
            {g.shown.map(row)}
          </ul>
        )}
      </section>
    );
  };

  return (
    // The pictures as the person holds the cube, as Algorithms draws them.
    <Held.Provider value={faces}>
      <main data-no-timer data-look="page" data-part="paste">
        <nav>
          <WayBack data-action="paste-close" />
        </nav>
        <h1>{target ? t.ownTitle : t.title}</h1>
        {target && (
          <p data-part="paste-for">
            <span data-part="paste-thumb" aria-hidden="true">
              {targetCase && (
                <CaseThumb set={target.set as TrainSet} c={targetCase} />
              )}
            </span>
            <span>{targetName(target)}</span>
          </p>
        )}
        <form data-part="paste-form" onSubmit={(event) => void read(event)}>
          {/* No words round the field (owner, 2026-12-16): its name is said to a screen
              reader, what goes in it stands in it while it is empty. */}
          <textarea
            ref={field}
            id={fieldId}
            aria-label={t.field}
            placeholder={t.placeholder}
            data-part="paste-field"
            rows={8}
            value={text}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            onChange={(event) => {
              setText(event.target.value);
              // What was read is not what the field says now: nothing of it can be kept.
              forget();
            }}
            onKeyDown={keys}
          />
          <button
            type="submit"
            data-look="plate"
            // One bright plate: once there is something to keep, keeping it is the next step.
            data-weight={anyKeepable || anyMain ? undefined : "primary"}
            data-action="paste-read"
            disabled={!text.trim()}
          >
            {t.read}
          </button>
        </form>
        <div data-part="paste-status" role="status">
          {progress ? (
            <>
              <span>{t.reading(progress.read, progress.total)}</span>
              <span
                data-part="paste-progress"
                style={{
                  ["--done" as string]: String(
                    progress.total ? progress.read / progress.total : 0,
                  ),
                }}
              />
            </>
          ) : failed ? (
            t.failed
          ) : kept ? (
            [
              kept.kept ? t.kept(kept.kept) : "",
              kept.mains ? t.mainSet(kept.mains) : "",
            ]
              .filter(Boolean)
              .join(" ") || t.nothing
          ) : null}
        </div>
        {groups.length > 0 && (
          <div
            data-part="paste-results"
            data-reading={progress ? "" : undefined}
          >
            {groups.map(group)}
          </div>
        )}
        {(anyKeepable || anyMain) && !progress && (
          <div data-part="paste-keep">
            <button
              type="button"
              data-look="plate"
              data-weight="primary"
              data-action="paste-keep"
              disabled={
                !stored || saving || (!plan.keep.length && !plan.main.length)
              }
              onClick={() => void keep()}
            >
              {t.keepPicked}
            </button>
            <span data-part="paste-keep-count">
              {plan.keep.length ? t.picked(plan.keep.length) : ""}
            </span>
          </div>
        )}
      </main>
    </Held.Provider>
  );
}
