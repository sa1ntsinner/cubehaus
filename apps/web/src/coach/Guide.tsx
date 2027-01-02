import { type CrossFace, crossColourOfFace, type Solve } from "@cubehaus/core";
import { type Face, parseReconstruction } from "@cubehaus/cube";
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { CrossCount } from "../advice/Moveless";
import { Cells, type CoachContext, wordsOf } from "../advice/SolveAdvice";
import { useAlgCells } from "../alg-cells";
import type { AppState } from "../app-state";
import { latinLetter, typeLatin } from "../keys/latin";
import { notRead } from "../own-recon";
import { CellChevron } from "../screens/CellChevron";
import { coarse } from "../screens/window-shell";
import type { Text } from "../text";
import { ESTIMATE_DIGITS, secondsText } from "../trainers/f2l-base";
import { useCaseName } from "./case-name";
import {
  type Candidate,
  type CrossReport,
  callCoach,
  type Group,
  type GuidedState,
  groupsOf,
  likeliest,
  throughPair,
  weighedWays,
  withBestX,
} from "./engine";
import {
  backTo,
  fromHolding,
  type Progress,
  pairColours,
  progressOf,
  STEPS,
  withStep,
} from "./guide-text";
import "./guide.css";

/** What the coach is asked from, with the one-look sets the person learns. */
export type GuideContext = CoachContext & {
  oneLook: readonly ("coll" | "zbll")[];
};

/** A gap that shows as nothing on one decimal is none. */
const SAID = 0.05;
/** A move letter typed on the plate starts the person's own moves. */
const MOVE_KEY = /^[RLUDFBMESrludfbxyz]$/;

/**
 * What is typed so far, against a way: a way is remembered from its first turn, so the
 * turn of the top or of the whole cube before it need not be typed.
 */
function begins(way: Candidate, typed: readonly string[]) {
  const all = wordsOf(way.moves);
  const own = all.slice(all.findIndex((move) => !/^[Uxyz]/.test(move)));
  return [all, own].some((moves) =>
    typed.every((move, n) =>
      n === typed.length - 1 ? moves[n]?.startsWith(move) : moves[n] === move,
    ),
  );
}

const NONE: Group[] = [];

/** The counts a cross can have been, on one grid whatever the colour. */
const COUNTS = Array.from({ length: 12 }, (_, n) => n + 3);
const COUNT_COLUMNS = 4;

const capital = (text: string) => `${text[0]?.toUpperCase()}${text.slice(1)}`;

/** One or two colours of the cube on one sticker. */
function Sticker({ a, b = a }: { a: Face; b?: Face }) {
  return (
    <span
      data-part="guide-sticker"
      aria-hidden="true"
      style={
        { "--a": `var(--pz-${a})`, "--b": `var(--pz-${b})` } as CSSProperties
      }
    />
  );
}

/**
 * A solve entered by confirming (DESIGN.md section 8d). The coach says what it takes the
 * next step for; one press or Enter agrees, another cell or row corrects it, the field
 * takes any other moves. Every step has the same shape: which one, then how. The strip on
 * top is both where the solve stands and the way back to any step of it.
 */
