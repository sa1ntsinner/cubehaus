import {
  type MouseEvent,
  type PointerEvent,
  type SyntheticEvent,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { leaveSheet, sheetVeil, veilOf } from "../feel/sheet";
import { reducedMotion, SPRINGS, springCurve } from "../feel/spring";

/** At this width and under a window is a sheet at the foot (design/solve-window.css). */
export const SHEET = "(max-width: 699px)";
/** The share of its size a window starts from and leaves to, at the line it came from. */
const FROM_SCALE = 0.62;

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
 * The point the window grows from and goes back to: the middle of that line, in the
 * window's own box. Read while the window stands still, so the box is its laid-out one.
 */
function setOrigin(dialog: HTMLElement, from: Box | null) {
  if (!from) {
    dialog.style.transformOrigin = "50% 50%";
    return;
  }
  const box = dialog.getBoundingClientRect();
  dialog.style.transformOrigin = `${from.left + from.width / 2 - box.left}px ${
    from.top + from.height / 2 - box.top
  }px`;
}

function fade(
  element: HTMLElement | undefined,
  to: 0 | 1,
  duration: number,
  from?: number,
): Promise<unknown> {
  if (!element) return Promise.resolve();
  const start = from ?? Number(getComputedStyle(element).opacity);
  for (const running of element.getAnimations()) running.cancel();
  element.style.opacity = String(to);
  return element.animate([{ opacity: start }, { opacity: to }], {
    duration,
    easing: "ease-out",
  }).finished;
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
   * Called as the window starts to go, on a pointer's screen: from here the keys are the
   * page's again, so a Space pressed right after Esc starts the next attempt.
   */
  onLeave?: (() => void) | undefined;
  /** Called once the window has left. */
  onClose(): void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const leaving = useRef(false);
  const ended = useRef(false);
  /** Ends a leave under way at once. */
  const endNow = useRef<(() => void) | null>(null);
  const outside = useRef(false);
  const closed = useRef(onClose);
  closed.current = onClose;
  const left = useRef(onLeave);
  left.current = onLeave;
  const homeOf = useRef(home);
  homeOf.current = home;

  /** Sends the window back where it came from, then tells the owner. */
  const leave = useCallback((then?: () => void) => {
    const dialog = modal.current;
    if (leaving.current) return;
    leaving.current = true;
    const done = () => {
      if (ended.current) return;
      ended.current = true;
      then?.();
      closed.current();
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
          { duration: 200, easing: "cubic-bezier(0.4, 0, 0.7, 0.2)" },
        ).finished,
        fade(veilOf(dialog), 0, 200),
      ]).then(done, done);
      return;
    }
    const style = getComputedStyle(dialog);
    const from = { transform: style.transform, opacity: style.opacity };
    for (const running of dialog.getAnimations()) running.cancel();
    free();
    const line = homeOf.current?.() ?? null;
    setOrigin(dialog, line?.isConnected ? boxOf(line) : null);
    void Promise.all([
      dialog.animate(
        [from, { transform: `scale(${FROM_SCALE})`, opacity: 0 }],
        { duration: 170, easing: "cubic-bezier(0.4, 0, 0.7, 0.2)" },
      ).finished,
      fade(veilOf(dialog), 0, 170),
    ]).then(done, done);
  }, []);

  // Opened: the page behind goes out of focus and the window comes from its line.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, as the window opens.
  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    dialog.showModal();
    dialog
      .querySelector<HTMLElement>("[data-window-box]")
      ?.focus({ preventScroll: true });
    const unveil = veil ? sheetVeil(dialog) : () => {};
    const veilElement = veilOf(dialog);
    if (reducedMotion()) {
      dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
      void fade(veilElement, 1, 120, 0);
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
      setOrigin(dialog, opener?.isConnected ? boxOf(opener) : null);
      dialog.animate(
        [{ transform: `scale(${FROM_SCALE})` }, { transform: "none" }],
        { duration: curve.duration, easing: curve.easing },
      );
      dialog.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 140,
        easing: "ease-out",
      });
      void fade(veilElement, 1, 200, 0);
    }
    return () => {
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
    leaving,
    /** The dialog's own attributes and handlers: what closes it. */
    shell: {
      ref: modal,
      "data-window": "",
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
      onPointerDown: (down: PointerEvent<HTMLDialogElement>) => {
        outside.current = down.target === down.currentTarget;
      },
      onClick: (click: MouseEvent<HTMLDialogElement>) => {
        // The page behind it: a press and release there closes the window. A selection
        // dragged out of the window ends there too, and closes nothing.
        if (click.target === click.currentTarget && outside.current) leave();
        outside.current = false;
      },
    },
  };
}
