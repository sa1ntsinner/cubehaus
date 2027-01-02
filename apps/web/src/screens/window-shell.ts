import {
  type MouseEvent,
  type PointerEvent,
  type SyntheticEvent,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { flushSync } from "react-dom";
import {
  leaveSheet,
  passVeil,
  sheetVeil,
  veilOf,
  veilPassed,
} from "../feel/sheet";
import { reducedMotion, SPRINGS, springCurve } from "../feel/spring";
import { byKeyboard, lastPress, onListOf } from "../input/focus-intent";
import { keepPressOnMovingControl } from "../input/moving-press";

/** At this width and under a window is a sheet at the foot (design/solve-window.css). */
export const SHEET = "(max-width: 699px)";
/** The smallest and the largest share of its size a window starts from and leaves to. */
const LEAST_SCALE = 0.04;
const MOST_SCALE = 0.62;
/** A press this soon after the one before it, and this near, is its double. */
const DOUBLE_MS = 500;
const DOUBLE_PX = 24;
/** So soon after it came, a press on the list it was opened from was meant for the list. */
const OPENING_MS = 400;

type Box = { left: number; top: number; width: number; height: number };

export const coarse = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
export const isSheet = () =>
  typeof matchMedia === "function" && matchMedia(SHEET).matches;

function boxOf(element: Element): Box {
  // The whole line where the press was on a line of a list, not the figures alone.
  const box = (element.closest("li") ?? element).getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width, height: box.height };
}

/**
 * Sets the point the window grows from and goes back to, so that it starts on the middle of
 * that line. Read while the window stands still, so the box is its laid-out one.
 * Returns the share of its size at which it is as large as the line, and lies on it: it is
 * solid all the way, since the time behind it was read through a window that faded.
 */
function setOrigin(dialog: HTMLElement, from: Box | null): number {
  if (!from) {
    dialog.style.transformOrigin = "50% 50%";
    return LEAST_SCALE;
  }
  const box = dialog.getBoundingClientRect();
  const scale = Math.min(
    MOST_SCALE,
    Math.max(LEAST_SCALE, from.width / box.width, from.height / box.height),
  );
  // So that at this size the window's own middle is on the line's.
  const origin = (line: number, size: number) =>
    (line - (scale * size) / 2) / (1 - scale);
  const x = origin(from.left + from.width / 2 - box.left, box.width);
  const y = origin(from.top + from.height / 2 - box.top, box.height);
  dialog.style.transformOrigin = `${x}px ${y}px`;
  return scale;
}

/** What a window holds fades in on its own ground, which is there from the first frame. */
function contents(dialog: HTMLElement, duration: number) {
  for (const part of dialog.children)
    part.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration,
      easing: "ease-out",
    });
}

function fade(
  element: HTMLElement | undefined,
  to: 0 | 1,
  duration: number,
  from?: number,
  easing = "ease-out",
): Promise<unknown> {
  if (!element) return Promise.resolve();
  const start = from ?? Number(getComputedStyle(element).opacity);
  for (const running of element.getAnimations()) running.cancel();
  element.style.opacity = String(to);
  return element.animate([{ opacity: start }, { opacity: to }], {
    duration,
    easing,
  }).finished;
}

/**
 * The rest of a double press whose first press opened the window: it came for the page and
 * acts on nothing here, whatever control has come to stand under it. A mouse's double is
 * told by the system's own count as well, which may be slower. Presses that begin in the
 * window all count, however quick.
 *
 * So with the press that closes the window (`closing`): the rest of it would fall on the
 * page, and a card there would open its solve. It is heard on after the window has gone,
 * until a press that is not its double. A key that closed the window has no such press.
 *
 * Heard on the window object on the way down, before anything on the page: the sheets hear a
 * finger's tap on a cross at the document, and press the cross themselves once the sheet has
 * gone down (feel/sheet.ts); a slip of the same tap would pull the sheet or step the solve.
 */
