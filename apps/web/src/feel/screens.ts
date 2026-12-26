/**
 * A screen of its own stands over the one it was opened from, as the platform's navigation
 * does it (DESIGN.md sections 15a and 17c). On a touch screen it slides in from the right
 * on the sheet spring while the screen under it steps back a third and dims, and a finger
 * from the left edge takes it back off, one to one, the screen under it coming forward
 * with it. Let go, a flick decides: carried past half the width (or thrown) it leaves at
 * the finger's speed and the page goes back in its history; short, it springs home. A
 * finger can catch it mid-arrival or mid-return, as it can a sheet. The way back (its
 * link, a level chosen from its menu) sends it off along the same path before it acts.
 *
 * What lies under it is always drawn. The timer itself never leaves the page (App.tsx).
 * Any other screen is kept as it was left: a still copy of what it showed, at its scroll,
 * taken as the next one opens and put under the finger. When the way back has acted, the
 * copy stays in view until the real screen stands behind it, drawn and at its scroll, so
 * no code, data or layout that is still on its way is ever seen as an empty frame.
 *
 * In a browser tab the left edge is the browser's own Back swipe, which already shows the
 * page underneath: the screen then goes without a second move. A pointer's screen, keys
 * and reduced motion change at once (a pull still follows the finger).
 */
import {
  goTo,
  onLeave,
  openRoute,
  type Step,
  stepBelow,
  TIMER,
  trailHere,
} from "../navigation";
import { haptic } from "./haptics";
import { projection, reducedMotion, SPRINGS, springCurve } from "./spring";
import { type Still, stillOf, warmStill } from "./still-copy";

const TIMER_LAYER = '[data-part="timer-layer"]';
const OVER = '[data-part="screen-layer"]';
/** How far the timer steps back under a screen, as a share of the width. */
const STEP_BACK = 0.3;
/** The dim over the timer under a screen that stands fully in. */
const DIM = 0.1;
/** How near the left edge a finger must land to take the screen. */
const EDGE_PX = 24;
const CLAIM_PX = 10;
/** The share of the width a flick must be heading past to go back. */
const BACK_SHARE = 0.5;
/** A flick this fast goes back from anywhere (px per ms, rightward). */
const BACK_SPEED = 0.5;

type TransitionDocument = Document & {
  startViewTransition?(update: () => Promise<void>): {
    finished: Promise<void>;
    ready?: Promise<void>;
  };
};

interface Take {
  /** The screen one level up, or null for the timer. */
  to: Step | null;
  /** Something is drawn to go back to; without it the screen waits for the hand's end. */
  shown: boolean;
  id: number;
  x: number;
  y: number;
  from: number;
  width: number;
  claimed: boolean;
  armed: boolean;
  history: { x: number; t: number }[];
}

let take: Take | null = null;
/** The page owns its left edge (the app, a Home Screen web app), not a browser tab. */
let ownsEdge = false;
/** The screen has already left (a swipe, the way back): the next change plays nothing. */
let gone = false;
/** When a finger last touched the left edge in a browser tab (its own Back swipe). */
let browserEdgeAt = Number.NEGATIVE_INFINITY;
let edgeDown = false;
let committed: (() => void) | null = null;
let shown: object | null = null;

const coarse = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Whether screens move here: a touch screen that has not asked for less motion. */
export function screensMove(): boolean {
  return coarse() && !reducedMotion();
}

/** A screen as it was left: a still copy, and where it was scrolled. */
type Picture = Still & { scroll: number };
/** The screens under the one in view, by the place of their entry (navigation.ts). */
const pictures = new Map<number, Picture>();
/** The copy on the page now, under the screen or, for a moment after it left, over it. */
let mounted: Picture | null = null;
/** A screen was just opened: it slides in once it is on the page. */
let opened = false;

/** Copies the screen in view before the next one takes its place. */
function keepPicture(from: Step, doc: Document): void {
  opened = true;
  if (from.route === TIMER || !coarse()) return;
  const over = doc.querySelector<HTMLElement>(OVER);
  if (!over?.querySelector("main")) return;
  const still = stillOf(over, doc);
  if (!still) return;
  pictures.set(from.at, {
    ...still,
    scroll: doc.scrollingElement?.scrollTop ?? 0,
  });
}

