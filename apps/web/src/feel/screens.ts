/**
 * A screen of its own stands over the one it was opened from, as the platform's navigation
 * does it (DESIGN.md sections 15a and 17c). On a touch screen it slides in from the right
 * on the sheet spring while the screen under it dims, and a finger
 * from the left edge takes it back off, one to one, the screen under it brightening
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
 * On the way in it is the same: a screen comes only whole. While its code, its styles or
 * what it shows are late, the person stays on the screen they are on and what they pressed
 * stays pressed. That screen is not dead meanwhile: another press, a key or Back does what
 * it always does, and the one on its way is given up. What does not come at all is said
 * (screens/Unloaded.tsx).
 *
 * In a browser tab the left edge is the browser's own Back swipe, which already shows the
 * page underneath: the screen then goes without a second move. A pointer's screen, keys
 * and reduced motion change at once (a pull still follows the finger).
 */
import { firstScramble } from "../first-scramble";
import { isTyping } from "../input/target";
import { destinationOf, isActivity } from "../nav/destinations";
import {
  COMMANDS,
  cancelStalledPlace,
  goBack,
  goTo,
  levelHere,
  onLeave,
  openRoute,
  type Step,
  standLevels,
  stepBelow,
  TIMER,
  trailHere,
  undoOpening,
  waitForScreens,
} from "../navigation";
import { loadMs } from "../ready-lazy";
import { haptic } from "./haptics";
import { projection, reducedMotion, SPRINGS, springCurve } from "./spring";
import { type Still, stillOf, warmStill } from "./still-copy";

const TIMER_LAYER = '[data-part="timer-layer"]';
const OVER = '[data-part="screen-layer"]';
const BAR = '[data-part="bar"]';
/** The dim over the timer under a screen that stands fully in. */
const DIM = 0.1;
/** How near the left edge a finger must land to take the screen. */
const EDGE_PX = 24;
const CLAIM_PX = 10;
/** The share of the width a flick must be heading past to go back. */
const BACK_SHARE = 0.5;
/** A flick this fast goes back from anywhere (px per ms, rightward). */
const BACK_SPEED = 0.5;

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
  /** What is told of the finger's moves: the screen, or what lay under its copy. */
  on: HTMLElement;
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
type Parts = NonNullable<ReturnType<typeof layers>>;
type Draw = (overTimer: boolean) => void;
interface Slide {
  parts: Parts;
  step: Step;
  leaving: boolean;
  after?: () => void;
  /** null after Escape: the destination is cancelled but the case is still leaving. */
  place?: HTMLElement | null;
  wanted?: Draw;
  stop(): void;
}
let slide: Slide | null = null;
// Browser Back changes the history before the screen it leaves starts moving.
let shownStep: Step | undefined;

const coarse = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Whether screens move here: a touch screen that has not asked for less motion. */
export function screensMove(): boolean {
  return coarse() && !reducedMotion();
}

/** A screen as it was left: a still copy, and where it was scrolled. */
type Picture = Still & { scroll: number; route: string };
/** The screens under the one in view, by the place of their entry (navigation.ts). */
const pictures = new Map<number, Picture>();
/** The copy on the page now, under the screen or, for a moment after it left, over it. */
let mounted: Picture | null = null;
/** A screen was just opened: it slides in once it is on the page. */
let opened = false;
/** When that was, and the place of the entry it was opened from. */
let openedAt = 0;
let openedFrom: Step = { route: TIMER, at: 0 };
/** A screen was asked for and nothing of it has come into view yet. */
let coming = false;

/** The place visible behind Back while its replacement is still loading. */
export const uncoveredPlace = () =>
  coming && mounted?.element.hasAttribute("front")
    ? destinationOf(mounted.route)
    : null;

/** A screen is on its way over another than the timer: given up, it leads back to that one. */
export const comingOverScreen = () => coming && openedFrom.route !== TIMER;

/** It is being given up: the address goes back at once, and nothing moves (App.tsx). */
let undoing = false;
export const openingUndone = (): boolean => undoing;

/** What was pressed last: it may be what opens a screen. */
let pressed: { control: Element; at: number } | null = null;
/** What opened the screen on its way, on the page and in its copy: pressed until it moves. */
let held: Element[] = [];
const HELD = "data-held";
/**
 * Past this it is a wait and no longer a press: the pressed fill says so. On a screen that
 * comes at once the fill would only be a flash.
 */
const LONG = "data-held-long";
const LONG_MS = 150;
let longer: ReturnType<typeof setTimeout> | undefined;
/** An address changes this soon after the press that asks for it. */
const PRESS_MS = 500;
function hold(control: Element) {
  control.setAttribute(HELD, "");
  held.push(control);
  longer = setTimeout(() => {
    for (const each of held) each.setAttribute(LONG, "");
  }, LONG_MS);
}
function letGo() {
  clearTimeout(longer);
  for (const each of held) {
    each.removeAttribute(HELD);
    each.removeAttribute(LONG);
  }
  held = [];
}

// The bar lives outside the copied layer. Keep it usable while a picture
// taken with it stands in for the screen a person is still looking at.
let waitingBar = false;
const barChanges = new Set<() => void>();
export const waitingWithBar = () => waitingBar;
export function watchWaitingBar(change: () => void) {
  barChanges.add(change);
  return () => {
    barChanges.delete(change);
  };
}
function showWaitingBar(on: boolean) {
  if (waitingBar === on) return;
  waitingBar = on;
  for (const change of barChanges) change();
}

