import {
  type MouseEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  barLeaves,
  comingOverScreen,
  forgetPictures,
  uncoveredPlace,
  wayBackTo,
} from "../feel/screens";
import { isTyping } from "../input/target";
import {
  goTo,
  isPlacing,
  onceNoted,
  onTrail,
  openStack,
  type Step,
  TIMER,
  trailHere,
} from "../navigation";
import { samePlace } from "../places";
import { NavIcon, type NavIconName } from "../screens/NavIcon";
import {
  DESTINATIONS,
  type Destination,
  destinationOf,
  FIRST,
  isFirst,
} from "./destinations";
import { levelsOf } from "./kept";
import { navWords } from "./words";
import "./nav.css";

const glyphs: Record<Destination, NavIconName> = {
  timer: "timer",
  practice: "trainers",
  progress: "progress",
  compete: "compete",
  settings: "settings",
};
/** The names the presses had before there was a rail. */
const actions: Record<Destination, string> = {
  timer: "timer",
  practice: "trainers",
  progress: "progress",
  compete: "competition",
  settings: "settings",
};

/**
 * Opens a place where it was left. Pressed where it is open already, it goes to its first
 * screen, and on that one to its top.
 */
export function openPlace(place: Destination, touched = false): void {
  const { steps, here } = trailHere();
  const uncovered = uncoveredPlace();
  if (place === "timer") {
    // A change of place already has a step to the timer in flight. Cancel
    // its destination without making a spare entry for that step to skip.
    // Nor is the screen still in view behind an opening where this leads.
    if (isPlacing() || uncovered || comingOverScreen()) {
      goTo(null);
      return;
    }
    // The smart cube's room is the timer's too: its way back is the timer.
    if (location.hash !== "" && location.hash !== TIMER)
      wayBackTo(steps[0]?.route === TIMER ? (steps[0] as Step) : null, touched);
    return;
  }
  if (destinationOf(here.route) !== place) {
    forgetPictures();
    // A second press on the place still in view opens its first screen.
    // Its saved stack still ends at the list that just slid away.
    openStack(uncovered === place ? [FIRST[place]] : levelsOf(place));
    return;
  }
  if (isFirst(here.route)) {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: calm ? "instant" : "smooth" });
    return;
  }
  const first = steps.find((step) => samePlace(step.route, FIRST[place]));
  if (first) goTo(first);
  else {
    forgetPictures();
    openStack([FIRST[place]]);
  }
}

/** One place: its glyph and, off the timer, its word. */
export function PlaceLink({
  place,
  bar = false,
  on,
  language,
  tip,
  ahead,
}: {
  place: Destination;
  /** The timer's own row keeps its actions under the phone bar during a slide. */
  bar?: boolean;
  on: boolean;
  language: "en" | "ru";
  /** The word and the key that opens it, for a pointer's rest. */
  tip?: string | undefined;
  /** Its code is asked for as the finger or the pointer comes. */
  ahead?: { start: () => void } | undefined;
}) {
  const name = navWords[language].name[place];
  // Its first screen in view is not on its way: read now, it would be shown later as it is
  // today. The phone's bar slides in under a mouse that rests, which counts as coming to it.
  const start = () => {
    if (!on || !isFirst(location.hash)) ahead?.start();
  };
  // What came down: WebKit's click does not say it was a finger's (input/touch.ts).
  const pressed = useRef("");
  return (
    <a
      href={place === "timer" ? TIMER : FIRST[place]}
      data-place={place}
      data-action={bar ? undefined : actions[place]}
      aria-current={on ? "page" : undefined}
      aria-label={name}
      title={tip}
      draggable={false}
      onPointerEnter={start}
      onFocus={start}
      onPointerDown={(down: PointerEvent) => {
        pressed.current = down.pointerType;
        start();
      }}
      onClick={(click: MouseEvent) => {
        // Another tab or window is the browser's to open.
        if (
          click.defaultPrevented ||
          click.button !== 0 ||
          click.metaKey ||
          click.ctrlKey ||
          click.shiftKey ||
          click.altKey
        )
          return;
        click.preventDefault();
        if (bar && barLeaves()) return;
        // A click of the keys has no press before it.
        const by = click.detail > 0 ? pressed.current : "";
        openPlace(place, by === "touch" || by === "pen");
      }}
    >
      <NavIcon name={glyphs[place]} />
      <span data-part="place-name" aria-hidden="true">
        {name}
      </span>
    </a>
  );
}

