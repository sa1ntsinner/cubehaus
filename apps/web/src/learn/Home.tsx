import { holdingFaces } from "@cubehaus/cube/holding";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AppView } from "../app-state";
import { onceInView } from "../feel/screens";
import { heldDigit } from "../input/early-key";
import { asksForKeys } from "../keys/KeyLines";
import type { MenuId } from "../menu-visibility";
import { goBack, replaceRoute } from "../navigation";
import { Held } from "../screens/case-picture";
import { Tabs } from "../screens/Tabs";
import { TopRow } from "../screens/TopRow";
import { WayBack } from "../screens/WayBack";
import type { Text } from "../text";
import {
  listRoute,
  SECTIONS,
  type SectionId,
  sectionRoute,
} from "../trainers/practice-stack";
import { trainerWords } from "../trainers/words";
import { ExercisePicture } from "./ExercisePicture";
import { exerciseSections, learnSections } from "./exercise-list";
import { type Folds, readFolds, useFolds } from "./folds";
import { Glyph } from "./Glyph";
import { Group } from "./Group";
import { type Going, goOnRoute, goOnWord, readGoing } from "./go-on";
import { KeysSheet } from "./KeysSheet";
import { showAll } from "./Part";
import { KeysButton } from "./PartTools";
import { isPart, PARTS } from "./parts";
import { PartBlock } from "./pictures";
import { type App, readAhead, useRead } from "./read";
import { EVERYTHING } from "./routes";
import { leaveByRow, useRowBack } from "./row-back";
import { SetTile, useWidgetSet } from "./SetTile";
import { type LearnWords, learnWords } from "./words";

/** The section left last, kept on the device: Practice opens where the person works. */
const LEFT = "cubehaus.practice.section";
function leftAt(): SectionId | null {
  try {
    const kept = localStorage.getItem(LEFT);
    return SECTIONS.find((section) => section === kept) ?? null;
  } catch {
    return null;
  }
}
function leaveAt(section: SectionId) {
  try {
    localStorage.setItem(LEFT, section);
  } catch {
    /* It opens where it did the first time. */
  }
}

/** Every key that can name something here before it was read. */
const NAMING = /^Digit[1-4]$/;

/** Where the person is on the path, and how the groups stand. */
type Read = Going & { folds: Folds };
const readHome = async (app: App, view: AppView): Promise<Read> => {
  const [going, folds] = await Promise.all([
    readGoing(app, view),
    readFolds(app),
  ]);
  return { ...going, folds };
};
const homeKey = (view: AppView) =>
  `home/${view.settings.language === "ru" ? "ru" : "en"}`;
/** A finger is down on Practice's picture: what its first screen shows is read already. */
export const homeAhead = (app: App, view: AppView) =>
  readAhead(view, homeKey(view), () => readHome(app, view));

/**
 * Practice (DESIGN.md section 14c) in two sections: every set there is, with one filled
 * button that goes on with the set tried last, and every exercise. It opens where it was
 * left, the first time on the sets.
 */
export function Home({
  app,
  view,
  words,
  section: named,
}: {
  app: App;
  view: AppView;
  words: Text;
  section: SectionId | null;
}) {
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = learnWords[language];
  const { hiddenMenus: hidden } = view.settings;
  const [read] = useRead(app, view, homeKey(view), () => readHome(app, view));
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );
  // When there is a way back it takes the top row and the title stands below.
  const [left] = useState(leftAt);
  const section = named ?? left ?? "learn";
  useLayoutEffect(() => leaveAt(section), [section]);
  const choose = (next: SectionId) => {
    replaceRoute(sectionRoute(next));
    window.scrollTo({ top: 0 });
  };
  const [keysOpen, setKeysOpen] = useState(false);
  // What was shown alone on a part's page is shown whole when it is opened again.
  useLayoutEffect(showAll, []);

  /** Where each key leads, whichever section is in view. */
  const doors: Record<string, string | undefined> = {
    ...Object.fromEntries(
      PARTS.map((part, i) => [`Digit${i + 1}`, listRoute(part)]),
    ),
  };
  const room = useRef<HTMLElement>(null);
  /** A key pressed before what it opens was read: pressed once it is there. */
  const early = useRef<string | null>(null);
  const ready = read !== null;
  useRowBack(room, ready || section === "exercises");
  const now = useRef({ doors, section, ready });
  now.current = { doors, section, ready };
  // The digit held on the way here is this screen's from its first frame, and so are the keys.
  useLayoutEffect(() => {
    early.current = heldDigit() ?? early.current;
  }, []);
  // It acts once the screen is read and in view, never on one still on its way.
  const waits = useRef<(() => void) | null>(null);
  const act = useCallback(() => {
    waits.current?.();
    waits.current = onceInView(() => {
      const door = early.current && now.current.doors[early.current];
      early.current = null;
      if (!door) return;
      leaveByRow(door);
      location.hash = door;
    });
  }, []);
  useLayoutEffect(() => {
    if (ready) act();
    return () => waits.current?.();
  }, [ready, act]);
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        document.querySelector("dialog[open]")
      )
        return;
      const on = event.target instanceof Element ? event.target : null;
      const open = (route: string | undefined) => {
        if (!route) return;
        event.preventDefault();
        leaveByRow(route);
        location.hash = route;
      };
      const at = now.current;
      if (asksForKeys(event)) {
        event.preventDefault();
        setKeysOpen(true);
      } else if (event.key === "Escape") goBack();
      else if (event.key === "/" || event.code === "Slash") open(EVERYTHING);
      else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        // On the row of sections it has them already (Tabs.tsx).
        if (on?.closest('[role="tablist"]')) return;
        const next =
          SECTIONS[
            SECTIONS.indexOf(at.section) + (event.key === "ArrowLeft" ? -1 : 1)
          ];
        if (!next) return;
        event.preventDefault();
        chooseRef.current(next);
      } else if (event.key === "Enter") {
        if (on?.closest("a, button")) return;
        const go = room.current?.querySelector<HTMLElement>(
          '[data-action="practice-go"]',
        );
        if (!go) return;
        event.preventDefault();
        go.click();
      } else if (NAMING.test(event.code)) {
        if (at.doors[event.code]) event.preventDefault();
        early.current = event.code;
        if (at.ready) act();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [act]);

  const props = { t, words, view, faces, language, hidden } as const;
  return (
    <Held.Provider value={faces}>
      <main
        ref={room}
        data-part="practice"
        data-look="page"
        data-no-timer=""
        data-for={read ? (read.expert ? "expert" : "learner") : undefined}
        data-section={section}
      >
        <WayBack data-action="train-close" />
        <TopRow data-part="part-way" data-title-row="">
          <h1>{t.title}</h1>
          <span data-part="run-tools">
            <KeysButton t={t} onOpen={() => setKeysOpen(true)} />
            {!hidden.includes("today") && (
              <a
                href="#/today"
                data-look="icon"
                data-action="practice-plan"
                aria-label={t.plan}
                title={t.plan}
              >
                <Glyph name="plan" />
              </a>
            )}
            <a
              href={EVERYTHING}
              data-look="icon"
              data-action="practice-find"
              aria-label={t.find}
              title={t.find}
            >
              <Glyph name="find" />
            </a>
          </span>
        </TopRow>
        <Tabs
          part="practice-sections"
          ids={SECTIONS}
          selected={section}
          label={t.title}
          name={(each) => t.section[each]}
          href={sectionRoute}
          panel="practice-section"
          choose={choose}
          item={(each) => ({ "data-section": each })}
        />
        <div
          id="practice-section"
          role="tabpanel"
          aria-label={t.section[section]}
          data-part="practice-room"
        >
          {section === "exercises" ? (
            <Exercises read={read} app={app} {...props} />
          ) : (
            read && <Learning read={read} app={app} {...props} />
          )}
        </div>
      </main>
      {keysOpen && (
        <KeysSheet
          words={words}
          t={t}
          place={section === "exercises" ? "exercises" : "home"}
          onClose={() => setKeysOpen(false)}
        />
      )}
    </Held.Provider>
  );
}

