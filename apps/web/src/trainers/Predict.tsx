import { startOf, type TrainerCaseData } from "@cubehaus/algs/trainer";
import { holdingFaces } from "@cubehaus/cube/holding";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readAlgChoices } from "../db/alg-choices";
import { strayControl } from "../input/focus-intent";
import { type AlgChoices, myAlg } from "../train-state";
import { practiceSet } from "./algorithms";
import { LOG, predictAttempt } from "./log";
import { Preparing, useAfterLine } from "./Preparing";
import {
  CORNERS_AFTER,
  type CornerAfter,
  type PredictTask,
  predictTask,
} from "./prediction";
import { Foot, Room } from "./Round";
import { SideView } from "./SideView";
import {
  chance,
  ProgressLine,
  TEST,
  type TrainerProps,
  useAttempts,
  useFocusOn,
} from "./shared";

type Shown = PredictTask & {
  oll: TrainerCaseData;
  pll: TrainerCaseData;
  moves: string;
  /** The moves from the picture: a turn at the algorithm's head is the picture's. */
  shown: string;
  turns: number;
  shownAt: number;
};

const pick = <T,>(list: readonly T[]) =>
  list[Math.floor(chance() * list.length)] as T;

/**
 * PLL prediction (DESIGN.md section 14c): an OLL with its edges up (the seven OCLL
 * cases) from the angle the person's own algorithm for it starts, and the question what
 * the corners show once it is done: solved, headlights on one side, or none. Answered
 * with three plates or 1 2 3; the reveal shows the last layer after it and names its PLL.
 */
