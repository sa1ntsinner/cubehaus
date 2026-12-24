import { holdingFaces } from "@cubehaus/cube/holding";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppView } from "../app-state";
import { inMacDesktopApp } from "../desktop-widgets";
import { haptic } from "../feel/haptics";
import { nameHere } from "../navigation";
import { inPhoneApp } from "../phone-app";
import { Held } from "../screens/case-picture";
import { SetPicture } from "../screens/set-pictures";
import { useEscapeBack, WayBack } from "../screens/WayBack";
import { type Text, texts } from "../text";
import type { TrainSet } from "../train-state";
import { trainerWords } from "../trainers/words";
import { WIDGET_SET_KEY, widgetsChanged } from "../widget-snapshot";
import { keepWordHere, wordHere } from "./entry-keep";
import { type Entry, everythingIn, findIn, withAlso } from "./exercise-list";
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
import { learnWords } from "./words";

/** What was looked for, kept with the entry: Back from a thing found finds it still there. */
const LOOKED = "cubehausFind";
/** The cases with their names, once they were loaded: Back does not wait for them again. */
let namedKept: {
  words: Text;
  all: Awaited<ReturnType<typeof loadNamed>>;
} | null = null;

/** The sets the home screen's widget can show: those that load whole. */
const hasWidget = (set: TrainSet) => !["vls", "zbll", "sb"].includes(set);
const widgetSetOf = (set: TrainSet): string => (set === "ollcp" ? "oll" : set);

/**
 * Everything there is to learn and practise, with a field that finds it by name
 * (DESIGN.md section 14c): the sets of every puzzle and every exercise, each a picture
 * and a name. With a keyboard the field has the caret at once and Enter opens the first.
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
  const found = findIn(sections, typed);
  // The cases themselves are found by name too; they load with the first letter.
  const [named, setNamed] = useState<Awaited<
    ReturnType<typeof loadNamed>
  > | null>(() => (namedKept?.words === words ? namedKept.all : null));
  const asked = typed.trim() !== "";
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

  // The phone's and the Mac's widget shows one set: a long press on it chooses it.
  const stored = app.storedSettings();
  const widgets = inPhoneApp() || inMacDesktopApp();
  const [widget, setWidget] = useState<string | null>(null);
  const [menu, setMenu] = useState<TrainSet | null>(null);
  const swallow = useRef(false);
  useEffect(() => {
    if (!widgets || !stored) return;
    let stale = false;
    void stored.get(WIDGET_SET_KEY).then((value) => {
      if (!stale) setWidget(value || null);
    });
    return () => {
      stale = true;
    };
  }, [widgets, stored]);
  function press(set: TrainSet, down: ReactPointerEvent) {
    const { clientX, clientY, pointerId } = down;
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    const move = (event: PointerEvent) => {
      if (
        event.pointerId === pointerId &&
        Math.hypot(event.clientX - clientX, event.clientY - clientY) > 8
      )
        stop();
    };
    // As long as a session tile's press.
    const timer = setTimeout(() => {
      stop();
      swallow.current = true;
      haptic("lift");
      setMenu(set);
    }, 450);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }
  // The menu stays on screen (moved in from a side), and a press elsewhere closes it.
  const menuBox = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const box = element.getBoundingClientRect();
    const margin = 8;
    const shift =
      box.left < margin
        ? margin - box.left
        : box.right > innerWidth - margin
          ? innerWidth - margin - box.right
          : 0;
    if (shift) element.style.setProperty("--shift", `${shift}px`);
  }, []);
  useEffect(() => {
    if (menu === null) return;
    const close = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('[data-part="switch-menu"]')
      )
        return;
      setMenu(null);
      swallow.current = false;
    };
    // After the press that opened it has ended.
    const armed = setTimeout(
      () => window.addEventListener("pointerdown", close),
      0,
    );
    return () => {
      clearTimeout(armed);
      window.removeEventListener("pointerdown", close);
    };
  }, [menu]);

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

  const tile = (entry: Entry) => {
    const set = entry.set as TrainSet;
    const pressed = widgets && hasWidget(set) ? set : null;
    return (
      <li key={entry.id}>
        <a
          href={entry.route}
          data-entry={entry.id}
          data-set={set}
          draggable={false}
          onPointerDown={pressed ? (event) => press(pressed, event) : undefined}
          onClick={(event) => {
            if (!swallow.current) return;
            swallow.current = false;
            event.preventDefault();
          }}
        >
          <span data-part="cell-picture">
            <SetPicture set={set} />
          </span>
          <span data-part="cell-word">{entry.name}</span>
        </a>
        {pressed && menu === pressed && (
          <span data-part="switch-menu" role="menu" ref={menuBox}>
            <button
              type="button"
              role="menuitem"
              data-action="train-widget"
              onClick={() => {
                const of = widgetSetOf(pressed);
                const next = widget === of ? null : of;
                setMenu(null);
                swallow.current = false;
                setWidget(next);
                void stored
                  ?.set(WIDGET_SET_KEY, next ?? "")
                  .then(widgetsChanged);
              }}
            >
              {widget === widgetSetOf(pressed)
                ? words.train.widgetRemove
                : words.train.widgetShow}
            </button>
          </span>
        )}
      </li>
    );
  };

  return (
    <Held.Provider value={faces}>
      <main
        data-part="everything"
        data-look="page"
        data-no-timer=""
        onKeyDown={arrows}
        onClickCapture={() => keepWordHere(LOOKED, typed)}
      >
        <header data-part="part-way">
          <WayBack data-action="train-close" />
        </header>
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
          {ready && found.length === 0 && cases.length === 0 && (
            <p role="status">{t.nothing}</p>
          )}
          {cases.length > 0 && (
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
          )}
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
                  <ul data-row="">{sets.map((entry) => tile(entry))}</ul>
                )}
              </section>
            );
          })}
        </div>
      </main>
    </Held.Provider>
  );
}
