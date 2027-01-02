import type { Style } from "@cubehaus/algs/base";
import type { AnalysisRecord, Correction, SplitReport } from "@cubehaus/coach";
import type { Advice, Way } from "@cubehaus/coach/advice";
import {
  type CrossFace,
  crossColourOfFace,
  faceOfCrossColour,
  type Solve,
} from "@cubehaus/core";
import type { FaceLetter } from "@cubehaus/cube/holding";
import type { Store } from "@cubehaus/storage";
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAlgCells } from "../alg-cells";
import type { AppState, AppView } from "../app-state";
import { type Training, trainingFrom } from "../coach/training";
import { readAlgChoices } from "../db/alg-choices";
import { readCorrections } from "../db/corrections";
import { traceFor } from "../hardware/smart-cube";
import { Chevron } from "../screens/Chevron";
import { coloursInPlay, type Settings } from "../settings";
import type { Text } from "../text";
import type { AlgChoices } from "../train-state";
import { ESTIMATE_DIGITS, secondsText } from "../trainers/f2l-base";
import { type Hand, handSet, isHand } from "../trainers/route";
import { useStored } from "../trainers/shared";
import {
  adviceKey,
  adviceNow,
  analyse,
  callCoach,
  scheduleAdvice,
} from "./advice-client";
import "./solve-advice.css";

/** The 3×3 events advice is given for: two hands and one; not blind, not fewest moves. */
const EVENTS = new Set(["333", "333oh"]);

export function advisable(
  solve: Pick<Solve, "event" | "scramble" | "repeatOf">,
  settings: Pick<Settings, "advice">,
) {
  return (
    settings.advice &&
    EVENTS.has(solve.event) &&
    solve.scramble.trim() !== "" &&
    solve.repeatOf === undefined
  );
}

/** What the advice is asked from: the solve, the person's holding and colours, the hand. */
function requestFor(
  solve: {
    scramble: string;
    solution?: string | null | undefined;
    splits?: Solve["splits"];
  },
  settings: Pick<Settings, "holding" | "crossColours">,
  style: Style,
) {
  return {
    scramble: solve.scramble,
    solution: solve.solution?.trim() || null,
    ...(solve.splits ? { splits: solve.splits } : {}),
    holding: settings.holding,
    colours: coloursInPlay(settings).map(
      (colour) => faceOfCrossColour(colour) as FaceLetter,
    ),
    style,
  };
}

/** What the person has settled for the steps of a solve: algorithms, and past corrections. */
type Personal = {
  /** Null when the choices cannot be read: then no last layer is compared. */
  choices: AlgChoices | null;
  learned?: Correction[];
};
type Settled = { all: AlgChoices | null; own: Personal };
async function readPersonal(
  store: Store["settings"],
  hand: Hand,
): Promise<Settled> {
  const [all, learned] = await Promise.all([
    readAlgChoices(store).catch(() => null),
    readCorrections(store).catch(() => []),
  ]);
  // Only the two sets the solve can hold travel to the worker and count in the key.
  const sets = [handSet("oll", hand), handSet("pll", hand)];
  const choices =
    all &&
    Object.fromEntries(
      Object.entries(all).filter(([key]) =>
        sets.some((set) => key.startsWith(`${set}/`)),
      ),
    );
  return {
    all,
    own: { choices, ...(learned.length ? { learned } : {}) },
  };
}

const styleOf = (hand: Hand): Style => (hand === "two" ? "fast" : hand);

/** A cube solve asks with its turns, a typed one with its text; both as the person solves. */
function fullRequest(
  solve: Parameters<typeof requestFor>[0] & {
    turnStream?: string | undefined;
  },
  settings: Parameters<typeof requestFor>[1],
  hand: Hand,
  personal: Personal,
) {
  const { scramble, solution, splits, ...asked } = requestFor(
    solve,
    settings,
    styleOf(hand),
  );
  const trace = traceFor(solve);
  return trace
    ? { ...trace, asked: { ...asked, ...personal } }
    : {
        scramble,
        solution,
        ...(splits ? { splits } : {}),
        ...asked,
        ...personal,
      };
}

