import { formatTime } from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
import {
  Fragment,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AppView } from "../app-state";
import { heldDigit } from "../input/early-key";
import { asksForKeys } from "../keys/KeyLines";
import { goBack } from "../navigation";
import { Held } from "../screens/case-picture";
import { WayBack } from "../screens/WayBack";
import type { Text } from "../text";
import { caseRoute, listRoute } from "../trainers/practice-stack";
import { practicePlaces } from "../trainers/practice-start";
import { trainerWords } from "../trainers/words";
import { PartBeside } from "./Beside";
import { ExercisePicture } from "./ExercisePicture";
import { keepWordHere, wordHere } from "./entry-keep";
import { exerciseOf } from "./exercise-list";
import { Glyph } from "./Glyph";
import { HeldFor } from "./held-for";
import {
  type InHand,
  readInHand,
  readWorstTiles,
  type WorstTile,
} from "./in-hand";
import { KeysSheet } from "./KeysSheet";
import { showAll } from "./Part";
import { PartTools } from "./PartTools";
import { noteOpened } from "./part-place";
import { isExpert, nextStep, PARTS, type PartId } from "./parts";
import { KnowPicture, PartBlock } from "./pictures";
import { type App, isSwift, readAhead, useRead } from "./read";
import { EVERYTHING, WORST_ROUTE } from "./routes";
import { caseNameOf } from "./sets";
import { readStanding, type Standings } from "./standing";
import { type LearnWords, learnWords } from "./words";
import { anyWeak, readAll, worstNow } from "./worst";

/** The four exercises a person past the path has before they have used any. */
const OFFERED = [
  "#/trainers/pll/practice/attack",
  "#/trainers/xcross/practice",
  "#/trainers/coll/practice",
  "#/trainers/slow/practice",
];

