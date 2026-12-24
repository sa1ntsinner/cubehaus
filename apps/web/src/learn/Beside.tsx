import { useMemo } from "react";
import type { AppView } from "../app-state";
import { isGrouped, loadPlainSet } from "../screens/grouped-sets";
import type { Text } from "../text";
import { groupMember } from "../train-state";
import { exercisesOf } from "../trainers/exercises";
import { caseRoute, listRoute } from "../trainers/practice-stack";
import { trainerWords } from "../trainers/words";
import { pictureNow } from "./algs";
import { StepTiles } from "./CrossPart";
import { Faster, f2lFaster } from "./Faster";
import { Glyph } from "./Glyph";
import { HeldFor } from "./held-for";
import type { Know } from "./know";
import { IdeaTiles } from "./Part";
import {
  CROSS_STEPS,
  type CrossStep,
  IDEAS,
  ideaKnow,
  type PartId,
} from "./parts";
import { KnowPicture } from "./pictures";
import { loadCases, type SetCases } from "./plan";
import { type App, readSets, useRead } from "./read";
import { wallGroups } from "./sets";
import { readSteps } from "./standing";
import type { LearnWords } from "./words";

type Read =
  | { part: "cross"; steps: ReadonlyMap<CrossStep, Know> }
  | {
      part: Exclude<PartId, "cross">;
      of: SetCases;
      know(id: string): Know;
      ideas: readonly Know[];
      fluent: boolean;
    };
async function readBeside(
  app: App,
  view: AppView,
  part: PartId,
): Promise<Read> {
  if (part === "cross") return { part, steps: await readSteps(app, view) };
  const mine = (await readSets(app, view, [part])).get(part);
  const of = isGrouped(part)
    ? null
    : await loadCases(app, part, mine?.tries ?? []);
  const know = mine?.know;
  return {
    part,
    of: of ?? {
      set: part,
      cases: await loadPlainSet(part),
      choices: {},
      own: new Set(),
      labels: new Map(),
      cross: null,
    },
    know: (id) => know?.of(id) ?? "new",
    ideas:
      part === "f2l" && know ? IDEAS.map((idea) => ideaKnow(idea, know)) : [],
    fluent: mine?.fluent ?? false,
  };
}

/**
 * Beside the layers on a wide screen (DESIGN.md section 14c): what the chosen part holds,
 * as its own page has it. A case, an idea or a step opens from here.
 */
export function PartBeside({
  app,
  view,
  words,
  part,
  t,
}: {
  app: App;
  view: AppView;
  words: Text;
  part: PartId;
  t: LearnWords;
}) {
  const language = words.language === "ru" ? "ru" : "en";
  const [read] = useRead(app, view, `beside/${part}`, () =>
    readBeside(app, view, part),
  );
  const groups = useMemo(
    () =>
      read && read.part !== "cross"
        ? wallGroups(read.part, read.of.cases, language === "ru", t)
        : [],
    [read, language, t],
  );
  const tr = trainerWords[language];
  const faster = read && (
    <section data-part="train-group" data-speed="">
      <h3 data-part="train-group-name">{t.faster}</h3>
      <Faster
        of={
          read.part === "f2l"
            ? f2lFaster(
                tr,
                "f2l",
                read.fluent,
                read.of.cases.map((c) => read.know(c.id)),
              )
            : exercisesOf(part, tr).filter((each) => each.id !== "cross")
        }
      />
    </section>
  );
  return (
    <HeldFor
      holding={view.settings.holding}
      set={part}
      cross={read && read.part !== "cross" ? read.of.cross : null}
    >
      <section data-part="part-beside" data-of={part}>
        <h2>
          <a href={listRoute(part)} data-action="part-open">
            {t.part[part]}
            <Glyph name="on" />
          </a>
        </h2>
        {read?.part === "cross" ? (
          <>
            <StepTiles
              steps={CROSS_STEPS.map((step) => ({
                step,
                know: read.steps.get(step) ?? "new",
              }))}
              t={t}
            />
            {faster}
          </>
        ) : read ? (
          <>
            {read.ideas.length > 0 && (
              <section data-part="train-group">
                <h3 data-part="train-group-name">{t.ideasTitle}</h3>
                <IdeaTiles
                  ideas={IDEAS.map((idea, i) => ({
                    idea,
                    know: read.ideas[i] ?? "new",
                  }))}
                  cases={read.of.cases}
                  t={t}
                />
              </section>
            )}
            {groups.map((group) => (
              <section key={group.id} data-part="train-group">
                {group.name && (
                  <h3 data-part="train-group-name">{group.name}</h3>
                )}
                <ul data-part="train-case-list">
                  {group.cases.map((c) => {
                    const know = read.know(c.id);
                    const label = read.of.labels.get(c.id) ?? c.label;
                    return (
                      <li key={c.id} data-case-id={c.id}>
                        <a
                          href={caseRoute(read.of.set, null, c.id)}
                          data-know={know}
                          aria-label={`${label}, ${t.know[know]}`}
                        >
                          <KnowPicture
                            set={read.of.set}
                            c={c}
                            stickers={pictureNow(
                              read.of.set,
                              c,
                              read.of.choices,
                            )}
                            know={know}
                            small
                          />
                          <span data-part="tile-name" aria-hidden="true">
                            {read.of.set === "pll" ? label : groupMember(label)}
                          </span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {faster}
          </>
        ) : null}
      </section>
    </HeldFor>
  );
}
