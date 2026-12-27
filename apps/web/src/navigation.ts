/**
 * The way back (DESIGN.md section 17c, *The way back*): the screens a person has gone
 * through, as they went through them. Every entry of the history a screen stands on keeps
 * the steps under it, the timer first, so Back is always the screen the person came from,
 * its name is known without asking the screen, and the levels menu can jump over several
 * at once. Going back is going back in the history, never a new entry, so the browser's
 * Back and Forward walk the same screens; a reload keeps the steps with the entry.
 *
 * A screen opened straight from an address came from nowhere: it stands on the levels that
 * hold it (places.ts, `parentsOf`), and the first of them leads to the timer by replacing
 * its own address, so the browser's Back still leaves the page.
 */

/** How many entries lie between this screen's own entry and the first of its steps. */
export const AT = "cubehausAt";
const STEPS = "cubehausSteps";
const NAME = "cubehausName";
/** How many open windows the entry in view stands for (input/window-levels.ts). */
export const WINDOWS = "cubehausWindows";
/** A level inside one screen that has no screen of its own to name it (Time by hand). */
const LEVEL = "cubehausLevel";
const IN_LIST = "cubehausInList";
/**
 * The entry of a screen given up shows the one under it once more (`undoOpening`): how many
 * such entries stand here, one on another.
 */
const SPARE = "cubehausSpare";
/** The tour's entry stands right over a timer entry (it was opened from the timer). */
const TOUR = "cubehausTourOverTimer";
export const TIMER = "#/";

/** The entries of open windows a link pressed in one of them leaves behind it. */
let standing = 0;
export function noteWindows(count: number): void {
  standing = count;
}

/** The screens a route shows; only the timer and the screens over it matter here. */
export type Screen = "timer" | "over" | "other";
/** One screen gone through: its address, its entry, and its name where it gave one. */
export type Step = { route: string; at: number; name?: string };
/** The screen in view and what it stands on, the first step first. */
export type Trail = { steps: readonly Step[]; here: Step };

type State = Record<string, unknown> | null;

function state(win: Window): State {
  const value = win.history.state as unknown;
  return value && typeof value === "object" ? (value as State) : null;
}

const onTimer: Trail = { steps: [], here: { route: TIMER, at: 0 } };
/** The trail in view, kept as the address changes: a new entry starts without one. */
const kept = new WeakMap<Window, Trail>();
/** Where the entry of that trail stands among the browser's own. */
const stood = new WeakMap<Window, number>();
/** The entry's number where the browser says it, else how many entries there are. */
function place(win: Window): number {
  const { navigation } = win as unknown as {
    navigation?: { currentEntry?: { index: number } | null };
  };
  return navigation?.currentEntry?.index ?? win.history.length;
}
/** How many spare entries the one in view counts, itself with them (`passSpares`). */
const spares = new WeakMap<Window, number>();
/** The same of the entry the screen in view was opened from. */
let sparesUnder = 0;
/** One that stands for a window, a level or a field is never spare, nor under a spare. */
function sparesHere(win: Window): number {
  const { [SPARE]: count, ...marks } = state(win) ?? {};
  if (marks[WINDOWS] || marks[LEVEL] !== undefined || marks.cubehausBack)
    return Number.NaN;
  return typeof count === "number" ? count : 0;
}
function remember(win: Window, trail: Trail): void {
  kept.set(win, trail);
  stood.set(win, place(win));
  spares.set(win, sparesHere(win));
}

function read(win: Window): Trail {
  const current = state(win);
  if (typeof current?.[AT] !== "number") return onTimer;
  const name = current[NAME];
  return {
    steps: Array.isArray(current[STEPS]) ? (current[STEPS] as Step[]) : [],
    here: {
      route: win.location.hash,
      at: current[AT],
      ...(typeof name === "string" ? { name } : {}),
    },
  };
}

/**
 * The same address opened again leaves a bare entry: in the place of the one in view, or
 * (a browser driven from outside) over it. Its marks are put back, since nobody has gone
 * anywhere; one over it is as much further from the first step.
 */