/** What was on its way is not any more: its wait ends, and nothing stays pressed for it. */
function stopComing() {
  document.documentElement.removeAttribute("data-coming");
  coming = false;
  showWaitingBar(false);
  opened = false;
  arrival++;
  letGo();
}

/** Copies the screen in view before the next one takes its place. */
function keepPicture(from: Step, doc: Document): void {
  // The screen sliding off is not the one this is opened from, which has its picture.
  if (slide?.leaving) return;
  // The one asked for before was still on its way: there is nothing of it to copy.
  const unseen = opened;
  opened = true;
  doc.documentElement.toggleAttribute("data-coming", from.route === TIMER);
  coming = true;
  openedAt = performance.now();
  openedFrom = from;
  letGo();
  if (pressed?.control.isConnected && openedAt - pressed.at < PRESS_MS)
    hold(pressed.control);
  pressed = null;
  if (from.route === TIMER || from.at < 0) return;
  if (unseen) {
    pictures.delete(from.at);
    return;
  }
  const over = doc.querySelector<HTMLElement>(OVER);
  if (!over?.querySelector("main")) return;
  const still = stillOf(over, doc);
  if (!still) return;
  // Pictures of the one-handed sets name the hand that holds the cube by the same mark.
  for (const each of still.room.querySelectorAll(`:is(a, button)[${HELD}]`))
    held.push(each);
  pictures.set(from.at, {
    ...still,
    route: from.route,
    scroll: doc.scrollingElement?.scrollTop ?? 0,
  });
}

export function forgetPictures(): void {
  pictures.clear();
}

function unmount() {
  returned = null;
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
  if (!picture.dress()) {
    picture.element.remove();
    return null;
  }
  picture.room.scrollTop = picture.scroll;
  for (const [each, top, left] of picture.inner) {
    each.scrollTop = top;
    each.scrollLeft = left;
  }
  mounted = picture;
  return picture;
}

/**
 * The screen in view and what is drawn under it: the copy on the page, or the timer. The
 * timer has a row of its own at the foot, so over it the phone's bar moves with its screen;
 * a copy was taken with the same bar, which stays where it is.
 */
