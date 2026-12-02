import { type RefObject, useEffect, useRef } from "react";
import { haptic, readyHaptic } from "../feel/haptics";
import {
  type BubbleAt,
  bubbleWidth,
  type MoveBox,
  moveAt,
  moveLines,
  moveUnder,
  placeBubble,
  reduceScrub,
  type ScrubInput,
  type ScrubState,
  scrubDeadline,
  startScrub,
} from "./scrub";
import { claimForScrub } from "./target";

/**
 * A finger on the scramble's moves (input/scrub.ts decides). The move under it is marked,
 * and a small card goes with the finger, never under it: the move again (`scrub-lens`)
 * and the cube after it, which is the timer's own picture come over to the card
 * (`data-scrub-raised`) and gone home again when the look ends. Let go, the card stays
 * where it was for a moment and then goes quietly.
 */
export interface ScrubBinding {
  /** The scramble that can be stepped now; null where a look does not work. */
  stepKey: string | null;
  /** Read as a touch begins: a gesture may act now (not just after a stop). */
  ready(): boolean;
  /** Read as a touch begins: a swipe from here would page the scramble. */
  pages(x: number, y: number): boolean;
  /** The move to show, or null for the whole scramble again. */
  onStep(n: number | null): void;
  /** The picture that comes over to the card; the timer's own where none is named. */
  figure?(): HTMLElement | null;
  /** The box the card stays in (a window's own); the screen where none is named. */
  bounds?(): {
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null;
  /** The scramble stands in a sheet: a touch on a move is not the sheet's pull-down. */
  sheet?: boolean;
}

/** No more haptic ticks than this, however fast the finger runs. */
const TICK_EVERY_MS = 40;
/** The card is no wider than this, however wide the screen. */
const CARD_WIDEST_PX = 176;
/** The room around the picture inside the card, and the height of the move's line. */
const CARD_PAD_PX = 10;
const CARD_MOVE_PX = 32;
/** Without a picture the card is the move alone. */
const BARE_WIDTH_PX = 76;
/** The card and the picture have arrived by then, and go with the finger (design/scrub.css). */
const FLY_MS = 220;

export function useScrub(
  line: RefObject<HTMLElement | null>,
  binding: ScrubBinding,
): void {
  const latest = useRef(binding);
  latest.current = binding;
  const stop = useRef<(() => void) | null>(null);
  const { stepKey } = binding;
  // Another scramble, a start, another screen: whatever stood ends at once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key's change is the event.
  useEffect(() => () => stop.current?.(), [stepKey]);

  const available = stepKey !== null;
  useEffect(() => {
    const element = line.current;
    if (!element || !available) return;
    const main = element.closest<HTMLElement>("main");
    const part = (name: string) =>
      element.querySelector<HTMLElement>(`:scope > [data-part="${name}"]`);

    let state: ScrubState = startScrub();
    let lines: MoveBox[][] = [];
    let spans = new Map<number, HTMLElement>();
    let current: number | null = null;
    let timer = 0;
    let lastTick = Number.NEGATIVE_INFINITY;
    let bubbleAt: BubbleAt | null = null;
    let raised: HTMLElement | null = null;
    // The card's size and the picture's place at home, measured as a look begins.
    let shape: {
      width: number;
      height: number;
      picture: {
        x: number;
        y: number;
        width: number;
        height: number;
        scale: number;
      } | null;
    } | null = null;
    let settle = 0;

    // Where the scramble's own box began when the moves were measured: the mark and the
    // lens are placed from these numbers alone, so a step reads no layout.
    let origin = { left: 0, top: 0 };
    let viewWidth = 0;
    const measure = () => {
      spans = new Map();
      const boxes: MoveBox[] = [];
      for (const span of element.querySelectorAll<HTMLElement>("[data-n]")) {
        const n = Number(span.dataset.n);
        const box = span.getBoundingClientRect();
        spans.set(n, span);
        boxes.push({
          n,
          left: box.left,
          right: box.right,
          top: box.top,
          bottom: box.bottom,
        });
      }
      lines = moveLines(boxes);
      const lens = part("scrub-lens");
      // The safe area's top edge, which script cannot ask for: the lens carries it as a
      // length (design/scrub.css).
      const safeTop = lens
        ? Number.parseFloat(getComputedStyle(lens).scrollMarginTop) || 0
        : 0;
      room = latest.current.bounds?.() ?? {
        left: 0,
        top: safeTop,
        right: window.innerWidth,
        bottom: window.innerHeight,
      };
      viewWidth = room.right - room.left;
      const own = element.getBoundingClientRect();
      origin = {
        left: own.left + element.clientLeft,
        top: own.top + element.clientTop,
      };
    };
    const boxOf = (n: number) => {
      for (const line of lines)
        for (const box of line) if (box.n === n) return box;
      return null;
    };

    const figureOf = () =>
      latest.current.figure
        ? latest.current.figure()
        : (main?.querySelector<HTMLElement>(
            ':scope > [data-part="scramble-picture"]',
          ) ?? null);
    // The box the card stays in, read as a look begins.
    let room = { left: 0, top: 0, right: 0, bottom: 0 };

    /** The card's size, and where the picture is at home, so it can come over. */
    const size = () => {
      if (shape) return shape;
      const figure = figureOf();
      const home = figure
        ?.querySelector<SVGElement>('[data-part="picture-drawing"]')
        ?.getBoundingClientRect();
      if (!figure || !home || home.width === 0 || home.height === 0) {
        shape = {
          width: BARE_WIDTH_PX,
          height: CARD_MOVE_PX + CARD_PAD_PX,
          picture: null,
        };
        return shape;
      }
      const width = bubbleWidth(viewWidth, CARD_WIDEST_PX);
      const room = width - 2 * CARD_PAD_PX;
      const scale = Math.min(room / home.width, room / home.height);
      const box = figure.getBoundingClientRect();
      figure.style.transformOrigin = `${home.left + home.width / 2 - box.left}px ${home.top + home.height / 2 - box.top}px`;
      shape = {
        width,
        height: CARD_MOVE_PX + home.height * scale + CARD_PAD_PX,
        picture: {
          x: home.left + home.width / 2,
          y: home.top + home.height / 2,
          width: home.width * scale,
          height: home.height * scale,
          scale,
        },
      };
      return shape;
    };

    /** Both go with the finger at once after they have flown to it. */
    const flying = (lens: HTMLElement, how: "fly" | "jump") => {
      lens.dataset.move = how;
      if (raised) raised.dataset.scrubRaised = "fly";
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        lens.dataset.move = "follow";
        if (raised) raised.dataset.scrubRaised = "follow";
      }, FLY_MS);
    };

    /**
     * The mark behind the current move; with a finger down, the card by it: over the
     * finger, or beside it where the scramble stands at the top of the screen.
     */
    const point = (n: number, finger: { x: number; fresh: boolean } | null) => {
      const span = spans.get(n);
      const box = boxOf(n);
      const mark = part("scrub-mark");
      const lens = part("scrub-lens");
      if (!span || !box || !mark || !lens) return;
      const left = box.left - origin.left;
      const top = box.top - origin.top;
      const sameLine =
        mark.hasAttribute("data-on") &&
        Math.abs(Number(mark.dataset.top) - top) < 1;
      mark.dataset.top = String(top);
      mark.style.width = `${box.right - box.left}px`;
      mark.style.height = `${box.bottom - box.top}px`;
      // Along a line it slides; onto another line it is simply there.
      mark.toggleAttribute("data-jump", !sameLine);
      mark.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      mark.setAttribute("data-on", "");
      const kind = span.dataset.move;
      if (kind) lens.dataset.kind = kind;
      else delete lens.dataset.kind;
      const text = span.textContent ?? "";
      if (lens.textContent !== text) lens.textContent = text;
      // Lifted, the card stays where the finger left it.
      if (!finger) return;
      const card = size();
      const was = bubbleAt;
      const within = placeBubble(
        finger.x - room.left,
        box,
        card,
        { width: viewWidth, height: room.bottom, top: room.top },
        was,
      );
      const place = { ...within, left: within.left + room.left };
      bubbleAt = place.at;
      const shown = lens.hasAttribute("data-on");
      if (!shown) {
        lens.style.width = `${card.width}px`;
        lens.style.height = `${card.height}px`;
        lens.toggleAttribute("data-bare", card.picture === null);
      }
      const figure = card.picture ? figureOf() : null;
      if (figure && raised !== figure) {
        raised = figure;
        figure.dataset.scrubRaised = "fly";
      }
      // It comes up where the finger is; to another side, or to a new touch, it flies.
      if (!shown) flying(lens, "jump");
      else if (finger.fresh || place.at !== was) flying(lens, "fly");
      lens.dataset.at = place.at;
      lens.style.transform = `translate3d(${place.left - origin.left}px, ${place.top - origin.top}px, 0)`;
      lens.setAttribute("data-on", "");
      if (figure && card.picture) {
        const x = place.left + card.width / 2 - card.picture.x;
        const y =
          place.top + CARD_MOVE_PX + card.picture.height / 2 - card.picture.y;
        figure.style.translate = `${x}px ${y}px`;
        figure.style.scale = String(card.picture.scale);
      }
    };

    /** The picture goes home, and is the page's own again once it has landed. */
    const lower = () => {
      const figure = raised;
      raised = null;
      bubbleAt = null;
      clearTimeout(settle);
      if (!figure) {
        shape = null;
        return;
      }
      figure.dataset.scrubRaised = "fly";
      figure.style.translate = "0px 0px";
      figure.style.scale = "1";
      window.setTimeout(() => {
        // A new look may have taken it up again on its way.
        if (raised === figure) return;
        figure.removeAttribute("data-scrub-raised");
        figure.style.removeProperty("transform-origin");
        figure.style.removeProperty("translate");
        figure.style.removeProperty("scale");
        shape = null;
      }, FLY_MS + 40);
    };

    const show = (
      n: number | null,
      finger: { x: number; fresh: boolean } | null,
      at: number,
    ) => {
      if (n === null) return;
      if (n !== current) {
        // One light tick a move, and no storm on a fast slide.
        if (at - lastTick >= TICK_EVERY_MS) {
          lastTick = at;
          haptic("step");
        }
        current = n;
        latest.current.onStep(n);
      }
      point(n, finger);
    };

    const clear = (quiet: boolean) => {
      current = null;
      part("scrub-mark")?.removeAttribute("data-on");
      part("scrub-lens")?.removeAttribute("data-on");
      element.removeAttribute("data-scrub");
      // The moves to come take their colours back on a slower ease than they lost them,
      // and the card stays over the page while it goes.
      if (quiet) {
        element.setAttribute("data-scrub-return", "");
        setTimeout(() => element.removeAttribute("data-scrub-return"), 320);
      }
      lower();
      latest.current.onStep(null);
    };

    const schedule = () => {
      clearTimeout(timer);
      const deadline = scrubDeadline(state);
      if (deadline === null) return;
      timer = window.setTimeout(
        () => feed({ type: "tick", at: performance.now() }),
        Math.max(0, deadline - performance.now()),
      );
    };

    const feed = (input: ScrubInput) => {
      const result = reduceScrub(state, input);
      state = result.state;
      const output = result.output;
      schedule();
      if (output.type === "none") return;
      const at = "at" in input ? input.at : performance.now();
      if (output.type === "begin") {
        // The touch is the look's now: the page swipe lets it go (input/use-swipe.ts).
        element.dispatchEvent(new CustomEvent("scrubclaim", { bubbles: true }));
        if (state.phase === "scrubbing")
          try {
            element.setPointerCapture(state.id);
          } catch {
            // The contact has already gone: its end is on its way.
          }
        element.dataset.scrub = "touch";
        show(
          moveUnder(lines, output.x, output.y, null),
          { x: output.x, fresh: true },
          at,
        );
        return;
      }
      if (output.type === "track") {
        show(
          moveUnder(lines, output.x, output.y, current),
          { x: output.x, fresh: false },
          at,
        );
        return;
      }
      if (output.type === "rest") {
        // A tap: the card comes up by it, and stays.
        if (output.begin)
          show(
            moveUnder(lines, output.begin.x, output.begin.y, null),
            { x: output.begin.x, fresh: true },
            at,
          );
        else if (current !== null) point(current, null);
        element.dataset.scrub = "rest";
        return;
      }
      clear(output.quiet);
    };

    const down = (event: PointerEvent) => {
      const finger =
        event.pointerType === "touch" || event.pointerType === "pen";
      let onMove = false;
      if (
        finger &&
        event.isPrimary &&
        event.button === 0 &&
        event.target instanceof Node &&
        element.contains(event.target) &&
        !(
          event.target instanceof Element &&
          event.target.closest("button") !== null
        ) &&
        (state.phase === "idle" || state.phase === "lingering") &&
        latest.current.stepKey !== null &&
        latest.current.ready()
      ) {
        measure();
        onMove = moveAt(lines, event.clientX, event.clientY) !== null;
      }
      // Before the sheet hears the touch (feel/sheet.ts): on a move it pulls nothing.
      if (latest.current.sheet)
        element.toggleAttribute("data-no-sheet-pull", onMove);
      // Before the timer sees it (input/touch.ts): a finger on a move holds nothing.
      if (onMove) {
        claimForScrub(event);
        // The first tick lands on its frame: the phone's engine is woken now.
        readyHaptic("step");
      }
      feed({
        type: "down",
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: event.timeStamp,
        onMove,
        pages: onMove && latest.current.pages(event.clientX, event.clientY),
      });
    };
    const move = (event: PointerEvent) => {
      if (state.phase !== "pending" && state.phase !== "scrubbing") return;
      feed({
        type: "move",
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: event.timeStamp,
      });
      if (state.phase === "scrubbing" && event.cancelable)
        event.preventDefault();
    };
    const up = (event: PointerEvent) => {
      if (state.phase === "idle" || state.phase === "lingering") return;
      feed({
        type: "up",
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: event.timeStamp,
      });
    };
    const cancel = (event: PointerEvent) => {
      if (state.phase === "idle" || state.phase === "lingering") return;
      feed({ type: "cancel", id: event.pointerId, at: event.timeStamp });
    };
    const taken = (event: Event) => {
      const id = (event as CustomEvent<{ pointerId: number }>).detail
        ?.pointerId;
      if (id !== undefined) feed({ type: "taken", id });
    };
    const end = () => feed({ type: "stop" });
    stop.current = end;

    // The window, before anything else: a touch anywhere ends a step that stands, and
    // the timer must know a look's touch from its own as it lands.
    window.addEventListener("pointerdown", down, { capture: true });
    window.addEventListener("pointermove", move, { capture: true });
    window.addEventListener("pointerup", up, { capture: true });
    window.addEventListener("pointercancel", cancel, { capture: true });
    window.addEventListener("resize", end);
    window.addEventListener("blur", end);
    element.addEventListener("swipeclaim", taken);
    return () => {
      window.removeEventListener("pointerdown", down, { capture: true });
      window.removeEventListener("pointermove", move, { capture: true });
      window.removeEventListener("pointerup", up, { capture: true });
      window.removeEventListener("pointercancel", cancel, { capture: true });
      window.removeEventListener("resize", end);
      window.removeEventListener("blur", end);
      element.removeEventListener("swipeclaim", taken);
      clearTimeout(timer);
      stop.current = null;
      if (state.phase !== "idle") {
        state = startScrub();
        clear(false);
      }
    };
  }, [line, available]);
}
