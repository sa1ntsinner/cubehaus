import type { Style } from "@cubehaus/algs/base";
import {
  type CrossFace,
  crossColourOfFace,
  faceOfCrossColour,
  type Solve,
} from "@cubehaus/core";
import type { FaceLetter } from "@cubehaus/cube/holding";
import { useEffect, useId, useMemo, useState } from "react";
import type { AppState, AppView } from "../app-state";
import { coloursInPlay, type Settings } from "../settings";
import type { Text } from "../text";
import { digitsFor, secondsText } from "../trainers/f2l-base";
import { type Hand, isHand } from "../trainers/route";
import { useStored } from "../trainers/shared";
import { adviceKey, adviceNow, advise } from "./advice-client";
import type { Advice, StepAdvice, Way } from "./solve-advice";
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

/**
 * "Better options" in the solve window (DESIGN.md section 8b): what the algorithm base
 * would have done, worked out off the page's thread. The window opens at once; the lines
 * come in when they are ready and are kept for the solve.
 */
export function SolveAdvice({
  app,
  view,
  solve,
  settings,
  words,
}: {
  app: AppState;
  view: AppView;
  solve: Solve;
  settings: Pick<Settings, "holding" | "crossColours">;
  words: Text;
}) {
  const w = words.advice;
  const heading = useId();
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
  const request = useMemo(
    () => ({
      scramble: solve.scramble,
      solution: solve.solution?.trim() || null,
      holding: settings.holding,
      colours: coloursInPlay(settings).map(
        (colour) => faceOfCrossColour(colour) as FaceLetter,
      ),
      style,
    }),
    [solve.scramble, solve.solution, settings, style],
  );
  const key = adviceKey(solve.id, request);
  const [found, setFound] = useState<{ key: string; advice: Advice } | null>(
    null,
  );
  useEffect(() => {
    // The hand is still being read: nothing asked yet.
    if (hand === null) return;
    let live = true;
    advise(key, request).then(
      (advice) => live && setFound({ key, advice }),
      () => live && setFound({ key, advice: { kind: "none" } }),
    );
    return () => {
      live = false;
    };
  }, [key, request, hand]);
  const advice = found?.key === key ? found.advice : (adviceNow(key) ?? null);
  return (
    <section
      data-part="solve-advice"
      data-state={advice ? advice.kind : "working"}
      aria-labelledby={heading}
      aria-busy={advice ? undefined : true}
    >
      <h2 id={heading}>{w.title}</h2>
      {!advice ? (
        <p data-part="advice-quiet">{w.working}</p>
      ) : advice.kind === "none" ? (
        <p data-part="advice-quiet">{w.unread}</p>
      ) : advice.kind === "plan" ? (
        <PlanLines advice={advice} words={words} />
      ) : advice.steps.length === 0 && !advice.pseudo ? (
        <p data-part="advice-clean">{w.clean}</p>
      ) : (
        <ul data-part="advice-lines">
          {advice.steps.map((step) => (
            <StepLine
              key={`${step.step}${step.number ?? ""}`}
              step={step}
              words={words}
            />
          ))}
          {advice.pseudo && (
            <Line
              step="pseudo"
              label={w.pseudo(advice.pseudo.number)}
              way={advice.pseudo}
              words={words}
            />
          )}
        </ul>
      )}
    </section>
  );
}

const colourName = (words: Text, face: FaceLetter) =>
  words.cross.name[crossColourOfFace(face as CrossFace)];

function PlanLines({
  advice,
  words,
}: {
  advice: Extract<Advice, { kind: "plan" }>;
  words: Text;
}) {
  const w = words.advice;
  const { cross, xcross, first, next } = advice;
  return (
    <ul data-part="advice-lines">
      {cross && (
        <Line
          step="cross"
          label={w.crossOn(
            colourName(words, cross.colour),
            colourName(words, cross.front),
          )}
          way={cross}
          words={words}
        />
      )}
      {xcross && (
        <Line
          step="xcross"
          label={w.xcrossOn(colourName(words, xcross.colour), xcross.slot)}
          way={xcross}
          words={words}
          note={w.xcrossThere(
            w.moves(xcross.turns - xcross.crossTurns),
            xcross.slot,
          )}
        />
      )}
      {first && (
        <Line
          step="pair"
          label={w.firstPair(first.slot)}
          way={first}
          words={words}
          note={
            first.via.length > 0 ? w.through(first.via.join(" ")) : undefined
          }
        />
      )}
      {next && (
        <li data-step="then">
          <span data-part="advice-label">{w.thenPair(next.slot)}</span>
          {next.moves ? (
            <span data-part="advice-moves">{next.moves}</span>
          ) : (
            <span data-part="advice-note">{w.alreadySolved}</span>
          )}
        </li>
      )}
    </ul>
  );
}

function Line({
  step,
  label,
  way,
  words,
  mine,
  note,
}: {
  step: string;
  label: string;
  way: Way;
  words: Text;
  mine?: Way;
  note?: string | undefined;
}) {
  const w = words.advice;
  const digits = digitsFor(mine ? [way.seconds, mine.seconds] : [way.seconds]);
  const cost = `${w.moves(way.turns)}, ${w.seconds(secondsText(way.seconds, digits))}`;
  return (
    <li data-step={step}>
      <span data-part="advice-label">{label}</span>
      <span data-part="advice-moves">{way.moves}</span>
      <span data-part="advice-cost">
        {cost}
        {mine &&
          ` · ${w.yours(w.moves(mine.turns), w.seconds(secondsText(mine.seconds, digits)))}`}
      </span>
      {note && <span data-part="advice-note">{note}</span>}
    </li>
  );
}

function StepLine({ step, words }: { step: StepAdvice; words: Text }) {
  const w = words.advice;
  const name =
    step.step === "pair"
      ? w.pair(step.number ?? 1)
      : step.step === "cross"
        ? w.cross
        : step.step === "xcross"
          ? w.xcross
          : w[step.step];
  const label =
    step.slot && step.step !== "cross" ? `${name} ${step.slot}` : name;
  const front =
    step.front && (step.step === "cross" || step.step === "xcross")
      ? w.inFront(colourName(words, step.front))
      : null;
  const note =
    step.uses === "xcross"
      ? w.xcrossNote(step.slot ?? "")
      : step.uses === "keyhole"
        ? w.keyhole
        : step.uses === "free-slot" && step.via
          ? w.through(step.via.join(" "))
          : undefined;
  return (
    <Line
      step={step.step}
      label={front ? `${label}, ${front}` : label}
      way={step.better}
      mine={step.mine}
      words={words}
      note={note}
    />
  );
}