function layers(doc: Document) {
  const over = doc.querySelector<HTMLElement>(OVER);
  const under = mounted?.element ?? doc.querySelector<HTMLElement>(TIMER_LAYER);
  const dim =
    mounted?.dim ??
    under?.querySelector<HTMLElement>('[data-part="under-dim"]') ??
    null;
  const bar = mounted ? null : doc.querySelector<HTMLElement>(BAR);
  return over && under ? { over, under, dim, bar } : null;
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

// Keep the controls under the moving edge at their tap positions.
const shade = (x: number, width: number) =>
  String(DIM * Math.min(1, Math.max(0, 1 - x / width)));

/** Puts the screen `x` px right of its place, the timer following: compositor writes only. */
function place(
  parts: NonNullable<ReturnType<typeof layers>>,
  x: number,
  width: number,
) {
  parts.over.style.translate = `${x}px 0`;
  if (parts.bar) parts.bar.style.translate = `${x}px 0`;
  if (parts.dim) parts.dim.style.opacity = shade(x, width);
}

/** Shows the timer under the screen while the screen moves. */
function reveal(parts: NonNullable<ReturnType<typeof layers>>) {
  parts.under.removeAttribute("data-hidden");
  parts.over.setAttribute("data-moving", "");
}

/**
 * A screen opened by its address waits on its own ground, the bar or the rail in its place:
 * nobody has been on the timer, so it is not what they see first.
 */
function waitOnGround(doc: Document, on: boolean) {
  doc
    .querySelector(`${TIMER_LAYER} [data-part="under-dim"]`)
    ?.toggleAttribute("data-ground", on);
}

/** Restore both real layers even when a still was the moving screen's neighbour. */
function rest(
  doc: Document,
  over = doc.querySelector<HTMLElement>(OVER),
  onTimer = !over,
) {
  delete doc.documentElement.dataset.nav;
  waitOnGround(doc, false);
  const timer = doc.querySelector<HTMLElement>(TIMER_LAYER);
  for (const layer of [timer, over]) {
    if (!layer) continue;
    layer.style.translate = "";
    layer.style.opacity = "";
    layer.style.pointerEvents = "";
    layer.removeAttribute("data-moving");
    layer.inert = layer === over ? onTimer : !onTimer;
    layer.toggleAttribute("data-hidden", layer.inert);
  }
  if (over) over.hidden = onTimer;
  const bar = doc.querySelector<HTMLElement>(BAR);
  if (bar) bar.style.translate = "";
  if (timer) {
    const dim = timer.querySelector<HTMLElement>('[data-part="under-dim"]');
    if (dim) dim.style.opacity = onTimer ? "0" : "";
  }
}

/** While React still owns the layer, a detached node must return to its slot
 * before paint. React releases the ref before removing the layer itself. */
export function screenLayer(over: HTMLElement | null) {
  if (!over) return;
  const parent = over.parentNode;
  if (!parent) return;
  const changes = new MutationObserver((records) => {
    if (!over.isConnected && parent.isConnected) {
      const next = records.find((r) =>
        [...r.removedNodes].includes(over),
      )?.nextSibling;
      parent.insertBefore(over, next?.parentNode === parent ? next : null);
      if (slide) finish(slide);
      else screenShown();
    } else if (slide && !slide.parts.under.isConnected) finish(slide);
  });
  changes.observe(parent, { childList: true });
  return () => {
    changes.disconnect();
    if (slide?.parts.over === over) finish(slide);
  };
}

/** Only the current slide may settle its layers and consume the requested navigation. */
function finish(current: Slide, takeover = false) {
  if (current !== slide) return;
  slide = null;
  current.stop();
  if (takeover) return;
  const {
    parts: { over },
    leaving,
    after,
    wanted,
  } = current;
  const doc = over.ownerDocument;
  // Only Timer can replace the uncovered screen immediately. Keep the
  // copy in front until the destination of any other tap has been drawn.
  if (current.place?.dataset.place === "timer" && !wanted) unmount();
  const { here } = trailHere();
  const back =
    leaving &&
    (!wanted ||
      (mounted ? pictures.get(here.at) === mounted : here.route === TIMER));
  const timer =
    leaving && !mounted && (back || here.route !== current.step.route);
  rest(doc, over, timer);
  if (back && mounted) uncover(doc, mounted, over, !!current.place && !wanted);
  else unmount();
  if (wanted) {
    gone = false;
    if (timer && here.route !== TIMER)
      keepPicture({ route: TIMER, at: 0 }, doc);
    wanted(timer);
  } else if (after) {
    const { place } = current;
    if (!place) traverse(doc, after);
    else if (place.dataset.place === "timer") traverse(doc, () => goTo(null));
    else traverse(doc, () => place.click());
  }
}

/** A control already took the way back, with or without a touch spring.
 * Its history notification must not start another move. */
function traverse(doc: Document, go: () => void) {
  const { here } = trailHere();
  gone = true;
  go();
  setTimeout(() => {
    // A copy waiting for its real screen has its own deadline in uncover.
    if (gone && !slide && !returned && trailHere().here === here)
      screenShown(doc);
  }, 300);
}

/** One owner for the spring, its deadline and all the ways it can end. */
function settle(
  parts: Parts,
  from: number,
  to: number,
  width: number,
  speed: number,
  after?: () => void,
  wanted?: Draw,
) {
  const doc = parts.over.ownerDocument;
  const step = slide?.step ?? trailHere().here;
  // Over another screen the bar stood still: over the timer it leaves from there.
  const barFrom = parts.bar && to > 0 ? standing(parts.bar) : from;
  if (slide) finish(slide, true);
  const moves: Animation[] = [];
  const done = () => finish(current);

  const curve = springCurve({
    ...SPRINGS.sheet,
    velocity: (speed * 1000) / (to - from || 1),
  });
  const deadline = setTimeout(done, curve.duration + 300);
  const current: Slide = {
    parts,
    step,
    leaving: to > 0,
    ...(after && { after }),
    ...(wanted && { wanted }),
    stop() {
      clearTimeout(deadline);
      doc.removeEventListener("visibilitychange", done);
      for (const move of moves) move.cancel();
    },
  };
  slide = current;
  reveal(parts);
  doc.documentElement.dataset.nav = current.leaving ? "back" : "forward";
  if (doc.hidden || reducedMotion() || Math.abs(to - from) < 1) return done();
  doc.addEventListener("visibilitychange", done);
  const timing = { ...curve, fill: "forwards" as const };
  try {
    const path = (from: number) => [
      { translate: `${from}px 0` },
      { translate: `${to}px 0` },
    ];
    const move = parts.over.animate(path(from), timing);
    moves.push(move);
    if (parts.bar) moves.push(parts.bar.animate(path(barFrom), timing));
    void move.finished.then(done, done);
    if (parts.dim)
      moves.push(
        parts.dim.animate(
          [{ opacity: shade(from, width) }, { opacity: shade(to, width) }],
          timing,
        ),
      );
  } catch {
    done();
  }
}

/**
 * A screen over the timer is on the page. A push on touch slides it over the one
 * it was opened from. A direct visit takes its place on its own ground once ready.
 */
export function screenArrived(doc: Document = document): void {
  // Its styles came with its code.
  warmSoon(doc);
  const push = opened;
  if (push) shownStep = trailHere().here;
  opened = false;
  // Said again while it moves (its code came in two parts): the move goes on.
  if (slide || (!push && returned)) return;
  const found = layersTo(
    push ? (openedFrom.at < 0 ? openedFrom : stepBelow()) : null,
    doc,
  );
  if (!found) return;
  const { parts } = found;
  const direct = !push && !parts.under.hasAttribute("data-hidden");
  rest(doc, parts.over);
  const moves = push && screensMove();
  const ready = () => {
    if (!hasBody(parts.over)) return false;
    // Settings and Progress fade in on desktop. Their first frame is transparent.
    const main = parts.over.querySelector("main");
    return !direct || (main && getComputedStyle(main).opacity !== "0");
  };
  if ((!push && !direct) || !found.shown || (!moves && ready())) {
    stopComing();
    standLevels();
    unmount();
    return;
  }
  const width = parts.over.getBoundingClientRect().width || innerWidth;
  reveal(parts);
  place(parts, width, width);
  waitOnGround(doc, direct);
  if (moves)
    // Waiting, it is off the screen whole, with the ground it has past its left edge.
    parts.over.style.translate = `${width + 8}px 0`;
  else {
    // It will not move: it waits in its place, unseen, and nothing can be pressed on it.
    parts.over.style.translate = "";
    if (parts.bar) parts.bar.style.translate = "";
    parts.over.style.opacity = "0";
    parts.over.style.pointerEvents = "none";
  }
  const go = () => {
    stopComing();
    standLevels();
    parts.under.inert = true;
    if (moves) settle(parts, width, 0, width, 0);
    else {
      rest(doc);
      unmount();
    }
  };
  // The one it was opened from stays in full view until this one is whole. What it shows
  // has as long as its code has, from the press, and a while of its own.
  const last = Math.max(openedAt + loadMs(), performance.now() + FILL_MS);
  const mine = ++arrival;
  let told = false;
  const look = () => {
    if (mine !== arrival) return;
    if (ready()) {
      go();
      return;
    }
    showWaitingBar(!!mounted?.room.parentElement?.hasAttribute("data-bar"));
    heedTimer(doc);
    if (!told && performance.now() > last) {
      told = true;
      // One that says itself what it is waiting for says it on its own ground.
      if (loading(parts.over) || !tooLate) {
        go();
        return;
      }
      tooLate();
    }
    requestAnimationFrame(look);
  };
  look();
}

/** How long a screen whose code came late has for its content before it is given up. */
const FILL_MS = 2000;
/** Counts the screens opened: a wait for one ends when another takes its place. */
let arrival = 0;
/**
 * Runs once the screen that asks is the one in view: a key pressed on the way to it never
 * acts on something nobody sees. What it returns takes the asking back.
 */
export function onceInView(
  run: () => void,
  doc: Document = document,
): () => void {
  let frame = 0;
  const look = () => {
    if (
      coming ||
      doc.documentElement.dataset.nav ||
      doc.querySelector(UNLOADED)
    )
      frame = requestAnimationFrame(look);
    else run();
  };
  look();
  return () => cancelAnimationFrame(frame);
}
/** Puts what is said of a screen that did not come in its place (App.tsx). */
let tooLate: (() => void) | null = null;
export function onTooLate(say: () => void): () => void {
  tooLate = say;
  return () => {
    if (tooLate === say) tooLate = null;
  };
}

const loading = (over: HTMLElement) =>
  over.querySelector('main [data-phase="loading"]') !== null;
/**
 * What did not open in time stands behind the message that says so (screens/Unloaded.tsx),
 * unseen: whether it has become whole. A page of its own (App.tsx) stands in no layer and
 * is whole once its code is here.
 */
export function wholeBehind(doc: Document = document): boolean {
  const over = doc.querySelector<HTMLElement>(OVER);
  return over === null || filled(over);
}

/** While the screen opened from the timer is on its way, the timer takes its presses. */
function heedTimer(doc: Document) {
  const timer = doc.querySelector<HTMLElement>(TIMER_LAYER);
  if (coming && !mounted && timer) timer.inert = false;
}

/**
 * Something of the screen stands under its head: words, a control or a picture. The row of
 * tabs under a title is the head's too (Practice): it is there before what it shows.
 */
function hasBody(over: HTMLElement): boolean {
  return over.querySelector(UNLOADED) !== null || filled(over);
}
const UNLOADED = 'main[data-part="unloaded"]';
function filled(over: HTMLElement): boolean {
  if (loading(over))
    return (
      over.querySelector(
        'main [data-phase="loading"] > [data-part="tr-note"]:not([data-late])',
      ) !== null
    );
  const seen = over.querySelectorAll(
    `main:not([data-part="unloaded"]) :is(svg, img, canvas, button, a, input, p, h2, h3, li, output)`,
  );
  return [...seen].some(
    (each) =>
      !each.closest("header, [data-back], main > [data-tabs]") &&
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
  const width = found.parts.over.getBoundingClientRect().width || innerWidth;
  settle(found.parts, from, width, width, Math.max(speed, 0), () => goTo(to));
}

/** Freeze the moving page. A step back turns it round, every other request
 * replaces the one to draw at rest. A native edge swipe already moved the page.
 * Asked for the timer, a screen that came in over another leaves straight to the timer:
 * the copy of that other one goes as it turns. */
export function changeScreen(
  draw: Draw,
  toTimer: boolean,
  doc: Document = document,
) {
  const { here } = trailHere();
  // Turned round, a screen uncovers what it came in over: that has to be where it goes.
  const uncovers =
    toTimer || (mounted !== null && pictures.get(here.at) === mounted);
  if (slide && (slide.leaving || here.at >= slide.step.at || !uncovers)) {
    slide.wanted = draw;
    return;
  }
  const back =
    toTimer &&
    !gone &&
    !coming &&
    !edgeDown &&
    performance.now() - browserEdgeAt >= 800 &&
    screensMove();
  const parts =
    back || (slide && toTimer && mounted)
      ? layersTo(null, doc)?.parts
      : slide?.parts;
  if (!parts) return draw(false);
  const width = parts.over.getBoundingClientRect().width || innerWidth;
  settle(parts, standing(parts.over), width, width, 0, undefined, draw);
}

/**
 * The copy stands full in view. The real screen is drawn behind it, in its own place, and
 * the copy goes once that shows the same: its parts there and its scroll given back.
 */
function uncover(
  doc: Document,
  picture: Picture,
  over: HTMLElement,
  changedPlace = false,
) {
  // Until the new route commits, the layer behind the copy still belongs
  // to the departing list. Only the fixed navigation can take a press.
  if (changedPlace) over.inert = true;
  picture.element.setAttribute("front", "");
  picture.dim.style.opacity = "0";
  const done = () => {
    if (mounted !== picture) return;
    if (changedPlace) {
      stopComing();
      standLevels();
      over.inert = false;
    }
    unmount();
  };
  const drawn = () => {
    returned = null;
    gone = false;
    clearTimeout(late);
    const since = performance.now();
    // Cancelling an opening from the keyboard can put the original page
    // straight back at its saved scroll. Give it the very next key.
    const immediate =
      !changedPlace && !screensMove() && shownStep?.route === picture.route;
    let scroll = immediate ? picture.scroll : Number.NaN;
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
      // A different destination has neither the copy's scroll nor its
      // number of elements. Its entrance must still finish behind the copy.
      const ready = changedPlace
        ? hasBody(over)
        : over.querySelectorAll("*").length >=
            Math.floor(picture.parts * 0.9) &&
          still >= 1 &&
          (Math.abs(at - picture.scroll) <= 1 || waited > SCROLL_MS);
      if (ready || waited > COVER_MS) done();
      else requestAnimationFrame(look);
    };
    if (immediate) look();
    else requestAnimationFrame(look);
  };
  returned = drawn;
  // A landed place can suspend for as long as its code takes. Only give up
  // a queued destination if the browser never left the source entry.
  const source = trailHere().here;
  const late = setTimeout(() => {
    if (returned !== drawn) return;
    if (!changedPlace) drawn();
    else if (!coming && cancelStalledPlace(source)) {
      gone = false;
      done();
    }
  }, 4000);
}

/** Back one level, or to a level further up, along the finger's path where one drives. */
export function wayBackTo(
  to: Step | null,
  touched: boolean,
  doc: Document = document,
): void {
  const over = doc.querySelector<HTMLElement>(OVER);
  if (slide?.leaving && slide.after && (!to || to.route === TIMER)) {
    // Backquote replaces the pending step just like a tap on the fixed link.
    slide.place = doc.querySelector<HTMLElement>(
      `${fixedPlace}[data-place="timer"]`,
    );
    return;
  }
  if (gone || slide?.leaving) return;
  // One opened from here is on its way still: it is given up, and nothing slides off.
  if (undo(doc)) return;
  if (over && !coming && touched && screensMove())
    leave(doc, to, standing(over), 0);
  else traverse(doc, () => goTo(to));
}

/** The screen in view changed (App's layout effect): a move waiting for it can play. */
export function screenShown(doc: Document = document): void {
  if (slide) return;
  warmSoon(doc);
  const { here, steps } = trailHere();
  // What lay over the screen in view is gone from the way back.
  for (const at of pictures.keys())
    if (here.route === TIMER || at > here.at) pictures.delete(at);
  const over = doc.querySelector<HTMLElement>(OVER);
  shownStep = over ? here : undefined;
  // Gone back from before it came into view, whether its code was here or not: nothing is
  // on its way any more, and nothing slides. A copy in view stands for the screen gone back
  // to until that is drawn behind it.
  if (coming && !undoing && here.at <= openedFrom.at) {
    stopComing();
    if (over && mounted) uncover(doc, mounted, over);
  }
  if (over) {
    // On a direct visit React has already made the timer inert. The screen's ground lies
    // over it until Arrived has both the screen's code and something to show.
    if (!coming && !returned && !over.querySelector("main"))
      waitOnGround(doc, true);
    else if (!coming && (returned || !over.hasAttribute("data-moving"))) {
      // Back cancelled a pending push. Its hidden or translated layer now
      // holds the original screen behind the copy we are about to remove.
      rest(doc, over);
    }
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
    } else heedTimer(doc);
    return;
  }
  gone = false;
  // A page of its own (signal capture, move) replaces the timer altogether.
  // A temporary return to the timer can still be waiting for another screen.
  // Commands cover a pending screen until dismissed. Keep its cancellation
  // handlers ready for the return, but leave the commands their own input.
  if (here.route === TIMER || !doc.querySelector(TIMER_LAYER)) stopComing();
  unmount();
  rest(doc);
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
  // On the way to another screen a copy is in view, which takes no touch: the finger comes
  // down on what lies under it. That screen has just been given up (`heedPresses`), so the
  // one the copy stands for is pulled.
  const on = parts.over.contains(target)
    ? parts.over
    : mounted && target instanceof HTMLElement
      ? target
      : null;
  if (
    gone ||
    slide?.leaving ||
    (coming && on !== parts.over) ||
    parts.over.style.pointerEvents === "none" ||
    !target ||
    !on ||
    target.closest("dialog[open]") ||
    // A sheet over the screen has the finger to itself (input/window-levels.ts).
    doc.querySelector('[role="dialog"][data-level]')
  )
    return;
  on.addEventListener("touchmove", onTouchMove, { passive: false });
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
    on,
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
    // It leaves what it opened behind: that comes no more, and the pull is this screen's.
    if (coming) {
      undo();
      current.to = stepBelow();
    }
    const found = layersTo(current.to, document);
    if (!found) return;
    parts = found.parts;
    current.shown = found.shown;
    current.from = standing(parts.over) - dx;
    if (slide) finish(slide, true);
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
  current.on.removeEventListener("touchmove", onTouchMove);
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
  settle(parts, x, 0, current.width, Math.min(speed, 0));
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

/** Runs what draws the page anew before the press that asked for it goes on (App.tsx). */
let atOnce = (run: () => void): void => run();
/** Where a finger went down on the screen in view while another is on its way. */
let landed: {
  id: number;
  x: number;
  y: number;
  control?: HTMLElement | null;
  source?: Step | undefined;
} | null = null;

export const sliding = (doc: Document = document) =>
  !!doc.documentElement.dataset.nav;

/** Back is taking the phone's bar off with its screen: a name in it opens nothing. */
export const barLeaves = (doc: Document = document) =>
  doc.documentElement.dataset.nav === "back" && !mounted;

/** The timer hears shortcuts as Back starts, but edits wait until the solve is in view. */
export const timerExposed = () =>
  !slide?.leaving &&
  document.querySelector<HTMLElement>(TIMER_LAYER)?.inert === false;

const navigationControls =
  '[data-action="trainers"], [data-action="progress"], [data-action="settings"], [role="tab"], [data-look="back"], [data-back]';

const fixedPlace = ':is([data-part="bar"], [data-part="rail"]) a[data-place]';

/**
 * The name of the bar that stands at this point once its screen is in. The timer's row has
 * the same one there (nav.css), so a finger quick to follow the first press aims at that
 * place and not at the names still on their way to it.
 */
function arrivingName(doc: Document, x: number, y: number) {
  const bar = doc.querySelector<HTMLElement>(BAR);
  if (!bar?.checkVisibility({ visibilityProperty: true })) return null;
  const off = standing(bar);
  const names = bar.querySelectorAll<HTMLElement>("a[data-place]");
  return (
    [...names].find((name) => {
      const { left, right, top, bottom } = name.getBoundingClientRect();
      return x >= left - off && x < right - off && y >= top && y < bottom;
    }) ?? null
  );
}

/**
 * `read`s the page as the finger saw it, drawn a frame before it came down. It is heard a
 * frame later, on a busy phone several, and the screen going off is by then past it.
 */
function asLanded<T>(time: number, read: () => T): T {
  const late = Number(document.timeline.currentTime) - time + 16;
  const moves = (late > 0 && slide ? [slide.parts.over, slide.parts.bar] : [])
    .flatMap((layer) => layer?.getAnimations() ?? [])
    .filter(
      ({ playState, currentTime }) => playState === "running" && currentTime,
    )
    .map((move) => [move, Number(move.currentTime)] as const);
  for (const [move, now] of moves) move.currentTime = Math.max(0, now - late);
  try {
    return read();
  } finally {
    for (const [move, now] of moves) move.currentTime = now;
  }
}

function navigationAt(doc: Document, x: number, y: number) {
  if (doc.documentElement.dataset.nav === "forward")
    return arrivingName(doc, x, y);
  if (doc.documentElement.dataset.nav !== "back") return null;
  const parts = layers(doc);
  if (!parts) return null;
  const { over, under, bar } = parts;
  const hit = doc.elementFromPoint(x, y);
  // The names leaving with their screen are no longer where they were aimed at: a press
  // there is nobody's, neither theirs nor of what the bar covers.
  if (bar?.contains(hit)) return null;
  const place = hit?.closest<HTMLElement>(fixedPlace);
  if (place) return place;
  if (over.contains(hit))
    return (
      hit?.closest<HTMLElement>(`a[href^="#/"], ${navigationControls}`) ?? null
    );

  // The exposed timer or copy is inert. Let the browser hit-test it only for
  // this lookup, and only for the controls that already worked there.
  const inert = under.inert;
  const room = mounted?.room;
  under.inert = false;
  if (room) room.style.pointerEvents = "auto";
  try {
    const visible = doc.elementFromPoint(x, y);
    if (!under.contains(visible)) return null;
    const root = room?.getRootNode();
    const target =
      root instanceof ShadowRoot ? root.elementFromPoint(x, y) : visible;
    // Back on the exposed copy would take a second step before the first lands.
    const control = target?.closest<HTMLElement>(navigationControls);
    return control?.matches('[data-look="back"], [data-back]')
      ? null
      : (control ?? null);
  } finally {
    if (room) room.style.pointerEvents = "";
    under.inert = inert;
  }
}

/**
 * The screen on its way is given up, and nothing of it comes later: the one it was opened
 * from is the one in view, in its place in the history, before this returns. False: none
 * is, or it is a level inside a screen, whose owner closes it.
 */
function undo(doc: Document = document): boolean {
  if (!coming || levelHere() !== null) return false;
  const over = doc.querySelector<HTMLElement>(OVER);
  const picture = mounted;
  stopComing();
  if (picture && over) {
    rest(doc, over);
    // Its copy is what is seen: it stands until the screen itself is drawn behind it.
    gone = true;
    uncover(doc, picture, over);
  }
  undoing = true;
  try {
    atOnce(() => undoOpening());
  } finally {
    undoing = false;
  }
  if (picture)
    doc.defaultView?.scrollTo({ top: picture.scroll, behavior: "instant" });
  return true;
}

/** On what opened it: the press is the same one again. It may lie in the copy. */
const onHeld = ({ clientX, clientY }: PointerEvent) =>
  held.some((each) => {
    const { left, right, top, bottom } = each.getBoundingClientRect();
    return (
      clientX >= left && clientX <= right && clientY >= top && clientY <= bottom
    );
  });

/**
 * While a screen is on its way the one in view is in use: what is pressed there does what
 * it always does, and the one on its way is given up first. `heard` says whether a key
 * means something on the timer, `ahead` whether the screen on its way takes it, not yet in
 * view; any other is nobody's. `now` draws the page before the press goes on.
 */
export function heedPresses(
  heard: (key: KeyboardEvent) => boolean,
  ahead: (key: KeyboardEvent) => boolean,
  commands: (key: KeyboardEvent) => boolean,
  now: (run: () => void) => void,
  doc: Document = document,
): () => void {
  atOnce = now;
  const overTimer = () => !mounted && openedFrom.route === TIMER;
  let movingPress = false;
  const down = (event: PointerEvent) => {
    landed = null;
    // The rail stands outside both sliding layers. Settle the incoming screen
    // before its neighbour is opened so the rail keeps the whole press.
    if (
      slide &&
      !slide.leaving &&
      !slide.wanted &&
      event.target instanceof Element &&
      event.target.closest('[data-part="rail"] [data-place]')
    )
      finish(slide);
    movingPress = sliding(doc);
    if (movingPress) {
      event.stopImmediatePropagation();
      event.preventDefault();
      const { pointerId: id, clientX: x, clientY: y } = event;
      if (event.button === 0) {
        const control = asLanded(event.timeStamp, () =>
          navigationAt(doc, x, y),
        );
        const source = control?.matches(
          `${OVER} a[href^="#/"]:not([data-back])`,
        )
          ? shownStep
          : undefined;
        landed = { id, x, y, control, source };
      }
      return;
    }
    // A copy uncovered by Back is already the destination of that step.
    // Replaying its taps on the previous route would open a hidden case.
    if (mounted?.element.hasAttribute("front")) return;
    if (!coming || location.hash === COMMANDS || onHeld(event)) return;
    const edge = event.clientX <= EDGE_PX;
    // Where the edge is the browser's, a finger there may be its Back, which gives the
    // screen up by itself. Else the timer begins at the touch, and a copy cannot be
    // pulled off by its edge.
    const browsers = edge && !ownsEdge && event.pointerType === "touch";
    if (!browsers && (overTimer() || (mounted && edge))) undo(doc);
    else landed = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const up = ({
    pointerId,
    clientX,
    clientY,
    target,
    pointerType,
  }: PointerEvent) => {
    const from = landed;
    landed = null;
    if (from?.id !== pointerId) return;
    if (Math.hypot(clientX - from.x, clientY - from.y) > CLAIM_PX) return;
    if ("control" in from) {
      const control = from.control;
      // The fixed links sit outside both layers. Replace the pending Back
      // with the link's own action so it reopens its usual stack just once.
      if (control?.matches(fixedPlace)) {
        if (slide?.leaving && slide.after) {
          if (mounted || control.dataset.place === "timer") {
            slide.place = control;
            return;
          }
          // The rail changed its mind about going to Timer. Restore the
          // live screen now: tapping its own place may only scroll it.
          finish(slide, true);
          rest(doc);
        }
        // The finger came down as the screen moved and left once it stood: it slides off,
        // as for any finger on that name.
        if (
          control.dataset.place === "timer" &&
          pointerType === "touch" &&
          !slide &&
          !coming
        ) {
          const [first] = trailHere().steps;
          wayBackTo(first?.route === TIMER ? first : null, true, doc);
          return;
        }
        // Over a screen still coming in the place waits for it to stand (`changeScreen`),
        // and the timer turns it round where it is.
        control.click();
        return;
      }
      const href = control?.getAttribute("href");
      // A touch on the leaving screen follows its link from that entry.
      // In-app Back has not moved yet, but browser Back already has.
      const { source } = from;
      if (href && source && source.at > trailHere().here.at) {
        win.addEventListener(
          "hashchange",
          () => {
            if (win.location.hash === source.route) openRoute(href, win);
          },
          { once: true },
        );
        goTo(source, win);
      } else if (href) openRoute(href);
      else control?.click();
      return;
    }
    if (!coming) return;
    const copy = mounted !== null;
    const link =
      target instanceof Element
        ? target.closest<HTMLAnchorElement>("a[href]")
        : null;
    undo(doc);
    // The bar is live even over a picture. Let its own click act once.
    if (link?.closest('[data-part="bar"]')) return;
    // Cancelling a loading exercise restores the phone bar and removes its
    // temporary Back link before the browser can send the click.
    if (link?.matches('a[data-back][href="#/"]') && !link.isConnected) {
      wayBackTo(stepBelow(), pointerType === "touch", doc);
      return;
    }
    // Losing that header can also move a tab or exercise out from under
    // a finger. Send the press to the original link, never its replacement.
    if (
      !copy &&
      pointerType === "touch" &&
      link?.isConnected &&
      !link.contains(doc.elementFromPoint(clientX, clientY))
    ) {
      movingPress = true;
      link.click();
      return;
    }
    // The press went to a picture: what it shows there is pressed for it.
    if (copy)
      requestAnimationFrame(() =>
        doc
          .elementFromPoint(clientX, clientY)
          ?.closest<HTMLElement>(`${OVER} :is(a, button)`)
          ?.click(),
      );
  };
  // The copy waits for the list to settle. Its scroll and contents can
  // change while a case is open, so neither decides when keys go through.
  const covered = () => {
    // A touch Back still has its history step to take. Browser Back and
    // Escape have already woken the timer for its non-destructive keys.
    if (slide?.leaving && slide.after) return true;
    if (!mounted?.element.hasAttribute("front")) return false;
    if (coming || location.hash !== mounted.route) return true;
    const over = doc.querySelector<HTMLElement>(OVER);
    return !over || over.inert;
  };
  const release = (event: KeyboardEvent) => {
    if (location.hash !== COMMANDS && covered())
      event.stopImmediatePropagation();
  };
  const key = (event: KeyboardEvent) => {
    if (location.hash === COMMANDS) return;
    const backspace = event.key === "Backspace";
    if (covered() || (gone && backspace)) {
      if (event.code === "Backquote" || commands(event)) return;
      if (event.key === "Escape" && slide?.leaving && slide.place) {
        // Back is already under way. Let it return to the original list.
        slide.place = null;
        event.stopImmediatePropagation();
        event.preventDefault();
        return;
      }
      if (event.key !== "Escape" || !coming) {
        event.stopImmediatePropagation();
        // WebKit can take a second history step even with focus on the body.
        if (
          backspace
            ? !isTyping(event.target)
            : event.target instanceof Element && event.target.closest(OVER)
        )
          event.preventDefault();
        return;
      }
    }
    if (!coming || event.repeat) return;
    // An early start belongs to the exercise, never to the page under it.
    if (
      event.code === "Space" &&
      location.hash.startsWith("#/train") &&
      isActivity(location.hash)
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    // The timer key works on both sides of an opening. Its own handler
    // checks for typing and timed attempts before giving up the screen.
    if (event.code === "Backquote") return;
    if (/^(?:Shift|Control|Alt|Meta|CapsLock|Tab)$/.test(event.key)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      // The original entry remembers the row to focus.
      goBack();
    } else if (!overTimer()) {
      if (!(event.metaKey || event.ctrlKey || event.altKey)) undo(doc);
    } else if (heard(event)) undo(doc);
    // What it does by itself (a button pressed, a letter in a field) it still does.
    else if (!ahead(event) && !isTyping(event.target))
      event.stopImmediatePropagation();
  };
  const click = (event: MouseEvent) => {
    if (movingPress && event.detail > 0) {
      event.stopImmediatePropagation();
      event.preventDefault();
    }
  };
  const win = doc.defaultView ?? window;
  win.addEventListener("click", click, true);
  win.addEventListener("pointerdown", down, true);
  win.addEventListener("pointerup", up, true);
  win.addEventListener("keydown", key, true);
  win.addEventListener("keyup", release, true);
  return () => {
    win.removeEventListener("click", click, true);
    win.removeEventListener("pointerdown", down, true);
    win.removeEventListener("pointerup", up, true);
    win.removeEventListener("keydown", key, true);
    win.removeEventListener("keyup", release, true);
  };
}

/** The styles of the screens on the page are read for their copies once it is idle. */
function warmSoon(doc: Document) {
  const win = doc.defaultView;
  if (!win || !coarse()) return;
  void firstScramble.then(() => {
    if (win.requestIdleCallback)
      win.requestIdleCallback(() => warmStill(doc), { timeout: 2000 });
    else win.setTimeout(() => warmStill(doc), 400);
  });
}

/** Starts the screens' behaviour for the document (main.tsx, once). */
export function installScreens(
  doc: Document,
  options: { ownsEdge: boolean },
): void {
  ownsEdge = options.ownsEdge;
  waitForScreens();
  onLeave((from) => keepPicture(from, doc));
  warmSoon(doc);
  doc.addEventListener(
    "pointerdown",
    (event) => {
      lastPointer = event.pointerType;
    },
    { capture: true, passive: true },
  );
  doc.addEventListener(
    "click",
    (event) => {
      const { target } = event;
      const control =
        target instanceof Element ? target.closest("a[href], button") : null;
      // Pressed again while what it opens is on its way: it is asked for already.
      if (coming && control && held.includes(control)) {
        event.preventDefault();
        return;
      }
      pressed = control && { control, at: performance.now() };
    },
    { capture: true },
  );
  doc.addEventListener("touchstart", onTouchStart, { passive: true });
  doc.addEventListener("touchend", onTouchEnd, { passive: true });
  doc.addEventListener("touchcancel", onTouchEnd, { passive: true });
  doc.addEventListener("click", onClick);
}
