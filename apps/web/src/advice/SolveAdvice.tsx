import type { Style } from "@cubehaus/algs/base";
import {
  type CrossFace,
  crossColourOfFace,
  faceOfCrossColour,
  type Solve,
} from "@cubehaus/core";
import type { FaceLetter } from "@cubehaus/cube/holding";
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
import { readAlgChoices } from "../db/alg-choices";
import { Chevron } from "../screens/Chevron";
import { coloursInPlay, type Settings } from "../settings";
import type { Text } from "../text";
import type { AlgChoices } from "../train-state";
import { ESTIMATE_DIGITS, secondsText } from "../trainers/f2l-base";
import { type Hand, handSet, isHand } from "../trainers/route";
import { useStored } from "../trainers/shared";
import { adviceKey, adviceNow, advise } from "./advice-client";
import { crossOrder } from "./cross-order";
import type { Advice, Way } from "./solve-advice";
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
  solve: { scramble: string; solution?: string | null | undefined },
  settings: Pick<Settings, "holding" | "crossColours">,
  style: Style,
) {
  return {
    scramble: solve.scramble,
    solution: solve.solution?.trim() || null,
    holding: settings.holding,
    colours: coloursInPlay(settings).map(
      (colour) => faceOfCrossColour(colour) as FaceLetter,
    ),
    style,
  };
}

/**
 * Asks for a two-handed 3×3 solve's advice as soon as it is saved, a moment after the
 * stop, so its window shows the summary in its first frame. Reconstructions and
 * one-handed solves wait for the window to read the choices and hand.
 */
export function warmAdvice(solve: Solve, settings: Settings) {
  if (
    solve.event !== "333" ||
    solve.solution?.trim() ||
    !advisable(solve, settings)
  )
    return;
  const request = requestFor(solve, settings, "fast");
  setTimeout(() => {
    advise(adviceKey(solve.id, request), request).catch(() => undefined);
  }, 600);
}

/** Undefined while reading, null when the person's choice cannot be checked. */
function useAdviceChoices(
  app: AppState,
  view: AppView,
  reconstructed: boolean,
  hand: Hand | null,
) {
  const stored = app.storedSettings();
  const [picks, setPicks] = useState<{
    store: typeof stored;
    choices: AlgChoices | null;
  } | null>(null);
  useEffect(() => {
    if (!reconstructed || !stored) return;
    let live = true;
    void readAlgChoices(stored).then(
      (choices) => live && setPicks({ store: stored, choices }),
      () => live && setPicks({ store: stored, choices: null }),
    );
    return () => {
      live = false;
    };
  }, [stored, reconstructed]);
  const opening = view.dbState === null;
  return useMemo(() => {
    if (!reconstructed) return undefined;
    // Wait for the picks before looking in the cache. Only the two relevant
    // sets travel to the worker or affect the reconstruction's key.
    if (!stored) return opening ? undefined : null;
    if (picks?.store !== stored || !hand) return undefined;
    const oll = handSet("oll", hand);
    const pll = handSet("pll", hand);
    return (
      picks.choices &&
      Object.fromEntries(
        Object.entries(picks.choices).filter(
          ([key]) => key.startsWith(`${oll}/`) || key.startsWith(`${pll}/`),
        ),
      )
    );
  }, [stored, opening, hand, picks, reconstructed]);
}

/** What the solve window's plate shows of the analysis: its one word, and its list. */
export type AdviceView = {
  state: Advice["kind"] | "working";
  /** The steps that have a line, `cross, PLL`, or what there is to say instead. */
  summary: string;
  lines: ReactNode | null;
};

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
}: {
  app: AppState;
  view: AppView;
  solve: Solve;
  settings: Pick<Settings, "advice" | "holding" | "crossColours">;
  words: Text;
}): AdviceView | null {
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
  const style: Style =
    hand === "oh-left" || hand === "oh-right" ? hand : "fast";
  const { scramble, solution } = solve;
  const choices = useAdviceChoices(app, view, !!solution?.trim(), hand);
  const request = useMemo(() => {
    if (!hand) return null;
    const base = requestFor({ scramble, solution }, settings, style);
    if (!base.solution) return base;
    return choices === undefined ? null : { ...base, choices };
  }, [scramble, solution, settings, style, hand, choices]);
  const key = request && adviceKey(solve.id, request);
  const [found, setFound] = useState<{ key: string; advice: Advice } | null>(
    null,
  );
  useEffect(() => {
    // The hand is still being read, or the solve is not one to ask about.
    if (!key || !request || !asked) return;
    let live = true;
    advise(key, request).then(
      (advice) => live && setFound({ key, advice }),
      () => live && setFound({ key, advice: { kind: "none" } }),
    );
    return () => {
      live = false;
    };
  }, [key, request, asked]);
  const advice = !key
    ? null
    : found?.key === key
      ? found.advice
      : (adviceNow(key) ?? null);
  if (!asked) return null;
  const rows =
    advice?.kind === "plan"
      ? planRows(advice, words)
      : advice?.kind === "review"
        ? reviewRows(advice, words)
        : [];
  const lines =
    rows.length > 0 ? <Rows key={key} rows={rows} words={words} /> : null;
  const clean =
    advice?.kind === "review" && advice.steps.length === 0 && !advice.pseudo;
  const summary = !advice
    ? w.working
    : advice.kind === "none"
      ? w.unreadShort
      : clean
        ? w.clean
        : summaryOf(advice, w);
  return { state: advice?.kind ?? "working", summary, lines };
}