/** Room for the layers and, beside them, what the chosen one holds. */
const wide = () => matchMedia("(min-width: 900px)");
const isWide = () => wide().matches;
function watchWide(change: () => void) {
  const media = wide();
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

/** The part shown beside the layers, kept with the entry: Back finds it still chosen. */
const PICKED = "cubehausPart";
const partRoute = (part: PartId) => listRoute(part);

/** The keys of the first screen lie as its rows do: digits, QWE, ASDF. */
const KEYS = ["Digit", "QWE", "ASDF"] as const;
/** Every key that can name something here, Z for the set in hand with them. */
const NAMING = /^(?:Digit[1-4]|Key[QWEASDFZ])$/;

type Read = {
  standing: Standings;
  /** Past the beginner's path, by what is known or by the solves themselves. */
  expert: boolean;
  worst: readonly WorstTile[];
  /** On the path still, with cases that are weak already. */
  weak: boolean;
  inHand: InHand | null;
};
async function readHome(app: App, view: AppView): Promise<Read> {
  const standing = await readStanding(app, view);
  const expert = isExpert(standing) || (await isSwift(view));
  const all = await readAll(app, view);
  if (!expert) {
    const weak = anyWeak(await worstNow(all));
    return { standing, expert, worst: [], weak, inHand: null };
  }
  const [worst, inHand] = await Promise.all([
    readWorstTiles(app, all),
    readInHand(app, all),
  ]);
  return { standing, expert, worst, weak: false, inHand };
}

const homeKey = (view: AppView) =>
  `home/${view.settings.language === "ru" ? "ru" : "en"}`;
/** A finger is down on Practice's picture: what its first screen shows is read already. */
export const homeAhead = (app: App, view: AppView) =>
  readAhead(view, homeKey(view), () => readHome(app, view));

/**
 * Practice (DESIGN.md section 14c): the solve itself, four parts of the cube from the
 * ground up, each coloured in as far as it is known, and one filled plate with the next
 * step. On a wide screen the chosen part's content stands beside the layers. Past the
 * beginner's path, with results to judge by, the parts stand in one row, and under them
 * what a fast solver came for: the worst cases, the set in hand and their exercises.
 */
export function Home({
  app,
  view,
  words,
}: {
  app: App;
  view: AppView;
  words: Text;
}) {
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = learnWords[language];
  const { hiddenMenus: hidden, precision } = view.settings;
  const [read] = useRead(app, view, homeKey(view), () => readHome(app, view));
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );
  const parts = PARTS.filter(
    (part) => part === "cross" || !hidden.includes(part),
  );
  const standing = read?.standing;
  const expert = read?.expert ?? false;
  const step = standing ? nextStep(standing) : null;
  const worst = read?.worst ?? [];
  const [places] = useState(() => practicePlaces(OFFERED, hidden));
  // Past the path with nothing to judge by yet: the cube whole, and the exercises.
  const work = expert && (worst.length > 0 || Boolean(read?.inHand));
  const roomy = useSyncExternalStore(watchWide, isWide);
  const [picked, setPicked] = useState<PartId | null>(
    () => PARTS.find((part) => part === wordHere(PICKED)) ?? null,
  );
  const chosen = picked ?? step?.part ?? "pll";
  const pick = (part: PartId) => {
    noteOpened(part, false);
    keepWordHere(PICKED, part);
    setPicked(part);
  };
  const beside = roomy && !work;
  const [keysOpen, setKeysOpen] = useState(false);
  // What was shown alone on a part's page is shown whole when it is opened again.
  useLayoutEffect(showAll, []);
  const wordOf = (part: PartId) =>
    !standing
      ? ""
      : standing.share[part] >= 1
        ? t.practise(
            part === "cross" ? t.part.cross.toLowerCase() : t.part[part],
          )
        : (standing.begun[part] ? t.goOn : t.learn)[part];
  const go: { href: string; word: string } | null = !standing
    ? null
    : work && worst.length > 0
      ? {
          href: WORST_ROUTE,
          word: t.practise(worst.map((each) => each.name).join(", ")),
        }
      : {
          href: `#/train/${beside ? chosen : (step?.part ?? "pll")}/drill`,
          word: wordOf(beside ? chosen : (step?.part ?? "pll")),
        };

  const room = useRef<HTMLElement>(null);
  /** A key pressed before what it opens was read and drawn: pressed once it is there. */
  const early = useRef<string | null>(null);
  const ready = standing !== undefined;
  // The digit held on the way here is this screen's from its first frame, and so are the keys.
  useLayoutEffect(() => {
    early.current = heldDigit() ?? early.current;
  }, []);
  useLayoutEffect(() => {
    if (!ready) return;
    const code = early.current;
    early.current = null;
    if (code)
      room.current?.querySelector<HTMLElement>(`[data-key="${code}"]`)?.click();
  }, [ready]);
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
      const press = (selector: string) => {
        const link = room.current?.querySelector<HTMLElement>(selector);
        // A key that names nothing here (Shift, Enter) leaves the one before it waiting.
        if (link) early.current = null;
        else if (NAMING.test(event.code)) early.current = event.code;
        if (!link) return;
        event.preventDefault();
        link.click();
      };
      if (asksForKeys(event)) {
        event.preventDefault();
        setKeysOpen(true);
      } else if (event.key === "Escape") goBack();
      else if (event.key === "/" || event.code === "Slash")
        press('[data-action="practice-find"]');
      // As from the timer: the three worst cases, whichever button runs them.
      else if (event.code === "KeyQ" && event.shiftKey)
        press(`[data-part="part-foot"] > [href="${WORST_ROUTE}"]`);
      else if (event.key === "Enter") {
        // The part chosen beside the layers still has the focus of the press that chose it.
        const on = (event.target as Element | null)?.closest?.("a, button");
        if (!on || on.matches("main[data-wide] [aria-current=step]"))
          press('[data-action="practice-go"]');
      } else press(`[data-key="${event.code}"]`);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return (
    <Held.Provider value={faces}>
      <main
        ref={room}
        data-part="practice"
        data-look="page"
        data-no-timer=""
        data-for={standing ? (work ? "expert" : "learner") : undefined}
        data-wide={standing && beside ? "" : undefined}
      >
        <header data-part="part-way">
          <WayBack data-action="train-close" />
          <PartTools t={t} onKeys={() => setKeysOpen(true)} />
        </header>
        <h1 data-heard>{t.title}</h1>
        <div data-part="practice-room">
          {!standing ? null : work ? (
            <>
              <Row name={t.title} part="practice-parts">
                {parts.map((part, i) => (
                  <Cell
                    key={part}
                    href={partRoute(part)}
                    hot={`${KEYS[0]}${i + 1}`}
                    word={t.part[part]}
                    hook={{ "data-solve-part": part }}
                  >
                    <PartBlock part={part} share={standing.share[part]} />
                  </Cell>
                ))}
              </Row>
              {worst.length > 0 && (
                <section data-part="practice-worst">
                  <h2>{t.weakCases}</h2>
                  <ul>
                    {worst.map((each, i) => (
                      <li key={`${each.set}/${each.id}`}>
                        <a
                          href={caseRoute(each.set, each.group, each.id)}
                          data-key={`Key${KEYS[1][i]}`}
                          data-case-id={each.id}
                        >
                          <HeldFor
                            holding={view.settings.holding}
                            set={each.set}
                            cross={each.cross}
                          >
                            <KnowPicture
                              set={each.set}
                              c={each.c}
                              stickers={each.stickers}
                              know="known"
                            />
                          </HeldFor>
                          <span>
                            <b>
                              {caseNameOf(
                                null,
                                { id: each.id, label: each.name },
                                words,
                              )}
                            </b>
                            {each.usual !== null && (
                              <span>
                                {formatTime(each.usual, { precision })}
                              </span>
                            )}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {read?.inHand && (
                <SetInHand of={read.inHand} t={t} words={words} />
              )}
              <Exercises
                of={places}
                t={t}
                words={words}
                language={language}
                faces={faces}
              />
            </>
          ) : (
            <>
              <Tower
                parts={parts}
                standing={standing}
                now={beside ? chosen : (step?.part ?? null)}
                t={t}
                // Beside the layers a part is chosen in place; chosen, it opens.
                onPick={beside ? pick : undefined}
              />
              {beside && (
                <PartBeside
                  key={chosen}
                  app={app}
                  view={view}
                  words={words}
                  part={chosen}
                  t={t}
                />
              )}
              {expert && (
                <Exercises
                  of={places}
                  t={t}
                  words={words}
                  language={language}
                  faces={faces}
                />
              )}
            </>
          )}
        </div>
        <footer data-part="part-foot">
          {read?.weak && (
            <a
              href={WORST_ROUTE}
              data-look="plate"
              data-action="practice-weak-cases"
              aria-keyshortcuts="Shift+Q"
            >
              {t.weakCases}
            </a>
          )}
          {go && (
            <a
              href={go.href}
              data-look="plate"
              data-weight="primary"
              data-action="practice-go"
            >
              {go.word}
            </a>
          )}
        </footer>
      </main>
      {keysOpen && (
        <KeysSheet
          words={words}
          t={t}
          place="home"
          onClose={() => setKeysOpen(false)}
        />
      )}
    </Held.Provider>
  );
}

/** The four parts as they stand on one another; the one to learn now is lit. */
function Tower({
  parts,
  standing,
  now,
  t,
  onPick,
}: {
  parts: readonly PartId[];
  standing: Standings;
  /** Null when all of it is known. */
  now: PartId | null;
  t: LearnWords;
  onPick?: ((part: PartId) => void) | undefined;
}) {
  return (
    <ul data-part="tower">
      {[...parts].reverse().map((part) => (
        <li key={part} data-now={part === now ? "" : undefined}>
          <a
            href={partRoute(part)}
            data-solve-part={part}
            data-key={`Digit${parts.indexOf(part) + 1}`}
            aria-current={part === now ? "step" : undefined}
            onClick={(event) => {
              if (!onPick || part === now) return;
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              onPick(part);
            }}
          >
            <PartBlock part={part} share={standing.share[part]} />
            <span>{t.part[part]}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The four exercises the person goes to, each in its own place; the rest one press on. */
const Exercises = ({
  of,
  t,
  words,
  language,
  faces,
}: {
  of: readonly string[];
  t: LearnWords;
  words: Text;
  language: "en" | "ru";
  faces: ReturnType<typeof holdingFaces>;
}) => (
  <section data-part="practice-recent">
    <h2>
      <a href={EVERYTHING} data-action="practice-all">
        {t.recent}
        <Glyph name="on" />
      </a>
    </h2>
    <Row name={t.recent} part="practice-last">
      {of.map((route, i) => (
        <Cell
          key={route}
          href={route}
          hot={`Key${KEYS[2][i]}`}
          word={exerciseOf(route, trainerWords[language], words)}
          hook={{ "data-exercise": route }}
        >
          <ExercisePicture route={route} faces={faces} />
        </Cell>
      ))}
    </Row>
  </section>
);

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
  hot,
  word,
  hook,
  children,
}: {
  href: string;
  /** The key that presses it. */
  hot: string;
  word: string;
  hook: Record<`data-${string}`, string>;
  children: ReactNode;
}) => (
  <li>
    <a href={href} data-key={hot} {...hook}>
      <span data-part="cell-picture">{children}</span>
      <span data-part="cell-word">
        {/* A word with a hyphen is one word: `PLL: тайм-атака` breaks at the space. */}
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

/** The set being learnt besides the path: twelve of its cases, where the person is. */
function SetInHand({
  of,
  t,
  words,
}: {
  of: InHand;
  t: LearnWords;
  words: Text;
}) {
  return (
    <section data-part="practice-hand">
      <h2>
        <a href={listRoute(of.set, of.group)} data-key="KeyZ">
          {of.nameIn(words)}
          <Glyph name="on" />
        </a>
      </h2>
      <ul data-part="train-case-list">
        {of.cases.map(({ c, know, stickers, label }) => (
          <li key={c.id}>
            <a
              href={caseRoute(of.set, of.group, c.id)}
              data-know={know}
              aria-label={`${label}, ${t.know[know]}`}
            >
              <KnowPicture
                set={of.set}
                c={c}
                stickers={stickers}
                know={know}
                small
              />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
