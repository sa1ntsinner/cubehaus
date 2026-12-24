import { holdingFaces } from "@cubehaus/cube/holding";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { AppView } from "../app-state";
import { nameHere } from "../navigation";
import { Held } from "../screens/case-picture";
import { WayBack } from "../screens/WayBack";
import { textFor } from "../text";
import { exercisesOf } from "../trainers/exercises";
import { trainerWords } from "../trainers/words";
import { saying } from "./cross-picture";
import { Faster } from "./Faster";
import { manyMarked, markMany } from "./keep";
import type { Know, Said } from "./know";
import { PartTools, usePartKeys } from "./PartTools";
import { noteOpened } from "./part-place";
import { CROSS_SET, CROSS_STEPS, type CrossStep, stepMoves } from "./parts";
import { CubePicture } from "./pictures";
import { type App, readSets, useRead } from "./read";
import { readSteps } from "./standing";
import { type LearnWords, learnWords } from "./words";

/** One cross a step is known by, that many moves from made. */
const SHOWN: Record<CrossStep, string> = {
  "cross-3": "F2 R' D",
  "cross-4": "L' F2 R D'",
  "cross-5": "R2 F L' D R",
  "cross-6": "B2 L F' R D2 F",
  "cross-blind": "",
};

/** The steps made with the eyes open: what a person who makes a cross has. */
const SEEING = CROSS_STEPS.filter((step) => stepMoves(step) !== null);

/**
 * The cross (DESIGN.md section 14c): it is understood and not memorised, so its part is
 * five steps, each a cross a move further away and the last one with the eyes closed.
 */
export function CrossPart({
  app,
  view,
  route,
}: {
  app: App;
  view: AppView;
  route: string;
}) {
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = learnWords[language];
  const [steps, reread] = useRead(app, view, "cross", () =>
    readSteps(app, view),
  );
  const [over, setOver] = useState<Know | null>(null);
  useEffect(() => noteOpened("cross", false), []);
  const marked = manyMarked(app, CROSS_SET);
  const words = textFor(language);
  const keys = usePartKeys(words, t);
  useLayoutEffect(() => {
    if (location.hash === route) nameHere(t.part.cross);
  }, [route, t]);
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );
  const knows = CROSS_STEPS.map((step) => ({
    step,
    know:
      (SEEING.includes(step) ? over : null) ??
      steps?.get(step) ??
      ("new" as Know),
  }));
  const seeing = knows
    .filter(({ step }) => SEEING.includes(step))
    .map(({ know }) => know);
  return (
    <Held.Provider value={faces}>
      <main
        data-part="train"
        data-look="page"
        data-no-timer=""
        data-mode="learn"
        data-set="cross"
      >
        <div data-part="train-learn">
          <section data-part="train-cases">
            <header data-part="part-head">
              <div data-part="part-way">
                <WayBack data-action="train-close" />
                <PartTools t={t} onKeys={keys.show} />
              </div>
              <div data-part="part-title">
                <h1>{t.part.cross}</h1>
              </div>
            </header>
            <StepTiles steps={knows} t={t} />
            <section data-part="train-group" data-speed="">
              <h2 data-part="train-group-name">{t.faster}</h2>
              <Faster
                of={exercisesOf("cross", trainerWords[language])
                  // With the eyes closed it is a step, over these.
                  .filter((each) => each.id !== "cross")}
              />
            </section>
            {(marked || seeing.some((know) => know !== "known")) && (
              <div data-part="wall-foot">
                <div data-part="mark-many">
                  {marked && <p role="status">{t.crossKnown}</p>}
                  <button
                    type="button"
                    data-look="plate"
                    data-size="compact"
                    data-action={marked ? "know-undo" : "cross-known"}
                    onClick={() => {
                      if (marked) {
                        void marked.undo().then(() => {
                          setOver(null);
                          reread();
                        });
                        return;
                      }
                      setOver("known");
                      void readSets(app, view, [CROSS_SET]).then((sets) => {
                        const own = sets.get(CROSS_SET);
                        markMany(app, CROSS_SET, CROSS_SET, SEEING, "known", {
                          said: own?.said ?? new Map<string, Said>(),
                          inTurn: new Set(),
                        });
                        reread();
                      });
                    }}
                  >
                    {marked ? t.undo : t.crossMade}
                  </button>
                </div>
              </div>
            )}
            <footer data-part="part-foot">
              <a
                href="#/train/cross/drill"
                data-look="plate"
                data-weight="primary"
                data-action="part-go"
              >
                {seeing.every((know) => know === "known")
                  ? t.practise(t.part.cross.toLowerCase())
                  : seeing.every((know) => know === "new")
                    ? t.learn.cross
                    : t.goOn.cross}
              </a>
            </footer>
          </section>
        </div>
      </main>
      {keys.sheet}
    </Held.Provider>
  );
}

/** The cross's steps, each as far as it is known. */
export function StepTiles({
  steps,
  t,
}: {
  steps: readonly { step: CrossStep; know: Know }[];
  t: LearnWords;
}) {
  return (
    <ol data-part="steps">
      {steps.map(({ step, know }) => {
        const moves = stepMoves(step);
        return (
          <li key={step}>
            <a
              href={
                moves === null
                  ? "#/trainers/cross/practice/cross"
                  : `#/train/cross/drill/${step}`
              }
              data-know={know}
              data-step={step}
              aria-label={`${t.step(moves)}, ${t.know[know]}`}
            >
              <CubePicture stickers={saying(SHOWN[step])} know={know} small />
              <span>{t.step(moves)}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
