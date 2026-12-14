/**
 * Sheets under a finger (DESIGN.md section 15a). On a touch screen a sheet rises from the
 * foot (design/motion.css) and a finger can pull it down and away, as the platform's
 * sheets go: it follows the finger one to one from wherever it stands, even while it is
 * still rising, the dim behind it lightens as it goes, and letting go decides by where a
 * flick would carry it, not only by where it was let go. Pulled far enough it leaves at
 * the finger's own speed and closes the way its way back does; short, it springs home.
 * A word that closes it (the way back, Cancel) sends it down the same path.
 *
 * One listener set for the document, so every sheet behaves alike. A pointer's screen,
 * text fields, a lifted tile and anything that scrolls and is not at its top are left
 * alone.
 */
import { haptic } from "./haptics";
import { projection, reducedMotion, SPRINGS, springCurve } from "./spring";

export const SHEETS = [
  "switch",
  "palette",
  "keys-help",
  "training",
  "train-set-sheet",
  "average-window",
  "solve-history",
  "hardware-sheet",
  "source-sheet",
  "solve-window",
  "scramble-reading",
]
  // A sheet with stops of its own (feel/detent-sheet.ts) follows the finger itself.
  .map((part) => `dialog[open][data-part="${part}"]:not([data-detents])`)
  .join(", ");

/** The words that close a sheet: they send it down before they act. */
const CLOSERS =
  '[data-action="dialog-close"], [data-action="source-cancel"], [data-action="hardware-done"]';

/** How far a finger moves before a pull is a pull and not a tap. */
const CLAIM_PX = 10;
/** The share of the sheet's height a flick must be heading past to close it. */
const CLOSE_SHARE = 0.35;
/** A flick this fast closes it from anywhere (px per ms, downward). */
const CLOSE_SPEED = 0.6;
/** The dim behind a sheet that stands fully up (design/motion.css `--scrim`). */
const SCRIM = 1;

interface Pull {
  sheet: HTMLDialogElement;
  id: number;
  x: number;
  y: number;
  /** Where the sheet stood when the finger took it. */
  from: number;
  claimed: boolean;
  at: number;
  height: number;
  armed: boolean;
  history: { y: number; t: number }[];
}

let pull: Pull | null = null;
/** The closers this module clicks itself, after the sheet has gone down. */
const passing = new WeakSet<Element>();
let lastPointer = "";

const coarse = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** How long a sheet takes to leave on a touch screen, for code that waits for it. */
export function sheetExitMs(): number {
  return coarse() && !reducedMotion() ? 360 : 160;
}

/** Where the sheet stands now, in px below its place: its live position, mid-move too. */
function standing(sheet: HTMLElement): number {
  const value = getComputedStyle(sheet).translate;
  if (!value || value === "none") return 0;
  const parts = value.split(" ");
  const y = parts[1] ?? "0";
  if (y.endsWith("%"))
    return (Number.parseFloat(y) / 100) * sheet.getBoundingClientRect().height;
  return Number.parseFloat(y) || 0;
}

function scrimOf(sheet: HTMLElement): HTMLElement {
  const owner = sheet as HTMLElement & { sheetScrim?: HTMLElement | undefined };
  if (owner.sheetScrim?.isConnected) return owner.sheetScrim;
  const scrim = document.createElement("div");
  scrim.dataset.part = "sheet-scrim";
  // The session grid's dim is its own material (design/grid.css): the page blurred.
  if (sheet.dataset.layout) scrim.dataset.layout = sheet.dataset.layout;
  scrim.setAttribute("aria-hidden", "true");
  // A sheet opened over another sheet (a solve from the whole session's list) has its dim
  // inside that one: the page's own layer lies under every open sheet.
  (sheet.parentElement?.closest("dialog[open]") ?? document.body).append(scrim);
  owner.sheetScrim = scrim;
  return scrim;
}

/** The veil under a sheet that has one, for a sheet that moves by its own animation. */
export function veilOf(sheet: HTMLElement): HTMLElement | undefined {
  const veil = (sheet as HTMLElement & { sheetScrim?: HTMLElement }).sheetScrim;
  return veil?.isConnected ? veil : undefined;
}

