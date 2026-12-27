import { holdingFaces } from "@cubehaus/cube/holding";
import {
  Fragment,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
import type { TrainSet } from "../train-state";
import {
  listRoute,
  SECTIONS,
  SETS,
  type SectionId,
  sectionRoute,
} from "../trainers/practice-stack";
import { trainerWords } from "../trainers/words";
import { ExercisePicture } from "./ExercisePicture";
import { exerciseSections, setSections } from "./exercise-list";
import { Glyph } from "./Glyph";
import { type Going, goOnRoute, goOnWord, readGoing } from "./go-on";
import { KeysSheet } from "./KeysSheet";
import { SetsOf } from "./MoreSets";
import { showAll } from "./Part";
import { KeysButton } from "./PartTools";
import { PARTS, type PartId } from "./parts";
import { PartBlock } from "./pictures";
import { type App, readAhead, useRead } from "./read";
import { EVERYTHING } from "./routes";
import { leaveByRow, useRowBack } from "./row-back";
import { useWidgetSet } from "./SetTile";
import type { Standings } from "./standing";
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

const homeKey = (view: AppView) =>
  `home/${view.settings.language === "ru" ? "ru" : "en"}`;
/** A finger is down on Practice's picture: what its first screen shows is read already. */
export const homeAhead = (app: App, view: AppView) =>
  readAhead(view, homeKey(view), () => readGoing(app, view));

/**
 * Practice (DESIGN.md section 14c) in two sections: the solve and its sets, with one
 * filled button that goes on with the set tried last, and the exercises of no set. It
 * opens where it was left, the first time on the sets.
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
  const [read] = useRead(app, view, homeKey(view), () => readGoing(app, view));
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );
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
        <TopRow data-part="part-way">
          <WayBack data-action="train-close" />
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
        <h1>{t.title}</h1>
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
            <Exercises {...props} />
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

/**
 * The solve's four parts and the way to every other set. Whoever times another puzzle has
 * that puzzle's sets first.
 */
function Learning({
  read,
  app,
  t,
  words,
  view,
  hidden,
}: { read: Going; app: App } & Shared) {
  const { standing, expert, go } = read;
  const widget = useWidgetSet(app);
  const parts = PARTS.filter(
    (part) => part === "cross" || !hidden.includes(part),
  );
  const timed = view.current?.event;
  const all = setSections(words, hidden, timed);
  const first = all.find(({ id }) => id === timed && id !== "333");
  return (
    <>
      <div data-part="learning">
        {first && <SetsOf section={first} widget={widget} words={words} />}
        <div data-part="solve-parts">
          {first && <h2>{words.train.puzzles["333"]}</h2>}
          {expert ? (
            <Row name={t.title} part="practice-parts">
              {parts.map((part) => (
                <Cell
                  key={part}
                  href={listRoute(part)}
                  word={t.part[part]}
                  hook={{ "data-solve-part": part }}
                >
                  <PartBlock part={part} share={standing.share[part]} />
                </Cell>
              ))}
            </Row>
          ) : (
            <Tower
              parts={parts}
              standing={standing}
              now={"part" in go && go.kind !== "practise" ? go.part : null}
              t={t}
            />
          )}
        </div>
      </div>
      <footer data-part="part-foot">
        {all.some((section) => section !== first) && (
          <a href={SETS} data-look="plate" data-action="practice-sets">
            {t.moreSets}
          </a>
        )}
        <a
          href={goOnRoute(go)}
          data-look="plate"
          data-weight="primary"
          data-action="practice-go"
        >
          {goOnWord(go, t, words)}
        </a>
      </footer>
    </>
  );
}

/** What is trained apart from any set, each by a picture of what it is about. */
function Exercises({ t, language, hidden, faces }: Shared) {
  return (
    <div data-part="practice-exercises">
      {exerciseSections(t, trainerWords[language], hidden).map((section) => (
        <section key={section.id} data-section={section.id}>
          {section.name && <h2>{section.name}</h2>}
          <Row name={section.name || t.section.exercises} part="exercise-tiles">
            {section.entries.map((entry) => (
              <Cell
                key={entry.id}
                href={entry.route}
                word={entry.name}
                hook={{ "data-exercise": entry.id }}
              >
                <ExercisePicture id={entry.id} faces={faces} />
              </Cell>
            ))}
          </Row>
        </section>
      ))}
    </div>
  );
}

/** The four parts as they stand on one another; the one to learn now is lit. */
function Tower({
  parts,
  standing,
  now,
  t,
}: {
  parts: readonly PartId[];
  standing: Standings;
  /** Null when all of it is known. */
  now: PartId | null;
  t: LearnWords;
}) {
  return (
    <ul
      data-part="tower"
      data-none-lit={now !== null && parts.includes(now) ? undefined : ""}
    >
      {[...parts].reverse().map((part) => (
        <li key={part} data-now={part === now ? "" : undefined}>
          <a
            href={listRoute(part)}
            data-solve-part={part}
            aria-current={part === now ? "step" : undefined}
          >
            <PartBlock part={part} share={standing.share[part]} />
            <span>{t.part[part]}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

const Row = ({
  name,
  part,
  children,
}: {
  name: string;
  part: string;
  children: ReactNode;
}) => (
  <ul data-part={part} data-row="" aria-label={name}>
    {children}
  </ul>
);
const Cell = ({
  href,
  word,
  hook,
  children,
}: {
  href: string;
  word: string;
  hook: Record<`data-${string}`, string>;
  children: ReactNode;
}) => (
  <li>
    <a href={href} {...hook}>
      <span data-part="cell-picture">{children}</span>
      <span data-part="cell-word">
        {word.split(" ").map((each, i) => (
          <Fragment key={each}>
            {i > 0 && " "}
            <span>{each}</span>
          </Fragment>
        ))}
      </span>
    </a>
  </li>
);
