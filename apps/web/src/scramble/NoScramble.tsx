import type { Text } from "../text";

/** In the scramble's place when it could not be made: says so, and a press asks again. */
export function NoScramble({ words, again }: { words: Text; again(): void }) {
  return (
    <button
      type="button"
      data-look="plate"
      data-size="compact"
      data-part="no-scramble"
      data-action="scramble-again"
      data-no-drill=""
      onClick={again}
    >
      {words.train.noScramble}
    </button>
  );
}