type Shared = {
  t: LearnWords;
  words: Text;
  view: AppView;
  faces: ReturnType<typeof holdingFaces>;
  language: "en" | "ru";
  hidden: readonly MenuId[];
};

/** The puzzle most people time; its sets stand open for everybody. */
const FIRST = "333";

/**
 * Every set there is, by puzzle (owner, 2026-12-28): the 3×3 open, the others by their
 * names until they are opened, and so is the puzzle of the open session. So the first
 * visit is one screen of a phone, and what the person folds or opens stays so.
 */
function Learning({
  read,
  app,
  t,
  words,
  view,
  hidden,
}: { read: Read; app: App } & Shared) {
  const widget = useWidgetSet(app);
  const { folds, fold } = useFolds(app, read.folds);
  const timed = view.current?.event;
  return (
    <>
      <div data-part="practice-puzzles">
        {learnSections(t, words, hidden).map(({ id, name, entries }) => (
          <Group
            key={id}
            id={id}
            name={name}
            folded={folds[id] ?? (id !== FIRST && id !== timed)}
            onFold={(to) => fold(id, to)}
          >
            <ul data-row="" aria-label={name}>
              {entries.map((entry) => (
                <SetTile
                  key={entry.id}
                  id={entry.id}
                  set={entry.set}
                  route={entry.route}
                  name={entry.name}
                  widget={widget}
                  words={words}
                  {...(isPart(entry.id) && {
                    hook: { "data-solve-part": entry.id },
                    children: <PartBlock part={entry.id} />,
                  })}
                />
              ))}
            </ul>
          </Group>
        ))}
      </div>
      <footer data-part="part-foot">
        <a
          href={goOnRoute(read.go)}
          data-look="plate"
          data-weight="primary"
          data-action="practice-go"
        >
          {goOnWord(read.go, t, words)}
        </a>
      </footer>
    </>
  );
}

/** Every exercise by what it trains, each by a picture of what it is about. */
function Exercises({
  read,
  app,
  t,
  words,
  language,
  hidden,
  faces,
}: { read: Read | null; app: App } & Shared) {
  const { folds, fold } = useFolds(app, read?.folds ?? {});
  return (
    <div data-part="practice-exercises">
      {exerciseSections(t, trainerWords[language], words, hidden).map(
        ({ id, name, entries, long }) => {
          const key = `exercises/${id}`;
          return (
            <Group
              key={id}
              id={id}
              name={name}
              folded={long === true && (folds[key] ?? true)}
              onFold={long && ((to) => fold(key, to))}
            >
              <ul data-row="" aria-label={name}>
                {entries.map((entry) => (
                  <SetTile
                    key={entry.id}
                    id={entry.id}
                    set={entry.set}
                    route={entry.route}
                    name={entry.name}
                    words={words}
                    hook={{ "data-exercise": entry.id }}
                  >
                    {entry.set === null ? (
                      <ExercisePicture id={entry.id} faces={faces} />
                    ) : null}
                  </SetTile>
                ))}
              </ul>
            </Group>
          );
        },
      )}
    </div>
  );
}
