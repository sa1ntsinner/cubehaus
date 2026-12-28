import { holdingFaces } from "@cubehaus/cube/holding";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AppView } from "../app-state";
import { nameHere } from "../navigation";
import { Held } from "../screens/case-picture";
import { TopRow } from "../screens/TopRow";
import { useEscapeBack, WayBack } from "../screens/WayBack";
import { type Text, texts } from "../text";
import type { TrainSet } from "../train-state";
import { trainerWords } from "../trainers/words";
import { keepWordHere, wordHere } from "./entry-keep";
import {
  type Entry,
  everythingIn,
  findIn,
  type Section,
  withAlso,
} from "./exercise-list";
import {
  casesNamed,
  type FoundCase,
  type FoundGroup,
  type FoundLook,
  inside,
  loadInside,
  loadNamed,
  lookOf,
  readLook,
} from "./find-cases";
import { HeldFor } from "./held-for";
import { openAt } from "./Part";
import { KnowPicture } from "./pictures";
import { type App, useRead } from "./read";
import { EVERYTHING, findRoute } from "./routes";
import { SetTile, useWidgetSet } from "./SetTile";
import { learnWords } from "./words";

/** What was looked for, kept with the entry: Back from a thing found finds it still there. */
const LOOKED = "cubehausFind";
/** The cases with their names, once they were loaded: Back does not wait for them again. */
let namedKept: {
  words: Text;
  all: Awaited<ReturnType<typeof loadNamed>>;
} | null = null;

/**
 * Find: every set, case and exercise by its name (DESIGN.md section 14c). Nothing is listed
 * before something is typed: the sections of Practice hold it all in its place. Opened
 * inside a set it has that set's cases, and typing leaves those it names; the rest of
 * Practice is looked through only where the set has nothing for the word. With a keyboard
 * the field has the caret at once and Enter opens the first.
 */