function heal(win: Window): void {
  const was = kept.get(win);
  if (!was || was.here.route === TIMER || was.here.route !== win.location.hash)
    return;
  if (typeof state(win)?.[AT] === "number") return;
  const { at, name } = was.here;
  win.history.replaceState(
    {
      ...(state(win) ?? {}),
      [AT]: at + Math.max(0, place(win) - (stood.get(win) ?? place(win))),
      [STEPS]: [...was.steps],
      ...(name === undefined ? {} : { [NAME]: name }),
    },
    "",
  );
  remember(win, read(win));
}

/** Whether the entry in view, and the one it was opened from, share a list's (`noteInList`). */
let inList = false;
let listUnder = false;

/** The screen in view and the steps under it. */
export function trailHere(win: Window = window): Trail {
  return kept.get(win) ?? read(win);
}

const heard = new Set<() => void>();
const leaving = new Set<(from: Step) => void>();
/** Hears the trail change without a change of address (a level, a name). */
export function onTrail(hear: () => void): () => void {
  heard.add(hear);
  return () => heard.delete(hear);
}
/** Hears a screen about to be stood on, while it is still drawn (feel/screens.ts). */
export function onLeave(hear: (from: Step) => void): () => void {
  leaving.add(hear);
  return () => leaving.delete(hear);
}

function keep(win: Window, tell = false): Trail {
  const trail = read(win);
  remember(win, trail);
  inList = isInList(win);
  if (tell) for (const hear of [...heard]) hear();
  return trail;
}

/** How many entries back the first step stands, open windows included. */
const deep = (win: Window) => {
  heal(win);
  const windows = state(win)?.[WINDOWS];
  return read(win).here.at + (typeof windows === "number" ? windows : 0);
};

/** What a change of address was: a screen opened, or an entry stood on before. */
export type Way = "opened" | "returned" | "timer";

/**
 * Marks the entry in view after a change of address. `from` is null as the page loads;
 * `parents` are the levels an address opened cold stands on. `same` says whether two
 * addresses are one screen (its tabs): the way back does not count such an entry.
 */
export function noteRoute(
  from: Screen | null,
  to: Screen,
  parents: readonly string[] = [],
  win: Window = window,
  same: (a: string, b: string) => boolean = () => false,
): Way {
  const current = state(win);
  // Read once: the address after this one has nothing of theirs between.
  const windows = standing;
  standing = 0;
  const was = kept.get(win) ?? onTimer;
  // The timer is the first step of any trail: its entries need no mark.
  if (to === "timer") {
    remember(win, onTimer);
    return "timer";
  }
  if (typeof current?.[AT] === "number") {
    const now = read(win);
    if (from !== null && now.here.at > was.here.at) {
      sparesUnder = spares.get(win) || 0;
      for (const hear of leaving) hear(was.here);
    }
    keep(win);
    return "returned";
  }
  if (from === null) {
    const steps: Step[] = [];
    for (const [at, route] of [...parents, win.location.hash].entries()) {
      const mark = { ...(current ?? {}), [AT]: at, [STEPS]: [...steps] };
      if (at === 0) win.history.replaceState(mark, "", route);
      else win.history.pushState(mark, "", route);
      steps.push({ route, at });
    }
    keep(win);
    return "opened";
  }
  const tab =
    was.here.route !== TIMER && same(was.here.route, win.location.hash);
  if (!tab) {
    listUnder = inList;
    sparesUnder = spares.get(win) || 0;
    for (const hear of leaving) hear(was.here);
  }
  win.history.replaceState(
    {
      ...(current ?? {}),
      [AT]: was.here.at + windows + 1,
      [STEPS]: tab ? [...was.steps] : [...was.steps, was.here],
    },
    "",
  );
  keep(win);
  return "opened";
}

