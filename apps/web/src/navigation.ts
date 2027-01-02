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
/** The commands, a sheet over the timer with an address of its own. */
export const COMMANDS = "#/commands";
/** Said once a place stands on its own levels: its page goes where it was left. */
export const PLACED = "cubehaus:placed";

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
/**
 * Where a new entry stands, counted from the first step, when it is not over the one the
 * trail was on (`at`); null when it is, or when the browser gives no numbers. A full
 * history drops its first entry for a new one, and its numbers say nothing then.
 */
function entryNow(win: Window, at: number): number | null {
  const was = stood.get(win);
  if (!("navigation" in win) || was === undefined || win.history.length >= 50)
    return null;
  const now = at + place(win) - was;
  return now > 0 && now <= at ? now : null;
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
const noted = new Set<() => void>();
function onNoted(hear: () => void): () => void {
  noted.add(hear);
  return () => noted.delete(hear);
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
  const way = note(from, to, parents, win, same);
  // After the page has done all it does for the change.
  for (const hear of [...noted]) queueMicrotask(hear);
  return way;
}
function note(
  from: Screen | null,
  to: Screen,
  parents: readonly string[],
  win: Window,
  same: (a: string, b: string) => boolean,
): Way {
  const current = state(win);
  // Read once: the address after this one has nothing of theirs between.
  const windows = standing;
  standing = 0;
  const was = kept.get(win) ?? onTimer;
  // The timer is the first step of any trail: its entries need no mark.
  if (to === "timer") {
    placed.delete(win);
    // The commands stand over the timer, but lead back to the screen they were asked for on.
    // Loaded again there, the entry still knows it.
    const over =
      win.location.hash === COMMANDS &&
      (was.here.route !== TIMER ||
        (from === null && typeof current?.[AT] === "number"));
    if (over && typeof current?.[AT] !== "number")
      win.history.replaceState(
        {
          ...(current ?? {}),
          [AT]: was.here.at + windows + 1,
          [STEPS]: [...was.steps, was.here],
        },
        "",
      );
    if (over) keep(win);
    else remember(win, onTimer);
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
  placed.delete(win);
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
  // Gone back and on again before the browser had told of the first step: both come as one
  // change, and the entry stands no deeper than its own number says. Counted one deeper,
  // its way back would leave the app.
  const back = was.here.route === TIMER ? null : entryNow(win, was.here.at);
  if (back !== null) {
    const steps = was.steps.filter((step) => step.at < back);
    win.history.replaceState(
      { ...(current ?? {}), [AT]: back, [STEPS]: steps },
      "",
    );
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
export function becomeTimer(win: Window = window): void {
  win.history.replaceState(null, "", TIMER);
  win.dispatchEvent(new HashChangeEvent("hashchange"));
}

/**
 * A spare entry is the screen under it once more, so Back from one goes past that screen
 * too: where it led before anything was given up. Nothing else ever moves off it: the
 * app's own step to the timer or a place ends where it lands.
 */
function passSpares(win: Window): void {
  if (isPlacing(win)) return;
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
  const place = placeComing(win);
  placed.delete(win);
  if (place && place.before.here.route !== TIMER) {
    const { steps, here } = place.before;
    putLevels(
      [...steps, here].filter(({ route }) => route !== TIMER),
      place.base,
      win,
    );
    keep(win);
    win.dispatchEvent(new HashChangeEvent("hashchange"));
    return;
  }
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
  if (step && step.route !== TIMER) {
    const by = step.at - deep(win);
    // Already there; a step of nothing would load the page again.
    if (by !== 0) win.history.go(by);
    return;
  }
  // Pressed again before the first press has landed, the steps would add up and leave
  // the app.
  const on = placing.get(win);
  if (on && performance.now() < on.until) {
    on.routes = null;
    return;
  }
  // A window that has just closed is taking its entry off: together the two steps would
  // leave the app.
  if (performance.now() < (stepping.get(win) ?? 0)) {
    goBy(0, null, win);
    return;
  }
  const { steps } = trailHere(win);
  if (step || steps[0]?.route === TIMER) {
    const by = step ? step.at - deep(win) : -deep(win);
    if (by !== 0) goBy(by, null, win);
    return;
  }
  const over = deep(win);
  if (over === 0) {
    becomeTimer(win);
    return;
  }
  // Opened by its address, no timer lies under it: the first level becomes it.
  goBy(-over, null, win, undefined, becomeTimer);
}

// WebKit can merge two history.go calls made from the same entry. Remember
// a second Back until the first one reaches its parent. A lost step expires.
const backing = new WeakMap<
  Window,
  { parent: Step; again: boolean; until: number }
>();

/** One level up: the screen the one in view was opened from. */
export function goBack(win: Window = window): void {
  if (unnoted(win)) {
    win.history.back();
    return;
  }
  const parent = stepBelow(win);
  if (parent && parent.route !== TIMER) {
    const pending = backing.get(win);
    if (pending?.parent === parent && performance.now() < pending.until) {
      pending.again = true;
      return;
    }
    backing.set(win, { parent, again: false, until: performance.now() + 1000 });
  }
  goTo(parent, win);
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

/** Once the screen in view is on the trail, so that what opens over it can lead back to it. */
export function onceNoted(run: () => void, win: Window = window): void {
  // The timer can take keys before the app records even its first entry.
  if (kept.has(win) && !unnoted(win)) {
    run();
    return;
  }
  const off = onNoted(() => {
    off();
    run();
  });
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

/**
 * Another of the app's places in the place of this one: the timer under it, then its own
 * levels, the last one in view. Whatever was open is stepped out of first, so the history
 * never holds more than one place and Back never crosses from one to another.
 */
export function openStack(
  routes: readonly string[],
  win: Window = window,
): void {
  // Pressed again while the way there is under way: the last press says where.
  const on = placing.get(win);
  if (on && performance.now() < on.until) {
    on.routes = routes;
    return;
  }
  // A window that has just closed is taking its entry off: the place opens after that.
  if (performance.now() < (stepping.get(win) ?? 0)) {
    goBy(0, routes, win);
    return;
  }
  const { steps: under, here } = trailHere(win);
  // Opened by its address, a screen has no timer under it: its first entry is this one's.
  const cold = here.route !== TIMER && under[0]?.route !== TIMER;
  const before = trailHere(win);
  const put = (routes: readonly string[]) => {
    const top = routes.at(-1);
    if (top === undefined) return;
    // The screen in view stays in use until this one comes (feel/screens.ts). From place to
    // place nothing slides: the entry it leaves is not under the new one, and says so.
    // This push marks its own entry before noteRoute sees it. Save the timer's
    // spare entries here, just as noteRoute does for a change of address.
    sparesUnder = sparesHere(win) || 0;
    for (const hear of leaving)
      hear(here.route === TIMER ? here : { ...here, at: -1 });
    const base = cold ? 0 : 1;
    const mark = {
      [AT]: base,
      [STEPS]: cold ? [] : [{ route: TIMER, at: 0 }],
    };
    if (cold) win.history.replaceState(mark, "", top);
    else win.history.pushState(mark, "", top);
    placed.set(win, { routes, base, before });
    if (!waited) standLevels(win);
    keep(win);
    const tell = () => win.dispatchEvent(new HashChangeEvent("hashchange"));
    // What changes while the browser tells of a step back, React draws at once: the place
    // in view went, and an empty window stood there until the next one's code came.
    if (win.event?.type === "popstate") setTimeout(tell);
    else tell();
  };
  const over = here.route === TIMER ? timerWindows(win) : deep(win);
  if (over === 0) {
    put(routes);
    return;
  }
  goBy(-over, routes, win, put);
}
/** A place asked for and not in view yet: all its levels, and what was in view before it. */
type Coming = { routes: readonly string[]; base: number; before: Trail };
const placed = new WeakMap<Window, Coming>();
/** Whether somebody says when a screen is in view (`standLevels`). */
let waited = false;
export function waitForScreens(on = true): void {
  waited = on;
}
function placeComing(win: Window): Coming | null {
  const place = placed.get(win);
  return place &&
    place.routes.at(-1) === win.location.hash &&
    state(win)?.[AT] === place.base
    ? place
    : null;
}
/** The levels in the place of the entry in view, the last one in view. */
function putLevels(
  levels: readonly { route: string; name?: string }[],
  base: number,
  win: Window,
): void {
  const steps: Step[] = base === 0 ? [] : [{ route: TIMER, at: 0 }];
  levels.forEach(({ route, name }, i) => {
    const named = name === undefined ? {} : { name };
    const mark = {
      [AT]: base + i,
      [STEPS]: [...steps],
      ...(name === undefined ? {} : { [NAME]: name }),
    };
    if (i === 0) win.history.replaceState(mark, "", route);
    else win.history.pushState(mark, "", route);
    steps.push({ route, at: base + i, ...named });
  });
}
/**
 * The place asked for is in view: only now its lower levels go under it. Given up before,
 * it leaves none of them behind, and Back until then is the screen it was asked for on.
 */
export function standLevels(win: Window = window): void {
  const place = placeComing(win);
  placed.delete(win);
  if (!place) return;
  if (place.routes.length > 1) {
    putLevels(
      place.routes.map((route) => ({ route })),
      place.base,
      win,
    );
    keep(win, true);
  }
  win.dispatchEvent(new Event(PLACED));
}
/** The way to the screen in view, with the levels it will stand on once it has come. */
export function routesHere(win: Window = window): string[] {
  const place = placeComing(win);
  if (place) return [TIMER, ...place.routes];
  const { steps, here } = trailHere(win);
  return [...steps.map(({ route }) => route), here.route];
}
/** Until when a window's own step back may still land (input/window-levels.ts). */
const stepping = new WeakMap<Window, number>();
export function noteStepping(on: boolean, win: Window = window): void {
  if (on) stepping.set(win, performance.now() + 500);
  else stepping.delete(win);
}
/** Whether a way to another place is stepping back: a window's own step waits for it. */
export const isPlacing = (win: Window = window): boolean =>
  performance.now() < (placing.get(win)?.until ?? 0);
/** Steps back to the timer that have not landed, and the levels to put on it then. */
const placing = new WeakMap<
  Window,
  { routes: readonly string[] | null; until: number }
>();
/** A discarded history step must not open its queued place on the next popstate. */
export function cancelStalledPlace(
  source: Step,
  win: Window = window,
): boolean {
  const { here } = read(win);
  if (here.at !== source.at || here.route !== source.route) return false;
  placing.delete(win);
  return true;
}

function goBy(
  by: number,
  routes: readonly string[] | null,
  win: Window,
  put: (routes: readonly string[]) => void = (levels) => openStack(levels, win),
  timer?: (win: Window) => void,
): void {
  const way = { routes, until: performance.now() + 1000 };
  placing.set(win, way);
  win.addEventListener(
    "popstate",
    () => {
      if (placing.get(win) !== way) return;
      placing.delete(win);
      if (way.routes) put(way.routes);
      // The timer asked for while another's step landed: what is open still lies over it.
      else if (by === 0) goTo(null, win);
      else timer?.(win);
    },
    { once: true },
  );
  // Nothing to step over: the step that is under way is waited for.
  if (by !== 0) win.history.go(by);
}
/** The entries of windows open over the timer. */
const timerWindows = (win: Window) => {
  const windows = state(win)?.[WINDOWS];
  return typeof windows === "number" ? windows : 0;
};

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
  let steps = 0;
  const done = () => {
    win.removeEventListener("popstate", step);
    win.clearTimeout(fallback);
    if (win.location.hash === "#/tour") replaceRoute("#/", win);
  };
  function step() {
    if (win.location.hash !== "#/tour" || steps > 2) return done();
    const here = state(win);
    // Replace the tour's own address, never the temporary entry over it.
    // After a reload there can be an older guard underneath the live one.
    steps++;
    if (here?.cubehausBack) {
      if (steps === 1) return;
    } else if (!here?.[TOUR]) return done();
    win.history.back();
  }
  // Nothing came back (a guard that was never taken off): the address is replaced.
  const fallback = win.setTimeout(done, 1000);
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
    const pending = backing.get(win);
    backing.delete(win);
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
    if (
      pending?.again &&
      performance.now() < pending.until &&
      now.at === pending.parent.at &&
      now.route === pending.parent.route
    )
      goBack(win);
  };
  win.addEventListener("popstate", popped);
  return () => win.removeEventListener("popstate", popped);
}