function unmount() {
  mounted?.element.remove();
  mounted = null;
}

/** Puts the copy of the screen `to` on the page, under the one in view. */
function mount(to: Step, over: HTMLElement): Picture | null {
  const picture = pictures.get(to.at) ?? null;
  if (mounted === picture) return picture;
  unmount();
  if (!picture) return null;
  picture.element.removeAttribute("style");
  picture.element.removeAttribute("front");
  over.after(picture.element);
  picture.dress();
  picture.room.scrollTop = picture.scroll;
  for (const [each, top, left] of picture.inner) {
    each.scrollTop = top;
    each.scrollLeft = left;
  }
  mounted = picture;
  return picture;
}

/** The screen in view and what is drawn under it: the copy on the page, or the timer. */
function layers(doc: Document) {
  const over = doc.querySelector<HTMLElement>(OVER);
  const under = mounted?.element ?? doc.querySelector<HTMLElement>(TIMER_LAYER);
  const dim =
    mounted?.dim ??
    under?.querySelector<HTMLElement>('[data-part="under-dim"]') ??
    null;
  return over && under ? { over, under, dim } : null;
}

/** The same, with the screen `to` put under it first; `shown`: there was one to put. */
function layersTo(to: Step | null, doc: Document) {
  const over = doc.querySelector<HTMLElement>(OVER);
  if (!over) return null;
  const step = to && to.route !== TIMER ? to : null;
  if (!step) unmount();
  const shown = step ? mount(step, over) !== null : true;
  const parts = layers(doc);
  return parts && { parts, shown };
}

/** Where the screen stands now, in px right of its place: its live position, mid-move too. */
function standing(over: HTMLElement): number {
  const value = getComputedStyle(over).translate;
  if (!value || value === "none") return 0;
  const x = value.split(" ")[0] ?? "0";
  if (x.endsWith("%"))
    return (Number.parseFloat(x) / 100) * over.getBoundingClientRect().width;
  return Number.parseFloat(x) || 0;
}

function under(x: number, width: number) {
  const share = Math.min(1, Math.max(0, 1 - x / width));
  return { translate: `${-STEP_BACK * width * share}px 0`, dim: DIM * share };
}

/** Puts the screen `x` px right of its place, the timer following: compositor writes only. */
function place(
  parts: NonNullable<ReturnType<typeof layers>>,
  x: number,
  width: number,
) {
  const below = under(x, width);
  parts.over.style.translate = `${x}px 0`;
  parts.under.style.translate = below.translate;
  if (parts.dim) parts.dim.style.opacity = String(below.dim);
}

/** Shows the timer under the screen while the screen moves. */
function reveal(parts: NonNullable<ReturnType<typeof layers>>) {
  parts.under.removeAttribute("data-hidden");
  parts.over.setAttribute("data-moving", "");
}

/** The screen stands in: the timer under it is hidden again and the styles go. */
function rest(doc: Document) {
  const parts = layers(doc);
  if (!parts) return;
  for (const element of [parts.over, parts.under, parts.dim])
    if (element) {
      for (const running of element.getAnimations()) running.cancel();
      element.style.translate = "";
      element.style.opacity = "";
    }
  if (mounted) unmount();
  else parts.under.setAttribute("data-hidden", "");
  parts.over.removeAttribute("data-moving");
}

