/**
 * A finger on a move of the scramble shows the puzzle after that move, as the mouse's
 * pointer does (DESIGN.md section 18a, *The scramble under a finger*). Pure, so the rule
 * can be tested without a screen: which touch is a look, which is the page swipe's, and
 * how long the look stays once the finger has gone.
 *
 * A touch that comes down on a move is never the timer's. It is a look, unless it moves
 * like a page swipe before it has rested: more across than down, past the swipe's own
 * distance, having left its place at once. A finger that has rested on a move has the
 * move, and from then on it only walks the moves, however fast and whichever way.
 */

export interface ScrubConfig {
  /** A finger still for this long on a move is pointing at it: the look begins. */
  settleMs: number;
  /** "Still": it has not left this radius. */
  stillPx: number;
  /** The page swipe's shape (input/swipe.ts): this far … */
  swipePx: number;
  /** … within this long of touching down. */
  swipeWithinMs: number;
  /** How long the step stays once the finger has gone: no time at all (2026-12-12, the
      owner: the hold itself is the look; the scramble returns the moment it ends). */
  lingerMs: number;
}

export const SCRUB: ScrubConfig = {
  settleMs: 90,
  stillPx: 6,
  swipePx: 12,
  swipeWithinMs: 250,
  lingerMs: 0,
};

interface Point {
  x: number;
  y: number;
  at: number;
}

export type ScrubState =
  | { phase: "idle" }
  /** Down on a move, not yet told from a page swipe. `kept`: a step still stands. */
  | {
      phase: "pending";
      id: number;
      start: Point;
      /** Where it was last seen. */
      last: { x: number; y: number };
      /** It left its place before it had rested. */
      moved: boolean;
      /** A page swipe may take it. */
      pages: boolean;
      kept: boolean;
    }
  | { phase: "scrubbing"; id: number }
  /** Not a look, or no longer one: nothing more comes of this contact. */
  | { phase: "yielded"; id: number }
  /** The finger has gone; the step stays until then. */
  | { phase: "lingering"; until: number };

export type ScrubInput =
  | {
      type: "down";
      id: number;
      x: number;
      y: number;
      at: number;
      /** It came down on a move, the only finger on the glass, where a look works. */
      onMove: boolean;
      /** The scramble can be paged now, so a swipe's shape is the page's. */
      pages: boolean;
    }
  | { type: "move"; id: number; x: number; y: number; at: number }
  | { type: "up"; id: number; x: number; y: number; at: number }
  | { type: "cancel"; id: number; at: number }
  /** The clock, when a deadline this state named has come. */
  | { type: "tick"; at: number }
  /** The page swipe claimed the contact. */
  | { type: "taken"; id: number }
  /** A timer start, another scramble, another screen: a look cannot go on. */
  | { type: "stop" };

export type ScrubOutput =
  | { type: "none" }
  /** The look begins under this contact: the touch is its own from here. */
  | { type: "begin"; x: number; y: number }
  | { type: "track"; x: number; y: number }
  /** The finger has gone: the step stays (`begin`: it was a tap, show its move first). */
  | { type: "rest"; begin: { x: number; y: number } | null }
  /** Back to the whole scramble: now, or quietly once the stay is over. */
  | { type: "end"; quiet: boolean };

const NONE: ScrubOutput = { type: "none" };
const IDLE: ScrubState = { phase: "idle" };

export function startScrub(): ScrubState {
  return IDLE;
}

/** When the clock should tick next for this state, if at all. */
export function scrubDeadline(
  state: ScrubState,
  config: ScrubConfig = SCRUB,
): number | null {
  if (state.phase === "lingering") return state.until;
  if (state.phase !== "pending") return null;
  return (
    state.start.at + (state.moved ? config.swipeWithinMs : config.settleMs)
  );
}