export function Predict({ app, view, t }: TrainerProps) {
  const { attempts, add } = useAttempts(app, view, LOG.pllPredict);
  const stored = app.storedSettings();
  const opening = view.dbState === null;
  const [sets, setSets] = useState<{
    oll: readonly TrainerCaseData[];
    pll: readonly TrainerCaseData[];
    choices: AlgChoices;
  } | null>(null);
  const [round, setRound] = useState(0);
  const [said, setSaid] = useState<CornerAfter | null>(null);
  const faces = useMemo(
    () => holdingFaces(view.settings.holding) as Record<string, string>,
    [view.settings.holding],
  );

  useEffect(() => {
    // Not before the person's own algorithms can be read: a case shown with the
    // catalogue's moves would change to another under their eyes.
    if (!stored && opening) return;
    let stale = false;
    void Promise.all([
      practiceSet("oll", stored),
      practiceSet("pll", stored),
      stored ? readAlgChoices(stored).catch(() => ({})) : {},
    ]).then(([oll, pll, choices]) => {
      if (stale) return;
      setSets({
        oll: oll.filter((c) => c.group === "cross"),
        pll,
        choices,
      });
    });
    return () => {
      stale = true;
    };
  }, [stored, opening]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for the next case.
  const drawn = useMemo<Shown | null>(() => {
    if (!sets) return null;
    const oll = pick(sets.oll);
    const pll = pick(sets.pll);
    const moves = myAlg(oll, sets.choices, "oll").moves;
    // The picture stands where the hands start, as in Algorithms (start.ts).
    const shown = startOf({ moves, auf: 0 }).moves;
    const turns = Math.floor(chance() * 4);
    return {
      ...predictTask(shown, myAlg(pll, sets.choices, "pll").moves, turns),
      oll,
      pll,
      moves,
      shown,
      turns,
      shownAt: performance.now(),
    };
  }, [sets, round]);
  const shown = useAfterLine(drawn);
  // The clock starts when the case is on the screen.
  useEffect(() => {
    if (shown) shown.shownAt = performance.now();
  }, [shown]);

  const answer = (each: CornerAfter) => {
    if (!shown || said !== null) return;
    setSaid(each);
    add(
      predictAttempt(
        {
          caseId: shown.oll.id,
          pll: shown.pll.id,
          turns: shown.turns,
          moves: shown.moves,
          said: each,
          wrong: each !== shown.answer,
          ms: performance.now() - shown.shownAt,
        },
        Date.now(),
      ),
    );
  };
  const onward = () => {
    setSaid(null);
    setRound((n) => n + 1);
  };
  const next = useFocusOn(`${round}/${said ?? ""}`);

  // 1 2 3 answer; Space or Enter goes on once answered. A control the keyboard walked to
  // keeps its own Space and Enter; one a pointer pressed gives them back (focus-intent.ts).
  const keys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  keys.current = (event) => {
    if (!shown) return false;
    if (said === null) {
      const at = ["Digit1", "Digit2", "Digit3"].indexOf(event.code);
      const each = CORNERS_AFTER[at];
      if (!each) return false;
      answer(each);
      return true;
    }
    if (event.code === "Space" || event.key === "Enter") {
      onward();
      return true;
    }
    return false;
  };
  useLayoutEffect(() => {
    function down(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const go = event.code === "Space" || event.key === "Enter";
      const stray = go ? strayControl(event.target) : null;
      if (stray) {
        if (event.key === "Enter") event.preventDefault();
        stray.blur();
      }
      const target = stray ? null : event.target;
      if (target instanceof Element) {
        if (
          target.closest(
            "input, select, textarea, [contenteditable], [data-part='choice']",
          )
        )
          return;
        if (go && target.closest("button, a[href], summary")) return;
      }
      if (keys.current(event)) event.preventDefault();
    }
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);

  if (!shown)
    return (
      <section data-part="tr-task" data-trainer="predict" data-phase="loading">
        <Preparing>{t.loading}</Preparing>
      </section>
    );

  const p = t.predict;
  const right = said !== null && said === shown.answer;
  return (
    <section
      data-part="tr-task"
      data-trainer="predict"
      data-phase={said === null ? "ask" : right ? "right" : "wrong"}
      data-test-answer={TEST ? shown.answer : undefined}
    >
      <Room>
        <div data-part="tr-look" data-after={said === null ? undefined : ""}>
          <SideView
            view={shown.view}
            faces={faces}
            label={p.before(shown.oll.label)}
          />
          {said !== null && (
            <SideView
              view={shown.after}
              faces={faces}
              label={p.after(shown.pll.label)}
            />
          )}
        </div>
        <p data-part="tr-predict-alg">
          <span data-part="tr-predict-case">{shown.oll.label}</span>{" "}
          <span data-part="tr-predict-moves">{shown.shown}</span>
        </p>
        <p data-part="tr-said" role="status">
          {said === null
            ? p.ask
            : (right ? p.right : p.wrong)(
                shown.pll.label,
                p.said[shown.answer],
              )}
        </p>
      </Room>
      {/* The three answers stay after one is given, marked as Recognise marks its
          plates: the right one in `pb`, a wrong one chosen in `error`; the others step
          back. */}
      <div data-part="tr-actions" data-look="plates">
        {CORNERS_AFTER.map((each, index) => {
          const isRight = said !== null && each === shown.answer;
          const isWrong = said !== null && !right && each === said;
          return (
            <button
              key={each}
              type="button"
              data-action="tr-predict"
              data-value={each}
              data-look="plate"
              data-right={isRight || undefined}
              data-wrong={isWrong || undefined}
              aria-keyshortcuts={said === null ? String(index + 1) : undefined}
              title={said === null ? String(index + 1) : undefined}
              disabled={said !== null && !isRight && !isWrong}
              onClick={() => answer(each)}
            >
              {p[each]}
            </button>
          );
        })}
      </div>
      {said !== null && (
        <button
          key="next"
          ref={next}
          type="button"
          data-action="tr-next"
          data-look="plate"
          data-weight="primary"
          aria-keyshortcuts="Space"
          onClick={onward}
        >
          {p.next}
        </button>
      )}
      {said === null && <p data-part="tr-keys">{p.keys}</p>}
      <Foot
        label={t.setUp}
        figures={
          attempts?.length ? (
            <ProgressLine
              attempts={attempts}
              t={t}
              say={(figures) => [
                t.rightRate(figures.rate),
                ...(figures.ms === null ? [] : [t.median(figures.ms)]),
              ]}
            />
          ) : undefined
        }
      />
    </section>
  );
}