/** Moves the screen from `from` to `to` px on the sheet spring, starting at `speed` px/ms. */
function settle(
  parts: NonNullable<ReturnType<typeof layers>>,
  from: number,
  to: number,
  width: number,
  speed: number,
): Promise<void> {
  const elements = [parts.over, parts.under, parts.dim].filter(
    (element): element is HTMLElement => element !== null,
  );
  for (const element of elements)
    for (const running of element.getAnimations()) running.cancel();
  if (reducedMotion() || Math.abs(to - from) < 1) {
    place(parts, to, width);
    return Promise.resolve();
  }
  const curve = springCurve({
    ...SPRINGS.sheet,
    velocity: (speed * 1000) / (to - from),
  });
  const timing = {
    duration: curve.duration,
    easing: curve.easing,
    fill: "forwards" as const,
  };
  const [a, b] = [under(from, width), under(to, width)];
  const move = parts.over.animate(
    [{ translate: `${from}px 0` }, { translate: `${to}px 0` }],
    timing,
  );
  parts.under.animate(
    [{ translate: a.translate }, { translate: b.translate }],
    timing,
  );
  parts.dim?.animate(
    [{ opacity: String(a.dim) }, { opacity: String(b.dim) }],
    timing,
  );
  place(parts, to, width);
  return move.finished.then(
    () => {},
    () => Promise.reject(new Error("caught")),
  );
}

/**
 * A screen over the timer is on the page. Just opened on a touch screen it slides in over
 * the one it was opened from; otherwise (an address opened, a pointer, reduced motion) it
 * is simply there.
 */
export function screenArrived(doc: Document = document): void {
  const push = opened;
  opened = false;
  // Said again while it moves (its code came in two parts): the move goes on.
  if (!push && doc.documentElement.dataset.nav) return;
  const found = layersTo(push ? stepBelow() : null, doc);
  if (!found) return;
  const { parts } = found;
  if (!push || !found.shown || !screensMove()) {
    rest(doc);
    return;
  }
  const root = doc.documentElement;
  const width = parts.over.getBoundingClientRect().width || innerWidth;
  reveal(parts);
  place(parts, width, width);
  root.dataset.nav = "forward";
  const go = () => {
    settle(parts, width, 0, width, 0).then(
      () => {
        if (take?.claimed) return;
        delete root.dataset.nav;
        rest(doc);
      },
      // A finger caught it on the way in: the move is the finger's now.
      () => {},
    );
  };
  // A screen with only its head yet would slide in as an empty ground: the one it was
  // opened from stays in full view until there is something to bring in.
  const since = performance.now();
  const mine = ++arrival;
  const look = () => {
    if (mine !== arrival || root.dataset.nav !== "forward") return;
    if (hasBody(parts.over) || performance.now() - since > FILL_MS) go();
    else requestAnimationFrame(look);
  };
  look();
}

/** How long a screen just opened may wait for its first content before it slides in. */
const FILL_MS = 300;
/** Counts the screens opened: a wait for one ends when another takes its place. */
let arrival = 0;

/** Something of the screen stands under its head: words, a control or a picture. */
function hasBody(over: HTMLElement): boolean {
  if (over.querySelector('main [data-phase="loading"]')) return false;
  const seen = over.querySelectorAll(
    "main :is(svg, img, canvas, button, a, input, p, h2, h3, li, output)",
  );
  return [...seen].some(
    (each) =>
      !each.closest("header, [data-back]") &&
      each.getBoundingClientRect().height > 0,
  );
}

/** How long a copy may cover the screen it stands for while that is being drawn. */
const COVER_MS = 700;
/** How long it waits for the scroll alone, which a changed page may never reach. */
const SCROLL_MS = 250;
/** Hears the screen gone back to being on the page (App's layout effect). */
let returned: (() => void) | null = null;

/**
 * Sends the screen off to the right at `speed` px/ms, then goes back to `to` (null: the
 * timer).
 */
function leave(doc: Document, to: Step | null, from: number, speed: number) {
  const found = layersTo(to, doc);
  if (!found?.shown) {
    // Nothing drawn to slide off: the screen stays until the other is ready (App.tsx).
    goTo(to);
    return;
  }
  const { parts } = found;
  const width = parts.over.getBoundingClientRect().width || innerWidth;
  reveal(parts);
  doc.documentElement.dataset.nav = "back";
  parts.over.style.pointerEvents = "none";
  gone = true;
  const go = () => {
    if (mounted) uncover(doc, mounted, parts.over);
    goTo(to);
  };
  settle(parts, from, width, width, Math.max(speed, 0)).then(go, go);
}