const hash = () => location.hash;
export function watchHash(change: () => void) {
  window.addEventListener("hashchange", change);
  const off = onTrail(change);
  return () => {
    window.removeEventListener("hashchange", change);
    off();
  };
}

/**
 * Something runs on the screen in view: no key leads away from it. A competition is under
 * way between its solves too, as nav.css has it for the rail.
 */
const BUSY =
  'dialog[open], main[data-seated], main[data-part="competition"]:is([data-stage="solving"], [data-stage="pause"]), :is(main, main *):is([data-inspecting], [data-solving="true"], [data-phase="ready"]:not([data-trainer$="cross"]), [data-trainer="xcross"][data-phase="plan"], [data-phase="running"], [data-phase="holding"], [data-phase="inspecting"], [data-phase="inspect"], [data-phase="execute"])';

/**
 * The five places (DESIGN.md section 17h): a rail at the left of a tablet and a computer,
 * the same on every screen, the timer too; on a phone a row at the foot of every ordinary
 * screen. The timer's own row on a phone is its status line's (App.tsx).
 */
export function Places({
  rail,
  language,
  tips,
  ahead,
}: {
  rail: boolean;
  language: "en" | "ru";
  tips?: Partial<Record<Destination, string>>;
  ahead?: Partial<Record<Destination, { start: () => void }>>;
}) {
  const route = useSyncExternalStore(watchHash, hash);
  const here = destinationOf(route);
  // A phone's bar is never the timer's. The browser's Back changes the address before the
  // screen slides off, and the bar leaves with it as it was.
  const [left, setLeft] = useState(here);
  if (!rail && here !== "timer" && here !== left) setLeft(here);
  const open = rail ? here : left;
  // What stands beside or under them keeps clear of them (nav.css).
  useLayoutEffect(() => {
    const root = document.documentElement;
    const mark = rail ? "rail" : "bar";
    root.setAttribute(`data-${mark}`, "");
    return () => root.removeAttribute(`data-${mark}`);
  }, [rail]);
  return (
    <nav
      data-part={rail ? "rail" : "bar"}
      // Beside the timer its empty ground is the timer's: only the links refuse it.
      data-no-timer={route === "" || route === TIMER ? undefined : ""}
      aria-label={navWords[language].places}
      // A press on a link gives the keys to nobody: Space stays the timer's.
      onPointerDown={(down: PointerEvent) => {
        if (
          down.pointerType === "mouse" &&
          down.target instanceof Element &&
          down.target.closest("a")
        )
          down.preventDefault();
      }}
    >
      {DESTINATIONS.map((place) => (
        <PlaceLink
          key={place}
          place={place}
          bar={!rail}
          on={open === place}
          language={language}
          tip={tips?.[place]}
          ahead={ahead?.[place]}
        />
      ))}
    </nav>
  );
}

/** Whether something is timed, held or asked on the screen in view. */
export const isBusy = () => document.querySelector(BUSY) !== null;

/** `` ` `` leads to the timer from every screen, unless something runs there or is typed. */
export function useTimerKey(): void {
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.code !== "Backquote" ||
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTyping(event.target) ||
        isBusy()
      )
        return;
      if (location.hash === "" || location.hash === TIMER) return;
      event.preventDefault();
      // A fast second key can beat the hashchange from the first. Wait for
      // its entry so Back cancels that opening from the right screen.
      onceNoted(() => openPlace("timer"));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
}
