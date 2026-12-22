import type { ReactNode } from "react";
import type { MenuId } from "../menu-visibility";
import {
  CaseDiagram,
  SlotDiagram,
  TwoDiagram,
} from "../scramble/TrainingDiagrams";
import { exerciseName, exercisesOf, stageName, stagesOf } from "./exercises";
import { lastPractice } from "./practice-start";
import type { TrainerId, TrainerWords } from "./words";

/** The last layer of a T perm, of a Sune and of a CLL, as Algorithms draws them. */
const PLL_T = "UUUUUUUUUBBLFRBLFFRLR";
const OLL_SUNE = "FULUUUUUBRRURBUBLULFF";
/** The cross as it is planned: its own side up, each edge on its centre. */
const CROSS = "xDxDDDxDxxFxxLxxBxxRx";
/** A pair over its open slot, the rest of the first two layers solved. */
const PAIR = "xxRxxxxFxxRxFFxFFxxxFxRRxRR";
const CLL = "ULUBFURBFRLU";

/**
 * Practice (DESIGN.md section 14c): the contents page of the trainers. Each stage of the
 * solve stands with its picture and its exercises under it, every one a single press
 * away; what was practised last waits on the plate over them.
 */
export function PracticeHome({
  ru,
  hidden,
  t,
  faces,
  weak,
  plan,
  library,
}: {
  ru: boolean;
  hidden: readonly MenuId[];
  t: TrainerWords;
  /** The colours as the person holds the cube. */
  faces?: Record<string, string> | undefined;
  weak: string;
  plan: string;
  library: string;
}) {
  const last = lastPractice(hidden);
  const pictures: Partial<Record<TrainerId, ReactNode>> = {
    cross: (
      <CaseDiagram stickers={CROSS} faces={faces} orientationOnly={false} />
    ),
    f2l: <SlotDiagram stickers={PAIR} faces={faces} />,
    pll: <CaseDiagram stickers={PLL_T} faces={faces} orientationOnly={false} />,
    oll: <CaseDiagram stickers={OLL_SUNE} faces={faces} orientationOnly />,
    more: <TwoDiagram stickers={CLL} faces={faces} />,
    slow: <Beat />,
  };
  return (
    <>
      <h1>{ru ? "Практика" : "Practice"}</h1>
      {last && (
        <a
          href={last}
          data-action="practice-resume"
          data-look="plate"
          data-weight="primary"
        >
          <span>{ru ? "Продолжить" : "Continue"}</span>
          <strong>{exerciseName(last, t)}</strong>
        </a>
      )}
      <nav
        aria-label={ru ? "Упражнения" : "Exercises"}
        data-part="practice-exercises"
      >
        {stagesOf(hidden).map((id) => (
          <section key={id} data-part="practice-stage" data-stage={id}>
            <span data-part="practice-picture" aria-hidden="true">
              {pictures[id]}
            </span>
            <h2>{stageName(id, t)}</h2>
            <ul>
              {exercisesOf(id, t, hidden).map((each) => (
                <li key={each.id}>
                  <a
                    href={each.route}
                    data-action="trainer"
                    data-trainer={id}
                    data-exercise={each.id}
                  >
                    {id === "slow" ? t.s.atTempo : each.name}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <nav
        data-part="practice-links"
        aria-label={ru ? "Мои занятия" : "My practice"}
      >
        <a href="#/weak" data-look="plate">
          {weak}
        </a>
        {!hidden.includes("today") && (
          <a href="#/today" data-look="plate">
            {plan}
          </a>
        )}
        {!hidden.includes("train") && (
          <a href="#/train" data-look="plate">
            {library}
          </a>
        )}
      </nav>
    </>
  );
}

/** The metronome: even beats, the one sounding now taller than the rest. */
const Beat = () => (
  <svg viewBox="0 0 40 40" aria-hidden="true" data-part="practice-beat">
    {[4, 12, 20, 28, 36].map((x, at) => (
      <rect
        key={x}
        x={x - 1.5}
        y={at === 2 ? 6 : 14}
        width="3"
        height={at === 2 ? 28 : 12}
        rx="1.5"
      />
    ))}
  </svg>
);
