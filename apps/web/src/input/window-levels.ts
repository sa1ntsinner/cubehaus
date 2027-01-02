import { haptic } from "../feel/haptics";
import { isPlacing, noteStepping, noteWindows, WINDOWS } from "../navigation";
import { takesField } from "./back-field";
import { isTyping } from "./target";

/**
 * The windows of a page as levels of the history: past solves, a solve over them, its
 * average over that. While one stands open (`dialog[data-level]`) an entry of the same
 * address stands for it, so the browser's Back, its swipe and Android's Back close the
 * window on top and show the one under it, instead of leaving the site; a window closed
 * any other way takes its entry off. Where the page owns its left edge (the iPhone app, a
 * Home Screen web app) a finger from that edge does the same (DESIGN.md section 17c, *The
 * way back*).
 *
 * A window that took the place of the one it goes back to (an average, on a wide screen)
 * says so with `data-over`: it counts for both. A window with a page of its own turned up
 * (a solve's analysis) says so with `data-inner`: a level more, and the way back turns the
 * page before it closes the window. A window that follows the finger from the edge itself
 * (`data-level="pulled"`, feel/edge-back.ts) is left to it. A window opened by an address of its own (the tour;
 * the commands and the drills from Settings) is not marked: its address is its entry.
 */
const LEVEL =
  'dialog[data-level][open]:not([data-leaving]), [role="dialog"][data-level]';
const WINDOW = 'dialog, [role="dialog"]';
/** Entries follow the windows once a hand-off from one to the next has been drawn. */
const SETTLE_MS = 60;
/** A window says that Back took only what stood over it (a menu): it is a level still. */
export const LEVEL_KEPT = "levelkept";
/** A window asked to close is not counted while it goes; still there after this, it stays. */
const ASKED_MS = 900;
/** A step back asked for just before a press led elsewhere lands within this. */
const OVERTAKEN_MS = 500;
/** A finger that comes down this near the left edge is the way back's. */
export const EDGE_PX = 24;
/** The finger has come this far from the edge: the window goes, with its own motion. */
const TAKE_PX = 56;

type State = Record<string, unknown> | null;