/**
 * A veil of its own under a sheet, from the moment it opens: the session grid on a phone
 * leaves the timer in view behind it, out of focus (design/grid.css gives the veil its
 * material). It is a real element under the sheet, not the dialog's `::backdrop`: WebKit
 * neither blurs behind a backdrop nor fades one. It comes into focus on the sheet's own
 * spring, follows a pull as any dim does, and stays while the sheet stands. The returned
 * function takes it away with the sheet. A veil taken over from a sheet that gave way
 * (`passVeil`) is in focus already and stays as it is.
 */
export function sheetVeil(sheet: HTMLDialogElement): () => void {
  sheet.setAttribute("data-veiled", "");
  const taken = takeVeil(sheet);
  const veil = scrimOf(sheet);
  veil.style.opacity = "1";
  if (!taken && coarse() && !reducedMotion()) {
    const curve = springCurve(SPRINGS.sheet);
    veil.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: curve.duration,
      easing: curve.easing,
    });
  }
  return () => {
    sheet.removeAttribute("data-veiled");
    dropScrim(sheet);
  };
}

/** The veil a sheet gave to the one opening in its place, until that one takes it. */
let passed: HTMLElement | undefined;

/**
 * Gives a sheet's veil to the next sheet that opens (a window giving way to another), so
 * the page behind stays out of focus through the change. Nobody takes it within two
 * frames: it goes.
 */
export function passVeil(sheet: HTMLElement): void {
  const owner = sheet as HTMLElement & { sheetScrim?: HTMLElement | undefined };
  const veil = owner.sheetScrim;
  owner.sheetScrim = undefined;
  if (!veil?.isConnected) return;
  for (const running of veil.getAnimations()) running.cancel();
  veil.style.opacity = "1";
  passed = veil;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (passed !== veil) return;
      passed = undefined;
      veil.remove();
    }),
  );
}

/** Whether a veil waits for the next sheet. */
export const veilPassed = () => passed?.isConnected === true;

/** Whether this sheet took over a veil passed to it. */
function takeVeil(sheet: HTMLElement): boolean {
  const veil = passed;
  passed = undefined;
  if (!veil?.isConnected) return false;
  (sheet as HTMLElement & { sheetScrim?: HTMLElement }).sheetScrim = veil;
  return true;
}

/** A sheet back in its place: its dim is the stylesheet's again, a veil stays. */
function home(sheet: HTMLElement) {
  if (!sheet.hasAttribute("data-veiled")) dropScrim(sheet);
}

function dropScrim(sheet: HTMLElement) {
  const owner = sheet as HTMLElement & { sheetScrim?: HTMLElement | undefined };
  owner.sheetScrim?.remove();
  owner.sheetScrim = undefined;
}

/** Puts the sheet `y` px down, the dim following: one compositor write each. */
function place(sheet: HTMLElement, y: number, height: number) {
  sheet.style.translate = `0 ${y}px`;
  scrimOf(sheet).style.opacity = String(
    SCRIM * Math.min(1, Math.max(0, 1 - y / height)),
  );
}

/** Past the top it gives less and less, as a list does at its end. */
function rubber(over: number, size: number): number {
  const c = 0.55;
  return (over * size * c) / (size + c * Math.abs(over));
}

/** Moves the sheet from `from` to `to` px on the sheet spring, starting at `speed` px/ms. */
function settle(
  sheet: HTMLElement,
  from: number,
  to: number,
  height: number,
  speed: number,
): Promise<void> {
  for (const running of sheet.getAnimations()) running.cancel();
  const scrim = scrimOf(sheet);
  if (reducedMotion() || Math.abs(to - from) < 1) {
    place(sheet, to, height);
    return Promise.resolve();
  }
  const distance = to - from;
  const curve = springCurve({
    ...SPRINGS.sheet,
    velocity: (speed * 1000) / distance,
  });
  const timing = {
    duration: curve.duration,
    easing: curve.easing,
    fill: "forwards" as const,
  };
  const opacity = (y: number) =>
    String(SCRIM * Math.min(1, Math.max(0, 1 - y / height)));
  sheet.animate(
    [{ translate: `0 ${from}px` }, { translate: `0 ${to}px` }],
    timing,
  );
  const dim = scrim.animate(
    [{ opacity: opacity(from) }, { opacity: opacity(to) }],
    timing,
  );
  sheet.style.translate = `0 ${to}px`;
  scrim.style.opacity = opacity(to);
  return dim.finished.then(
    () => {
      // Home again: no translate left, so the sheet's fixed parts stand on the screen.
      if (to === 0 && sheet.style.translate === "0 0px") {
        for (const running of sheet.getAnimations()) running.cancel();
        sheet.style.translate = "";
      }
    },
    () => {},
  );
}