/**
 * The copy stands full in view. The real screen is drawn behind it, in its own place, and
 * the copy goes once that shows the same: its parts there and its scroll given back.
 */
function uncover(doc: Document, picture: Picture, over: HTMLElement) {
  picture.element.setAttribute("front", "");
  for (const each of [picture.element, picture.dim])
    for (const running of each.getAnimations()) running.cancel();
  picture.element.style.translate = "";
  picture.dim.style.opacity = "0";
  for (const running of over.getAnimations()) running.cancel();
  over.style.translate = "";
  over.removeAttribute("data-moving");
  const done = () => {
    if (mounted !== picture) return;
    const free = () => {
      if (mounted === picture) unmount();
    };
    over.style.pointerEvents = "";
    delete doc.documentElement.dataset.nav;
    // Alike, nothing is seen of this; changed since, one eases into the other.
    picture.element
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: "both" })
      .finished.then(free, free);
  };
  const drawn = () => {
    returned = null;
    gone = false;
    clearTimeout(late);
    // The hand has the real screen from here on; the copy takes no touch.
    over.style.pointerEvents = "";
    const since = performance.now();
    let scroll = Number.NaN;
    let still = 0;
    const look = () => {
      if (mounted !== picture) return;
      const at = doc.scrollingElement?.scrollTop ?? 0;
      still = at === scroll ? still + 1 : 0;
      scroll = at;
      const waited = performance.now() - since;
      // It was here before: it does not play its entrance again behind its own picture.
      for (const each of over.getAnimations({ subtree: true }))
        if (Number.isFinite(each.effect?.getComputedTiming().endTime))
          each.finish();
      const whole =
        over.querySelectorAll("*").length >= Math.floor(picture.parts * 0.9);
      const placed =
        still >= 1 &&
        (Math.abs(at - picture.scroll) <= 1 || waited > SCROLL_MS);
      if ((whole && placed) || waited > COVER_MS) done();
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  };
  returned = drawn;
  const late = setTimeout(() => {
    if (returned === drawn) drawn();
  }, 4000);
}

/** Back one level, or to a level further up, along the finger's path where one drives. */
export function wayBackTo(
  to: Step | null,
  touched: boolean,
  doc: Document = document,
): void {
  const over = doc.querySelector<HTMLElement>(OVER);
  if (!over || gone) {
    if (!gone) goTo(to);
    return;
  }
  if (touched && screensMove()) leave(doc, to, standing(over), 0);
  else goTo(to);
}

/**
 * The address is going back to the timer from a screen over it: `apply` shows the timer.
 * A screen that has already left (a swipe, the way back) or that the browser's own Back
 * swipe took plays nothing more; otherwise a touch screen sees it slide off.
 */
export function leaveScreen(apply: () => void, doc: Document = document): void {
  const start = (doc as TransitionDocument).startViewTransition;
  const browserSwiped =
    edgeDown || performance.now() - browserEdgeAt < 800 || false;
  if (gone || browserSwiped || !start || !screensMove()) {
    gone = false;
    apply();
    return;
  }
  const root = doc.documentElement;
  committed?.();
  root.dataset.nav = "back";
  const transition = start.call(
    doc,
    () =>
      new Promise<void>((resolve) => {
        const done = () => {
          if (committed === done) committed = null;
          clearTimeout(late);
          resolve();
        };
        // The timer is already on the page under the screen; never hold it longer.
        const late = setTimeout(done, 1500);
        committed = done;
        apply();
      }),
  );
  shown = transition;
  // A move the browser gives up (the window resized or turned while it played) rejects
  // `ready`: the timer is on the page all the same, and nobody need hear of it.
  void transition.ready?.catch(() => {});
  void transition.finished
    .catch(() => {})
    .finally(() => {
      if (shown !== transition) return;
      shown = null;
      // Another screen may be sliding in by now: that mark is its own.
      if (root.dataset.nav === "back") delete root.dataset.nav;
    });
}