export function installWindowLevels(
  win: Window & typeof globalThis,
  options: { ownsEdge: boolean },
): () => void {
  const { document: doc, history } = win;
  const asked = new WeakMap<Element, number>();
  /** Steps back this module took itself: their `popstate` is not a person's. */
  let own = 0;
  const now = () => performance.now();
  let timer = 0;
  let address = win.location.href;

  const here = () => {
    const count = (history.state as State)?.[WINDOWS];
    return typeof count === "number" ? count : 0;
  };
  const open = () =>
    [...doc.querySelectorAll<HTMLElement>(LEVEL)].filter(
      (dialog) => performance.now() - (asked.get(dialog) ?? -1e9) > ASKED_MS,
    );
  const levels = () =>
    open().reduce(
      (sum, dialog) =>
        sum +
        (dialog.dataset.over === undefined ? 1 : 2) +
        (dialog.dataset.inner === undefined ? 0 : 1),
      0,
    );
  let asking = 0;
  /** Someone went on before a step back of ours had landed: it takes them back, wrongly. */
  let overtaken: { from: string; steps: number; until: number } | null = null;
  const stepBack = (steps: number) => {
    own++;
    asking = steps;
    noteStepping(true, win);
    history.go(-steps);
  };
  const closeTop = (): boolean => {
    const top = open().at(-1);
    if (!top) return false;
    // A page inside it goes, and the window stays: the next way back is its own.
    if (top.dataset.inner === undefined) asked.set(top, performance.now());
    top.dispatchEvent(new Event("cancel", { cancelable: true }));
    settle(ASKED_MS + 50);
    return true;
  };

  function sync() {
    // The way to another place takes the windows' entries with it.
    if (own > 0 || isPlacing(win)) return;
    const count = levels();
    const state = history.state as State;
    const at = here();
    noteWindows(count);
    if (count < at) {
      stepBack(at - count);
      return;
    }
    for (let level = at + 1; level <= count; level++)
      history.pushState(
        {
          ...(state ?? {}),
          [WINDOWS]: level,
        },
        "",
      );
  }
  function settle(after = SETTLE_MS) {
    win.clearTimeout(timer);
    timer = win.setTimeout(sync, after);
  }

  const popped = () => {
    noteStepping(false, win);
    if (takesField()) {
      settle();
      return;
    }
    const late = overtaken;
    overtaken = null;
    if (late && win.location.href === late.from && now() < late.until) {
      address = win.location.href;
      history.go(late.steps);
      return;
    }
    if (win.location.href !== address) {
      if (own > 0)
        overtaken = {
          from: address,
          steps: asking,
          until: now() + OVERTAKEN_MS,
        };
      address = win.location.href;
      own = 0;
      settle();
      return;
    }
    if (own > 0) {
      own--;
      settle();
      return;
    }
    const count = levels();
    // An entry whose window is long gone (left by a link in it): stepped over.
    if (here() > count) stepBack(here() - count);
    else
      for (let more = count - here(); more > 0; more--) if (!closeTop()) break;
  };
  const moved = () => {
    address = win.location.href;
    settle();
  };

  const holdsDialog = (nodes: NodeList) =>
    [...nodes].some(
      (node) =>
        node instanceof win.Element &&
        (node.matches(WINDOW) || node.querySelector(WINDOW) !== null),
    );
  const watcher = new win.MutationObserver((records) => {
    if (
      records.some(
        ({ type, addedNodes, removedNodes, target }) =>
          (type === "attributes" && (target as Element).matches("dialog")) ||
          holdsDialog(addedNodes) ||
          holdsDialog(removedNodes),
      )
    )
      settle();
  });
  watcher.observe(doc.body, {
    subtree: true,
    childList: true,
    attributeFilter: ["open", "data-leaving", "data-over", "data-inner"],
  });
  // A reload keeps the entry but not the window it stood for.
  if (here() > 0)
    history.replaceState({ ...(history.state as State), [WINDOWS]: 0 }, "");

  let edge: { id: number; x: number; y: number } | null = null;
  const down = (event: TouchEvent) => {
    const touch = event.touches[0];
    edge =
      options.ownsEdge &&
      touch &&
      event.touches.length === 1 &&
      touch.clientX <= EDGE_PX &&
      open().at(-1)?.dataset.level === ""
        ? { id: touch.identifier, x: touch.clientX, y: touch.clientY }
        : null;
  };
  const move = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (!edge || !touch || touch.identifier !== edge.id) return;
    const x = touch.clientX - edge.x;
    const y = Math.abs(touch.clientY - edge.y);
    if (y > 10 && y > x) edge = null;
    else if (x > TAKE_PX) {
      edge = null;
      haptic("detent");
      closeTop();
    }
  };
  const up = () => {
    edge = null;
  };
  const passive = { capture: true, passive: true } as const;
  // Its entry is there again at once: a second Back right after closes it, not the app.
  const stays = (event: Event) => {
    if (!(event.target instanceof win.Element)) return;
    const window = event.target;
    win.queueMicrotask(() => {
      asked.delete(window);
      win.clearTimeout(timer);
      sync();
    });
  };
  // WebKit can leave the page before a new dialog has its history entry.
  // Cancel only the browser action, and only after the dialog has had the
  // key: its own shortcuts pass over a key that is already cancelled.
  // The inline import preview has no entry. Only editable fields need
  // the native action, not the selected text in a read-only copy field.
  const guardBackspace = (event: KeyboardEvent) => {
    if (
      event.key === "Backspace" &&
      (!isTyping(event.target) ||
        (event.target instanceof win.Element &&
          event.target.matches("textarea[readonly], input[readonly]"))) &&
      doc.querySelector(
        'dialog[open], [role="dialog"], [data-part="import-preview"]',
      )
    )
      event.preventDefault();
  };
  win.addEventListener("keydown", guardBackspace);
  doc.addEventListener(LEVEL_KEPT, stays);
  doc.addEventListener("touchstart", down, passive);
  doc.addEventListener("touchmove", move, passive);
  doc.addEventListener("touchend", up, passive);
  doc.addEventListener("touchcancel", up, passive);
  win.addEventListener("popstate", popped);
  win.addEventListener("hashchange", moved);
  settle();
  return () => {
    watcher.disconnect();
    win.clearTimeout(timer);
    win.removeEventListener("keydown", guardBackspace);
    doc.removeEventListener(LEVEL_KEPT, stays);
    doc.removeEventListener("touchstart", down, passive);
    doc.removeEventListener("touchmove", move, passive);
    doc.removeEventListener("touchend", up, passive);
    doc.removeEventListener("touchcancel", up, passive);
    win.removeEventListener("popstate", popped);
    win.removeEventListener("hashchange", moved);
  };
}
