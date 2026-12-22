import type { CrossReport, InspectionCheck } from "@cubehaus/coach";
import {
  type CrossFace,
  crossColourOfFace,
  type SplitPart,
} from "@cubehaus/core";
import type { Face } from "@cubehaus/cube";
import { useEffect, useMemo, useState } from "react";
import type { AppView } from "../app-state";
import { withoutMoves } from "../coach/engine";
import { trainingFrom } from "../coach/training";
import type { Text } from "../text";
import { ESTIMATE_DIGITS, secondsText } from "../trainers/f2l-base";
import {
  type AdviceView,
  type CoachContext,
  capital,
  levelTimes,
  type Row,
  Rows,
  summaryOf,
  withLevel,
} from "./SolveAdvice";

/** What a person knows of a cross without its moves: its colour and how long it was. */
export type CrossCount = { colour: Face; moveCount: number };

// A solve has no field for it, so it lasts as long as the page does.
const counts = new Map<string, CrossCount>();

export function useCrossCount(id: string) {
  const [, changed] = useState(0);
  return [
    counts.get(id) ?? null,
    (count: CrossCount) => {
      counts.set(id, count);
      changed((n) => n + 1);
    },
  ] as const;
}

type Answer = Awaited<ReturnType<typeof withoutMoves>>;
const NOTHING: Answer = { cross: null, inspection: null, level: null };

/**
 * The analysis of a solve nobody wrote the moves of (DESIGN.md section 8d), in the same
 * table as any other: the steps slower than the person's level, from its step times, and
 * the cross, from its colour and its count. Null where there is nothing to say, and then
 * the plate goes on asking for the moves.
 */
export function useMoveless({
  view,
  asked,
  scramble,
  splits,
  count,
  context,
  words,
}: {
  view: AppView;
  /** The solve is one to analyse and has no moves yet. */
  asked: boolean;
  scramble: string;
  splits: readonly SplitPart[] | undefined;
  count: CrossCount | null;
  context: CoachContext | null;
  words: Text;
}): AdviceView | null {
  const known = asked && (!!splits?.length || count !== null);
  const times = useMemo(
    () => (known && splits?.length ? levelTimes(view.rows) : []),
    [known, splits, view.rows],
  );
  const question = useMemo(() => {
    if (!known || !context) return null;
    const { holding, colours, style } = context;
    return {
      context: { scramble, holding, colours, style },
      ...(count ? { cross: count, plan: { colour: count.colour } } : {}),
      ...(splits ? { splits } : {}),
      times,
    };
  }, [known, context, scramble, count, splits, times]);
  const [found, setFound] = useState<{
    question: typeof question;
    answer: Answer;
  } | null>(null);
  useEffect(() => {
    if (!question) return;
    let live = true;
    withoutMoves(question).then(
      (answer) => live && setFound({ question, answer }),
      () => live && setFound({ question, answer: NOTHING }),
    );
    return () => {
      live = false;
    };
  }, [question]);
  if (!known) return null;
  if (!question || found?.question !== question)
    return {
      state: "working",
      summary: words.advice.working,
      lines: null,
      training: null,
    };
  const { cross, inspection, level } = found.answer;
  const rows = withLevel(
    cross && count ? [crossRow(cross, inspection, count, words)] : [],
    null,
    level,
    words,
  );
  if (rows.length === 0) return null;
  return {
    state: "review",
    summary: summaryOf(rows, words),
    lines: <Rows rows={rows} words={words} />,
    training: trainingFrom(null, level, cross?.finding),
  };
}

/**
 * The cross that was counted, beside the start it could have been: the one that could be
 * seen in inspection where that is worth its time, else the shortest.
 */
function crossRow(
  { finding, same }: CrossReport,
  inspection: InspectionCheck | null,
  { colour, moveCount }: CrossCount,
  words: Text,
): Row {
  const { advice: w, guide: g } = words;
  const over = finding.evidence.lossMoves;
  const seen = inspection?.better ?? null;
  const start = seen ?? (over > 0 ? finding.evidence.better : same);
  const x = start.kind === "xcross";
  const colourName =
    words.cross.name[crossColourOfFace(start.colour as CrossFace)];
  return {
    step: "cross",
    kind: x ? "xcross" : "cross",
    order: 0,
    name: x ? `${w.xcross} ${start.slots.join(" ")}` : w.cross,
    moves: start.moves,
    figure: over > 0 ? `+${w.moves(over)}` : w.moves(moveCount),
    saves: false,
    slow: over > 0,
    gain: finding.lossSeconds,
    length: w.moves(start.turns),
    facts: capital(
      [
        start.colour !== colour && g.crossOn(colourName),
        seen && g.inSight,
        over > 0 ? g.made(moveCount) : !seen && g.bestCross,
      ]
        .filter(Boolean)
        .join(", "),
    ),
    time: w.seconds(secondsText(start.seconds, ESTIMATE_DIGITS)),
    ways: [],
  };
}
