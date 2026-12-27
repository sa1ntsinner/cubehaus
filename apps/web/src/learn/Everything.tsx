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
import { everythingIn, findIn, withAlso } from "./exercise-list";
import {
  casesNamed,
  type FoundLook,
  loadNamed,
  lookOf,
  readLook,
} from "./find-cases";
import { HeldFor } from "./held-for";
import { openAt } from "./Part";
import { KnowPicture } from "./pictures";
import { type App, useRead } from "./read";
import { EVERYTHING } from "./routes";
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
 * Find: every set, exercise and case by its name (DESIGN.md section 14c). Nothing is listed
 * before something is typed: the sections of Practice hold it all in its place. With a
 * keyboard the field has the caret at once and Enter opens the first.
 */
export function Everything({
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
  const asked = typed.trim() !== "";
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
  const [look] = useRead(app, view, "find", () => readLook(app, view));
  const ready = named !== null && look !== null;
  const cases = ready ? casesNamed(named, typed) : [];
  useEscapeBack();
  useLayoutEffect(() => {
    if (location.hash === EVERYTHING) nameHere(t.find);
  }, [t]);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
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
      links[0]?.click();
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

  // The very name of a screen comes before the cases and headings that share it: `Cross`.
  const said = typed.trim().toLowerCase();
  const whole = found.some(({ name, entries }) =>
    [name, ...entries.flatMap((entry) => [entry.name, entry.also])].some(
      (each) => each?.toLowerCase() === said,
    ),
  );
  const theCases = cases.length > 0 && (
    <section data-section="cases">
      <h2>{t.cases}</h2>
      <ul data-row="">
        {cases.map((each) => (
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
    </section>
  );

  return (
    <Held.Provider value={faces}>
      <main
        data-part="everything"
        data-look="page"
        data-no-timer=""
        onKeyDown={arrows}
        onClickCapture={() => keepWordHere(LOOKED, typed)}
      >
        <TopRow data-part="part-way">
          <WayBack data-action="train-close" />
        </TopRow>
        <h1>{t.find}</h1>
        <input
          ref={field}
          type="search"
          data-part="everything-field"
          aria-label={t.findLabel}
          placeholder={t.findIn}
          value={typed}
          onChange={(event) => setTyped(event.currentTarget.value)}
        />
        <div ref={list} data-part="everything-list">
          {asked && ready && found.length === 0 && cases.length === 0 && (
            <p role="status">{t.nothing}</p>
          )}
          {!whole && theCases}
          {found.map((section) => {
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
          })}
          {whole && theCases}
        </div>
      </main>
    </Held.Provider>
  );
}