/**
 * Asks for a two-handed 3×3 solve's advice as soon as it is saved, a moment after the
 * stop, so its window shows the summary in its first frame. Reconstructions and
 * one-handed solves wait for the window to read the choices and hand.
 */
export async function warmAdvice(
  solve: Solve,
  settings: Settings,
  store: Store["settings"] | null,
) {
  if (
    solve.event !== "333" ||
    solve.solution?.trim() ||
    !advisable(solve, settings)
  )
    return;
  if (!traceFor(solve))
    scheduleAdvice(solve.id, requestFor(solve, settings, "fast"));
  else if (store) {
    const { own } = await readPersonal(store, "two");
    scheduleAdvice(solve.id, fullRequest(solve, settings, "two", own));
  }
}

/**
 * What the person has settled: undefined while it is read. `all` holds every algorithm
 * chosen, for the guided entry; `own` what a review of this hand's solve depends on.
 */
function usePersonal(
  app: AppState,
  view: AppView,
  asked: boolean,
  hand: Hand | null,
): Settled | undefined {
  const stored = app.storedSettings();
  const [read, setRead] = useState<{
    store: typeof stored;
    hand: Hand;
    settled: Settled;
  } | null>(null);
  useEffect(() => {
    if (!asked || !stored || !hand) return;
    let live = true;
    void readPersonal(stored, hand).then(
      (settled) => live && setRead({ store: stored, hand, settled }),
    );
    return () => {
      live = false;
    };
  }, [stored, asked, hand]);
  const opening = view.dbState === null;
  return useMemo(() => {
    if (!asked) return undefined;
    // Wait for the picks before looking in the cache.
    if (!stored)
      return opening ? undefined : { all: null, own: { choices: null } };
    return read?.store === stored && read.hand === hand
      ? read.settled
      : undefined;
  }, [stored, opening, hand, read, asked]);
}

/** What the solve window's plate shows of the analysis: its one word, and its list. */
export type AdviceView = {
  state: Advice["kind"] | "working";
  /** The steps that have a line, `cross, PLL`, or what there is to say instead. */
  summary: string;
  lines: ReactNode | null;
  /** The one thing to train next, once there is something to say. */
  training: Training | null;
};

/** What the coach is asked from, whatever it is asked: the grip, the colours, the hand and
 * the person's own algorithms; null while they are read. */
export type CoachContext = {
  holding: string;
  colours: readonly FaceLetter[];
  style: Style;
  choices: AlgChoices | null;
};

/** The person's level is what their last timed solves say; fewer than this say nothing. */
const LEVEL_SOLVES = 100;

/**
 * What the algorithm base would have done (DESIGN.md section 8b), worked out off the
 * page's thread. In the solve window it is one cell of the plate, the same height while it
 * works and when it is done; a press turns the plate over to its list, beside the cube and
 * the scramble it speaks of.
 */
