/**
 * Whose Space it is (DESIGN.md section 18, *Space is the timer's*). A control on the timer
 * screen that a pointer pressed, or that a closing sheet (or Escape) handed the focus back
 * to, keeps the focus for the next Tab, but Space and Enter on it time the next solve as on
 * the bare screen. A control the keyboard walked to (Tab, an arrow in a group), or that
 * the page focused on purpose, presses with Space and Enter as any control does.
 */

/** Keys that move the focus on purpose. */
const WALK = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);
/** A focus change this soon after a walking key was that key's. */
const WINDOW_MS = 400;
/** A press or Escape that closes a sheet gives the focus back after its exit (feel/sheet.ts). */
const HANDBACK_MS = 700;
/** Where a sheet or a screen of its own stands over the timer. */
const OVER = 'dialog, [data-part="screen-layer"]';

// Dialog dismissal can outlast the event that caused it. WebKit may treat a
// delayed focus() as keyboard navigation even after a tap on the close button.
let pointerLast = false;

/** The person's last press was a key's, not a finger's or a mouse's. */
export const byKeyboard = () => !pointerLast;

export function focusControl(control: HTMLElement) {
  // A native dialog may have already restored focus. Calling focus() again
  // cannot change :focus-visible in that case. Mark only this hand-back.
  control.toggleAttribute("data-pointer-return", pointerLast);
  control.focus({ preventScroll: true });
  if (control !== control.ownerDocument.activeElement)
    control.removeAttribute("data-pointer-return");
}

const stray = new WeakMap<Element, "escape" | "other">();

/** In a round, Enter may act on the control Escape just gave the focus back to. */
export const returnedByEscape = (target: Element) =>
  stray.get(target) === "escape";

let walkedAt = Number.NEGATIVE_INFINITY;
/** `stamp` is the moment of the press itself, which a busy page hears of later (`at`). */
let pressed: {
  at: number;
  stamp: number;
  target: Element;
  x: number;
  y: number;
} | null = null;

/** A press on the list a window was opened from, on the same line or another. */
export function onListOf(
  press: { clientX: number; clientY: number },
  opener: Element | null,
): boolean {
  const list = opener?.closest("li")?.parentElement?.getBoundingClientRect();
  return (
    list !== undefined &&
    press.clientX >= list.left &&
    press.clientX <= list.right &&
    press.clientY >= list.top &&
    press.clientY <= list.bottom
  );
}

/** The person's last press, wherever it fell: what a window just opened came of. */
export const lastPress = () => pressed;
let handedAt = Number.NEGATIVE_INFINITY;

const related = (a: Element, b: Element) => a.contains(b) || b.contains(a);

