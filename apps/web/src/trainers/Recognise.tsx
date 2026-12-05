import {
  type Answer,
  drawCase,
  identifyingFacts,
  sightings,
  twoSideTable,
  viewOf,
  weakest,
} from "@cubehaus/algs/recognition";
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CaseDiagram } from "../scramble/TrainingDiagrams";
import { LOG, lookAttempt } from "./log";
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
/** A right answer stays on show this long before the next case. */
const RIGHT_MS = 500;

type Shown = { c: TrainerCaseData; auf: number; colour: number; view: string };
type Result = { right: boolean; ms: number; chosen: TrainerCaseData };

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
 * rows from one fixed angle, a U turn and the colours drawn at random, and the set's own
 * pictures to answer with. Time runs from the picture to the answer.
 */
export function Recognise({
  app,
  view,
  t,
  set,
}: TrainerProps & { set: "pll" | "oll" }) {
  const { attempts, add } = useAttempts(app, view, LOG[set]);
  const [group, setGroup] = useStored(
    app,
    view,
    "trainers.oll.group",
    "all",
    isGroup,
  );
  const [cases, setCases] = useState<readonly TrainerCaseData[] | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const shownAt = useRef(0);
  const typed = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const answered = useRef<Shown | null>(null);
  const next = useRef<HTMLButtonElement>(null);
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

  // No pool until the group is read: the whole set is not shown in its place first.
  const pool = useMemo(
    () =>
      set === "oll" && group === null
        ? null
        : (cases?.filter(
            (c) => set === "pll" || group === "all" || c.group === group,
          ) ?? null),
    [cases, set, group],
  );
  const answers = useMemo<Answer[]>(
    () =>
      (attempts ?? []).map((attempt) => ({
        caseId: attempt.caseId,
        ms: attempt.recogMs ?? 0,
        wrong: attempt.missed,
      })),
    [attempts],
  );
  const latest = useRef({ answers, pool });
  latest.current = { answers, pool };

  const draw = useCallback(
    (last: string | null) => {
      const from = latest.current.pool;
      if (!from) return;
      const id = drawCase(
        from.map((c) => c.id),
        latest.current.answers,
        last,
        chance,
      );
      const c = from.find((each) => each.id === id);
      if (!c) return;
      const auf = Math.floor(chance() * 4);
      const colour = set === "pll" ? Math.floor(chance() * 4) : 0;
      typed.current = { text: "", at: 0 };
      setResult(null);
      setShown({ c, auf, colour, view: viewOf(c, auf, colour, set === "oll") });
    },
    [set],
  );
  const ready = pool !== null && attempts !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: replace the old case before the new group is painted.
  useLayoutEffect(() => {
    if (ready) draw(null);
  }, [ready, pool, draw]);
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
      add(
        lookAttempt(
          set,
          { caseId: shown.c.id, auf: shown.auf, ms, wrong: !right },
          Date.now(),
        ),
      );
      setResult({ right, ms, chosen });
    },
    [shown, add, set],
  );
  const onward = useCallback(() => draw(shown?.c.id ?? null), [draw, shown]);
  useEffect(() => {
    if (!result) return;
    if (!result.right) {
      next.current?.focus({ preventScroll: true });
      return;
    }
    const timer = window.setTimeout(onward, RIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [result, onward]);

  // Typed answers: a PLL by its name (T, Ja), an OLL by its number and Enter.
  useEffect(() => {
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
  }, [pool, shown, result, set, answer, onward]);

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
  const weak = useMemo(
    () =>
      pool
        ? weakest(
            pool.map((c) => c.id),
            answers,
          )
        : [],
    [pool, answers],
  );

  if (!pool || !shown || !cases)
    return (
      <section data-part="tr-task" data-trainer={set} data-phase="loading" />
    );

  const whole = recolour(pictureOf(shown.c, shown.auf), shown.colour);
  return (
    <section
      data-part="tr-task"
      data-trainer={set}
      data-phase={result ? (result.right ? "right" : "wrong") : "ask"}
      data-test-answer={TEST ? shown.c.label : undefined}
    >
      <div data-part="tr-look">
        <SideView view={shown.view} faces={faces} label={t.look.view} />
        <p data-part="tr-time" role="status">
          {result?.right && `${shown.c.label} · ${t.look.time(result.ms)}`}
        </p>
      </div>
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
              <p data-part="tr-verdict">
                {t.look.was(shown.c.label)} {t.look.chose(result.chosen.label)}
              </p>
              {table && (
                <ul data-part="tr-facts">
                  {identifyingFacts(shown.view, table).map((fact) => (
                    <li key={JSON.stringify(fact)}>{t.fact(fact)}</li>
                  ))}
                </ul>
              )}
            </div>
            <p data-part="tr-actions">
              <button
                ref={next}
                type="button"
                data-action="tr-next"
                onClick={onward}
              >
                {t.next}
              </button>
              <a
                href={`#/train/${set}/learn`}
                data-action="tr-open-case"
                onClick={() => {
                  try {
                    sessionStorage.setItem("cubehaus.train.open", shown.c.id);
                  } catch {}
                }}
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
                    data-right={result && c.id === shown.c.id ? "" : undefined}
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
      <p data-part="tr-keys">
        {set === "pll" ? t.look.keysPll : t.look.keysOll}
      </p>
      {set === "oll" && (
        <div data-part="tr-options">
          <fieldset data-part="train-show" aria-label={t.look.groups}>
            {GROUPS.map((id) => (
              <button
                key={id}
                type="button"
                data-action="tr-group"
                data-group={id}
                aria-pressed={id === group}
                onClick={() => setGroup(id)}
              >
                {t.look.group[id]}
              </button>
            ))}
          </fieldset>
        </div>
      )}
      <ProgressLine
        attempts={attempts}
        t={t}
        say={(figures) => [
          t.rightRate(figures.rate),
          ...(figures.ms === null ? [] : [t.median(figures.ms)]),
        ]}
      />
      {weak.length > 0 && (
        <section data-part="tr-weak">
          <h2>{t.look.weak}</h2>
          <ul>
            {weak.map((figure) => {
              const c = cases.find((each) => each.id === figure.caseId);
              if (!c) return null;
              const seen = sightings([c], set === "oll");
              const views = [
                ...new Map(seen.map((s) => [s.canon, s.view])).values(),
              ];
              return (
                <li key={c.id}>
                  <span data-part="tr-weak-name">{c.label}</span>
                  <span data-part="tr-weak-figures">
                    {[
                      ...(figure.missed > 0
                        ? [t.look.missedOf(figure.missed, figure.seen)]
                        : []),
                      ...(figure.ms === null ? [] : [t.median(figure.ms)]),
                    ].join(" · ")}
                  </span>
                  <span data-part="tr-weak-views">
                    {views.map((each) => (
                      <SideView key={each} view={each} faces={faces} />
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </section>
  );
}
