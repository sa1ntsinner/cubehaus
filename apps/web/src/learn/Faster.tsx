import type { TrainSet } from "../train-state";
import { exercisesOf } from "../trainers/exercises";
import type { TrainerWords } from "../trainers/words";
import { Glyph } from "./Glyph";
import type { Know } from "./know";

/**
 * What stands under F2L's cases, on its own page and beside the layers alike. All but the
 * first compare ways to put a pair in: for a person who has half the pairs.
 */
export const f2lFaster = (
  t: TrainerWords,
  set: TrainSet,
  fluent: boolean,
  knows: readonly Know[],
) => [
  { id: "cube", route: `#/trainers/${set}/practice`, name: t.way.cube },
  ...(fluent ||
  knows.filter((each) => each === "known").length * 2 >= knows.length
    ? exercisesOf("f2l", t)
    : []),
];

/** What makes a part faster: rows of one plate, each a door. */
export function Faster({
  of,
}: {
  of: readonly { id: string; route: string; name: string }[];
}) {
  return (
    <ul data-part="faster">
      {of.map((each) => (
        <li key={each.id}>
          <a href={each.route} data-exercise={each.id}>
            {each.name}
            <Glyph name="on" />
          </a>
        </li>
      ))}
    </ul>
  );
}
