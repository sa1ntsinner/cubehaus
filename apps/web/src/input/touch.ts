import type { TimerInput, TimerPhase } from "@cubehaus/timer";
import {
  forgetFingers,
  joinStop,
  justStopped,
  noteLift,
  noteStop,
} from "./attempt";
import { onGround } from "./ground";
import { isInteractive, isNoTimer, isScrubTouch } from "./target";

/** How long after a timing touch ends its click may still come (iOS sends it at once). */
const CLICK_AFTER_TOUCH_MS = 600;
/**
 * After a stop, how long a new touch is taken for the other hand coming down to stop as
 * well: both hands leave the cube for the screen, rarely together. Nobody starts the next
 * attempt this soon; the result has not been read yet.
 */
const SECOND_HAND_MS = 400;
// The immediate second palm can land on a control as the results fade in.
// Deliberate taps get their own click before the longer surface guard expires.
const CONTROL_GUARD_MS = 150;
/** What opens something over the timer, or another place, waits out the second hand. */
const OPENS = "[aria-haspopup], [data-place]";
/**
 * Where the thumb lies between solves: the last times, the averages, the session's name,
 * a phone's pictures of the other screens and the scramble picture. Just after a stop
 * (input/attempt.ts) a finger there is on the timer's ground. Undo, beside those pictures,
 * is a button and stays one.
 */
const RESTING = [
  '[data-action="solve-show"]',
  '[data-action="solves-history"]',
  '[data-part="stats"]',
  '[data-action="session-switch"]',
  "[data-phone-nav] a",
  '[data-part="rail"] a',
  '[data-action="picture-enlarge"]',
].join(", ");
/** The few controls that are there during an attempt: Cancel, the cross to choose. */
const ATTEMPT_CONTROL = "[data-attempt-control]";
const within = (target: EventTarget | null, selector: string) =>
  (target as Element | null)?.closest?.(selector) != null;
/**
 * A touch from rest that moves this far this early is a swipe's shape (input/use-swipe.ts
 * claims the same on the time): it never starts an attempt, even where no swipe takes it
 * (just after a stop, or off the time), so a swipe meant as Delete or DNF cannot start
 * inspection instead. A hold that moves later is still the timer's.
 */
const SWIPE_PX = 12;
const SWIPE_WITHIN_MS = 250;
/**
 * The mouse's own: moved this far before the hold has armed, the press is a drag and ends
 * there. A little more than a trackpad's pointer shifts as it is pressed down.
 */
const DRAG_PX = 8;
/**
 * The press that brings the window forward from another app arrives together with the
 * window's focus, and only brings it forward.
 */
const WINDOW_PRESS_MS = 150;

const timing = (phase: TimerPhase) => phase !== "idle" && phase !== "stopped";