export function useSolveAdvice({
  app,
  view,
  solve,
  settings,
  words,
  unfinished,
  enteredHere,
}: {
  app: AppState;
  view: AppView;
  solve: Solve;
  settings: Pick<Settings, "advice" | "holding" | "crossColours">;
  words: Text;
  /** Not entered to its end: there is nothing to analyse yet (coach/Guide.tsx). */
  unfinished: boolean;
  /** These moves still have Undo in this window. */
  enteredHere: boolean;
}): { advice: AdviceView | null; context: CoachContext | null } {
  const asked = advisable(solve, settings);
  const w = words.advice;
  // One-handed: the hand chosen in the trainers (PLL's, else OLL's), weighed as that
  // hand turns; two hands when neither is one-handed.
  const [pllHand] = useStored<Hand>(
    app,
    view,
    "trainers.hand.pll",
    "two",
    isHand,
  );
  const [ollHand] = useStored<Hand>(
    app,
    view,
    "trainers.hand.oll",
    "two",
    isHand,
  );
  const oneHanded = solve.event === "333oh";
  const hand: Hand | null = !oneHanded
    ? "two"
    : pllHand === null || ollHand === null
      ? null
      : pllHand !== "two"
        ? pllHand
        : ollHand;
  const { scramble, solution, splits, turnStream } = solve;
  const settled = usePersonal(app, view, asked, hand);
  const context = useMemo(
    () =>
      hand && settled
        ? {
            holding: settings.holding,
            colours: coloursInPlay({
              holding: settings.holding,
              crossColours: settings.crossColours,
            }).map((colour) => faceOfCrossColour(colour) as FaceLetter),
            style: styleOf(hand),
            choices: settled.all,
          }
        : null,
    [hand, settled, settings.holding, settings.crossColours],
  );
  const known = useMemo(
    () => !!solution?.trim() || traceFor({ scramble, turnStream }) !== null,
    [scramble, solution, turnStream],
  );
  const request = useMemo(() => {
    if (!hand) return null;
    const of = { scramble, solution, splits, turnStream };
    if (!known) return requestFor(of, settings, styleOf(hand));
    return settled ? fullRequest(of, settings, hand, settled.own) : null;
  }, [scramble, solution, splits, turnStream, settings, hand, settled, known]);
  const key = request && adviceKey(solve.id, request);
  const [found, setFound] = useState<{
    key: string;
    record: AnalysisRecord | null;
  } | null>(null);
  useEffect(() => {
    // The hand is still being read, or the solve is not one to ask about.
    if (!key || !request || !asked || unfinished) return;
    let live = true;
    analyse(solve.id, request).then(
      (record) => live && setFound({ key, record }),
      () => live && setFound({ key, record: null }),
    );
    return () => {
      live = false;
    };
  }, [key, request, asked, unfinished, solve.id]);
  const record = !key
    ? undefined
    : found?.key === key
      ? found.record
      : adviceNow(key);
  const report = useLevel(view, record ?? null);
  // It speaks once, when both are known: "clean" is not taken back a moment later.
  const advice: Advice | null =
    record === undefined || report === undefined
      ? null
      : (record?.advice ?? { kind: "none" });
  if (!asked) return { advice: null, context: null };
  if (unfinished) return { advice: null, context };
  const rows =
    advice?.kind === "review" && record
      ? withLevel(reviewRows(advice, words), record, report ?? null, words)
      : [];
  const lines =
    rows.length > 0 ? <Rows key={key} rows={rows} words={words} /> : null;
  const clean = advice?.kind === "review" && rows.length === 0;
  if (clean && (advice.withheld || solve.dnf || solve.plus2 > 0)) {
    // No verdict, but the guide's last step can still be taken back. Keep the
    // head in place as the answer arrives, even with no rows beneath it.
    if (!enteredHere) return { advice: null, context };
    return {
      advice: { state: advice.kind, summary: "", lines: null, training: null },
      context,
    };
  }
  const summary = !advice
    ? w.working
    : advice.kind === "none"
      ? w.unreadShort
      : clean
        ? w.clean
        : summaryOf(rows, words);
  return {
    advice: {
      state: advice?.kind ?? "working",
      summary,
      lines,
      training:
        record && report !== undefined ? trainingFrom(record, report) : null,
    },
    context,
  };
}

/** The steps that have a row, each once: `cross, pairs, PLL`. */
export const summaryOf = (rows: readonly Row[], words: Text) =>
  [...new Set(rows.map((row) => row.kind))]
    .map((kind) => words.advice.names[kind])
    .join(", ");

/** The results a person's level is read from, in ms, oldest first. */
export const levelTimes = (rows: AppView["rows"]) =>
  rows
    .filter(({ solve }) => !solve.dnf && solve.repeatOf === undefined)
    .slice(0, LEVEL_SOLVES)
    .map(({ solve }) => solve.timeMs)
    .reverse();

