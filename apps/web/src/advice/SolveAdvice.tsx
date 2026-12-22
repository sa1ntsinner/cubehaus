import type { Style } from "@cubehaus/algs/base";
import {
  type CrossFace,
  crossColourOfFace,
  faceOfCrossColour,
  type Solve,
} from "@cubehaus/core";
import type { FaceLetter } from "@cubehaus/cube/holding";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppState, AppView } from "../app-state";
import { Chevron } from "../screens/Chevron";
import { coloursInPlay, type Settings } from "../settings";
import type { Text } from "../text";
import { ESTIMATE_DIGITS, secondsText } from "../trainers/f2l-base";
import { type Hand, isHand } from "../trainers/route";
import { useStored } from "../trainers/shared";
import { adviceKey, adviceNow, advise } from "./advice-client";
import { crossOrder } from "./cross-order";
import type { Advice, StepAdvice, Tie, Way } from "./solve-advice";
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
 * stop, so its window shows the summary in its first frame. One-handed solves wait for
 * their window, which knows the hand.
 */
export function warmAdvice(solve: Solve, settings: Settings) {
  if (solve.event !== "333" || !advisable(solve, settings)) return;
  const request = requestFor(solve, settings, "fast");
  setTimeout(() => {
    advise(adviceKey(solve.id, request), request).catch(() => undefined);
  }, 600);
}

/**
 * "Better options" in the solve window (DESIGN.md section 8b): what the algorithm base
 * would have done, worked out off the page's thread. Closed it is one line of a fixed
 * height, the same while it works and when it is done (build 81: lines coming in under
 * the plates moved them from under a finger): its title and the steps that have a line,
 * or "Clean solve". A tap or Enter opens the lines in place, and the window remembers
 * the choice for later solves (Settings: `adviceOpen`, closed at first).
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
  settings: Pick<Settings, "holding" | "crossColours" | "adviceOpen">;
  words: Text;
}) {
  const w = words.advice;
  const heading = useId();
  const linesId = useId();
  const closed = useClosedLines();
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
  const request = useMemo(
    () => requestFor({ scramble, solution }, settings, style),
    [scramble, solution, settings, style],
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
  const steps =
    advice?.kind === "plan" ? (
      <PlanLines advice={advice} words={words} />
    ) : advice?.kind === "review" &&
      (advice.steps.length > 0 || advice.pseudo) ? (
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
    ) : null;
  const clean =
    advice?.kind === "review" && advice.steps.length === 0 && !advice.pseudo;
  const summary = !advice
    ? w.working
    : advice.kind === "none"
      ? w.unreadShort
      : clean
        ? w.clean
        : summaryOf(advice, w);
  const open = steps !== null && settings.adviceOpen;
  const head = (
    <>
      <span data-part="advice-title">{w.title}</span>
      <span data-part="advice-summary" data-clean={clean ? "" : undefined}>
        {summary}
      </span>
    </>
  );
  return (
    <section
      data-part="solve-advice"
      data-state={advice ? advice.kind : "working"}
      data-lines={closed.count > 1 ? closed.count : undefined}
      data-open={open ? "" : undefined}
      aria-labelledby={heading}
      aria-busy={advice ? undefined : true}
    >
      <h2 id={heading} ref={closed.row}>
        {steps ? (
          <button
            type="button"
            data-action="advice-open"
            aria-expanded={open}
            aria-controls={open ? linesId : undefined}
            onClick={() => void app.setSetting("adviceOpen", !open)}
          >
            {head}
            <span data-part="advice-fold">
              <Chevron down />
            </span>
          </button>
        ) : (
          <span data-part="advice-head">{head}</span>
        )}
        <span data-part="advice-probe" aria-hidden="true" ref={closed.probe}>
          {longestSummaries(w).map((each) => (
            <span key={each}>{each}</span>
          ))}
        </span>
      </h2>
      {open && <div id={linesId}>{steps}</div>}
    </section>
  );
}

/**
 * Every summary the closed line can hold at its longest: the advice that comes later
 * never says more than one of these.
 */
function longestSummaries(w: Text["advice"]) {
  const n = w.names;
  return [
    w.working,
    w.unreadShort,
    w.clean,
    [n.cross, n.xcross, n.pairs].join(", "),
    [n.cross, n.pairs, n.oll, n.pll].join(", "),
    [n.xcross, n.pairs, n.oll, n.pll].join(", "),
  ];
}