/** The cell's word: the steps that have a line, `cross, PLL`. */
function summaryOf(
  advice: Extract<Advice, { kind: "plan" | "review" }>,
  w: Text["advice"],
) {
  const names: string[] = [];
  if (advice.kind === "plan") {
    // An xcross that leads stands for the cross too; the cross is only its quiet line.
    if (crossOrder(advice) === "cross") {
      if (advice.cross) names.push(w.names.cross);
      if (advice.xcross) names.push(w.names.xcross);
    } else names.push(w.names.xcross);
    if (advice.first) names.push(w.names.pairs);
  } else {
    // Every pair, and a pseudo pair, is said once as `pairs`.
    for (const step of advice.steps)
      names.push(step.step === "pair" ? w.names.pairs : w.names[step.step]);
    if (advice.pseudo) names.push(w.names.pairs);
  }
  return [...new Set(names)].join(", ");
}

const colourName = (words: Text, face: FaceLetter) =>
  words.cross.name[crossColourOfFace(face as CrossFace)];

const capital = (text: string) => `${text[0]?.toUpperCase()}${text.slice(1)}`;
const solvedIn = (way: Way, w: Text["advice"]) =>
  w.seconds(secondsText(way.seconds, ESTIMATE_DIGITS));

/** A way under an open row, on the row's own columns. */
type Shown = { part: string; name: string; moves: string; figure: string };
type Row = {
  step: string;
  name: string;
  /** How the cube is held for the moves: the colour in front, the cross's at the bottom. */
  held?: { front: FaceLetter; bottom?: FaceLetter | undefined } | undefined;
  /** Nothing where the step is solved already. */
  moves: string;
  /** What it takes; what it saves where the person's own way is known. */
  figure: string;
  saves: boolean;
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
  }: Pick<Row, "step" | "name" | "held"> & {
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
    held?.bottom && w.atBottom(colourName(words, held.bottom)),
    held && w.inFront(colourName(words, held.front)),
    ...facts,
  ].filter(Boolean);
  return {
    ...row,
    held,
    moves: way.moves,
    figure: saves ? `−${w.seconds(saved)}` : solvedIn(way, w),
    saves,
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

/** Without a reconstruction: the start as the base would plan it. */
function planRows(
  advice: Extract<Advice, { kind: "plan" }>,
  words: Text,
): Row[] {
  const w = words.advice;
  const { cross, xcross, first, next } = advice;
  const order = crossOrder(advice);
  const crossRow =
    cross &&
    rowOf(words, cross, {
      step: order === "cross" ? "cross" : "cross-alone",
      name: w.cross,
      held: { front: cross.front, bottom: cross.colour },
    });
  const xcrossRow =
    xcross &&
    rowOf(words, xcross, {
      step: "xcross",
      name: `${w.xcross} ${xcross.slot}`,
      held: { front: xcross.front, bottom: xcross.colour },
    });
  const rows =
    order === "cross"
      ? [crossRow, xcrossRow]
      : [xcrossRow, order === "xcross-first" ? crossRow : null];
  if (first)
    rows.push(
      rowOf(words, first, {
        step: "pair",
        name: `${w.pair(1)} ${first.slot}`,
        facts: [
          first.via.length > 0 ? w.through(first.via.join(" ")) : undefined,
          first.tie &&
            w.sameTime(
              first.tie.other,
              w.tieWhy[first.tie.why](first.slot, first.tie.next),
            ),
        ],
      }),
    );
  if (next)
    rows.push(
      rowOf(words, next, { step: "then", name: `${w.pair(2)} ${next.slot}` }),
    );
  return rows.filter((row) => row !== null);
}

/** With one: the steps the base's way would have made quicker. */
function reviewRows(
  advice: Extract<Advice, { kind: "review" }>,
  words: Text,
): Row[] {
  const w = words.advice;
  const rows = advice.steps.map((step) => {
    // A cross that takes a pair with it is an X-cross, and is called one.
    const cross = step.step === "cross" && step.uses !== "xcross";
    const name =
      step.step === "pair"
        ? w.pair(step.number ?? 1)
        : cross
          ? w.cross
          : step.step === "cross" || step.step === "xcross"
            ? w.xcross
            : w[step.step];
    return rowOf(words, step.better, {
      step: step.step,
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
        name: w.pair(advice.pseudo.number),
        facts: [w.pseudo],
      }),
    );
  return rows;
}

const wordsOf = (moves: string) => moves.split(/\s+/).filter(Boolean);

/** Moves in cells of one width, the same number to a line in every row (alg-cells.ts). */
function Cells({ moves }: { moves: string }) {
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
function Rows({ rows, words }: { rows: Row[]; words: Text }) {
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
  const cells = useAlgCells(list, {
    signs: Math.max(2, ...all.flatMap(wordsOf).map((move) => move.length)),
    rows: rows.map((row) => wordsOf(row.moves).length).filter((n) => n > 0),
    setups: [],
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
                  data-bottom={row.held.bottom}
                  aria-hidden="true"
                />
              )}
            </span>
            {row.moves ? (
              <Cells moves={row.moves} />
            ) : (
              <span data-part="advice-moves">{w.alreadySolved}</span>
            )}
            <span data-part="advice-cost" data-saves={row.saves || undefined}>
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
            {row.length ? (
              <button
                type="button"
                data-part="advice-row"
                data-action="advice-row"
                aria-expanded={open === n}
                aria-controls={open === n ? `${id}-${n}` : undefined}
                onClick={() => setOpen(open === n ? null : n)}
              >
                {face}
                <Chevron down />
              </button>
            ) : (
              <p data-part="advice-row">{face}</p>
            )}
            {open === n && (
              <div id={`${id}-${n}`} data-part="advice-detail">
                <p data-part="advice-row" data-way="facts">
                  <span data-part="advice-label">{row.length}</span>
                  <span data-part="advice-facts">{row.facts}</span>
                  <span data-part="advice-cost">{row.time}</span>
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
