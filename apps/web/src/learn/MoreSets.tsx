import { holdingFaces } from "@cubehaus/cube/holding";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { AppView } from "../app-state";
import { nameHere } from "../navigation";
import { Held } from "../screens/case-picture";
import { TopRow } from "../screens/TopRow";
import { useEscapeBack, WayBack } from "../screens/WayBack";
import type { Text } from "../text";
import type { TrainSet } from "../train-state";
import { SETS } from "../trainers/practice-stack";
import { type Section, setSections } from "./exercise-list";
import type { App } from "./read";
import { useRowBack } from "./row-back";
import { SetTile, useWidgetSet } from "./SetTile";
import { learnWords } from "./words";

/** The sets of one puzzle, under its name. */
export const SetsOf = ({
  section,
  widget,
  words,
}: {
  section: Section;
  widget: ReturnType<typeof useWidgetSet>;
  words: Text;
}) => (
  <section data-part="puzzle-sets" data-section={section.id}>
    <h2>{section.name}</h2>
    <ul data-row="">
      {section.entries.map((entry) => (
        <SetTile
          key={entry.id}
          id={entry.id}
          set={entry.set as TrainSet}
          route={entry.route}
          name={entry.name}
          widget={widget}
          words={words}
        />
      ))}
    </ul>
  </section>
);

/**
 * Every set beside the solve's own (DESIGN.md section 14c, *More sets*), by puzzle: one
 * press from Practice, so its first screen is not a list of all there is.
 */
export function Sets({
  app,
  view,
  words,
}: {
  app: App;
  view: AppView;
  words: Text;
}) {
  const t = learnWords[view.settings.language === "ru" ? "ru" : "en"];
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );
  const widget = useWidgetSet(app);
  const room = useRef<HTMLElement>(null);
  useRowBack(room);
  useEscapeBack();
  useLayoutEffect(() => {
    if (location.hash === SETS) nameHere(t.moreSets);
  }, [t]);
  return (
    <Held.Provider value={faces}>
      <main ref={room} data-part="sets" data-look="page" data-no-timer="">
        <TopRow data-part="part-way">
          <WayBack data-action="train-close" />
        </TopRow>
        <h1>{t.moreSets}</h1>
        <div data-part="practice-puzzles">
          {setSections(
            words,
            view.settings.hiddenMenus,
            view.current?.event,
          ).map((section) => (
            <SetsOf
              key={section.id}
              section={section}
              widget={widget}
              words={words}
            />
          ))}
        </div>
      </main>
    </Held.Provider>
  );
}
