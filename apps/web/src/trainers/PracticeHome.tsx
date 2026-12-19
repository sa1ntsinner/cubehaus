import type { MenuId } from "../menu-visibility";
import { visibleMenus } from "../menu-visibility";
import { Chevron } from "../screens/Chevron";
import { lastPractice } from "./practice-start";
import { parseTrainersRoute, stageOf, trainerIds } from "./route";
import type { TrainerId, TrainerWords } from "./words";

export function PracticeHome({
  ru,
  hidden,
  t,
  routeOf,
  weak,
  plan,
  library,
}: {
  ru: boolean;
  hidden: readonly MenuId[];
  t: TrainerWords;
  routeOf: (id: TrainerId) => string;
  weak: string;
  plan: string;
  library: string;
}) {
  const last = lastPractice(hidden);
  const parsed = last ? parseTrainersRoute(last) : null;
  const stage = parsed ? stageOf(parsed) : null;
  const resume =
    parsed &&
    ((parsed.set && t.sets.short[parsed.set]) ||
      (parsed.id === "more" && parsed.set
        ? parsed.set.toUpperCase()
        : parsed.id === "f2l" && stage
          ? `F2L · ${t.f2l.stages[stage]}`
          : parsed.id === "cross" && parsed.group === "pair"
            ? ru
              ? "Крест и первая пара"
              : "Cross and first pair"
            : parsed.way && parsed.way !== "cube"
              ? `${t.tabs[parsed.id]} · ${t.way[parsed.way]}`
              : t.tabs[parsed.id]));
  const names = {
    ...t.tabs,
    cross: ru ? "Планирование креста" : "Plan the cross",
    f2l: ru ? "Пары F2L" : "F2L pairs",
    more: ru ? "Другие наборы" : "More sets",
  };
  return (
    <>
      <h1>{ru ? "Практика" : "Practice"}</h1>
      {last && resume && (
        <a
          href={last}
          data-action="practice-resume"
          data-look="plate"
          data-weight="primary"
        >
          <span>{ru ? "Продолжить" : "Continue"}</span>
          <strong>{resume}</strong>
        </a>
      )}
      <nav
        aria-label={ru ? "Упражнения" : "Exercises"}
        data-part="practice-exercises"
      >
        {visibleMenus(trainerIds, hidden).map((id) => (
          <a
            key={id}
            href={routeOf(id)}
            data-action="trainer"
            data-trainer={id}
          >
            <span>{names[id]}</span>
            <Chevron />
          </a>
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