/** Takes the sheet from the stylesheet: from now on where it stands is set here. */
function hold(sheet: HTMLDialogElement): number {
  const y = standing(sheet);
  sheet.style.translate = `0 ${y}px`;
  if (!sheet.hasAttribute("data-sheet-held")) {
    sheet.setAttribute("data-sheet-held", "");
    // A veil still coming into focus is taken as it is.
    const scrim = scrimOf(sheet);
    for (const running of scrim.getAnimations()) running.cancel();
    scrim.style.opacity = "1";
  }
  return y;
}

/** Closes the sheet the way its own words do, once it is out of sight. */
function close(sheet: HTMLDialogElement) {
  const closer = sheet.querySelector<HTMLElement>(CLOSERS);
  if (closer) {
    passing.add(closer);
    closer.click();
  } else sheet.dispatchEvent(new Event("cancel", { cancelable: true }));
  // The dim goes with the sheet. A sheet that stays (a refused close) comes back up.
  const until = performance.now() + 700;
  const check = () => {
    if (!sheet.isConnected || !sheet.open) dropScrim(sheet);
    else if (sheet.hasAttribute("data-leaving") || performance.now() < until)
      requestAnimationFrame(check);
    else {
      sheet.style.pointerEvents = "";
      void settle(sheet, standing(sheet), 0, sheet.clientHeight, 0).then(() => {
        if (standing(sheet) === 0) home(sheet);
      });
    }
  };
  requestAnimationFrame(check);
}

/** Sends the sheet down at `speed` px/ms, then closes it. */
function leave(sheet: HTMLDialogElement, from: number, speed: number) {
  const height = sheet.clientHeight;
  sheet.style.pointerEvents = "none";
  void settle(sheet, from, height, height, Math.max(speed, 0)).then(() =>
    close(sheet),
  );
}

/**
 * Sends a sheet down its own path, then calls `then`: for a close that is not one of the
 * sheet's words (a touch on the page behind it, a choice made on it, the system's back).
 * A sheet already down (pulled away, sent by its way back) and a screen with no rise
 * (a pointer's, reduced motion) call `then` at once.
 */
export function leaveSheet(sheet: HTMLDialogElement, then: () => void): void {
  if (!coarse() || reducedMotion() || !sheet.open) {
    then();
    return;
  }
  const height = sheet.clientHeight;
  const from = hold(sheet);
  if (from >= height - 1) {
    then();
    return;
  }
  sheet.style.pointerEvents = "none";
  void settle(sheet, from, height, height, 0).then(() => {
    then();
    // The dim goes with the sheet. A sheet that stays (a refused close) comes back up.
    const until = performance.now() + 700;
    const check = () => {
      if (!sheet.isConnected || !sheet.open) dropScrim(sheet);
      else if (performance.now() < until) requestAnimationFrame(check);
      else {
        sheet.style.pointerEvents = "";
        void settle(sheet, standing(sheet), 0, sheet.clientHeight, 0).then(
          () => {
            if (standing(sheet) === 0) home(sheet);
          },
        );
      }
    };
    requestAnimationFrame(check);
  });
}

/** Whether something between the finger and the sheet would scroll up first. */
function scrolledDown(target: Element, sheet: HTMLElement): boolean {
  for (
    let node: Element | null = target;
    node && node !== sheet.parentElement;
    node = node.parentElement
  )
    if (node.scrollTop > 0) return true;
  return false;
}

function onTouchStart(event: TouchEvent) {
  const touch = event.touches[0];
  if (event.touches.length !== 1 || !touch) {
    if (pull) end(pull, true);
    return;
  }
  if (pull) end(pull, true);
  const target = event.target instanceof Element ? event.target : null;
  const sheet = target?.closest<HTMLDialogElement>(SHEETS);
  if (
    !target ||
    !sheet ||
    sheet.hasAttribute("data-leaving") ||
    sheet.hasAttribute("data-dragging") ||
    target.closest(
      'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"]), textarea, select, [contenteditable="true"], [data-no-sheet-pull]',
    ) ||
    scrolledDown(target, sheet)
  ) {
    pull = null;
    return;
  }
  // Moves are only held back while a sheet is under the finger, never for the page.
  sheet.addEventListener("touchmove", onTouchMove, { passive: false });
  pull = {
    sheet,
    id: touch.identifier,
    x: touch.clientX,
    y: touch.clientY,
    from: 0,
    claimed: false,
    at: performance.now(),
    height: sheet.clientHeight,
    armed: false,
    history: [],
  };
}

