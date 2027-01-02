import { isTyping } from "./target";

/**
 * Android's Back button or gesture closes what is open on the timer instead of leaving
 * the app, which is a single page: a field being written in (the comment line) and a
 * panel that is not a modal dialog (the statistic choices, the zoomed picture). While
 * one of them has the focus, one entry of the same address stands on the history. Back
 * takes it: a field loses the focus, which keeps what was written and closes it, as a
 * touch outside does; a panel gets Escape. One closed any other way takes its entry back
 * off. A sheet (a modal <dialog>) closes on Back by itself.
 *
 * A link pressed meanwhile waits for that: the step back arrives later than it is asked
 * for, and one that arrived after the link had opened its screen took the person off it
 * again (2026-12-23: a tap on a set in Find, now and then lost). Followed over the entry,
 * the link left it behind, and Back showed the screen with the field twice.
 */
const KEY = "cubehausBack";

let taking = false;
/** The step back in hand is a field's entry going: nobody's Back (window-levels.ts). */
export const takesField = () => taking;

function field(target: EventTarget | null): target is HTMLElement {
  return (
    isTyping(target) &&
    !(target as Element).closest("dialog") &&
    !(target as HTMLInputElement).readOnly
  );
}

function panel(target: EventTarget | null): HTMLElement | null {
  const element = target as Element | null;
  return typeof element?.closest === "function"
    ? element.closest<HTMLElement>(
        // One marked as a level is input/window-levels.ts's.
        '[role="dialog"]:not(dialog):not([data-level])',
      )
    : null;
}

export function closeOnBack(win: Window): () => void {
  const { document, history } = win;
  let guarded = false;
  let ignorePop = false;
  /** The link pressed while the entry is on its way off. */
  let pressed: (() => void) | null = null;
  const ours = () =>
    (history.state as Record<string, unknown> | null)?.[KEY] === true;
  const open = (target: EventTarget | null) =>
    field(target) || panel(target) !== null;

  const focusIn = (event: FocusEvent) => {
    if (guarded || !open(event.target)) return;
    history.pushState({ ...(history.state ?? {}), [KEY]: true }, "");
    guarded = true;
  };
  const focusOut = (event: FocusEvent) => {
    if (!guarded || open(event.relatedTarget)) return;
    // The page itself lost the focus (another app, the keys put away): still open.
    if (event.relatedTarget === null && !document.hasFocus()) return;
    // Focus may come back inside on its own (a panel moving it between its buttons). Wait
    // for the tap's click as well: a button that leaves the field may move the address
    // (the pad's Connect), and a Back already sent would then undo that move.
    setTimeout(() => {
      if (!guarded || open(document.activeElement)) return;
      guarded = false;
      // The address moved on meanwhile (a link): the entry stays behind, harmless.
      if (!ours()) return;
      takeOff();
    }, 0);
  };
  const takeOff = () => {
    taking = ignorePop = true;
    history.back();
  };
  const click = (event: MouseEvent) => {
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>(
      'a[href^="#"]',
    );
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    if (!ignorePop && !(guarded && ours())) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const { detail, clientX, clientY } = event;
    pressed = () => {
      if (link.isConnected)
        link.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            detail,
            clientX,
            clientY,
          }),
        );
      else win.location.hash = link.getAttribute("href") ?? "";
    };
    if (ignorePop) return;
    guarded = false;
    takeOff();
  };
  const pop = () => {
    if (ignorePop) {
      ignorePop = false;
      // Whoever else hears this step may hear it after this.
      setTimeout(() => {
        taking = ignorePop;
      }, 0);
      const follow = pressed;
      pressed = null;
      // After everything else that hears the step back.
      if (follow) setTimeout(follow, 0);
      return;
    }
    if (!guarded || ours()) return;
    guarded = false;
    const active = document.activeElement;
    if (field(active)) {
      active.blur();
      return;
    }
    const target = panel(active) ? active : null;
    target?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  };

  document.addEventListener("focusin", focusIn);
  document.addEventListener("focusout", focusOut);
  win.addEventListener("popstate", pop);
  // Before anything on the page acts on the press.
  win.addEventListener("click", click, true);
  return () => {
    document.removeEventListener("focusin", focusIn);
    document.removeEventListener("focusout", focusOut);
    win.removeEventListener("popstate", pop);
    win.removeEventListener("click", click, true);
  };
}
