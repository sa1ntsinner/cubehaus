/** How long a press waits for its turn: past it the hand has stopped, and the scramble soon. */
export const LATE_MS = 1000;
/** The last ones that always get it: three quick presses are three steps on a slow phone too. */
const KEPT = 2;

/**
 * The presses on the next scramble's arrow that came while the scramble of an earlier press
 * was still being made. They were one step together, and a quick hand lost the others.
 */
export function createOwedSteps(now: () => number = () => performance.now()) {
  /** The request a press has made that has not come. */
  let coming: number | null = null;
  let owed: number[] = [];
  return {
    /** A press has asked for a scramble that is not there yet. */
    asked(request: number) {
      coming = request;
    },
    /** Whether a press waits for its turn behind that one, still the last asked for. */
    waits(request: number): boolean {
      if (coming !== request) return false;
      owed.push(now());
      return true;
    },
    /** The scramble of a press is on its way. */
    waiting: () => coming !== null,
    /** The one on its way has come. */
    came() {
      coming = null;
    },
    /** Whether a press is owed a step now. That press is taken off. */
    next(): boolean {
      const at = now();
      owed = owed.filter(
        (pressed, index) =>
          at - pressed <= LATE_MS || index >= owed.length - KEPT,
      );
      return owed.shift() !== undefined;
    },
    /** A solve, another puzzle or a step back: nothing is owed any more. */
    forget() {
      coming = null;
      owed = [];
    },
  };
}
