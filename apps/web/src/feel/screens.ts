/**
 * A screen of its own (Settings, Progress, Algorithms) over the timer, as the platform's
 * navigation does it (DESIGN.md section 15a). The timer stays where it is under the
 * screen, asleep (App.tsx): on a touch screen the screen slides in from the right over
 * it on the sheet spring while the timer steps back a third and dims, and a finger from
 * the left edge takes the screen back off it, one to one, the timer coming forward with
 * it. Let go, a flick decides: carried past half the width (or thrown) it leaves at the
 * finger's speed and the page goes back in its history; short, it springs home. A finger
 * can catch it mid-arrival or mid-return, as it can a sheet. The way back (its link)
 * sends it off along the same path before it acts.
 *
 * In a browser tab the left edge is the browser's own Back swipe, which already shows
 * the page underneath: the screen then goes without a second move. A pointer's screen,
 * keys and reduced motion change at once (a pull still follows the finger).
 *
 * The swipe goes where the way back in view goes (screens/Back.tsx), one level: from a
 * case to its list, from Settings › Account to Settings. Only a way back to the timer
 * shows the timer under the finger; any other takes the screen off over the ground, and
 * the level above stands in its place once the way back has acted.
 */
import { backToTimer, backWithin } from "../navigation";
import { haptic } from "./haptics";
import { projection, reducedMotion, SPRINGS, springCurve } from "./spring";

const UNDER = '[data-part="timer-layer"]';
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
  /** The way back in view when it does not lead to the timer: what the swipe presses. */
  nested: HTMLElement | null;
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

function layers(doc: Document) {
  const over = doc.querySelector<HTMLElement>(OVER);
  const under = doc.querySelector<HTMLElement>(UNDER);
  const dim = under?.querySelector<HTMLElement>('[data-part="under-dim"]');
  return over && under ? { over, under, dim: dim ?? null } : null;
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
  parts.under.setAttribute("data-hidden", "");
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
 * The screen over the timer is on the page. Pushed from the timer on a touch screen it
 * slides in; otherwise (an address opened, a pointer, reduced motion) it is simply there.
 */
export function screenArrived(pushed: boolean, doc: Document = document): void {
  const parts = layers(doc);
  if (!parts) return;
  if (!pushed || !screensMove()) {
    rest(doc);
    return;
  }
  const root = doc.documentElement;
  const width = parts.over.getBoundingClientRect().width || innerWidth;
  reveal(parts);
  place(parts, width, width);
  root.dataset.nav = "forward";
  settle(parts, width, 0, width, 0).then(
    () => {
      if (take?.claimed) return;
      delete root.dataset.nav;
      rest(doc);
    },
    // A finger caught it on the way in: the move is the finger's now.
    () => {},
  );
}

/** Sends the screen off to the right at `speed` px/ms, then goes back to the timer. */
function leave(doc: Document, from: number, speed: number) {
  const parts = layers(doc);
  if (!parts) {
    backToTimer();
    return;
  }
  const width = parts.over.getBoundingClientRect().width || innerWidth;
  reveal(parts);
  parts.over.style.pointerEvents = "none";
  gone = true;
  const go = () => backToTimer();
  settle(parts, from, width, width, Math.max(speed, 0)).then(go, go);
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
  gone = false;
  const parts = layers(doc);
  if (parts) return;
  // Back on the timer: nothing of a move stays on it.
  const timer = doc.querySelector<HTMLElement>(UNDER);
  if (timer) {
    for (const running of timer.getAnimations()) running.cancel();
    timer.style.translate = "";
    timer.removeAttribute("data-hidden");
  }
  if (doc.documentElement.dataset.nav === "forward")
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
  const control = wayBack(parts.over);
  take = {
    nested: control && !toTimer(control) ? control : null,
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
  const parts = layers(document);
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
    current.from = standing(parts.over) - dx;
    for (const element of [parts.over, parts.under, parts.dim])
      if (element)
        for (const running of element.getAnimations()) running.cancel();
    // The timer is shown only when that is where the swipe goes.
    if (current.nested) parts.over.setAttribute("data-moving", "");
    else reveal(parts);
    document.documentElement.dataset.nav = "back";
  }
  event.preventDefault();
  const raw = current.from + dx;
  const x = raw < 0 ? -rubber(-raw, current.width) : raw;
  place(parts, x, current.width);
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
  const x = standing(parts.over);
  const speed = cancelled ? 0 : speedOf(current);
  const heading = x + projection(speed, 0.99);
  if (
    !cancelled &&
    speed > -0.1 &&
    (heading > current.width * BACK_SHARE || speed > BACK_SPEED)
  ) {
    if (current.nested) leaveTo(current.nested, x, speed);
    else leave(document, x, speed);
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

/** The way back the screen in view shows: the innermost one (a case's, over its list's). */
export function wayBack(over: HTMLElement): HTMLElement | null {
  const shown = [
    ...over.querySelectorAll<HTMLElement>('[data-look="back"]'),
  ].filter(
    (element) =>
      !element.closest("dialog") && element.getClientRects().length > 0,
  );
  return shown[shown.length - 1] ?? null;
}

/** A way back to the timer itself (its link to `#/`, gone back to in the history). */
function toTimer(control: HTMLElement): boolean {
  return control.matches('a[data-back][href="#/"]');
}

/**
 * Takes the screen off to the right over the ground, presses the way back, and puts the
 * screen back in its place once the level above is on it.
 */
function leaveTo(control: HTMLElement, from: number, speed: number) {
  const parts = layers(document);
  if (!parts) {
    control.click();
    return;
  }
  const width = parts.over.getBoundingClientRect().width || innerWidth;
  const back = () => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener("popstate", heard);
      window.removeEventListener("hashchange", heard);
      clearTimeout(late);
      delete document.documentElement.dataset.nav;
      rest(document);
    };
    // The level above is drawn the frame after its change is heard.
    const heard = () =>
      requestAnimationFrame(() => requestAnimationFrame(done));
    window.addEventListener("popstate", heard);
    window.addEventListener("hashchange", heard);
    // A way back that changes no address or entry (a level of state alone) is drawn
    // within a frame or two: it is not waited for as long.
    const late = setTimeout(done, control.matches("a[href]") ? 500 : 150);
    // The level above is drawn in its place, unseen: what scrolls on it, drawn while the
    // screen still stood off to the side, stayed blank in WebKit.
    parts.over.style.opacity = "0";
    for (const running of parts.over.getAnimations()) running.cancel();
    parts.over.style.translate = "";
    control.click();
  };
  settle(parts, from, width, width, Math.max(speed, 0)).then(back, back);
}

let lastPointer = "";

/**
 * A way back (a link marked `data-back`), tapped: back in the history, never a new entry
 * (navigation.ts). Back to the timer, the screen goes off first, then the page goes back.
 */
function onClick(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target : null;
  const link = target?.closest<HTMLAnchorElement>(`${OVER} a[data-back]`);
  if (!link || event.defaultPrevented) return;
  event.preventDefault();
  const to = link.getAttribute("href") ?? "#/";
  if (to !== "#/") {
    backWithin(to);
    return;
  }
  const parts = layers(document);
  if (
    !parts ||
    gone ||
    event.detail === 0 ||
    lastPointer !== "touch" ||
    !screensMove()
  ) {
    backToTimer();
    return;
  }
  leave(document, standing(parts.over), 0);
}

/** Starts the screens' behaviour for the document (main.tsx, once). */
export function installScreens(
  doc: Document,
  options: { ownsEdge: boolean },
): void {
  ownsEdge = options.ownsEdge;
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