/**
 * The solve's step times beside what the person's level makes of them: null where there is
 * nothing to compare, undefined until it is known.
 */
function useLevel(view: AppView, record: AnalysisRecord | null) {
  const timed =
    record?.steps.some((step) => step.measuredMs !== null) ||
    !!record?.input.splits;
  const times = useMemo(
    () => (timed ? levelTimes(view.rows) : []),
    [timed, view.rows],
  );
  const [found, setFound] = useState<{
    record: AnalysisRecord;
    report: SplitReport | null;
  } | null>(null);
  useEffect(() => {
    if (!record || times.length === 0) return;
    let live = true;
    callCoach("compareSplits", record, times).then(
      (report) => live && setFound({ record, report }),
      () => live && setFound({ record, report: null }),
    );
    return () => {
      live = false;
    };
  }, [record, times]);
  if (!record || times.length === 0) return null;
  return found?.record === record ? found.report : undefined;
}

const colourName = (words: Text, face: FaceLetter) =>
  words.cross.name[crossColourOfFace(face as CrossFace)];

export const capital = (text: string) =>
  `${text[0]?.toUpperCase()}${text.slice(1)}`;
const solvedIn = (way: Way, w: Text["advice"]) =>
  w.seconds(secondsText(way.seconds, ESTIMATE_DIGITS));

/** A way under an open row, on the row's own columns. */
type Shown = { part: string; name: string; moves: string; figure: string };
export type Row = {
  step: string;
  /** Its short name in the cell's summary, and its place in the solve. */
  kind: keyof Text["advice"]["names"];
  order: number;
  name: string;
  /** How the cube is held for the moves: the colour in front. */
  held?: { front: FaceLetter } | undefined;
  /** Nothing where the step is solved already. */
  moves: string;
  /** What it takes; what it saves where the person's own way is known. */
  figure: string;
  saves: boolean;
  /** The figure is what it cost against the person's level. */
  slow?: boolean;
  /** Seconds it saves, as the figure weighs it against a step slower than the level. */
  gain: number;
  /** Behind the row: its length, what it uses and why, then the ways beside it. */
  length: string;
  facts: string;
  /** Its own time, where the row says what it saves. */
  time: string;
  ways: Shown[];
};

/** One step as a row: the one figure on it, and everything else behind it. */
function rowOf(
  words: Text,
  way: Way,
  {
    mine,
    other,
    held,
    facts = [],
    ...row
  }: Pick<Row, "step" | "name" | "held" | "kind" | "order"> & {
    mine?: Way;
    other?: Way | undefined;
    facts?: (string | undefined)[];
  },
): Row {
  const w = words.advice;
  const saved = secondsText(
    mine ? mine.seconds - way.seconds : 0,
    ESTIMATE_DIGITS,
  );
  const saves = Number.parseFloat(saved.replace(",", ".")) > 0;
  const said = [
    held && w.inFront(colourName(words, held.front)),
    ...facts,
  ].filter(Boolean);
  return {
    ...row,
    held,
    moves: way.moves,
    figure: saves ? `−${w.seconds(saved)}` : solvedIn(way, w),
    saves,
    gain: mine ? mine.seconds - way.seconds : 0,
    length: w.moves(way.turns),
    facts: said.length > 0 ? capital(said.join(", ")) : "",
    time: saves ? solvedIn(way, w) : "",
    ways: [
      ...(mine
        ? [
            {
              part: "mine",
              name: w.you,
              moves: mine.moves,
              figure: solvedIn(mine, w),
            },
          ]
        : []),
      ...(other
        ? [
            {
              part: "option",
              name: w.option,
              moves: other.moves,
              figure: solvedIn(other, w),
            },
          ]
        : []),
    ],
  };
}

const ORDER = { cross: 0, xcross: 0, pair: 0, oll: 5, pll: 6 } as const;
const KIND = {
  cross: "cross",
  xcross: "xcross",
  pair: "pairs",
  oll: "oll",
  pll: "pll",
} as const;

