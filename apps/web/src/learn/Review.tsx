import { holdingFaces } from "@cubehaus/cube/holding";
import { useLayoutEffect, useMemo } from "react";
import type { AppView } from "../app-state";
import { nameHere } from "../navigation";
import { TopRow } from "../screens/TopRow";
import { useEscapeBack, WayBack } from "../screens/WayBack";
import { waysFor } from "../trainers/cube-sets";
import { GuideDoor } from "../trainers/GuideDoor";
import { type Reviewed, reviewRoute } from "../trainers/practice-stack";
import { trainerWords } from "../trainers/words";
import { DrillPicture } from "./DrillPicture";
import { learnWords } from "./words";

/**
 * The ways one set is drilled (DESIGN.md section 14c), each a picture of what it asks and
 * its name: the drill is chosen here, one level up, and not inside a drill.
 */
export function Review({ view, set }: { view: AppView; set: Reviewed }) {
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = learnWords[language];
  const tr = trainerWords[language];
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );
  const name = t.drillsOf(t.part[set]);
  useEscapeBack();
  useLayoutEffect(() => {
    if (location.hash === reviewRoute(set)) nameHere(t.part[set]);
  }, [set, t]);
  return (
    <main data-part="review" data-look="page" data-no-timer="" data-set={set}>
      <TopRow data-part="part-way">
        <WayBack data-action="train-close" />
        <GuideDoor route={`#/trainers/${set}/guide`} t={tr} />
      </TopRow>
      <h1>{name}</h1>
      <ul data-part="drills">
        {waysFor(set).map((way) => (
          <li key={way}>
            <a href={`#/trainers/${set}/practice/${way}`} data-exercise={way}>
              <DrillPicture drill={way} set={set} faces={faces} />
              <span>{tr.way[way]}</span>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