/** The screen in view changed (App's layout effect): a move waiting for it can play. */
export function screenShown(doc: Document = document): void {
  committed?.();
  warmSoon(doc);
  const { here, steps } = trailHere();
  // What lay over the screen in view is gone from the way back.
  for (const at of pictures.keys())
    if (here.route === TIMER || at > here.at) pictures.delete(at);
  const over = doc.querySelector<HTMLElement>(OVER);
  if (over) {
    if (returned) {
      gone = false;
      returned();
      return;
    }
    gone = false;
    // Its code still loading, it says itself when it is here (App.tsx, Arrived).
    if (opened && over.querySelector("main")) {
      // A level inside the screen in view (a try beside its list) is no new page: what
      // stands round it stays where it was.
      if (steps.at(-1)?.route !== here.route)
        doc.defaultView?.scrollTo({ top: 0, behavior: "instant" });
      screenArrived(doc);
    }
    return;
  }
  gone = false;
  opened = false;
  unmount();
  // Back on the timer: nothing of a move stays on it.
  const timer = doc.querySelector<HTMLElement>(TIMER_LAYER);
  if (timer) {
    for (const running of timer.getAnimations()) running.cancel();
    timer.style.translate = "";
    timer.removeAttribute("data-hidden");
  }
  // A slide off by hand has ended here; one played as a view transition clears its own.
  if (doc.documentElement.dataset.nav === "forward" || !shown)
    delete doc.documentElement.dataset.nav;
}

function onTouchStart(event: TouchEvent) {
  const touch = event.touches[0];
  if (take) end(take, true);
  if (event.touches.length !== 1 || !touch) return;
  const doc = (event.currentTarget as Document | null) ?? document;
  const parts = layers(doc);
  if (!parts || touch.clientX > EDGE_PX) return;
  if (!ownsEdge) {
    edgeDown = true;
    browserEdgeAt = performance.now();
    return;
  }
  const target = event.target instanceof Element ? event.target : null;
  if (
    gone ||
    parts.over.style.pointerEvents === "none" ||
    !target ||
    !parts.over.contains(target) ||
    target.closest("dialog[open]")
  )
    return;
  parts.over.addEventListener("touchmove", onTouchMove, { passive: false });
  const to = stepBelow();
  take = {
    to,
    shown: true,
    id: touch.identifier,
    x: touch.clientX,
    y: touch.clientY,
    from: 0,
    width: parts.over.getBoundingClientRect().width || innerWidth,
    claimed: false,
    armed: false,
    history: [],
  };
}

function onTouchMove(event: TouchEvent) {
  const current = take;
  let parts = layers(document);
  if (!current || !parts) return;
  const touch = [...event.changedTouches].find(
    ({ identifier }) => identifier === current.id,
  );
  if (!touch) return;
  if (event.touches.length > 1) {
    end(current, true);
    return;
  }
  const dx = touch.clientX - current.x;
  const dy = touch.clientY - current.y;
  if (!current.claimed) {
    // The page scrolls, or something under the finger took it first.
    if (event.defaultPrevented || Math.abs(dy) > CLAIM_PX || dx < -CLAIM_PX) {
      end(current, true);
      return;
    }
    if (dx < CLAIM_PX || dx < Math.abs(dy)) return;
    current.claimed = true;
    const found = layersTo(current.to, document);
    if (!found) return;
    parts = found.parts;
    current.shown = found.shown;
    current.from = standing(parts.over) - dx;
    for (const element of [parts.over, parts.under, parts.dim])
      if (element)
        for (const running of element.getAnimations()) running.cancel();
    if (current.shown) reveal(parts);
    document.documentElement.dataset.nav = "back";
  }
  event.preventDefault();
  const raw = current.from + dx;
  const x = raw < 0 ? -rubber(-raw, current.width) : raw;
  // With nothing drawn under it (a page reloaded deep in the app) the screen stays put
  // and changes when the hand lets go, rather than come off an empty ground.
  if (current.shown) place(parts, x, current.width);
  current.history.push({ x: raw, t: performance.now() });
  if (current.history.length > 6) current.history.shift();
  const armed = x > current.width * BACK_SHARE;
  if (armed !== current.armed) {
    current.armed = armed;
    if (armed) haptic("detent");
  }
}