/**
 * How many lines the closed line is tall, from the text size and the width alone, never
 * from the advice: one where the longest summary fits beside the title, else the title on
 * a line and the summary under it, on as many lines as the longest needs. So it is one
 * height while it works and when it is done, and its words are never cut.
 */
function useClosedLines() {
  const row = useRef<HTMLHeadingElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [count, setCount] = useState(1);
  useLayoutEffect(() => {
    const h2 = row.current;
    const words = probe.current;
    if (!h2 || !words) return;
    const measure = () => {
      const head = h2.firstElementChild;
      const title = h2.querySelector<HTMLElement>('[data-part="advice-title"]');
      if (!(head instanceof HTMLElement) || !title) return;
      const gap = Number.parseFloat(getComputedStyle(head).columnGap) || 0;
      // The chevron's room is kept whether or not it is there.
      const fold = FOLD + gap;
      const longest = Math.max(
        0,
        ...[...words.children].map(
          (each) => (each as HTMLElement).offsetWidth + 1,
        ),
      );
      const { paddingLeft, paddingRight } = getComputedStyle(head);
      const room =
        h2.clientWidth -
        (Number.parseFloat(paddingLeft) || 0) -
        (Number.parseFloat(paddingRight) || 0);
      setCount(
        title.offsetWidth + gap + longest + fold <= room
          ? 1
          : 1 + Math.ceil(longest / Math.max(1, room - fold)),
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(h2);
    // The face loading late changes the words' widths, not the row's.
    watch.observe(words);
    return () => watch.disconnect();
  }, []);
  return { row, probe, count };
}

/** The chevron's width (solve-advice.css). */
const FOLD = 16;

/** The closed line's list: the steps that have a line, `cross, PLL`. */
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

function PlanLines({
  advice,
  words,
}: {
  advice: Extract<Advice, { kind: "plan" }>;
  words: Text;
}) {
  const w = words.advice;
  const { cross, xcross, first, next } = advice;
  const order = crossOrder(advice);
  const crossLine = cross && (
    <Line
      step="cross"
      label={w.crossOn(
        colourName(words, cross.colour),
        colourName(words, cross.front),
      )}
      way={cross}
      words={words}
    />
  );
  // Leading, the xcross counts its turns over the cross shown; after it, over its own colour's.
  const over =
    xcross &&
    (order === "cross" || !cross
      ? xcross.turns - xcross.crossTurns
      : xcross.turns - cross.turns);
  const xcrossLine = xcross && over !== null && (
    <Line
      step="xcross"
      label={w.xcrossOn(colourName(words, xcross.colour), xcross.slot)}
      way={xcross}
      words={words}
      note={
        order === "xcross-only" || over <= 0
          ? w.xcrossFree(xcross.slot)
          : w.xcrossThere(w.moves(over), xcross.slot)
      }
    />
  );
  return (
    <ul data-part="advice-lines">
      {order === "cross" ? (
        <>
          {crossLine}
          {xcrossLine}
        </>
      ) : (
        <>
          {xcrossLine}
          {order === "xcross-first" && cross && (
            <li data-step="cross-alone">
              <span data-part="advice-label">
                {w.crossAlone(colourName(words, cross.colour))}
              </span>
              <span data-part="advice-moves">{cross.moves}</span>
            </li>
          )}
        </>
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
          also={first.tie ? tieLine(w, first.slot, first.tie) : undefined}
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

/** `FR or BR: same time; FR leaves BL's pair joined`. */
function tieLine(w: Text["advice"], first: string, tie: Tie) {
  return w.sameTime(first, tie.other, w.tieWhy[tie.why](first, tie.next));
}

function Line({
  step,
  label,
  way,
  words,
  mine,
  note,
  also,
}: {
  step: string;
  label: string;
  way: Way;
  words: Text;
  mine?: Way;
  note?: string | undefined;
  /** A second note on a line of its own (the first pair's "same time" reason). */
  also?: string | undefined;
}) {
  const w = words.advice;
  const digits = ESTIMATE_DIGITS;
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
      {also && <span data-part="advice-note">{also}</span>}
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