export function Guide({
  solve,
  resume,
  progress,
  previous,
  context,
  words,
  count,
  onKeep,
  onCount,
  onBack,
  onWrite,
}: {
  solve: Solve;
  /** Returning from the analysis to enter moves or take a step back. */
  resume: boolean;
  progress: Progress;
  previous: string | undefined;
  context: GuideContext | null;
  words: Text;
  /** The cross as it was counted, where it was. */
  count: CrossCount | null;
  /** The solve's reconstruction from now on. */
  onKeep(text: string): void;
  /** The cross by its colour and its count, for want of its moves. */
  onCount(count: CrossCount): void;
  onBack(): void;
  /** The reconstruction editor, where a touch screen has keys for moves. */
  onWrite(): void;
}) {
  const w = words.guide;
  const text = solve.solution ?? "";
  const { scramble } = solve;
  const box = useRef<HTMLDivElement>(null);
  const [touch] = useState(coarse);
  const moves = progress.moves.join(" ");
  const key = JSON.stringify([solve.id, moves, context]);

  // ---- what may come next ----
  const [found, setFound] = useState<{
    key: string;
    state: GuidedState;
    groups: Group[];
  } | null>(null);
  useEffect(() => {
    if (!context) return;
    let live = true;
    void (async () => {
      const start = await callCoach("beginGuided", scramble);
      const state = moves ? await callCoach("applyTyped", start, moves) : start;
      const options = await callCoach("proposeNext", state, context);
      if (live) setFound({ key, state, groups: groupsOf(options) });
    })().catch(() => {
      if (live) setFound((was) => (was ? { ...was, key, groups: [] } : was));
    });
    return () => {
      live = false;
    };
  }, [key, scramble, moves, context]);
  const ready = found?.key === key;
  const proposed = found?.groups ?? NONE;
  const [picked, setPicked] = useState<{ key: string; group: number } | null>(
    null,
  );
  // ---- what the scramble decided: every colour's start, and the start that was made ----
  const [reports, setReports] = useState<{
    of: string;
    by: Record<string, CrossReport | null>;
  }>({ of: "", by: {} });
  const report = (each: string | undefined) =>
    each !== undefined && reports.of === scramble
      ? reports.by[each]
      : undefined;
  const starting =
    proposed[0]?.ways[0]?.step === "cross" ||
    proposed[0]?.ways[0]?.step === "xcross";
  // Every report has the best X-cross of all: any of them will do.
  const bestX =
    starting && moves === "" && reports.of === scramble
      ? Object.values(reports.by).find((each) => each)?.xcross
      : undefined;
  const groups = useMemo(
    () => (starting ? withBestX(proposed, bestX) : proposed),
    [starting, proposed, bestX],
  );
  /** What a colour's best start takes. */
  const costs = starting
    ? groups.map(({ ways: starts }) => {
        // A cross that is there already costs nothing.
        if (starts[0]?.moves === "") return 0;
        if (weighedWays(starts).some((way) => report(way.moves) === undefined))
          return null;
        return Math.min(
          ...starts.map((way) => {
            const each = report(way.moves);
            return (each && throughPair(each)) ?? Infinity;
          }),
        );
      })
    : [];
  const least = Math.min(...costs.map((cost) => cost ?? Infinity));
  // Said once every colour is weighed, so that no word changes under the eye.
  const weighed = costs.every((cost) => cost !== null);
  /** The colour of a cross that was counted already. */
  const counted =
    starting && count
      ? groups.findIndex(({ ways: [first] }) => first?.colour === count.colour)
      : -1;
  const group =
    picked && picked.key === found?.key
      ? picked.group
      : counted >= 0
        ? counted
        : starting && weighed
          ? costs.indexOf(least)
          : likeliest(groups);

  const [typed, setTyped] = useState("");
  // Moves typed narrow the ways to those that begin so.
  const said = wordsOf(typed.replace(/[’‘`´′ʼ‛]/g, "'"));
  const every = groups[group]?.ways ?? [];
  const alike =
    said.length > 0
      ? [...every, ...(groups[group]?.more ?? [])].filter((way) =>
          begins(way, said),
        )
      : [];
  const ways = alike.length > 0 ? alike : every;
  const [row, setRow] = useState(0);
  const lit = ways[Math.min(row, ways.length - 1)];
  // The cube has the last word: moves that undid the cross are asked for a cross again.
  const kind = ways[0]?.step;
  const at =
    ready && kind
      ? kind === "cross" || kind === "xcross"
        ? 0
        : kind === "pair"
          ? Math.min(4, Math.max(1, progress.at))
          : kind === "pll" || kind === "auf"
            ? 6
            : 5
      : progress.at;

  const made =
    progress.cross && progress.cross.length === progress.moves.length
      ? moves
      : null;
  const asked =
    ready && at === 0 && moves === ""
      ? [
          ...groups.flatMap((each) =>
            weighedWays(each.ways).map((way) => way.moves),
          ),
          ...(lit ? [lit.moves] : []),
        ].filter((each) => each !== "")
      : made
        ? [made]
        : [];
  /** Weighed already, so a colour looked at again is not asked about again. */
  const weighing = useRef(new Set<string>());
  const askedKey = [...new Set(asked)].join("|");
  useEffect(() => {
    if (!context || !askedKey) return;
    let live = true;
    void (async () => {
      const { holding, colours, style } = context;
      for (const each of askedKey.split("|")) {
        if (weighing.current.has(`${scramble}|${each}`)) continue;
        const report = await callCoach(
          "coachCross",
          { scramble, holding, colours, style },
          { moves: each },
        ).catch(() => null);
        if (!live) return;
        weighing.current.add(`${scramble}|${each}`);
        setReports((was) => ({
          of: scramble,
          by: {
            ...(was.of === scramble ? was.by : {}),
            [each]: report,
          },
        }));
      }
    })();
    return () => {
      live = false;
    };
  }, [askedKey, context, scramble]);

  // ---- a cross nobody remembers the moves of: its colour is chosen, its count asked ----
  // Not before the colours are weighed: the guess would change the grid under the hand.
  const countable =
    at === 0 && moves === "" && ready && weighed && groups.length > 0;
  const [asksCount, askCount] = useState(false);
  const counting = asksCount && countable;
  /** No cross on this colour was shorter. */
  const shortest = Math.min(
    ...every
      .filter((way) => way.step === "cross")
      .map(
        (way) =>
          wordsOf(way.moves).filter((move) => !/^[xyz]/.test(move)).length,
      ),
  );
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!counting) return;
    const all = grid.current;
    (
      all?.querySelector<HTMLElement>('[aria-pressed="true"]:enabled') ??
      all?.querySelector<HTMLElement>("button:enabled")
    )?.focus({ preventScroll: true });
  }, [counting]);
  const toCount = (from: Element, by: number) => {
    const all = [...(grid.current?.querySelectorAll("button") ?? [])];
    const to = all[all.indexOf(from as HTMLButtonElement) + by];
    if (to && !to.disabled) to.focus({ preventScroll: true });
  };

  // ---- keeping a step, and taking it back ----
  const field = useRef<HTMLInputElement>(null);
  // Why the moves typed were not taken: which word is none.
  const [wrong, setWrong] = useState<string | null>(null);
  const discard = () => {
    setTyped("");
    setWrong(null);
    setRow(0);
  };
  const keep = (next: string) => {
    discard();
    setPicked(null);
    onKeep(next);
  };
  const confirm = (way: Candidate | undefined) => {
    if (ready && way) keep(withStep(scramble, text, way.moves));
  };
  const back = () => {
    if (previous !== undefined) keep(previous);
  };
  /** The moves as typed where they make a step, else the way they are the beginning of. */
  const keepTyped = () => {
    const written = typed.trim();
    if (written === "") return;
    const recon = parseReconstruction(written, 3);
    const unread = notRead(recon, words);
    if (recon.steps.length === 0 || unread) {
      setWrong(unread ?? w.unread);
      return;
    }
    const own =
      text === "" && context
        ? fromHolding(scramble, written, context.holding)
        : written;
    const next = withStep(scramble, text, own);
    if (alike.length > 0 && (progressOf(scramble, next)?.at ?? 0) <= at)
      confirm(lit);
    else keep(next);
    box.current?.focus({ preventScroll: true });
  };

  // ---- the keys: the lit row has them, so Enter always agrees ----
  const choose = (to: number) => {
    if (groups.length < 2 || !found) return;
    setPicked({ key: found.key, group: (to + groups.length) % groups.length });
    setRow(0);
  };
  const keys = (press: KeyboardEvent<HTMLDivElement>) => {
    if (press.altKey || press.metaKey || press.ctrlKey) return;
    const act = (run?: () => void) => {
      press.preventDefault();
      press.stopPropagation();
      run?.();
    };
    if (press.target instanceof HTMLInputElement) {
      typeLatin(press as KeyboardEvent<HTMLInputElement>);
      if (press.key === "Enter") act(press.repeat ? undefined : keepTyped);
      else if (press.key === "Escape" && typed !== "") act(discard);
      else if (press.key === "Backspace" && typed === "")
        act(press.repeat ? undefined : back);
      else if (press.key === "ArrowUp" || press.key === "Escape")
        act(() => litRow()?.focus({ preventScroll: true }));
      else press.stopPropagation();
      return;
    }
    if (counting && press.key === "Escape") {
      act(() => {
        flushSync(() => askCount(false));
        litRow()?.focus({ preventScroll: true });
      });
      return;
    }
    if (press.key === "Escape" || press.key === "Tab") return;
    const by = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -COUNT_COLUMNS,
      ArrowDown: COUNT_COLUMNS,
    }[press.key];
    if (counting && by && grid.current?.contains(press.target as Element)) {
      act(() => toCount(press.target as Element, by));
      return;
    }
    if (press.key === "Enter") {
      // Held down it would run through the whole solve.
      if (press.repeat) act();
      else if (press.target === box.current) act(() => confirm(lit));
      else press.stopPropagation();
    } else if (press.key === "ArrowDown")
      act(() => {
        if (row < ways.length - 1) setRow(row + 1);
        else field.current?.focus();
      });
    else if (press.key === "ArrowUp") act(() => setRow(Math.max(0, row - 1)));
    else if (press.key === "ArrowLeft") act(() => choose(group - 1));
    else if (press.key === "ArrowRight") act(() => choose(group + 1));
    else if (press.key === "Backspace") act(press.repeat ? undefined : back);
    else if (MOVE_KEY.test(latinLetter(press) ?? "") && field.current) {
      // The letter goes where the keys now are.
      press.stopPropagation();
      flushSync(() => askCount(false));
      field.current.focus();
      typeLatin(press as KeyboardEvent<HTMLInputElement>);
    } else if (press.key.length === 1 && press.key !== " ")
      press.stopPropagation();
  };
  const litRow = () =>
    box.current?.querySelector<HTMLElement>(
      '[data-part="guide-way"][data-lit]',
    );
  const litKey = `${found?.key}|${group}|${Math.min(row, ways.length - 1)}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the keys follow the lit row.
  useLayoutEffect(() => {
    const plate = box.current?.closest('[data-part="solve-plate"]');
    const has = document.activeElement;
    if (
      has === document.body ||
      // While browsing, the window keeps the arrows even after the ways arrive.
      (resume && has === plate?.closest("[data-window-box]")) ||
      (has !== field.current && plate?.contains(has))
    )
      litRow()?.focus({ preventScroll: true });
    litRow()?.scrollIntoView({ block: "nearest" });
  }, [litKey, resume]);

  const list = useRef<HTMLUListElement>(null);
  const { style: cells } = useAlgCells(list, {
    signs: Math.max(
      2,
      ...ways.flatMap((way) => wordsOf(way.moves)).map((move) => move.length),
    ),
    rows: ways.map((way) => wordsOf(way.moves).length).filter((n) => n > 0),
  });
  const more = () => {
    const element = list.current;
    element?.parentElement?.toggleAttribute(
      "data-more",
      element.scrollHeight - element.clientHeight - element.scrollTop > 2,
    );
  };
  useLayoutEffect(more);

  const colour = (face: Face) =>
    words.cross.name[crossColourOfFace(face as CrossFace)];
  const seconds = (value: number) => secondsText(value, ESTIMATE_DIGITS);
  const caseName = useCaseName(lit?.set ?? null, lit?.caseId ?? null);
  const stepName = (step: number) =>
    step === 0
      ? words.advice.cross
      : step < 5
        ? words.advice.pair(step)
        : step === 5
          ? words.advice.oll
          : words.advice.pll;

  const which = (each: Group, n: number) => {
    const way = each.ways[0] as Candidate;
    if (at === 0) {
      const over = weighed ? (costs[n] as number) - least : null;
      const price =
        over === null || !Number.isFinite(over) || groups.length < 2
          ? ""
          : over < SAID
            ? w.best
            : w.over(seconds(over));
      return {
        label: [colour(way.colour), price].filter(Boolean).join(", "),
        face: (
          <>
            <Sticker a={way.colour} />
            <span data-part="guide-loss">{price}</span>
          </>
        ),
      };
    }
    if (way.step === "pair" && way.slot && found) {
      const [a, b] = pairColours(found.state.cube, way.colour, way.slot);
      return {
        label: w.pairOf(colour(a), colour(b), way.slot),
        face: <Sticker a={a} b={b} />,
      };
    }
    const set = way.step === "auf" ? "AUF" : way.step.toUpperCase();
    const name =
      n === group && caseName && !caseName.startsWith(set)
        ? `${set} ${caseName}`
        : n === group && caseName
          ? caseName
          : set;
    return { label: name, face: <span>{name}</span> };
  };

  // The coach's one line: where the lit start leads, then what the start made was worth.
  const next = at === 0 ? report(lit?.moves)?.actual.first : null;
  const verdict = made && at > 0 ? report(made) : undefined;
  const line = () => {
    if (at === 0 && moves === "") {
      if (!next || !lit || !found) return <span data-part="guide-said" />;
      return (
        <>
          <span data-part="guide-said">{w.leaves}</span>
          <Cells moves={next.moves} />
        </>
      );
    }
    if (!made || at === 0) return null;
    if (!verdict) return <span data-part="guide-said" />;
    const { finding, actual, same } = verdict;
    const { better } = finding.evidence;
    const lost = finding.lossSeconds;
    return (
      <span data-part="guide-said" data-verdict="">
        {lost < SAID
          ? w.bestCross
          : better.kind === "xcross"
            ? w.quicker.xcross(better.slots.join(" "), seconds(lost))
            : better.colour !== actual.colour
              ? capital(w.quicker.cross(colour(better.colour), seconds(lost)))
              : w.quicker.same(same.turns, seconds(lost))}
      </span>
    );
  };
  const coach = line();

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of its own rows, wherever they stand on it.
    <div
      ref={box}
      data-part="guide"
      data-at={at}
      aria-busy={!ready || (moves === "" && !weighed) || undefined}
      tabIndex={-1}
      onKeyDown={keys}
    >
      <nav data-part="guide-strip" aria-label={w.steps}>
        <button
          type="button"
          data-cell
          data-action="analysis-back"
          aria-label={w.back}
          onClick={onBack}
        >
          <CellChevron />
        </button>
        {STEPS.map((step, n) => (
          <button
            key={step}
            type="button"
            data-cell
            data-action="guide-step"
            data-done={n < at || undefined}
            aria-current={n === at ? "step" : undefined}
            aria-label={stepName(n)}
            disabled={n > at}
            tabIndex={-1}
            onClick={() => {
              if (n < at) keep(backTo(scramble, text, n));
            }}
          >
            {typeof step === "number" ? step : stepName(n)}
          </button>
        ))}
      </nav>
      <div data-part="guide-which" data-many={groups.length > 3 || undefined}>
        {groups.map((each, n) => {
          const { label, face } = which(each, n);
          return groups.length > 1 ? (
            <button
              key={each.id}
              type="button"
              data-cell
              data-action="guide-which"
              aria-pressed={n === group}
              aria-label={label}
              title={label}
              tabIndex={-1}
              onClick={() => choose(n)}
            >
              {face}
            </button>
          ) : (
            <p key={each.id} data-cell>
              {face}
              <span data-heard>{label}</span>
            </p>
          );
        })}
      </div>
      {counting ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset lays out its cells in its own way.
        <div
          ref={grid}
          role="group"
          data-part="guide-counts"
          aria-label={w.count}
        >
          {COUNTS.map((n) => (
            <button
              key={n}
              type="button"
              data-cell
              data-action="guide-count"
              aria-pressed={
                count?.moveCount === n && count.colour === every[0]?.colour
              }
              aria-label={words.advice.moves(n)}
              disabled={n < shortest}
              onClick={() => {
                const colour = every[0]?.colour;
                if (colour) onCount({ colour, moveCount: n });
              }}
            >
              {n}
            </button>
          ))}
        </div>
      ) : (
        <div data-part="guide-ways">
          <ul ref={list} style={cells} onScroll={more}>
            {ways.map((way, n) => (
              <li key={way.moves}>
                <button
                  type="button"
                  data-part="guide-way"
                  data-action="guide-way"
                  data-lit={way === lit || undefined}
                  tabIndex={way === lit ? 0 : -1}
                  onClick={() => confirm(way)}
                  onFocus={() => setRow(n)}
                >
                  <Cells moves={way.moves} />
                  {way.step === "xcross" && (
                    <span data-part="guide-note">
                      {words.advice.xcross} {way.slot}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {ways.length === 0 && (
              <li>
                <p data-part="guide-way">
                  {found && ready ? w.nothing : w.looking}
                </p>
              </li>
            )}
          </ul>
        </div>
      )}
      {wrong ? (
        // Heard from the status at the foot.
        <p data-part="guide-line" aria-hidden="true">
          <span data-part="guide-said" data-verdict="" data-wrong="">
            {wrong}
          </span>
        </p>
      ) : (
        coach &&
        !counting && (
          <p data-part="guide-line" aria-live="polite">
            {coach}
          </p>
        )
      )}
      <div data-part="guide-foot">
        {touch ? (
          <button
            type="button"
            data-cell
            data-action="guide-write"
            onClick={onWrite}
          >
            <span data-part="cell-name">{w.other}</span>
            <CellChevron />
          </button>
        ) : (
          <input
            ref={field}
            type="text"
            data-field="bare"
            data-part="guide-field"
            value={typed}
            placeholder={w.other}
            aria-label={w.other}
            aria-invalid={wrong ? true : undefined}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(change) => {
              setWrong(null);
              setRow(0);
              setTyped(change.currentTarget.value);
            }}
            onFocus={() => askCount(false)}
          />
        )}
        {at === 0 && moves === "" && (
          <button
            type="button"
            data-cell
            data-action="guide-by-count"
            aria-pressed={counting}
            disabled={!countable}
            onClick={() => askCount(!counting)}
          >
            <span data-part="cell-name">{w.count}</span>
          </button>
        )}
      </div>
      <p data-heard role="status">
        {wrong}
      </p>
    </div>
  );
}

const ONE_LOOK = ["zbll", "coll"] as const;

/** The one-look sets the person learns, a case of theirs in Mine: only those are offered. */
export function useOneLook(app: AppState, asked: boolean) {
  const [sets, setSets] = useState<readonly ("coll" | "zbll")[]>([]);
  useEffect(() => {
    const trainer = asked ? app.trainer() : null;
    if (!trainer) return;
    let live = true;
    void Promise.all(
      ONE_LOOK.map(async (set) =>
        (await trainer.cases(set)).length > 0 ? [set] : [],
      ),
    ).then(
      (mine) => live && setSets(mine.flat()),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [app, asked]);
  return sets;
}