/** Changes the address without a new entry, and says so as a link would. */
export function replaceRoute(hash: string, win: Window = window): void {
  if (win.location.hash === hash) return;
  win.history.replaceState(win.history.state, "", hash);
  win.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** Told when the address changes under a screen that stays (feel/page-return.ts). */
export const RENAMED = "cubehaus:address";

/** The address of the screen in view changes, and nothing else: no screen hears of it. */
export function renameAddress(to: string, win: Window = window): void {
  win.history.replaceState(win.history.state, "", to);
  win.dispatchEvent(new Event(RENAMED));
}

/** The timer in this entry's place: nothing of the screen's stays with it. */
function becomeTimer(win: Window): void {
  win.history.replaceState(null, "", TIMER);
  win.dispatchEvent(new HashChangeEvent("hashchange"));
}

/**
 * A spare entry is the screen under it once more, so Back from one goes past that screen
 * too: where it led before anything was given up. Nothing else ever moves off it.
 */
function passSpares(win: Window): void {
  const count = spares.get(win) || 0;
  const { here } = trailHere(win);
  const now = read(win).here;
  const under =
    here.route === TIMER
      ? now === onTimer.here && /^(?:#\/)?$/.test(win.location.hash)
      : now !== onTimer.here && now.at === here.at - 1;
  if (count === 0 || !under || sparesHere(win) !== count - 1) return;
  keep(win);
  spares.set(win, 0);
  win.history.go(-count);
}

/**
 * The screen just opened is not wanted after all, before anything of it was seen: its
 * entry becomes the screen it was opened from, at once. Going back in the history instead
 * takes a moment, and what is pressed now would be lost to it or pass it. The entry is
 * there from the press on, since the browser's own Back can be asked for in the wait: it
 * has to lead to the screen in view, not past it or off the site.
 */
export function undoOpening(win: Window = window): void {
  const { steps, here } = trailHere(win);
  const under = steps.at(-1);
  const spare = { [SPARE]: sparesUnder + 1 };
  if (!under || under.route === TIMER)
    win.history.replaceState(spare, "", TIMER);
  else
    win.history.replaceState(
      {
        ...spare,
        [AT]: here.at,
        [STEPS]: steps.slice(0, -1),
        ...(under.name === undefined ? {} : { [NAME]: under.name }),
        ...(listUnder ? { [IN_LIST]: true } : {}),
      },
      "",
      under.route,
    );
  win.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** The step one level up; null where that is a timer no entry stands for. */
export function stepBelow(win: Window = window): Step | null {
  return trailHere(win).steps.at(-1) ?? null;
}

/** Back over the screens in between to one of the steps; null: to the timer. */
export function goTo(step: Step | null, win: Window = window): void {
  if (step) {
    const by = step.at - deep(win);
    // Already there; a step of nothing would load the page again.
    if (by !== 0) win.history.go(by);
    return;
  }
  const { steps } = trailHere(win);
  if (steps[0]?.route === TIMER) {
    win.history.go(-deep(win));
    return;
  }
  const over = deep(win);
  if (over === 0) {
    becomeTimer(win);
    return;
  }
  // Opened by its address, no timer lies under it: the first level becomes it.
  win.addEventListener("popstate", () => becomeTimer(win), { once: true });
  win.history.go(-over);
}

/** One level up: the screen the one in view was opened from. */
export function goBack(win: Window = window): void {
  if (unnoted(win)) win.history.back();
  else goTo(stepBelow(win), win);
}

/**
 * A link was followed and the browser has not said so yet: a key pressed right after it
 * comes first when the page is busy. The screen it was pressed on is one entry back.
 */
function unnoted(win: Window): boolean {
  const { hash } = win.location;
  const was = kept.get(win);
  return (
    was !== undefined &&
    hash !== "" &&
    hash !== TIMER &&
    hash !== was.here.route &&
    typeof state(win)?.[AT] !== "number"
  );
}

/** To the timer, over whatever lies between. */
export function backToTimer(win: Window = window): void {
  goTo(null, win);
}

/**
 * Opens a screen by its address; one the person has already gone through is gone back to,
 * so a link between two screens never piles them up in the history.
 */
export function openRoute(hash: string, win: Window = window): void {
  const { steps } = trailHere(win);
  const under = steps.findLast((step) => step.route === hash);
  if (under) goTo(under, win);
  else win.location.hash = hash;
}

/** The screen in view gives its name, for the way back of what opens over it. */
export function nameHere(name: string, win: Window = window): void {
  const current = state(win);
  if (typeof current?.[AT] !== "number" || current[NAME] === name) return;
  win.history.replaceState({ ...current, [NAME]: name }, "");
  keep(win);
}

/** Names the steps of an address opened cold, which only the screen over them knows. */
export function nameSteps(
  name: (route: string) => string | undefined,
  win: Window = window,
): void {
  const current = state(win);
  const { steps } = read(win);
  let named = false;
  const next = steps.map((step) => {
    const found = step.name === undefined && name(step.route);
    if (!found) return step;
    named = true;
    return { ...step, name: found };
  });
  if (!named) return;
  win.history.replaceState({ ...current, [STEPS]: next }, "");
  keep(win, true);
}

/**
 * A case pressed in a list beside it shares the list's entry. Said on the entry itself, so
 * coming back to it from another screen, or a reload, still knows the list is under it.
 */
export function noteInList(on: boolean, win: Window = window): void {
  const current = state(win);
  if (typeof current?.[AT] !== "number" || (current[IN_LIST] === true) === on)
    return;
  const { [IN_LIST]: _, ...rest } = current;
  win.history.replaceState(on ? { ...rest, [IN_LIST]: true } : rest, "");
  inList = on;
}
export const isInList = (win: Window = window): boolean =>
  state(win)?.[IN_LIST] === true;

/** Marks the tour's entry when it was opened from the timer, so closing it goes back. */
export function noteTour(from: string, to: string, win: Window = window): void {
  if (to !== "#/tour" || from === to || (from !== "" && from !== "#/")) return;
  win.history.replaceState({ ...(state(win) ?? {}), [TOUR]: true }, "");
}

/**
 * Closes the tour's address. Opened from the timer, it goes back to the timer's own entry,
 * so Back after the tour is not a press that only steps over a second timer entry; opened
 * any other way (an address, Settings) it is replaced by the timer's, as before. On a
 * touch screen a guard entry of input/back-field.ts may stand on top while the tour has
 * the focus: its owner takes it off (with a Back of its own), and the step back from the
 * tour follows that one, so the two never pass each other.
 */
export function leaveTour(win: Window = window): void {
  if (win.location.hash !== "#/tour") return;
  if (state(win)?.[TOUR] !== true) {
    replaceRoute("#/", win);
    return;
  }
  let steps = 0;
  const done = () => {
    win.removeEventListener("popstate", step);
    win.clearTimeout(fallback);
  };
  function step() {
    if (win.location.hash !== "#/tour" || steps > 2) {
      done();
      return;
    }
    if (state(win)?.cubehausBack === true) return;
    steps++;
    win.history.back();
  }
  // Nothing came back (a guard that was never taken off): the address is replaced.
  const fallback = win.setTimeout(() => {
    done();
    if (win.location.hash === "#/tour") replaceRoute("#/", win);
  }, 1000);
  win.addEventListener("popstate", step);
  step();
}

/** The level the entry in view stands for, if it is one. */
export function levelHere(win: Window = window): string | null {
  const level = state(win)?.[LEVEL];
  return typeof level === "string" ? level : null;
}

/**
 * Opens a level inside the screen in view as an entry of its own, at the same address or
 * at `route`, so the system's Back, the browser's swipe, the way back and a swipe from the
 * left edge all lead to the level under it.
 */
export function openLevel(
  name: string,
  route?: string,
  win: Window = window,
): void {
  if (levelHere(win) === name) return;
  const { steps, here } = read(win);
  for (const hear of leaving) hear(here);
  const { [NAME]: _, [IN_LIST]: __, [SPARE]: ___, ...rest } = state(win) ?? {};
  win.history.pushState(
    {
      ...rest,
      [AT]: here.at + 1,
      [STEPS]: [...steps, here],
      [LEVEL]: name,
      [WINDOWS]: 0,
    },
    "",
    route ?? win.location.hash,
  );
  keep(win, true);
  if (route !== undefined && route !== here.route)
    win.dispatchEvent(new HashChangeEvent("hashchange"));
}

/**
 * Closes a level opened by `openLevel`: back in the history when its entry is in view
 * (the owner hears `popstate` and closes it); `true` when that is on its way.
 */
export function closeLevel(name: string, win: Window = window): boolean {
  if (levelHere(win) !== name) return false;
  win.history.back();
  return true;
}

/** Follows the entries that change without an address (a level closed by Back). */
export function followTrail(win: Window = window): () => void {
  const popped = () => {
    heal(win);
    passSpares(win);
    // A new entry has no state yet: its change of address marks it.
    if (typeof state(win)?.[AT] !== "number") return;
    const { here } = trailHere(win);
    const now = read(win).here;
    const same = now.route === here.route;
    // Gone back: known at once, before the change of address is told. A second Escape
    // pressed in between counted from the screen just left, went nowhere and reloaded.
    if (now.at < here.at || (same && now.at !== here.at)) keep(win, same);
  };
  win.addEventListener("popstate", popped);
  return () => win.removeEventListener("popstate", popped);
}