export function bindTouch(
  target: EventTarget,
  dispatch: (input: TimerInput) => void,
  getPhase: () => TimerPhase,
  options: {
    /**
     * Where the mouse may time as a finger does: a press on what this selector finds
     * starts, holds and arms like Space, and while running a press anywhere that is not a
     * control stops. Elsewhere, `mouseGround` apart, the mouse stays a mouse (selecting
     * text, opening menus).
     */
    mouseOn?: string;
    /**
     * The empty ground around it, by the stage's own elements: a press on one of them
     * itself, clear of every control, holds as one on the figures (input/ground.ts).
     */
    mouseGround?: string;
    /**
     * The hold time of this attempt. At 0 every touch arms as it lands, so a finger on
     * inspection's Cancel is the button's alone (a tap cancels) and never the timer's.
     */
    holdMs?: () => number;
    /**
     * The timer's own screen: during an attempt a finger on any part of it is the timer's,
     * but for the few controls marked `data-attempt-control`. A trainer keeps its buttons.
     */
    whole?: boolean;
  } = {},
): () => void {
  let pointerId: number | null = null;
  let pointerType: string | null = null;
  // Remember where each contact began, even when it does not time.
  const touching = new Map<
    number,
    {
      type: string;
      preventMenu: boolean;
      onCancel: boolean;
      control: boolean;
      /** Landed on a control that is the timer's ground just now: it presses nothing. */
      stray: boolean;
    }
  >();
  // A tap is followed by a click on whatever lies under the finger, the faded controls
  // included: the release that starts a solve could open a stat slot, the touch that stops
  // it could press DNF or Delete. The one click after a timing touch goes nowhere.
  let swallowUntil = Number.NEGATIVE_INFINITY;
  // Contacts that came down just after a stop: neither timed nor clicked.
  let quietUntil = Number.NEGATIVE_INFINITY;
  const quiet = new Set<number>();
  // Contacts a swipe took (input/swipe.ts): the hold they began has ended.
  const claimed = new Set<number>();
  // Where and when the timing contact came down, when it came down at rest.
  let fromRest: {
    x: number;
    y: number;
    at: number;
  } | null = null;
  // When the window was last brought forward.
  let focusedAt = Number.NEGATIVE_INFINITY;
  // What came down last. A click is the mouse's own only after the mouse's press: iOS
  // calls the click a finger leaves behind a mouse's (`pointerType: "mouse"`, seen in the
  // iPhone app on iOS 27.2), so the click's own word for it says nothing.
  let lastDown: string | null = null;
  const down = (event: Event) => {
    const pointer = event as PointerEvent;
    lastDown = pointer.pointerType;
    if (pointer.pointerType === "mouse") {
      if (options.mouseOn === undefined || pointer.button !== 0) return;
      if (getPhase() === "running") {
        if (isInteractive(pointer.target)) return;
      } else {
        // Control and a click is the Mac's right click.
        if (pointer.ctrlKey || pointer.timeStamp - focusedAt < WINDOW_PRESS_MS)
          return;
        const onTime =
          (pointer.target as Element | null)?.closest?.(options.mouseOn) !=
          null;
        if (
          !onTime &&
          !(options.mouseGround && onGround(pointer, options.mouseGround))
        )
          return;
      }
    } else if (pointer.pointerType !== "touch" && pointer.pointerType !== "pen")
      return;
    // isPrimary is per pointer type; only that type can have stale contacts. A contact
    // whose end never came (iOS can lose it) leaves nothing behind: not its hold, and
    // not the swipe or the quiet that would keep the next touches from the timer.
    if (pointer.isPrimary) {
      for (const [id, contact] of touching) {
        if (contact.type !== pointer.pointerType) continue;
        touching.delete(id);
        quiet.delete(id);
        claimed.delete(id);
      }
      if (pointer.pointerType !== "mouse") forgetFingers();
    }
    const running = getPhase() === "running";
    const interactive = isInteractive(
      pointer.target,
      pointer.pointerType !== "mouse",
    );
    // A new first contact on a control, with a hold whose end never came: that hold lets
    // go before anything else, or the control would stay shut and the hold go on.
    if (
      !running &&
      interactive &&
      pointer.isPrimary &&
      pointerId !== null &&
      pointer.pointerType === pointerType
    ) {
      pointerId = null;
      fromRest = null;
      dispatch({ type: interrupted(), at: pointer.timeStamp });
    }
    // What stands under the finger at rest, seen or faded, is no control during an attempt.
    // A design rule once gave the last times their touches back while they were out of
    // sight, and a thumb resting there opened them during inspection instead of arming.
    const attempting =
      options.whole === true &&
      pointer.pointerType !== "mouse" &&
      (timing(getPhase()) ||
        (getPhase() === "idle" && pointerId !== null && !pointer.isPrimary));
    const resting =
      options.whole === true &&
      pointer.pointerType !== "mouse" &&
      justStopped(pointer.timeStamp) &&
      within(pointer.target, RESTING);
    const control =
      interactive &&
      !resting &&
      (!attempting || within(pointer.target, ATTEMPT_CONTROL));
    // While the clock runs every touch stops it, wherever it lands.
    // Inspection's Cancel stands where a resting thumb lands: a finger on it holds the
    // timer as anywhere else on the stage, and the button takes it as a tap only when it
    // lets go there before the hold has armed (input/cancel-tap.ts, DESIGN.md section 7).
    const onCancel =
      !running &&
      (pointer.target as Element | null)?.closest?.(
        '[data-action="inspection-cancel"]',
      ) != null;
    const cancelHolds = (options.holdMs?.() ?? 1) > 0;
    // A finger that came down on a move of the scramble looks at the move
    // (input/use-scrub.ts): it holds nothing and its release starts nothing. Only at
    // rest: while the clock runs every touch stops it, a move's letters included.
    const looks = !running && isScrubTouch(pointer);
    touching.set(pointer.pointerId, {
      type: pointer.pointerType,
      control: !running && !onCancel && control,
      stray: !running && !onCancel && interactive && !control,
      preventMenu:
        onCancel ||
        !isNoTimer(pointer.target, true) ||
        (interactive && !control),
      onCancel,
    });
    if ((onCancel && !cancelHolds) || looks) return;
    // A second contact while a swipe owns the first cannot start another hold.
    // Controls can still be pressed on purpose.
    if (
      !running &&
      (claimed.size > 0 || pointer.timeStamp < quietUntil) &&
      // A mouse has no other hand: its press on a control is meant.
      !(pointer.pointerType === "mouse" && control) &&
      (onCancel ||
        pointer.timeStamp < quietUntil - SECOND_HAND_MS + CONTROL_GUARD_MS ||
        !control ||
        within(pointer.target, OPENS))
    ) {
      quiet.add(pointer.pointerId);
      if (options.whole && pointer.timeStamp < quietUntil)
        joinStop(pointer.pointerId);
      pointer.preventDefault();
      return;
    }
    if (pointerId !== null && pointer.pointerType !== pointerType) return;
    // The mouse is not a timer input: a drag to select text or a right click
    // must never start a solve. Only a finger or a pen with its main button.
    if (pointer.button !== 0) return;
    // A new primary pointer of the same type recovers a lost release.
    const lostEnd = pointer.isPrimary && pointerId !== null;
    if (pointer.isPrimary) pointerId = null;
    if (!running && (pointerId !== null || (!onCancel && control))) return;
    pointerId = pointer.pointerId;
    pointerType = pointer.pointerType;
    // The button keeps its own press (its shrink); it takes no scroll or callout anyway.
    if (!onCancel) pointer.preventDefault();
    // The finger that stopped the clock lifted unheard: its time is let go of first, or
    // this press would only do that and start nothing.
    if (lostEnd && getPhase() === "stopped")
      dispatch({ type: "release", at: pointer.timeStamp });
    const phase = getPhase();
    if (running) quietUntil = pointer.timeStamp + SECOND_HAND_MS;
    // Inspection has no swipes: a thumb that lands sliding there is still arming.
    fromRest =
      phase === "idle" || phase === "stopped"
        ? { x: pointer.clientX, y: pointer.clientY, at: pointer.timeStamp }
        : null;
    dispatch({ type: "press", at: pointer.timeStamp });
    // A split goes on running; a mouse is no thumb at rest.
    if (
      running &&
      options.whole &&
      pointer.pointerType !== "mouse" &&
      getPhase() !== "running"
    )
      noteStop(pointer.timeStamp, pointer.pointerId);
  };
  const move = (event: Event) => {
    const pointer = event as PointerEvent;
    if (!fromRest || pointerId === null || pointer.pointerId !== pointerId)
      return;
    const mouse = pointerType === "mouse";
    const elapsed = pointer.timeStamp - fromRest.at;
    if (mouse ? getPhase() === "ready" : elapsed > SWIPE_WITHIN_MS) {
      fromRest = null;
      return;
    }
    const dx = pointer.clientX - fromRest.x;
    const dy = pointer.clientY - fromRest.y;
    if (Math.hypot(dx, dy) < (mouse ? DRAG_PX : SWIPE_PX)) return;
    fromRest = null;
    pointerId = null;
    claimed.add(pointer.pointerId);
    dispatch({ type: "cancel", at: pointer.timeStamp });
  };
  // System interruptions let go of a hold. Only an explicit cancel may
  // discard a running attempt, including the contact that just marked a split.
  const interrupted = () =>
    getPhase() === "idle" ? ("cancel" as const) : ("blur" as const);
  const finish = (event: Event) => {
    const pointer = event as PointerEvent;
    const contact = touching.get(pointer.pointerId);
    touching.delete(pointer.pointerId);
    noteLift(pointer.timeStamp, pointer.pointerId);
    if (
      contact?.control &&
      pointer.type === "pointerup" &&
      !quiet.has(pointer.pointerId)
    )
      // A press on a control that an attempt overtook (the other hand began one) is off.
      swallowUntil =
        options.whole &&
        timing(getPhase()) &&
        !within(pointer.target, ATTEMPT_CONTROL)
          ? pointer.timeStamp + CLICK_AFTER_TOUCH_MS
          : Number.NEGATIVE_INFINITY;
    if (contact?.stray) swallowUntil = pointer.timeStamp + CLICK_AFTER_TOUCH_MS;
    // Cancel disappears on pointerup. Swallow the click that could land on Settings.
    if (contact?.onCancel)
      swallowUntil = pointer.timeStamp + CLICK_AFTER_TOUCH_MS;
    if (quiet.delete(pointer.pointerId) || claimed.delete(pointer.pointerId)) {
      pointer.preventDefault();
      swallowUntil = pointer.timeStamp + CLICK_AFTER_TOUCH_MS;
      return;
    }
    if (
      pointerId === null ||
      pointer.pointerId !== pointerId ||
      pointer.pointerType !== pointerType
    )
      return;
    pointerId = null;
    pointer.preventDefault();
    swallowUntil = pointer.timeStamp + CLICK_AFTER_TOUCH_MS;
    dispatch({
      type: pointer.type === "pointerup" ? "release" : interrupted(),
      at: pointer.timeStamp,
    });
  };
  // The last finger or pen has left the glass (the touch events count them; a pointer
  // event speaks only for itself). Whatever is still held then lost its own end: a hold
  // lets go as the finger did, at the time it did, and nothing stays armed, claimed or
  // quiet with no finger down. When the pointer's own end came first, nothing is left.
  const lifted = (event: Event) => {
    const touches = (event as TouchEvent).touches;
    if (!touches || touches.length > 0) return;
    noteLift(event.timeStamp);
    if (quiet.size > 0 || claimed.size > 0) {
      quiet.clear();
      claimed.clear();
      swallowUntil = event.timeStamp + CLICK_AFTER_TOUCH_MS;
    }
    if (pointerId === null || pointerType === "mouse") return;
    pointerId = null;
    swallowUntil = event.timeStamp + CLICK_AFTER_TOUCH_MS;
    dispatch({
      type: event.type === "touchend" ? "release" : interrupted(),
      at: event.timeStamp,
    });
  };
  const click = (event: Event) => {
    if ((event as MouseEvent).detail === 0 || event.timeStamp > swallowUntil)
      return;
    // A mouse's own click is never the one a finger left behind.
    if (lastDown === "mouse") return;
    swallowUntil = Number.NEGATIVE_INFINITY;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // A long press opens the context menu, which swallows the release. Android Chrome sends
  // contextmenu half a second into every held touch: prevented, no menu opens, the release
  // still comes and the hold goes on. Only a menu that cannot be prevented ends the hold.
  const menu = (event: Event) => {
    const pointer = event as PointerEvent;
    if (pointer.pointerType === "mouse") return;
    const contact = touching.get(pointer.pointerId);
    if (
      contact
        ? !contact.preventMenu
        : ![...touching.values()].some((value) => value.preventMenu)
    )
      return;
    event.preventDefault();
    if (event.cancelable) return;
    if (pointerId === null || (contact && contact.type !== pointerType)) return;
    pointerId = null;
    dispatch({ type: interrupted(), at: event.timeStamp });
  };
  // A swipe on an element (the time) moved far enough, early in a hold, to be a swipe: the
  // hold ends there, and the release and click of that touch go nowhere.
  const claim = (event: Event) => {
    const { pointerId: id, at } = (
      event as CustomEvent<{ pointerId: number; at: number }>
    ).detail;
    if (pointerId === null || id !== pointerId) return;
    pointerId = null;
    claimed.add(id);
    dispatch({ type: "cancel", at });
  };
  const blur = () => {
    pointerId = null;
    forgetFingers();
    touching.clear();
    quiet.clear();
    claimed.clear();
  };
  const focus = (event: Event) => {
    focusedAt = event.timeStamp;
  };
  target.addEventListener("focus", focus);
  target.addEventListener("pointerdown", down);
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", finish);
  target.addEventListener("pointercancel", finish);
  target.addEventListener("lostpointercapture", finish);
  target.addEventListener("touchend", lifted);
  target.addEventListener("touchcancel", lifted);
  target.addEventListener("contextmenu", menu);
  target.addEventListener("blur", blur);
  target.addEventListener("swipeclaim", claim);
  target.addEventListener("click", click, { capture: true });
  return () => {
    target.removeEventListener("swipeclaim", claim);
    target.removeEventListener("focus", focus);
    target.removeEventListener("pointerdown", down);
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", finish);
    target.removeEventListener("pointercancel", finish);
    target.removeEventListener("lostpointercapture", finish);
    target.removeEventListener("touchend", lifted);
    target.removeEventListener("touchcancel", lifted);
    target.removeEventListener("contextmenu", menu);
    target.removeEventListener("blur", blur);
    target.removeEventListener("click", click, { capture: true });
  };
}
