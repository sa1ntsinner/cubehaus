import type { Text } from "../text";

/**
 * In the scramble's place when it could not be made, or the `cases` it is made for did not
 * load: says which, and a press asks again.
 */
export function NoScramble({
  words,
  again,
  cases,
}: {
  words: Text;
  again(): void;
  cases?: boolean | undefined;
}) {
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
      {cases ? words.train.noCases : words.train.noScramble}
    </button>
  );
}