export function Everything({
  app,
  view,
  words,
  of,
}: {
  /** The set it was opened in. */
  of: TrainSet | null;
  app: App;
  view: AppView;
  words: Text;
}) {
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = learnWords[language];
  const [typed, setTyped] = useState(() => wordHere(LOOKED) ?? "");
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );
  const timed = view.current?.event;
  const sections = useMemo(() => {
    const inWords = (of: "en" | "ru") =>
      everythingIn(
        learnWords[of],
        trainerWords[of],
        of === language ? words : texts[of],
        view.settings.hiddenMenus,
        timed,
      );
    return withAlso(
      inWords(language),
      inWords(language === "ru" ? "en" : "ru"),
    );
  }, [language, words, view.settings.hiddenMenus, timed]);
  const [here, setHere] = useState<readonly FoundGroup[] | null>(null);
  useEffect(() => {
    if (!of) return;
    let stale = false;
    void loadInside(of, words).then((all) => {
      if (!stale) setHere(all);
    });
    return () => {
      stale = true;
    };
  }, [of, words]);
  const mine =
    of && here
      ? here
          .map((group) => ({ ...group, cases: inside(group.cases, typed) }))
          .filter((group) => group.cases.length > 0)
      : [];
  /** Looked for in all of Practice: opened from its first screen, or not found in the set. */
  const asked = typed.trim() !== "" && (!of || (here !== null && !mine.length));
  const found = asked ? findIn(sections, typed) : [];
  // The cases themselves are found by name too; they load with the first letter.
  const [named, setNamed] = useState<Awaited<
    ReturnType<typeof loadNamed>
  > | null>(() => (namedKept?.words === words ? namedKept.all : null));
  useEffect(() => {
    if (!asked || named) return;
    let stale = false;
    void loadNamed(words).then((all) => {
      namedKept = { words, all };
      if (!stale) setNamed(all);
    });
    return () => {
      stale = true;
    };
  }, [asked, named, words]);
  const [look] = useRead(app, view, `find/${of ?? ""}`, () =>
    readLook(app, view, of),
  );
  const ready = named !== null && look !== null;
  const cases = ready ? casesNamed(named, typed) : [];
  /** What there is to find for the word is all in the list. */
  const settled =
    look !== null && (!of || here !== null) && (!asked || named !== null);
  useEscapeBack();
  useLayoutEffect(() => {
    if (location.hash === (of ? findRoute(of) : EVERYTHING)) nameHere(t.find);
  }, [t, of]);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** Enter was pressed before the list was there: it opens the first as soon as it is. */
  const entered = useRef(false);
  useEffect(() => {
    if (!entered.current || !settled) return;
    entered.current = false;
    list.current?.querySelector<HTMLElement>("a[data-entry]")?.click();
  });
  useEffect(() => {
    // A phone's keyboard waits to be asked for.
    if (!matchMedia("(pointer: fine)").matches) return;
    field.current?.focus({ preventScroll: true });
    // A word kept from before stands chosen: the next one typed takes its place.
    field.current?.select();
  }, []);

  const widget = useWidgetSet(app);
  /** The arrows go by the picture: along a row, and to the nearest one above or below. */
  const arrows = (event: React.KeyboardEvent) => {
    const links = [
      ...(list.current?.querySelectorAll<HTMLElement>("a[data-entry]") ?? []),
    ];
    const at = links.indexOf(event.target as HTMLElement);
    if (event.key === "Enter" && event.target === field.current) {
      event.preventDefault();
      if (settled) links[0]?.click();
      else entered.current = true;
      return;
    }
    if (event.key === "ArrowDown" && event.target === field.current) {
      event.preventDefault();
      links[0]?.focus();
      return;
    }
    if (at < 0) return;
    const box = (link: HTMLElement) => link.getBoundingClientRect();
    const from = box(links[at] as HTMLElement);
    const near = (way: 1 | -1) =>
      links
        .filter((link) => way * (box(link).top - from.top) > 4)
        .sort(
          (a, b) =>
            way * (box(a).top - box(b).top) ||
            Math.abs(box(a).left - from.left) -
              Math.abs(box(b).left - from.left),
        )[0];
    const next =
      event.key === "ArrowRight"
        ? links[at + 1]
        : event.key === "ArrowLeft"
          ? links[at - 1]
          : event.key === "ArrowDown"
            ? near(1)
            : event.key === "ArrowUp"
              ? (near(-1) ?? field.current)
              : undefined;
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  const tiles = (all: readonly FoundCase[]) => (
    <ul data-row="">
      {all.map((each) => (
        <li key={`${each.route}/${each.name}`}>
          <a
            href={each.route}
            data-entry={each.route}
            data-case-id={each.ids.length > 1 ? undefined : each.c.id}
            onClick={() => each.group && openAt(each.of, each.group)}
          >
            <span data-part="cell-picture">
              <HeldFor
                holding={view.settings.holding}
                set={each.set}
                cross={look?.get(each.of)?.cross ?? null}
              >
                <KnowPicture
                  set={each.set}
                  c={each.c}
                  {...lookOf(each, look as FoundLook)}
                  small
                />
              </HeldFor>
            </span>
            <span data-part="cell-word">{each.name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
  const listed = (of: readonly Section[]) =>
    of.map((section) => {
      const sets = section.entries.filter((entry) => entry.set !== null);
      const rest = section.entries.filter((entry) => entry.set === null);
      return (
        <section key={section.id} data-section={section.id}>
          <h2>{section.name}</h2>
          {rest.length > 0 && (
            <ul data-part="plates">
              {rest.map((entry) => (
                <li key={entry.id}>
                  <a
                    href={entry.route}
                    data-look="plate"
                    data-entry={entry.id}
                    data-action="everything-open"
                  >
                    {entry.name}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {sets.length > 0 && (
            <ul data-row="">
              {sets.map((entry) => (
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
          )}
        </section>
      );
    });
  // The sets, then the cases, then the exercises: a case typed by its letters is not
  // looked for under every exercise with a word that begins so.
  const only = (keep: (entry: Entry) => boolean) =>
    found
      .map((section) => ({
        ...section,
        entries: section.entries.filter(keep),
      }))
      .filter((section) => section.entries.length > 0);
  const isList = ({ route }: Entry) => route.startsWith("#/train/");

  return (
    <Held.Provider value={faces}>
      <main
        data-part="everything"
        data-in={of ?? undefined}
        data-look="page"
        data-no-timer=""
        onKeyDown={arrows}
        onClickCapture={() => keepWordHere(LOOKED, typed)}
      >
        <TopRow data-part="part-way">
          <WayBack data-action="train-close" />
        </TopRow>
        {/* Inside a set the way back and the pictures say where it looks. */}
        <h1 data-heard={of ? "" : undefined}>{t.find}</h1>
        <input
          ref={field}
          type="search"
          data-part="everything-field"
          aria-label={t.findLabel}
          placeholder={of ? t.findHere : t.findIn}
          value={typed}
          onChange={(event) => {
            entered.current = false;
            setTyped(event.currentTarget.value);
          }}
        />
        <div ref={list} data-part="everything-list">
          {look !== null &&
            mine.map((group) => (
              <section key={group.id} data-section={group.id} data-own="">
                {group.name && <h2>{group.name}</h2>}
                {tiles(group.cases)}
              </section>
            ))}
          {asked && ready && found.length === 0 && cases.length === 0 && (
            <p role="status">{t.nothing}</p>
          )}
          {cases.length > 0 ? (
            <>
              {listed(only(isList))}
              <section data-section="cases">
                <h2>{t.cases}</h2>
                {tiles(cases)}
              </section>
              {listed(only((entry) => !isList(entry)))}
            </>
          ) : (
            listed(found)
          )}
        </div>
      </main>
    </Held.Provider>
  );
}
