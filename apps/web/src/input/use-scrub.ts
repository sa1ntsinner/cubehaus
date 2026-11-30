import { type RefObject, useEffect, useRef } from "react";
import { haptic } from "../feel/haptics";
import { SPRINGS, springCurve } from "../feel/spring";
import {
  type MoveBox,
  moveAt,
  moveLines,
  moveUnder,
  reduceScrub,
  type ScrubInput,
  type ScrubState,
  scrubDeadline,
  startScrub,
} from "./scrub";
import { claimForScrub } from "./target";

/**
 * A finger on the scramble's moves (input/scrub.ts decides). The move under it is marked
 * and shown again beside the fingertip that hides it (`scrub-mark`, `scrub-lens`), the
 * picture comes up under the scramble, larger, and whatever it then stands over steps
 * back (`data-scrub-over`). Let go, the step stays for a moment and then goes quietly.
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
}

/** No more haptic ticks than this, however fast the finger runs. */
const TICK_EVERY_MS = 40;
/** The picture comes up only from far away: a phone on its side has it close already. */
const NEAR_PX = 120;
/** How much larger it may stand under the scramble. */
const GROW = 1.6;
const GAP_PX = 16;
/** The lens stands this far from the finger's middle, clear of the fingertip. */
const LENS_REACH_PX = 30;
/** The room it needs on its side before it changes sides (its widest, about). */
const LENS_ROOM_PX = 104;
/** A part that stepped back is in its place again by then (design/scrub.css). */
const BACK_MS = 240;