export function dropDouble(): { closing(): void; end(): void } {
  let before = lastPress();
  let again = false;
  /** Gone down, and its click has not come yet. */
  let held = false;
  let closed = false;
  let over = false;
  const down = (press: globalThis.PointerEvent) => {
    again =
      before !== null &&
      press.timeStamp - before.stamp < DOUBLE_MS &&
      Math.hypot(press.clientX - before.x, press.clientY - before.y) <
        DOUBLE_PX;
    held = !again;
    if (!again || !before) return;
    before = { ...before, stamp: press.timeStamp };
    press.stopImmediatePropagation();
  };
  // After its pointerdown: neither a pull nor a swipe begins with it.
  const touch = (event: globalThis.TouchEvent) => {
    if (again) event.stopImmediatePropagation();
  };
  const act = (event: globalThis.MouseEvent) => {
    // A key's click, or one made by the page.
    if (event.detail === 0) return;
    if (event.type === "click") held = false;
    if (!again && event.detail === 1) before = null;
    if (!before) {
      if (over) stop();
      return;
    }
    // On the way down too: no field takes the focus and no word is selected.
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const passive = { capture: true, passive: true } as const;
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("touchstart", touch, passive);
  window.addEventListener("mousedown", act, true);
  window.addEventListener("click", act, true);
  const stop = () => {
    window.removeEventListener("pointerdown", down, true);
    window.removeEventListener("touchstart", touch, passive);
    window.removeEventListener("mousedown", act, true);
    window.removeEventListener("click", act, true);
  };
  return {
    closing() {
      closed = true;
      before = byKeyboard() ? null : lastPress();
      // A finger's second tap may be down as the sheet it closed is taken away.
      again = before !== null && held;
    },
    end() {
      over = true;
      if (!closed || !before) stop();
    },
  };
}

/**
 * The shell the solve window and the average window share (DESIGN.md section 8): a modal
 * dialog over the timer, which stays behind it out of focus under a veil; on a narrow
 * screen a sheet at the foot. It grows from what was pressed and goes back to `home()`;
 * Esc, a press on the page behind and the sheet's pull close it. The keys are the
 * window's from the start: focus stands on its box (`[data-window-box]`), so no control
 * is ringed until Tab.
 */
export function useWindowShell({
  opener,
  home,
  veil = true,
  back,
  onLeave,
  onClose,
}: {
  /** What was pressed to open it: the window grows from there. */
  opener: HTMLElement | null;
  /** Where it goes back to as it leaves; the middle of the screen when null. */
  home?: () => HTMLElement | null;
  /** False for a window over another window: the page is under that one's veil already. */
  veil?: boolean;
  /**
   * Opens the window this one was opened from, in its place: set, every way out hands
   * off to that one (`handOff`) instead of going back to the page.
   */
  back?: (() => void) | undefined;
  /**
   * Called as the window starts to go, on a pointer's screen: from here the keys are the
   * page's again, so a Space pressed right after Esc starts the next attempt.
   */
  onLeave?: (() => void) | undefined;
  /**
   * Called once the window has left; `again` when Escape was pressed once more while it
   * went (a window that goes back to another one closes that one too).
   */
  onClose(again: boolean): void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const leaving = useRef(false);
  const ended = useRef(false);
  /** Ends a leave under way at once. */
  const endNow = useRef<(() => void) | null>(null);
  const outside = useRef(false);
  const openedAt = useRef(0);
  const doubles = useRef<ReturnType<typeof dropDouble> | null>(null);
  const closed = useRef(onClose);
  closed.current = onClose;
  const left = useRef(onLeave);
  left.current = onLeave;
  const homeOf = useRef(home);
  homeOf.current = home;
  const backTo = useRef(back);
  backTo.current = back;

  /**
   * Gives way to the window that takes this one's place (an average pressed in a solve's
   * window, or that solve's window again as the average goes back): `then` opens it at
   * once, over this one and on this one's veil, while this one fades where it stands.
   * One move, and the keys stay with the windows throughout. The window coming is drawn
   * here, in this same step, and both fades start in the next frame: left to an ordinary
   * render, a busy machine drew it some frames later, with this one half gone by then.
   */
  const handOff = useCallback((then: () => void) => {
    const dialog = modal.current;
    if (leaving.current) return;
    leaving.current = true;
    doubles.current?.closing();
    const done = () => {
      if (ended.current) return;
      ended.current = true;
      closed.current(false);
    };
    endNow.current = done;
    if (dialog) {
      passVeil(dialog);
      dialog.setAttribute("data-leaving", "");
      dialog.style.pointerEvents = "none";
    }
    flushSync(then);
    if (!dialog || reducedMotion()) done();
    else
      void fade(
        dialog,
        0,
        140,
        undefined,
        "cubic-bezier(0.4, 0, 0.7, 0.2)",
      ).then(done, done);
  }, []);

  /** Sends the window back where it came from, then tells the owner. */
  const leave = useCallback(
    (then?: () => void) => {
      const dialog = modal.current;
      if (leaving.current) return;
      if (backTo.current && !then) {
        handOff(backTo.current);
        return;
      }
      leaving.current = true;
      doubles.current?.closing();
      // Once it goes the window may no longer be modal, so a second Escape reaches the page,
      // not its cancel: it is heard here.
      let again = false;
      const heard = (key: KeyboardEvent) => {
        if (key.key !== "Escape") return;
        // Meant to be out at once: the window is gone now, and the keys are the page's.
        again = true;
        done();
      };
      document.addEventListener("keydown", heard, true);
      const done = () => {
        document.removeEventListener("keydown", heard, true);
        if (ended.current) return;
        ended.current = true;
        then?.();
        closed.current(again);
      };
      endNow.current = done;
      if (!dialog || reducedMotion()) {
        done();
        return;
      }
      dialog.setAttribute("data-leaving", "");
      const free = () => {
        // Opened over another sheet or window, it stays as it is: that one is modal still,
        // and the keys are not the timer's.
        if (dialog.parentElement?.closest("dialog[open]")) return;
        // No longer modal while it goes: the page behind is live and takes the keys. `open`
        // is put back by hand, since show() would move the focus into the window again.
        dialog.close();
        dialog.setAttribute("open", "");
        left.current?.();
      };
      if (isSheet()) {
        if (coarse()) {
          leaveSheet(dialog, done);
          return;
        }
        free();
        const from = getComputedStyle(dialog).translate;
        for (const running of dialog.getAnimations()) running.cancel();
        void Promise.all([
          dialog.animate(
            [
              { translate: from === "none" ? "0 0" : from },
              { translate: "0 100%" },
            ],
            // Held at its end until the window is taken out: let go, it would stand
            // whole again for a frame (FAREWELL below).
            {
              duration: 200,
              easing: "cubic-bezier(0.4, 0, 0.7, 0.2)",
              fill: "forwards",
            },
          ).finished,
          fade(veilOf(dialog), 0, 200),
        ]).then(done, done);
        return;
      }
      const from = getComputedStyle(dialog).transform;
      for (const running of dialog.getAnimations()) running.cancel();
      free();
      const line = homeOf.current?.() ?? null;
      const scale = setOrigin(dialog, line?.isConnected ? boxOf(line) : null);
      void Promise.all([
        dialog.animate(
          [{ transform: from }, { transform: `scale(${scale})` }],
          // FAREWELL: held at its end. An animation that lets go of its last frame
          // gives the window back its own look until React takes it out, one frame of
          // the whole window after it had faded (owner, 2026-12-06).
          {
            duration: 170,
            easing: "cubic-bezier(0.4, 0, 0.7, 0.2)",
            fill: "forwards",
          },
        ).finished,
        fade(veilOf(dialog), 0, 170),
      ]).then(done, done);
    },
    [handOff],
  );

  // Opened: the page behind goes out of focus and the window comes from its line.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, as the window opens.
  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    dialog.showModal();
    openedAt.current = performance.now();
    const heard = dropDouble();
    doubles.current = heard;
    dialog
      .querySelector<HTMLElement>("[data-window-box]")
      ?.focus({ preventScroll: true });
    // In place of a window that gave way: the veil is in focus already.
    const handed = veil && veilPassed();
    const unveil = veil ? sheetVeil(dialog) : () => {};
    const veilElement = handed ? undefined : veilOf(dialog);
    if (reducedMotion()) {
      contents(dialog, 120);
      void fade(veilElement, 1, 120, 0);
    } else if (handed && isSheet()) {
      // A sheet in a sheet's place comes in where that one stands.
      contents(dialog, 140);
    } else if (isSheet()) {
      const curve = springCurve(SPRINGS.sheet);
      dialog.animate([{ translate: "0 100%" }, { translate: "0 0" }], {
        duration: curve.duration,
        easing: curve.easing,
      });
      // On a touch screen the veil comes with the sheet's own spring (feel/sheet.ts).
      if (!coarse()) void fade(veilElement, 1, 200, 0);
    } else {
      const curve = springCurve(SPRINGS.snappy);
      const scale = setOrigin(
        dialog,
        opener?.isConnected ? boxOf(opener) : null,
      );
      dialog.animate(
        [{ transform: `scale(${scale})` }, { transform: "none" }],
        { duration: curve.duration, easing: curve.easing },
      );
      void fade(veilElement, 1, 200, 0);
    }
    return () => {
      // Taken away before its fade ended (a window opened again in its place): the owner
      // has moved on, and is not told it closed.
      ended.current = true;
      heard.end();
      unveil();
      if (dialog.open) dialog.close();
    };
  }, []);

  /**
   * A second Escape while the window goes. Over another sheet that Escape was meant for
   * the sheet: the window is gone at once and the sheet is told.
   */
  const passOn = (dialog: HTMLDialogElement) => {
    if (ended.current) return;
    const under = dialog.parentElement?.closest("dialog[open]");
    if (!under) return;
    endNow.current?.();
    under.dispatchEvent(new Event("cancel", { cancelable: true }));
  };

  return {
    modal,
    leave,
    handOff,
    leaving,
    /** The dialog's own attributes and handlers: what closes it. */
    shell: {
      ref: modal,
      "data-window": "",
      "data-level": "",
      "data-layout": "solve",
      "data-no-timer": true,
      onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
        // A window over this one takes its own Escape.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (leaving.current) passOn(event.currentTarget);
        else leave();
      },
      onClose: (event: SyntheticEvent<HTMLDialogElement>) => {
        if (event.target !== event.currentTarget) return;
        // The browser may close the dialog itself on a second Escape, without asking.
        if (leaving.current) passOn(event.currentTarget);
      },
      // A press on a control while the window still comes in (a sheet rising): the
      // control goes on moving under a press that stands still, the press comes up
      // beside it, and the browser gives its click to what holds both, so it did nothing
      // (monkey seed 1010). It acts on what it went down on, as long as the pointer
      // stayed put. The click may land outside the window: it is caught on the document.
      onPointerDownCapture: keepPressOnMovingControl,
      onPointerDown: (down: PointerEvent<HTMLDialogElement>) => {
        outside.current = down.target === down.currentTarget;
      },
      onClick: (click: MouseEvent<HTMLDialogElement>) => {
        // The page behind it: a press and release there closes the window. A selection
        // dragged out of the window ends there too, and closes nothing.
        // So does a press meant for the page, for another card, as the window came up.
        if (
          click.target === click.currentTarget &&
          outside.current &&
          !(
            click.timeStamp - openedAt.current < OPENING_MS &&
            onListOf(click, opener)
          )
        )
          leave();
        outside.current = false;
      },
    },
  };
}