/**
 * The steps that took longer than the person's level allows. A row has one figure: what it
 * cost against the level, `+1.2 s`, or what the base's way saves, whichever is more; the
 * two times are behind the row. A step with nothing better to show comes in with the
 * person's own moves, and a time over several steps (`F2L`) as a row of its own.
 */
export function withLevel(
  rows: Row[],
  /** Null for a solve without its moves. */
  record: AnalysisRecord | null,
  report: SplitReport | null,
  words: Text,
): Row[] {
  const w = words.advice;
  // A measured PLL includes the final adjustment even when it was on time.
  const last = record?.steps.at(-1);
  const top =
    last?.kind === "auf" && report?.steps.some((s) => s.name === "PLL")
      ? last
      : null;
  const all = rows.map((row) =>
    row.step === "pll" && top
      ? {
          ...row,
          ways: row.ways.map((way) =>
            way.part === "mine"
              ? { ...way, moves: [way.moves, ...top.moves].join(" ") }
              : way,
          ),
        }
      : row,
  );
  for (const { evidence, lossSeconds } of report?.findings ?? []) {
    const { name, seconds, normSeconds } = evidence.interval;
    const number = Number(/^([1-4])\w\w pair$/.exec(name)?.[1] ?? 0);
    const kind = /cross$/.test(name)
      ? "cross"
      : name === "OLL" || name === "PLL"
        ? (name.toLowerCase() as "oll" | "pll")
        : "pairs";
    const order =
      number || (kind === "cross" ? 0 : kind === "pairs" ? 0.5 : ORDER[kind]);
    const figure = `+${w.seconds(secondsText(lossSeconds, ESTIMATE_DIGITS))}`;
    const level = w.level(
      w.seconds(secondsText(seconds, ESTIMATE_DIGITS)),
      w.seconds(secondsText(normSeconds, ESTIMATE_DIGITS)),
    );
    const at = all.findIndex((row) => row.order === order);
    const row = all[at];
    if (row) {
      all[at] = {
        ...row,
        ...(lossSeconds > row.gain
          ? { figure, saves: false, slow: true, time: "" }
          : {}),
        facts: [level, row.facts].filter(Boolean).join(", "),
      };
      continue;
    }
    let pair = 0;
    const made = record?.steps.find((step) => {
      if (step.kind === "xcross" || step.kind === "pair")
        pair += step.slots.length;
      return number
        ? step.kind === "pair" && pair === number
        : kind === "cross"
          ? step.kind === "cross" || step.kind === "xcross"
          : step.kind === kind;
    });
    const adjustment = made?.kind === "pll" ? top : null;
    all.push({
      step: made?.kind ?? "level",
      kind,
      order,
      name: number
        ? w.pair(number)
        : kind === "cross"
          ? name === "cross"
            ? w.cross
            : w.xcross
          : name,
      moves: made
        ? [...made.moves, ...(adjustment?.moves ?? [])].join(" ")
        : "",
      figure,
      saves: false,
      slow: true,
      gain: 0,
      length: made
        ? w.moves(made.moveCount + (adjustment?.moveCount ?? 0))
        : "",
      facts: level,
      time: "",
      ways: [],
    });
  }
  return all.sort((a, b) => a.order - b.order);
}