export function reduceScrub(
  state: ScrubState,
  input: ScrubInput,
  config: ScrubConfig = SCRUB,
): { state: ScrubState; output: ScrubOutput } {
  const standing =
    state.phase === "lingering" || (state.phase === "pending" && state.kept);
  /** What ends a look ends a standing step with it, at once. */
  const dropped = (next: ScrubState) => ({
    state: next,
    output:
      standing || state.phase === "scrubbing"
        ? ({ type: "end", quiet: false } as const)
        : NONE,
  });

  if (input.type === "stop") return dropped(IDLE);

  if (input.type === "down") {
    if (state.phase === "idle" || state.phase === "lingering") {
      // Anywhere but on a move, a touch ends a step that still stands.
      if (!input.onMove) return dropped(IDLE);
      return {
        state: {
          phase: "pending",
          id: input.id,
          start: { x: input.x, y: input.y, at: input.at },
          last: { x: input.x, y: input.y },
          moved: false,
          pages: input.pages,
          kept: state.phase === "lingering",
        },
        output: NONE,
      };
    }
    if (input.id === state.id) return { state, output: NONE };
    // A second finger: two hands coming down to start, a palm. Never a look.
    return dropped({ phase: "yielded", id: state.id });
  }

  if (input.type === "tick") {
    if (state.phase === "lingering")
      return input.at >= state.until
        ? { state: IDLE, output: { type: "end", quiet: true } }
        : { state, output: NONE };
    if (state.phase !== "pending") return { state, output: NONE };
    const deadline = scrubDeadline(state, config) ?? 0;
    if (input.at < deadline) return { state, output: NONE };
    // It rested, or the swipe's time ran out with the swipe's distance not covered.
    return {
      state: { phase: "scrubbing", id: state.id },
      output: { type: "begin", x: state.last.x, y: state.last.y },
    };
  }

  if (state.phase === "idle" || state.phase === "lingering")
    return { state, output: NONE };
  if (input.id !== state.id) return { state, output: NONE };

  if (input.type === "taken")
    return dropped({ phase: "yielded", id: state.id });

  if (input.type === "move") {
    if (state.phase === "yielded") return { state, output: NONE };
    if (state.phase === "scrubbing")
      return { state, output: { type: "track", x: input.x, y: input.y } };
    const dx = input.x - state.start.x;
    const dy = input.y - state.start.y;
    const elapsed = input.at - state.start.at;
    const far = Math.max(Math.abs(dx), Math.abs(dy)) >= config.swipePx;
    // It had rested before this move came (the clock's tick is only late).
    const rested = !state.moved && elapsed >= config.settleMs;
    if (rested || elapsed > config.swipeWithinMs)
      return {
        state: { phase: "scrubbing", id: state.id },
        output: { type: "begin", x: input.x, y: input.y },
      };
    if (far) {
      // The swipe's shape. Across, where the scramble pages, it is the page's.
      if (state.pages && Math.abs(dx) >= Math.abs(dy))
        return dropped({ phase: "yielded", id: state.id });
      return {
        state: { phase: "scrubbing", id: state.id },
        output: { type: "begin", x: input.x, y: input.y },
      };
    }
    return {
      state: {
        ...state,
        last: { x: input.x, y: input.y },
        moved: state.moved || Math.hypot(dx, dy) > config.stillPx,
      },
      output: NONE,
    };
  }

  if (input.type === "cancel") {
    // The system took the touch. A look under way stays as a lifted one does.
    if (state.phase === "scrubbing")
      return {
        state: { phase: "lingering", until: input.at + config.lingerMs },
        output: { type: "rest", begin: null },
      };
    if (state.phase === "pending" && state.kept)
      return {
        state: { phase: "lingering", until: input.at + config.lingerMs },
        output: NONE,
      };
    return { state: IDLE, output: NONE };
  }

  // The finger lifts.
  if (state.phase === "yielded") return { state: IDLE, output: NONE };
  return {
    state: { phase: "lingering", until: input.at + config.lingerMs },
    output: {
      type: "rest",
      // A tap on a move: it shows that move and stays.
      begin: state.phase === "pending" ? { x: input.x, y: input.y } : null,
    },
  };
}

/** A move's box on screen, and the line of the scramble it stands on. */
export interface MoveBox {
  n: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Lines of moves, top to bottom, each left to right. */
export function moveLines(boxes: readonly MoveBox[]): MoveBox[][] {
  const lines: MoveBox[][] = [];
  for (const box of boxes) {
    const line = lines[lines.length - 1];
    const first = line?.[0];
    // The same line while the boxes overlap by height.
    if (
      line &&
      first &&
      box.top < first.bottom - (first.bottom - first.top) / 2
    )
      line.push(box);
    else lines.push([box]);
  }
  return lines;
}

/** How far past its glyphs a move at a line's end still answers. */
const REACH_PX = 12;
/** A finger must come this far into the next move before it is the current one. */
const STICK_PX = 3;

/**
 * The move a touch-down is on: the cell round its glyphs, half the gap to each neighbour
 * and to the lines above and below, and a little past a line's ends. Null beside them:
 * that touch is the timer's.
 */
export function moveAt(
  lines: readonly (readonly MoveBox[])[],
  x: number,
  y: number,
): number | null {
  for (const [index, line] of lines.entries()) {
    const first = line[0];
    const last = line[line.length - 1];
    if (!first || !last) continue;
    const above = lines[index - 1]?.[0];
    const below = lines[index + 1]?.[0];
    const top = above ? (above.bottom + first.top) / 2 : first.top - REACH_PX;
    const bottom = below
      ? (first.bottom + below.top) / 2
      : first.bottom + REACH_PX;
    if (y < top || y >= bottom) continue;
    if (x < first.left - REACH_PX || x > last.right + REACH_PX) return null;
    return nearestIn(line, x);
  }
  return null;
}

function nearestIn(line: readonly MoveBox[], x: number): number | null {
  let best: MoveBox | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const box of line) {
    const d = x < box.left ? box.left - x : x > box.right ? x - box.right : 0;
    if (d < distance) {
      distance = d;
      best = box;
    }
  }
  return best?.n ?? null;
}