export function installFocusIntent(doc: Document): () => void {
  const clearReturn = (event: Event) => {
    if (event.target instanceof Element)
      event.target.removeAttribute("data-pointer-return");
  };
  let escaping = false;
  const key = (event: KeyboardEvent) => {
    if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) {
      escaping = event.key === "Escape";
      pointerLast = false;
      doc.documentElement.toggleAttribute("data-focus-keys", true);
      clearReturn(event);
    }
    if (WALK.has(event.key)) walkedAt = performance.now();
    else if (event.key === "Escape") handBack();
  };
  const press = (event: PointerEvent) => {
    pointerLast = true;
    doc.documentElement.removeAttribute("data-focus-keys");
    escaping = false;
    if (event.target instanceof Element) {
      pressed = {
        at: performance.now(),
        stamp: event.timeStamp,
        target: event.target,
        x: event.clientX,
        y: event.clientY,
      };
      // Clicking a round control that already has focus fires no focusin.
      const active = doc.activeElement;
      if (
        active?.contains(event.target) &&
        active.closest('[data-part="competition"]')
      )
        stray.set(active, "other");
    }
    // The focus this press moves is the pointer's, whatever key came just before it.
    walkedAt = Number.NEGATIVE_INFINITY;
  };
  // A dialog's close does not bubble; the capture phase still passes the document.
  const closed = handBack;
  const focus = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const now = performance.now();
    const from =
      event.relatedTarget instanceof Element
        ? event.relatedTarget.closest(OVER)
        : null;
    const recent = pressed && now - pressed.at <= HANDBACK_MS ? pressed : null;
    const isStray =
      now - walkedAt > WINDOW_MS &&
      // Pressed itself, as a click focuses the button under it.
      ((recent !== null && related(recent.target, target)) ||
        // Left behind by a sheet or a screen: its way out, Escape or its close.
        (from !== null && !from.contains(target)) ||
        now - handedAt <= HANDBACK_MS ||
        (recent !== null &&
          event.relatedTarget === null &&
          recent.target.closest(OVER) !== null &&
          !recent.target.closest(OVER)?.contains(target)));
    if (isStray) stray.set(target, escaping ? "escape" : "other");
    else stray.delete(target);
    // A hand-back places the focus once on the page; a later move is someone else's. A
    // stop on the way inside a sheet (a window closing over another sheet that the same
    // Escape, pressed twice, closes too) does not use it up.
    if (!target.closest(OVER)) handedAt = Number.NEGATIVE_INFINITY;
  };
  doc.addEventListener("focusout", clearReturn, true);
  // See Escape before a pending screen consumes it at the window.
  const keys = doc.defaultView ?? doc;
  keys.addEventListener("keydown", key as EventListener, true);
  doc.addEventListener("pointerdown", press, true);
  doc.addEventListener("close", closed, true);
  doc.addEventListener("focusin", focus, true);
  return () => {
    doc.documentElement.removeAttribute("data-focus-keys");
    doc.removeEventListener("focusout", clearReturn, true);
    keys.removeEventListener("keydown", key as EventListener, true);
    doc.removeEventListener("pointerdown", press, true);
    doc.removeEventListener("close", closed, true);
    doc.removeEventListener("focusin", focus, true);
  };
}

const CONTROL = 'button, a[href], summary, [role="button"], [role="tab"]';

/**
 * A control that holds the focus only because a pointer pressed it or a sheet gave it
 * back: Space and Enter on it are the timer's, not the control's. Fields and choices
 * (inputs, selects) always keep their keys.
 */
export function strayControl(target: EventTarget | null): HTMLElement | null {
  if (typeof Element === "undefined" || !(target instanceof Element))
    return null;
  const control = target.closest<HTMLElement>(CONTROL);
  if (!control || !(stray.has(control) || stray.has(target))) return null;
  return control;
}

/** The focus is on `control` by the person's keys: Space and Enter are the control's own. */
export function walkTo(control: HTMLElement) {
  focusControl(control);
  stray.delete(control);
}

/**
 * The focus is about to be handed back by something this module cannot hear close: a
 * layer whose own Escape handler stops the key before it gets here (the enlarged picture).
 */
export function handBack() {
  handedAt = performance.now();
  // The walk ended in what is closing: a Tab inside a sheet a moment before its Escape
  // does not make the control that gets the focus back one the keyboard walked to.
  walkedAt = Number.NEGATIVE_INFINITY;
}

/**
 * A solve has been timed since: whatever a press or a sheet left behind before it is over,
 * and the next control focused is meant (2026-12-22: an Enter on a line right after a solve
 * was the timer's, because Settings had been closed 0.7 s before).
 */
export function endHandBack() {
  pressed = null;
  handedAt = Number.NEGATIVE_INFINITY;
}

/**
 * After a choice from a menu beside the round: its keys (Space, the digits) are the
 * round's again. In the panel behind the round plate they stay with the panel.
 */
export function giveKeysBack() {
  const at = document.activeElement;
  if (at instanceof HTMLElement && !at.closest('[data-part="tr-setup-panel"]'))
    at.blur();
}

/** For tests: forget the last key, press and hand-back. */
export function resetFocusIntent() {
  walkedAt = Number.NEGATIVE_INFINITY;
  pointerLast = false;
  pressed = null;
  handedAt = Number.NEGATIVE_INFINITY;
}
