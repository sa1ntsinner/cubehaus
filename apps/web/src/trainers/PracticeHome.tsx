import type { ComponentProps } from "react";
import type { MenuId } from "../menu-visibility";
import { Held } from "../screens/case-picture";
import { SetPicture } from "../screens/set-pictures";
import type { TrainSet } from "../train-state";
import { exerciseName, exercisesOf, stageName, stagesOf } from "./exercises";
import { lastPractice } from "./practice-start";
import { StagePicture } from "./stage-pictures";
import type { TrainerWords } from "./words";

/** A set's name without its puzzle: `2×2 CLL` is CLL, since only one puzzle has it. */
const bareName = (name: string) => name.replace(/^\d×\d /, "");

/**
 * What a further set is called here, under its picture's own puzzle: the puzzle's name
 * stays only where two puzzles share the set's (OLL, L2C, L2E).
 */
function shortName(name: string, all: readonly string[]): string {
  const bare = bareName(name);
  const shared =
    bare === "OLL" || all.filter((n) => bareName(n) === bare).length > 1;
  return shared ? name : bare;
}

type Stage = ComponentProps<typeof StagePicture>["stage"];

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
  return (
    <Held.Provider value={faces}>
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
              <StagePicture stage={id as Stage} faces={faces} />
            </span>
            <h2>{stageName(id, t)}</h2>
            <ul>
              {exercisesOf(id, t, hidden).map((each, _, all) => (
                <li key={each.id}>
                  <a
                    href={each.route}
                    data-action="trainer"
                    data-trainer={id}
                    data-exercise={each.id}
                  >
                    {id === "more" && <SetPicture set={each.id as TrainSet} />}
                    {id === "slow"
                      ? t.s.atTempo
                      : id === "more"
                        ? shortName(
                            each.name,
                            all.map((e) => e.name),
                          )
                        : each.name}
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
    </Held.Provider>
  );
}