/**
 * The move under a sliding finger. It walks the lines wherever the finger goes: past a
 * line's end it stays on the end, above the first line or below the last on those lines.
 * The current move holds on for a few pixels past its edge, so a finger resting on a
 * boundary does not flicker between two moves. The current line holds on much longer:
 * until the finger is on the middle of the next line, so a slide along one line that
 * drifts up or down stays on it, and a line is changed by going to it.
 */
export function moveUnder(
  lines: readonly (readonly MoveBox[])[],
  x: number,
  y: number,
  current: number | null,
): number | null {
  if (lines.length === 0) return null;
  let lineIndex = lines.length - 1;
  for (const [index, line] of lines.entries()) {
    const first = line[0];
    const below = lines[index + 1]?.[0];
    if (!first) continue;
    if (!below || y < (first.bottom + below.top) / 2) {
      lineIndex = index;
      break;
    }
  }
  const currentLine =
    current === null
      ? -1
      : lines.findIndex((line) => line.some((box) => box.n === current));
  if (currentLine >= 0 && currentLine !== lineIndex) {
    const above = lines[currentLine - 1]?.[0];
    const below = lines[currentLine + 1]?.[0];
    const top = above ? (above.top + above.bottom) / 2 : -Infinity;
    const bottom = below ? (below.top + below.bottom) / 2 : Infinity;
    if (y > top && y < bottom) lineIndex = currentLine;
  }
  const line = lines[lineIndex];
  if (!line) return null;
  if (currentLine === lineIndex) {
    const at = line.findIndex((box) => box.n === current);
    const box = line[at];
    const before = line[at - 1];
    const after = line[at + 1];
    if (box) {
      const left = before ? (before.right + box.left) / 2 : -Infinity;
      const right = after ? (box.right + after.left) / 2 : Infinity;
      if (x >= left - STICK_PX && x <= right + STICK_PX) return box.n;
    }
  }
  // The nearest by the midpoints between neighbours.
  for (const [index, box] of line.entries()) {
    const after = line[index + 1];
    if (!after || x < (box.right + after.left) / 2) return box.n;
  }
  return line[line.length - 1]?.n ?? null;
}

/*
 * The bubble. A finger on the moves hides what lies under it, so the cube and the move
 * are shown again in a small card that goes with the finger, as the system's loupe over
 * text does: over the finger where there is room, and beside it where the scramble stands
 * at the top of the screen and there is none. A hand comes from below, so the card is
 * never under the finger.
 */

/** Where the card stands by the finger. */
export type BubbleAt = "above" | "left" | "right";

/** The card's edge stays this far from the screen's. */
const BUBBLE_EDGE_PX = 8;
/** Over the finger, its foot is this far above the line of moves. */
const BUBBLE_LIFT_PX = 14;
/** Beside the finger, its near edge is this far from the finger's middle. */
const BUBBLE_REACH_PX = 28;
/** Beside the finger, its foot is no lower than this under the line of moves. */
const BUBBLE_DROP_PX = 18;

/** The widest card that can stand on either side of a finger in the screen's middle. */
export function bubbleWidth(viewWidth: number, widest: number): number {
  return Math.max(
    72,
    Math.min(
      widest,
      Math.floor(viewWidth / 2 - BUBBLE_REACH_PX - BUBBLE_EDGE_PX - 10),
    ),
  );
}

/**
 * The card's place: over the line the finger is on when it fits under `top` (the safe
 * area's edge), its middle on the finger and kept on the screen; else beside the finger,
 * as high as it goes. Beside, it keeps the side it had (`was`) until that side runs out
 * of room, and takes the left first: most hands come from the right.
 */
export function placeBubble(
  finger: number,
  line: { top: number; bottom: number },
  size: { width: number; height: number },
  view: { width: number; height: number; top: number },
  was: BubbleAt | null,
): { left: number; top: number; at: BubbleAt } {
  const least = view.top + BUBBLE_EDGE_PX / 2;
  const over = line.top - BUBBLE_LIFT_PX - size.height;
  if (over >= least) {
    const left = Math.min(
      Math.max(finger - size.width / 2, BUBBLE_EDGE_PX),
      view.width - BUBBLE_EDGE_PX - size.width,
    );
    return { left, top: over, at: "above" };
  }
  const leftAt = finger - BUBBLE_REACH_PX - size.width;
  const rightAt = finger + BUBBLE_REACH_PX;
  const leftFits = leftAt >= BUBBLE_EDGE_PX;
  const rightFits = rightAt + size.width <= view.width - BUBBLE_EDGE_PX;
  let at: BubbleAt;
  if (was === "left" && leftFits) at = "left";
  else if (was === "right" && rightFits) at = "right";
  else if (leftFits) at = "left";
  else if (rightFits) at = "right";
  // Neither: the side with more of the screen.
  else at = finger > view.width / 2 ? "left" : "right";
  const left =
    at === "left"
      ? Math.max(leftAt, BUBBLE_EDGE_PX)
      : Math.min(rightAt, view.width - BUBBLE_EDGE_PX - size.width);
  const top = Math.max(
    least,
    Math.min(
      line.bottom + BUBBLE_DROP_PX - size.height,
      view.height - BUBBLE_EDGE_PX - size.height,
    ),
  );
  return { left, top, at };
}
