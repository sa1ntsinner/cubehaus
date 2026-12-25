import { PLL_GROUP_IDS, pathOf } from "@cubehaus/algs/pll-tree";
import {
  identifyingFacts,
  twoSideTable,
  viewOf,
} from "@cubehaus/algs/recognition";
import {
  confusions,
  difference,
  optionsFor,
  rivalTiers,
} from "@cubehaus/algs/rivals";
import {
  loadTrainerSet,
  pictureOf,
  pllArrows,
  recolour,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { holdingFaces } from "@cubehaus/cube/holding";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { groupName } from "../catalogue";
import { strayControl } from "../input/focus-intent";
import { ScreenKeys } from "../keys/KeyLines";
import { openRoute } from "../navigation";
import { CaseDiagram } from "../scramble/TrainingDiagrams";
import { Choice } from "../screens/Choice";
import { Segmented } from "../screens/Segmented";
import { texts } from "../text";
import { exercisePair } from "./exercise";
import { ollGroupMarks } from "./group-pictures";
import { exerciseKeys } from "./keys";
import { LookBoard } from "./LookBoard";
import { groupFigures, LOG, lookAttempt, lookGroup, lookPick } from "./log";
import {
  type RecognitionResult as Result,
  type RecognitionQuestion as Shown,
  takeAnswer,
  visitAnswer,
} from "./trainers-return";
import "./look-alikes.css";
import { caseBoard, drawView, groupViews, lookTable } from "./look-memory";
import { PllGroupMenu, usePllGroup } from "./pll-groups";
import { Foot, giveKeysBack, usePhone } from "./Round";
import { SideView } from "./SideView";
import {
  chance,
  ProgressLine,
  TEST,
  type TrainerProps,
  useAttempts,
  useStored,
} from "./shared";

const GROUPS = ["all", "cross", "dot", "line", "L", "corners"] as const;
type Group = (typeof GROUPS)[number];
const isGroup = (value: string): value is Group =>
  (GROUPS as readonly string[]).includes(value);
/** How the answer is given: among the case's look-alikes, or from the whole set. */
const MODES = ["near", "all"] as const;
type Mode = (typeof MODES)[number];
const isMode = (value: string): value is Mode =>
  (MODES as readonly string[]).includes(value);
/** A right answer stays on show this long before the next case. */
const RIGHT_MS = 500;
/** Keys this soon after a wrong answer are the same press, not a wish to go on. */
const WRONG_HOLD_MS = 300;

function rememberAnswer(
  event: React.MouseEvent,
  set: "pll" | "oll",
  shown: Shown,
  result: Result,
) {
  if (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  )
    return;
  visitAnswer(location.hash, set, { shown, result });
}

/** The picture of a case in the list of answers and beside a wrong one. */
function Tile({
  set,
  stickers,
  faces,
  arrows = false,
}: {
  set: "pll" | "oll";
  stickers: string;
  faces: Record<string, string>;
  arrows?: boolean;
}) {
  return (
    <CaseDiagram
      stickers={stickers}
      faces={faces}
      orientationOnly={set === "oll"}
      arrows={arrows && set === "pll" ? pllArrows(stickers) : undefined}
    />
  );
}

/**
 * Naming a last-layer case at one look (DESIGN.md section 14c): the top and two side
 * rows from one fixed angle, the case and its angle chosen by the memory model (every case
 * at every angle is its own item), the colours at random, and the set's own pictures to
 * answer with. Time runs from the picture to the answer.
 */
export function Recognise({
  app,
  view,
  t,
  set,
  group: named = null,
}: TrainerProps & {
  set: "pll" | "oll";
  /** PLL: the group of views the address names, as written; null where it names none. */
  group?: string | null;
}) {
  const { attempts, add } = useAttempts(app, view, LOG[set]);
  const [group, setGroup] = useStored(
    app,
    view,
    "trainers.oll.group",
    "all",
    isGroup,
  );
  const [mode, setMode] = useStored(
    app,
    view,
    "trainers.look.answer",
    "near",
    isMode,
  );
  // The group, shared with On the cube; the address names it (pll-groups.tsx).
  const [pllChoice, choosePll] = usePllGroup(
    app,
    view,
    "recognise",
    named,
    set === "pll",
  );
  /** The PLL group trained, or null for All (and for OLL). */
  const grouped =
    set === "pll" && pllChoice !== null && pllChoice !== "all"
      ? pllChoice
      : null;
  const [cases, setCases] = useState<readonly TrainerCaseData[] | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const shownAt = useRef(0);
  const typed = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const answered = useRef<Shown | null>(null);
  const wrongAt = useRef(0);
  const next = useRef<HTMLButtonElement>(null);
  // Next takes the focus after a wrong answer: it is read with what the case was.
  const toldId = useId();
  const faces = useMemo(
    () => holdingFaces(view.settings.holding) as Record<string, string>,
    [view.settings.holding],
  );
  useEffect(() => {
    let stale = false;
    setCases(null);
    void loadTrainerSet(set).then((found) => {
      if (!stale) setCases(found);
    });
    return () => {
      stale = true;
    };
  }, [set]);

  // A PLL group: its cases in the set's order (the answers) and its views (what is drawn).
  const inGroup = useMemo(
    () => (grouped && cases ? groupViews(cases, grouped) : null),
    [grouped, cases],
  );
  // No pool until the group is read: the whole set is not shown in its place first. OLL
  // never waits on PLL's group (a new pool would draw again).
  const pllRead = set !== "pll" || pllChoice !== null;
  const pair = useMemo(
    () => (cases ? exercisePair(inGroup?.cases ?? cases) : null),
    [cases, inGroup],
  );
  const [score, setScore] = useState({ total: 0, right: 0 });
  const backLabel =
    view.settings.language === "ru" ? "К слабым местам" : "Back to weak spots";
  const complete = !!pair && score.total >= 6;
  const pool = useMemo(
    () =>
      (set === "oll" && group === null) || !pllRead
        ? null
        : (pair ??
          (inGroup
            ? inGroup.cases
            : (cases?.filter(
                (c) => set === "pll" || group === "all" || c.group === group,
              ) ?? null))),
    [cases, set, group, pllRead, inGroup, pair],
  );
  /** How the answer is given: in a PLL group always the group's cases as plates. */
  const answerMode: Mode | null = pair || inGroup ? "near" : mode;
  // Each case's look at each of its angles: angles that look alike are one item.
  const looks = useMemo(
    () => (cases ? lookTable(cases, set) : null),
    [cases, set],
  );
  const tiers = useMemo(
    () => (cases ? rivalTiers(set, cases) : null),
    [set, cases],
  );
  const confused = useMemo(
    () => confusions((attempts ?? []).map(lookPick)),
    [attempts],
  );
  const latest = useRef({
    attempts,
    looks,
    pool,
    tiers,
    pair,
    confused,
    mode,
    cases,
    inGroup,
  });
  latest.current = {
    attempts,
    looks,
    pool,
    tiers,
    pair,
    confused,
    mode,
    cases,
    inGroup,
  };

  /** Look-alikes: the case and its rivals, shuffled; in a PLL group its cases, as they stand. */
  const optionsOf = useCallback((c: TrainerCaseData) => {
    const { tiers, confused, mode, pool, cases, inGroup } = latest.current;
    if (latest.current.pair) return latest.current.pair;
    if (inGroup) return inGroup.cases;
    if (mode !== "near" || !tiers || !cases || !pool) return [];
    const ids = optionsFor(
      c.id,
      tiers,
      confused,
      new Set(pool.map((each) => each.id)),
    );
    const found = ids
      .map((id) => cases.find((each) => each.id === id))
      .filter((each): each is TrainerCaseData => each !== undefined);
    for (let i = found.length - 1; i > 0; i--) {
      const j = Math.floor(chance() * (i + 1));
      [found[i], found[j]] = [
        found[j] as TrainerCaseData,
        found[i] as TrainerCaseData,
      ];
    }
    return found;
  }, []);
  // What comes next: the memory model's choice of case and look, at the look's angle
  // shown longest ago (look-memory.ts).
  const draw = useCallback(
    (last: Shown | null) => {
      const { pool: from, looks, attempts, inGroup } = latest.current;
      if (!from || !looks) return;
      const picked = drawView({
        ...(inGroup ? { only: inGroup.items } : {}),
        pool: from,
        looks,
        attempts: attempts ?? [],
        shown: last
          ? `${last.c.id}@${looks.get(last.c.id)?.[last.auf] ?? 0}`
          : null,
        now: Date.now(),
        rng: chance,
      });
      if (!picked) return;
      const { c, angle: auf } = picked;
      const colour = set === "pll" ? Math.floor(chance() * 4) : 0;
      typed.current = { text: "", at: 0 };
      setResult(null);
      setShown({
        c,
        auf,
        colour,
        view: viewOf(c, auf, colour, set === "oll"),
        options: optionsOf(c),
      });
    },
    [set, optionsOf],
  );
  const ready =
    pool !== null && attempts !== null && answerMode !== null && looks !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: replace the old case before the new group or answers are painted.
  useLayoutEffect(() => {
    if (!ready) return;
    const review = takeAnswer(set);
    if (review && pool?.some((c) => c.id === review.shown.c.id)) {
      answered.current = review.shown;
      setShown(review.shown);
      setResult(review.result);
      return;
    }
    draw(null);
  }, [ready, pool, answerMode, draw, set]);
  // The clock starts with the frame that shows the picture.
  useEffect(() => {
    if (!shown) return;
    const frame = requestAnimationFrame((at) => {
      shownAt.current = at;
    });
    shownAt.current = performance.now();
    return () => cancelAnimationFrame(frame);
  }, [shown]);

  const answer = useCallback(
    (chosen: TrainerCaseData, at: number) => {
      if (!shown || answered.current === shown) return;
      answered.current = shown;
      const ms = Math.max(0, at - shownAt.current);
      const right = chosen.id === shown.c.id;
      if (latest.current.pair)
        setScore((old) => ({
          total: old.total + 1,
          right: old.right + Number(right),
        }));
      add(
        lookAttempt(
          set,
          {
            caseId: shown.c.id,
            auf: shown.auf,
            ms,
            wrong: !right,
            chose: chosen.id,
            group: grouped ?? undefined,
          },
          Date.now(),
        ),
      );
      wrongAt.current = performance.now();
      setResult({ right, ms, chosen });
    },
    [shown, add, set, grouped],
  );
  const onward = useCallback(() => {
    if (complete) openRoute("#/weak");
    else draw(shown);
  }, [draw, shown, complete]);
  useEffect(() => {
    if (!result || complete) return;
    if (!result.right) {
      // Look-alikes go on by any key; the focus stays where it was.
      if (latest.current.mode === "all" && !latest.current.inGroup)
        next.current?.focus({ preventScroll: true });
      return;
    }
    const timer = window.setTimeout(onward, RIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [result, onward, complete]);

  // Look-alikes: a digit picks an option; after an answer any key goes on. Space and
  // Enter belong to the round, whatever a pointer pressed last (as in Cross).
  useLayoutEffect(() => {
    if (answerMode !== "near") return;
    function key(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [data-part='choice']"))
        return;
      const go = event.code === "Space" || event.key === "Enter";
      if (go) {
        const stray = strayControl(event.target);
        if (stray) stray.blur();
        // A control the keyboard walked to keeps its own Space and Enter.
        else if (target?.closest("button, a, summary")) return;
      }
      if (!shown) return;
      if (result) {
        if (event.key.length !== 1 && !go) return;
        event.preventDefault();
        if (event.repeat) return;
        if (
          !result.right &&
          performance.now() - wrongAt.current < WRONG_HOLD_MS
        )
          return;
        onward();
        return;
      }
      if (go) {
        event.preventDefault();
        return;
      }
      if (event.repeat || !/^[1-9]$/.test(event.key)) return;
      const chosen = shown.options[Number(event.key) - 1];
      if (!chosen) return;
      event.preventDefault();
      answer(chosen, event.timeStamp);
    }
    // A button activates on the release of Space: kept from doing it twice.
    function up(event: KeyboardEvent) {
      if (event.code !== "Space") return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest("button, a, summary, input, textarea"))
        event.preventDefault();
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", up);
    };
  }, [answerMode, shown, result, answer, onward]);

  // Typed answers: a PLL by its name (T, Ja), an OLL by its number and Enter.
  useLayoutEffect(() => {
    if (answerMode !== "all") return;
    function key(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [data-part='choice']")) return;
      if (!pool || !shown) return;
      if (result) {
        if (result.right && event.key.length === 1) {
          event.preventDefault();
          onward();
        }
        return;
      }
      const now = event.timeStamp;
      const buffer = now - typed.current.at > 1500 ? "" : typed.current.text;
      if (set === "oll") {
        if (/^\d$/.test(event.key)) {
          const text = (buffer + event.key).slice(-2);
          typed.current = { text, at: now };
          event.preventDefault();
        } else if (event.key === "Enter" && buffer) {
          const found = pool.find((c) => c.label === `OLL ${Number(buffer)}`);
          typed.current = { text: "", at: 0 };
          event.preventDefault();
          if (found) answer(found, now);
        }
        return;
      }
      if (!/^[a-zA-Z]$/.test(event.key)) return;
      const text = (buffer + event.key).toLowerCase();
      const fits = pool.filter((c) => c.label.toLowerCase().startsWith(text));
      const exact = fits.find((c) => c.label.toLowerCase() === text);
      if (fits.length === 0) {
        // Not a name: the letter starts a new one.
        const again = pool.filter((c) =>
          c.label.toLowerCase().startsWith(event.key.toLowerCase()),
        );
        typed.current = again.length
          ? { text: event.key.toLowerCase(), at: now }
          : { text: "", at: 0 };
        const only = again.length === 1 ? again[0] : undefined;
        if (only && only.label.length === 1) {
          typed.current = { text: "", at: 0 };
          answer(only, now);
        }
        return;
      }
      event.preventDefault();
      if (exact && fits.length === 1) {
        typed.current = { text: "", at: 0 };
        answer(exact, now);
      } else typed.current = { text, at: now };
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [answerMode, pool, shown, result, set, answer, onward]);

  // The answers' columns as laid out, for the rows and the arrows.
  const [grid, setGrid] = useState<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState(1);
  useLayoutEffect(() => {
    if (!grid) return;
    const measure = () => {
      const count = getComputedStyle(grid)
        .gridTemplateColumns.split(" ")
        .filter(Boolean).length;
      if (count > 0) setColumns(count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [grid]);
  const [stopId, setStopId] = useState<string | null>(null);
  const stop = pool?.some((c) => c.id === stopId) ? stopId : pool?.[0]?.id;
  const rows = useMemo(() => {
    const all = pool ?? [];
    const out: TrainerCaseData[][] = [];
    for (let i = 0; i < all.length; i += columns)
      out.push(all.slice(i, i + columns));
    return out;
  }, [pool, columns]);
  const walk = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.metaKey || event.shiftKey) return;
    const tiles = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[data-action="tr-answer"]',
      ),
    ];
    const at = tiles.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    const start = at - (at % columns);
    const whole = event.ctrlKey;
    const to = {
      ArrowRight: whole ? undefined : at + 1,
      ArrowLeft: whole ? undefined : at - 1,
      ArrowDown: whole ? undefined : at + columns,
      ArrowUp: whole ? undefined : at - columns,
      Home: whole ? 0 : start,
      End: whole
        ? tiles.length - 1
        : Math.min(start + columns, tiles.length) - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    tiles[to]?.focus();
  };

  const table = useMemo(
    () => (set === "pll" && cases ? twoSideTable(cases) : null),
    [set, cases],
  );
  const board = useMemo(
    () =>
      pool && looks && attempts
        ? caseBoard({ pool, looks, attempts, kind: set, now: Date.now() })
        : null,
    [pool, looks, attempts, set],
  );

  // Figures apart for All and for each PLL group; a group is learned at 18 of its last 20.
  const learned = useMemo(
    () =>
      new Map(
        set === "pll" && attempts
          ? PLL_GROUP_IDS.map((id) => [id, groupFigures(attempts, id).learned])
          : [],
      ),
    [set, attempts],
  );
  const own = useMemo(
    () =>
      set === "pll" && attempts
        ? attempts.filter((attempt) => lookGroup(attempt) === grouped)
        : attempts,
    [set, attempts, grouped],
  );
  const nextUp = grouped
    ? PLL_GROUP_IDS.slice(PLL_GROUP_IDS.indexOf(grouped) + 1).find(
        (id) => !learned.get(id),
      )
    : undefined;

  const phone = usePhone();
  if (!pool || !shown || !cases)
    return (
      <section data-part="tr-task" data-trainer={set} data-phase="loading">
        <p data-part="tr-note" data-late="" role="status">
          {t.loading}
        </p>
      </section>
    );

  const whole = recolour(pictureOf(shown.c, shown.auf), shown.colour);
  const near = answerMode === "near";
  const lookBoard = board && (
    <LookBoard
      cases={board.cases}
      typical={board.typical}
      set={set}
      faces={faces}
      t={t}
    />
  );
  const path = inGroup && result && !result.right ? pathOf(shown.view) : null;
  const language = view.settings.language === "ru" ? "ru" : "en";
  return (
    <section
      data-part="tr-task"
      data-trainer={set}
      data-answer={answerMode ?? undefined}
      data-group={set === "pll" ? (grouped ?? "all") : undefined}
      data-phase={result ? (result.right ? "right" : "wrong") : "ask"}
      data-test-answer={TEST ? shown.c.label : undefined}
    >
      <ScreenKeys
        lines={exerciseKeys(
          near ? "near" : set === "pll" ? "pllAll" : "ollAll",
          language,
          shown.options.length,
        )}
        words={texts[language]}
        closeLabel={t.title}
      />
      <div data-part="tr-look" data-path={path ? "" : undefined}>
        <SideView view={shown.view} faces={faces} label={t.look.view} />
        {near && result && !result.right ? (
          <p data-part="tr-verdict" id={toldId} role="status">
            {t.look.was(shown.c.label)} {t.look.chose(result.chosen.label)}
          </p>
        ) : (
          <p data-part="tr-time" role="status">
            {result?.right && `${shown.c.label} · ${t.look.time(result.ms)}`}
          </p>
        )}
        {path && (
          <ol data-part="tr-path" aria-label={t.tree.pathLabel}>
            {path.steps.map((step) => (
              <li key={step.ask + step.answer} data-part="tr-path-step">
                <span data-part="tr-path-ask">{t.tree.question[step.ask]}</span>{" "}
                <span data-part="tr-path-answer">{t.tree.answer(step)}</span>
              </li>
            ))}
            <li data-part="tr-path-leaf">{shown.c.label}</li>
          </ol>
        )}
      </div>
      {near ? (
        <LookAlikes
          set={set}
          shown={shown}
          result={result}
          faces={faces}
          t={t}
          onPick={answer}
          toldId={toldId}
          nextLabel={complete ? backLabel : t.next}
          onNext={onward}
        />
      ) : (
        <div data-part="tr-board">
          {result && !result.right && (
            <div data-part="tr-answer" role="status">
              <span
                data-part="tr-whole"
                role="img"
                aria-label={t.look.whole(shown.c.label)}
              >
                <Tile set={set} stickers={whole} faces={faces} arrows />
              </span>
              <div data-part="tr-told">
                <p data-part="tr-verdict" id={toldId}>
                  {t.look.was(shown.c.label)}{" "}
                  {t.look.chose(result.chosen.label)}
                </p>
                {table && (
                  <ul data-part="tr-facts">
                    {identifyingFacts(shown.view, table).map((fact) => (
                      <li key={JSON.stringify(fact)}>{t.fact(fact)}</li>
                    ))}
                  </ul>
                )}
              </div>
              <p data-part="tr-actions" data-look="plates">
                <button
                  ref={next}
                  type="button"
                  data-action="tr-next"
                  data-look="plate"
                  data-weight="primary"
                  aria-describedby={toldId}
                  onClick={onward}
                >
                  {t.next}
                </button>
                <a
                  href={`#/train/${set}/learn`}
                  data-action="tr-open-case"
                  data-look="plate"
                  onClick={(event) => rememberAnswer(event, set, shown, result)}
                >
                  {t.look.open(shown.c.label)}
                </a>
              </p>
            </div>
          )}
          {/* One Tab stop, walked by the arrows like the file of solves. The rows a screen
            reader counts are the rows on the screen. */}
          {/* biome-ignore lint/a11y/useSemanticElements: a layout grid whose columns follow the width; a table cannot. */}
          <div
            ref={setGrid}
            role="grid"
            data-part="tr-tiles"
            data-set={set}
            aria-label={t.look.which}
            onKeyDown={walk}
          >
            {rows.map((row) => (
              // biome-ignore lint/a11y/useSemanticElements: rows of the layout grid above.
              // biome-ignore lint/a11y/useFocusableInteractive: its answer takes the focus.
              <div key={row[0]?.id} role="row" data-part="tr-tile-row">
                {row.map((c) => (
                  // biome-ignore lint/a11y/useSemanticElements: a cell of the layout grid above.
                  // biome-ignore lint/a11y/useFocusableInteractive: its answer takes the focus.
                  <div key={c.id} role="gridcell" data-part="tr-tile-cell">
                    <button
                      type="button"
                      data-action="tr-answer"
                      data-case={c.label}
                      data-right={
                        result && c.id === shown.c.id ? "" : undefined
                      }
                      data-wrong={
                        result && !result.right && c.id === result.chosen.id
                          ? ""
                          : undefined
                      }
                      aria-label={c.label}
                      tabIndex={c.id === stop ? 0 : -1}
                      disabled={result !== null && !result.right}
                      onFocus={() => setStopId(c.id)}
                      onClick={(event) => {
                        if (result?.right) onward();
                        else answer(c, event.timeStamp);
                      }}
                    >
                      <Tile
                        set={set}
                        stickers={pictureOf(c)}
                        faces={faces}
                        arrows
                      />
                      <span data-part="tr-tile-name">
                        {set === "oll" ? c.label.replace("OLL ", "") : c.label}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      {!near && (
        <p data-part="tr-keys">
          {set === "pll" ? t.look.keysPll : t.look.keysOll}
        </p>
      )}
      {pair ? (
        <div data-part="tr-options">
          {complete && result?.right ? (
            <a data-look="plate" href="#/weak">
              {backLabel}
            </a>
          ) : null}
          <p data-part="tr-progress" role="status">
            {complete
              ? view.settings.language === "ru"
                ? `Верно · ${score.right} из 6`
                : `${score.right} of 6 correct`
              : `${score.total + Number(!result)} / 6`}
          </p>
        </div>
      ) : (
        <>
          <Foot
            label={t.setUp}
            lead={[
              inGroup
                ? null
                : {
                    label: t.look.answers,
                    control: (
                      <Segmented
                        part="rec-mode"
                        options={MODES}
                        value={mode}
                        label={t.look.answers}
                        name={(id) => t.look.mode[id] ?? id}
                        onChange={setMode}
                        item={(id) => ({
                          "data-action": "rec-mode",
                          "data-mode": id,
                        })}
                      />
                    ),
                  },
              set === "pll"
                ? {
                    label: t.look.groups,
                    control: (
                      <PllGroupMenu
                        t={t}
                        value={pllChoice ?? "all"}
                        learned={learned}
                        faces={faces}
                        onChange={choosePll}
                      />
                    ),
                  }
                : null,
              set === "oll"
                ? {
                    label: t.look.groups,
                    control: (
                      <Choice
                        value={group ?? "all"}
                        data-look="menu"
                        data-action="tr-group"
                        data-group={group}
                        aria-label={t.look.groups}
                        marks={ollGroupMarks(faces)}
                        onChange={(next) => {
                          if (!isGroup(next)) return;
                          setGroup(next);
                          giveKeysBack();
                        }}
                      >
                        {GROUPS.map((id) => (
                          <option key={id} value={id}>
                            {id === "all"
                              ? t.look.groupAll
                              : groupName(
                                  "oll",
                                  id,
                                  view.settings.language === "ru",
                                )}
                          </option>
                        ))}
                      </Choice>
                    ),
                  }
                : null,
            ]}
            figures={
              <>
                <ProgressLine
                  attempts={own}
                  t={t}
                  say={(figures) =>
                    inGroup
                      ? [
                          t.rightRate(figures.rate),
                          ...(figures.mean === null
                            ? []
                            : [t.tree.mean(figures.mean)]),
                        ]
                      : [
                          t.rightRate(figures.rate),
                          ...(figures.ms === null
                            ? []
                            : [t.median(figures.ms)]),
                        ]
                  }
                />
                {grouped && learned.get(grouped) && (
                  <p data-part="tr-group-state">
                    <span data-part="tr-group-learned">{t.tree.learned}</span>
                    {nextUp && (
                      <button
                        type="button"
                        data-look="plate"
                        data-size="compact"
                        data-action="tr-next-group"
                        data-group={nextUp}
                        onClick={(event) => {
                          choosePll(nextUp);
                          event.currentTarget.blur();
                        }}
                      >
                        {t.tree.nextGroup(t.tree.groupName[nextUp])}
                      </button>
                    )}
                  </p>
                )}
                {phone && lookBoard}
              </>
            }
          />
          {!phone && lookBoard}
        </>
      )}
    </section>
  );
}

/**
 * Look-alikes (DESIGN.md section 14c): the case's rivals as plates under the picture, each
 * the app's own case picture in its usual orientation with its name and, with keys, its
 * digit. A wrong answer leaves the right plate and the chosen one standing, the chosen
 * one turned to the right one's angle and both with every sticker but those that differ
 * quieted: that is the lesson. Any key, or a press on a plate or `Next`, goes on.
 */
function LookAlikes({
  set,
  shown,
  result,
  faces,
  t,
  onPick,
  onNext,
  nextLabel,
  toldId,
}: {
  set: "pll" | "oll";
  shown: Shown;
  result: Result | null;
  faces: Record<string, string>;
  t: TrainerProps["t"];
  onPick: (chosen: TrainerCaseData, at: number) => void;
  onNext: () => void;
  nextLabel: string;
  /** The line under the picture that says what it was. */
  toldId: string;
}) {
  const wrong = result && !result.right ? result : null;
  const told = useMemo(
    () => (wrong ? difference(set, shown.c, wrong.chosen) : null),
    [wrong, set, shown.c],
  );
  const marks = useMemo(
    () => (told ? new Set(told.differ) : undefined),
    [told],
  );
  const name = (c: TrainerCaseData) =>
    set === "oll" ? c.label.replace("OLL ", "") : c.label;
  return (
    <div data-part="rec-board">
      <fieldset
        data-part="rec-options"
        data-count={shown.options.length}
        aria-label={t.look.which}
      >
        {shown.options.map((c, index) => {
          const isRight = result !== null && c.id === shown.c.id;
          const isChosen = wrong !== null && c.id === wrong.chosen.id;
          const stickers = isChosen && told ? told.chosen : pictureOf(c);
          return (
            <button
              key={c.id}
              type="button"
              data-part="rec-option"
              data-action="rec-pick"
              data-case={c.label}
              data-key={index + 1}
              data-right={isRight || undefined}
              data-wrong={isChosen || undefined}
              data-aside={(wrong && !isRight && !isChosen) || undefined}
              aria-keyshortcuts={String(index + 1)}
              onClick={(event) => {
                if (result) onNext();
                else onPick(c, event.timeStamp);
              }}
            >
              <span data-part="rec-option-key" aria-hidden="true">
                {index + 1}
              </span>
              <CaseDiagram
                stickers={stickers}
                faces={faces}
                orientationOnly={set === "oll"}
                arrows={
                  set === "pll" && !wrong ? pllArrows(stickers) : undefined
                }
                marks={wrong && (isRight || isChosen) ? marks : undefined}
              />
              <span data-part="rec-option-name">{name(c)}</span>
            </button>
          );
        })}
      </fieldset>
      <div data-part="rec-result">
        {wrong && (
          <p data-part="rec-actions" data-look="plates">
            <button
              type="button"
              data-action="tr-next"
              data-look="plate"
              data-weight="primary"
              aria-describedby={toldId}
              onClick={onNext}
            >
              {nextLabel}
            </button>
            <a
              href={`#/train/${set}/learn`}
              data-action="tr-open-case"
              data-look="plate"
              onClick={(event) => rememberAnswer(event, set, shown, wrong)}
            >
              {t.look.open(shown.c.label)}
            </a>
          </p>
        )}
      </div>
    </div>
  );
}