function onTouchMove(event: TouchEvent) {
  const current = pull;
  if (!current) return;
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
    // A tile lifted, a swipe or the list's own scroll took the touch first.
    if (
      event.defaultPrevented ||
      current.sheet.hasAttribute("data-dragging") ||
      (Math.abs(dx) > CLAIM_PX && Math.abs(dx) > Math.abs(dy)) ||
      dy < -CLAIM_PX / 2
    ) {
      end(current, true);
      return;
    }
    if (dy < CLAIM_PX || dy < Math.abs(dx)) return;
    current.claimed = true;
    current.from = hold(current.sheet) - dy;
    current.sheet.dispatchEvent(
      new CustomEvent("sheetpull", { bubbles: true }),
    );
  }
  event.preventDefault();
  const raw = current.from + dy;
  const y = raw < 0 ? rubber(raw, current.height) : raw;
  place(current.sheet, y, current.height);
  current.history.push({ y: raw, t: performance.now() });
  if (current.history.length > 6) current.history.shift();
  const armed = y > current.height * CLOSE_SHARE;
  if (armed !== current.armed) {
    current.armed = armed;
    if (armed) haptic("detent");
  }
}

/** The finger's speed over its last moves, in px per ms (down is positive). */
function speedOf(current: Pull): number {
  const { history } = current;
  const last = history[history.length - 1];
  // A finger that stopped before it lifted throws nothing.
  if (!last || performance.now() - last.t > 80) return 0;
  const first = history.find(({ t }) => last.t - t <= 80) ?? last;
  const span = last.t - first.t;
  return span > 0 ? (last.y - first.y) / span : 0;
}

function end(current: Pull, cancelled: boolean) {
  pull = null;
  current.sheet.removeEventListener("touchmove", onTouchMove);
  if (!current.claimed) return;
  const { sheet, height } = current;
  const y = standing(sheet);
  const speed = cancelled ? 0 : speedOf(current);
  const heading = y + projection(speed, 0.99);
  if (
    !cancelled &&
    speed > -0.1 &&
    (heading > height * CLOSE_SHARE || speed > CLOSE_SPEED)
  ) {
    leave(sheet, y, speed);
    return;
  }
  sheet.style.pointerEvents = "";
  void settle(sheet, y, 0, height, Math.min(speed, 0)).then(() => {
    if (!pull && standing(sheet) === 0) home(sheet);
  });
}

function onTouchEnd(event: TouchEvent) {
  const current = pull;
  if (!current) return;
  if (
    ![...event.changedTouches].some(
      ({ identifier }) => identifier === current.id,
    )
  )
    return;
  end(current, event.type === "touchcancel");
}

/** A word that closes a sheet, tapped: the sheet goes down first, then the word acts. */
function onClick(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target : null;
  const closer = target?.closest<HTMLElement>(CLOSERS);
  if (!closer) return;
  if (passing.has(closer)) {
    passing.delete(closer);
    return;
  }
  const sheet = closer.closest<HTMLDialogElement>(SHEETS);
  // Keys and pointers close at once (DESIGN.md section 15: keys never wait for motion).
  if (
    !sheet ||
    event.detail === 0 ||
    lastPointer !== "touch" ||
    reducedMotion() ||
    closer.getAttribute("aria-disabled") === "true" ||
    sheet.hasAttribute("data-leaving") ||
    // The source sheet's Cancel waits on the account before it leaves: it leaves itself.
    closer.matches('[data-action="source-cancel"]')
  )
    return;
  event.preventDefault();
  event.stopImmediatePropagation();
  leave(sheet, hold(sheet), 0);
}

/** Starts the sheet behaviour for the document (main.tsx, once). */
export function installSheets(doc: Document = document): void {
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
  doc.addEventListener("click", onClick, { capture: true });
}
