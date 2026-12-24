import { SetPicture } from "../screens/set-pictures";
import { parseTrainersRoute, tabOf } from "../trainers/route";
import { StagePicture } from "../trainers/stage-pictures";

/** The picture an exercise is known by: its set's case, or the step of the solve it is of. */
export function ExercisePicture({
  route,
  faces,
}: {
  route: string;
  faces: Record<string, string>;
}) {
  const { id, set } = parseTrainersRoute(route);
  const tab = tabOf(id);
  if (set) return <SetPicture set={set} />;
  return (
    <StagePicture
      stage={
        tab === "coll" || tab === "xcross" || tab === "pair" ? "more" : tab
      }
      faces={faces}
    />
  );
}