/** With one: the steps the base's way would have made quicker. */
export function reviewRows(
  advice: Extract<Advice, { kind: "review" }>,
  words: Text,
): Row[] {
  const w = words.advice;
  const rows = advice.steps.map((step) => {
    // A cross that takes a pair with it is an X-cross, and is called one.
    const kind = step.uses === "xcross" ? "xcross" : step.step;
    const cross = kind === "cross";
    const name =
      step.step === "pair"
        ? w.pair(step.number ?? 1)
        : cross
          ? w.cross
          : w[kind as Exclude<typeof kind, "pair">];
    return rowOf(words, step.better, {
      step: step.step,
      kind: KIND[kind],
      order: step.step === "pair" ? (step.number ?? 1) : ORDER[step.step],
      name: step.slot && !cross ? `${name} ${step.slot}` : name,
      held:
        (step.step === "cross" || step.step === "xcross") && step.front
          ? { front: step.front }
          : undefined,
      facts: [
        step.uses === "keyhole" ? w.keyhole : undefined,
        step.uses === "free-slot" && step.via?.length
          ? w.through(step.via.join(" "))
          : undefined,
      ],
      mine: step.mine,
      other: step.alternative,
    });
  });
  if (advice.pseudo)
    rows.push(
      rowOf(words, advice.pseudo, {
        step: "pseudo",
        kind: "pairs",
        order: 7,
        name: w.pair(advice.pseudo.number),
        facts: [w.pseudo],
      }),
    );
  return rows;
}

export const wordsOf = (moves: string) => moves.split(/\s+/).filter(Boolean);

/** Moves in cells of one width, the same number to a line in every row (alg-cells.ts). */
export function Cells({ moves }: { moves: string }) {
  return (
    <span data-part="advice-moves" data-cells="">
      {wordsOf(moves).map((move, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: moves are positional.
        <span key={n}>{move} </span>
      ))}
    </span>
  );
}

/**
 * The steps as one table: the name, the moves, one figure, on the same three edges in every
 * row and in one ink. A press opens a row where it stands, one at a time: how long it is and
 * what it uses, the person's own moves, and a quicker algorithm where there is one.
 */
export function Rows({ rows, words }: { rows: Row[]; words: Text }) {
  const w = words.advice;
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  // An open row stands whole in sight, whatever the plate's height.
  useEffect(() => {
    if (open !== null)
      list.current?.children[open]?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const all = rows.flatMap((row) => [
    row.moves,
    ...row.ways.map((way) => way.moves),
  ]);
  const { style: cells } = useAlgCells(list, {
    signs: Math.max(2, ...all.flatMap(wordsOf).map((move) => move.length)),
    rows: rows.map((row) => wordsOf(row.moves).length).filter((n) => n > 0),
  });
  return (
    <ul ref={list} data-part="advice-lines" style={cells}>
      {rows.map((row, n) => {
        const face = (
          <>
            <span data-part="advice-label">
              {row.name}
              {row.held && (
                <span
                  data-part="advice-front"
                  data-face={row.held.front}
                  aria-hidden="true"
                />
              )}
            </span>
            {row.moves ? (
              <Cells moves={row.moves} />
            ) : (
              <span data-part="advice-moves">
                {row.length ? w.alreadySolved : ""}
              </span>
            )}
            <span
              data-part="advice-cost"
              data-saves={row.saves || undefined}
              data-slow={row.slow || undefined}
            >
              {row.figure}
            </span>
          </>
        );
        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: the steps keep their order.
            key={n}
            data-step={row.step}
            data-open={open === n || undefined}
          >
            <button
              type="button"
              data-part="advice-row"
              data-action="advice-row"
              data-short={!row.moves && !row.length ? "" : undefined}
              aria-expanded={open === n}
              aria-controls={open === n ? `${id}-${n}` : undefined}
              onClick={() => setOpen(open === n ? null : n)}
            >
              {face}
              <Chevron down />
            </button>
            {open === n && (
              <div id={`${id}-${n}`} data-part="advice-detail">
                <p data-part="advice-row" data-way="facts">
                  {/* A time over several steps, or a step whose moves nobody wrote, has
                      only its two times to say. */}
                  {row.length && (
                    <span data-part="advice-label">{row.length}</span>
                  )}
                  <span data-part="advice-facts">{row.facts}</span>
                  {row.time && <span data-part="advice-cost">{row.time}</span>}
                </p>
                {row.ways.map((way) => (
                  <p key={way.part} data-part="advice-row" data-way={way.part}>
                    <span data-part="advice-label">{way.name}</span>
                    <Cells moves={way.moves} />
                    <span data-part="advice-cost">{way.figure}</span>
                  </p>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