const reduced = () =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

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
    let lensSide: "left" | "right" = "left";
    let raised: HTMLElement | null = null;
    const over = new Set<HTMLElement>();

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
      viewWidth = window.innerWidth;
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

    /** The mark behind the current move, and the lens that repeats it past the finger. */
    const point = (n: number, finger: { x: number } | null) => {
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
      if (!finger) {
        lens.removeAttribute("data-on");
        return;
      }
      const kind = span.dataset.move;
      if (kind) lens.dataset.kind = kind;
      else delete lens.dataset.kind;
      const text = span.textContent ?? "";
      if (lens.textContent !== text) lens.textContent = text;
      // Beside the finger, on its own line: a hand comes from below, and over the first
      // line there is no room. It keeps its side until that side runs out; its own
      // width is CSS's (it hangs from its near edge), so nothing is measured here.
      const at = finger.x - origin.left;
      const room = LENS_REACH_PX + LENS_ROOM_PX;
      if (lensSide === "left" && finger.x - room < 8) lensSide = "right";
      else if (lensSide === "right" && finger.x + room > viewWidth - 8)
        lensSide = "left";
      const x = lensSide === "left" ? at - LENS_REACH_PX : at + LENS_REACH_PX;
      const y = top + (box.bottom - box.top) / 2;
      const moved =
        lens.hasAttribute("data-on") && lens.dataset.at === lensSide;
      lens.dataset.at = lensSide;
      lens.toggleAttribute("data-jump", !moved);
      lens.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      lens.setAttribute("data-on", "");
    };

    /** From where it is seen now, so a second touch or an early end never jumps. */
    const fly = (
      figure: HTMLElement,
      to: { translate: string; scale: string },
    ): Promise<unknown> => {
      const style = getComputedStyle(figure);
      const from = { translate: style.translate, scale: style.scale };
      for (const animation of figure.getAnimations())
        if (animation.id === "scrub") animation.cancel();
      figure.style.translate = to.translate;
      figure.style.scale = to.scale;
      if (typeof figure.animate !== "function") return Promise.resolve();
      if (reduced())
        // No travel: it is simply there, on a short fade.
        return figure.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 120,
          easing: "ease-out",
          id: "scrub",
        }).finished;
      const curve = springCurve(SPRINGS.snappy);
      return figure.animate([from, to], {
        duration: curve.duration,
        easing: curve.easing,
        id: "scrub",
      }).finished;
    };

    /** The picture comes up under the scramble, as large as the room there allows. */
    const raise = () => {
      if (raised || !main) return;
      const figure = main.querySelector<HTMLElement>(
        ':scope > [data-part="scramble-picture"]',
      );
      const drawing = figure?.querySelector<SVGElement>(
        '[data-part="picture-drawing"]',
      );
      if (!figure || !drawing) return;
      const home = drawing.getBoundingClientRect();
      if (home.width === 0 || home.height === 0) return;
      const scramble = element.getBoundingClientRect();
      // Under the last line of moves: the box keeps room for lines this scramble
      // may not have.
      const last = lines[lines.length - 1]?.[0];
      const top = (last ? last.bottom : scramble.bottom) + GAP_PX;
      if (home.top - top < Math.max(NEAR_PX, home.height * 0.5)) return;
      const page = main.getBoundingClientRect();
      const pad = Number.parseFloat(getComputedStyle(main).paddingLeft) || 16;
      const aspect = home.width / home.height;
      const widest = page.width - 2 * pad;
      const tallest = Math.min(home.height * GROW, widest / aspect);
      const children = [...main.children].filter(
        (child): child is HTMLElement =>
          child instanceof HTMLElement &&
          child !== element &&
          child !== figure &&
          child.offsetHeight > 0 &&
          !child.hasAttribute("data-heard"),
      );
      const time = main.querySelector<HTMLElement>(
        ':scope > output[data-part="time"]',
      );
      const foot = main.querySelector<HTMLElement>(
        ':scope > footer[data-part="status-line"]',
      );
      const above = (limit: number | undefined) =>
        limit === undefined ? 0 : limit - GAP_PX - top;
      // Over the time where that leaves it no smaller than it was; else in its room too.
      let height = Math.min(tallest, above(time?.getBoundingClientRect().top));
      if (height < home.height)
        height = Math.min(
          tallest,
          above(foot?.getBoundingClientRect().top ?? page.bottom),
        );
      if (height < home.height * 0.9) return;
      const width = height * aspect;
      // On the scramble's own axis: a phone's is the screen's, a wide screen's its column.
      const centre = Math.min(
        Math.max(
          scramble.left + scramble.width / 2,
          page.left + pad + width / 2,
        ),
        page.right - pad - width / 2,
      );
      const box = figure.getBoundingClientRect();
      figure.style.transformOrigin = `${home.left + home.width / 2 - box.left}px ${home.top + home.height / 2 - box.top}px`;
      raised = figure;
      figure.setAttribute("data-scrub-raised", "");
      fly(figure, {
        translate: `${centre - (home.left + home.width / 2)}px ${top + height / 2 - (home.top + home.height / 2)}px`,
        scale: String(height / home.height),
      });
      // What it now stands over steps back, and the time never without its averages.
      const target = {
        top: top - 4,
        bottom: top + height + 8,
        left: centre - width / 2 - 8,
        right: centre + width / 2 + 8,
      };
      const hit = (child: HTMLElement) => {
        const rect = child.getBoundingClientRect();
        return (
          rect.bottom > target.top &&
          rect.top < target.bottom &&
          rect.right > target.left &&
          rect.left < target.right
        );
      };
      const result = ["time", "time-under", "stats"];
      const resultHit = children.some(
        (child) => result.includes(child.dataset.part ?? "") && hit(child),
      );
      for (const child of children) {
        const name = child.dataset.part ?? "";
        if (child === foot || name === "last-actions") continue;
        if (result.includes(name) ? resultHit : hit(child)) {
          over.add(child);
          child.dataset.scrubOver = "in";
        }
      }
    };

    const lower = () => {
      const figure = raised;
      raised = null;
      for (const child of over) child.dataset.scrubOver = "out";
      const back = [...over];
      over.clear();
      window.setTimeout(() => {
        for (const child of back)
          if (!over.has(child)) child.removeAttribute("data-scrub-over");
      }, BACK_MS);
      if (!figure) return;
      const home = () => {
        // Still over the page until it has landed; a new look may have taken it up.
        if (raised === figure) return;
        figure.removeAttribute("data-scrub-raised");
        figure.style.removeProperty("transform-origin");
        figure.style.removeProperty("translate");
        figure.style.removeProperty("scale");
      };
      fly(figure, { translate: "0px 0px", scale: "1" }).then(home, () => {});
    };

    const show = (
      n: number | null,
      finger: { x: number } | null,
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
      // The moves to come take their colours back on a slower ease than they lost them.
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
        show(moveUnder(lines, output.x, output.y, null), { x: output.x }, at);
        raise();
        return;
      }
      if (output.type === "track") {
        show(
          moveUnder(lines, output.x, output.y, current),
          { x: output.x },
          at,
        );
        return;
      }
      if (output.type === "rest") {
        if (output.begin) {
          show(
            moveUnder(lines, output.begin.x, output.begin.y, null),
            null,
            at,
          );
          raise();
        } else if (current !== null) point(current, null);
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
      // Before the timer sees it (input/touch.ts): a finger on a move holds nothing.
      if (onMove) claimForScrub(event);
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