/** Past its place it gives less and less, as a list does at its end. */
function rubber(over: number, size: number): number {
  const c = 0.55;
  return (over * size * c) / (size + c * over);
}

/** The finger's speed over its last moves, in px per ms (rightward is positive). */
function speedOf(current: Take): number {
  const { history } = current;
  const last = history[history.length - 1];
  if (!last || performance.now() - last.t > 80) return 0;
  const first = history.find(({ t }) => last.t - t <= 80) ?? last;
  const span = last.t - first.t;
  return span > 0 ? (last.x - first.x) / span : 0;
}

function end(current: Take, cancelled: boolean) {
  take = null;
  const parts = layers(document);
  parts?.over.removeEventListener("touchmove", onTouchMove);
  if (!current.claimed || !parts) return;
  const x = current.shown
    ? standing(parts.over)
    : Math.max(0, current.history.at(-1)?.x ?? 0);
  const speed = cancelled ? 0 : speedOf(current);
  const heading = x + projection(speed, 0.99);
  if (
    !cancelled &&
    speed > -0.1 &&
    (heading > current.width * BACK_SHARE || speed > BACK_SPEED)
  ) {
    if (!current.shown) delete document.documentElement.dataset.nav;
    leave(document, current.to, x, speed);
    return;
  }
  if (!current.shown) {
    delete document.documentElement.dataset.nav;
    return;
  }
  settle(parts, x, 0, current.width, Math.min(speed, 0)).then(
    () => {
      if (take?.claimed) return;
      delete document.documentElement.dataset.nav;
      rest(document);
    },
    () => {},
  );
}

function onTouchEnd(event: TouchEvent) {
  if (edgeDown && event.touches.length === 0) {
    edgeDown = false;
    browserEdgeAt = performance.now();
  }
  const current = take;
  if (!current) return;
  if (
    ![...event.changedTouches].some(
      ({ identifier }) => identifier === current.id,
    )
  )
    return;
  end(current, event.type === "touchcancel");
}

let lastPointer = "";

/**
 * A way back (a link marked `data-back`), pressed: one level up in the history, never a
 * new entry. By touch the screen goes off first, then the page goes back. Any other link
 * to a screen already gone through goes back to it (navigation.ts, `openRoute`).
 */
function onClick(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target : null;
  const link = target?.closest<HTMLAnchorElement>("a[href^='#/']");
  if (!link || event.defaultPrevented) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const to = link.getAttribute("href") ?? TIMER;
  if (!link.matches(`${OVER} a[data-back]`)) {
    if (!trailHere().steps.some((step) => step.route === to)) return;
    event.preventDefault();
    openRoute(to);
    return;
  }
  event.preventDefault();
  wayBackTo(stepBelow(), event.detail > 0 && lastPointer === "touch");
}

/** The styles of the screens on the page are read for their copies while it is idle. */
function warmSoon(doc: Document) {
  const win = doc.defaultView;
  if (!win || !coarse()) return;
  if (win.requestIdleCallback)
    win.requestIdleCallback(() => warmStill(doc), { timeout: 2000 });
  else win.setTimeout(() => warmStill(doc), 400);
}

/** Starts the screens' behaviour for the document (main.tsx, once). */
export function installScreens(
  doc: Document,
  options: { ownsEdge: boolean },
): void {
  ownsEdge = options.ownsEdge;
  onLeave((from) => keepPicture(from, doc));
  warmSoon(doc);
  doc.addEventListener(
    "pointerdown",
    (event) => {
      lastPointer = event.pointerType;
    },
    { capture: true, passive: true },
  );
  doc.addEventListener("touchstart", onTouchStart, { passive: true });
  doc.addEventListener("touchend", onTouchEnd, { passive: true });
  doc.addEventListener("touchcancel", onTouchEnd, { passive: true });
  doc.addEventListener("click", onClick);
}
