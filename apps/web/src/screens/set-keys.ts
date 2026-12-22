/** Keys in the chooser of sets (SetSheet.tsx): where an arrow goes and what a word finds. */
export type Place = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * The card an arrow, Home or End goes to from the one at `at`, as the cards stand on the
 * screen; null for any other key. Left and right run through all of them in reading order;
 * up and down take the next row's nearest card. At an edge the card stays.
 */
export function cardAfter(
  key: string,
  at: number,
  places: readonly Place[],
): number | null {
  const last = places.length - 1;
  if (key === "Home") return 0;
  if (key === "End") return last;
  if (
    key !== "ArrowLeft" &&
    key !== "ArrowRight" &&
    key !== "ArrowUp" &&
    key !== "ArrowDown"
  )
    return null;
  const from = places[at];
  if (!from) return 0;
  if (key === "ArrowLeft") return Math.max(0, at - 1);
  if (key === "ArrowRight") return Math.min(last, at + 1);
  const way = key === "ArrowDown" ? 1 : -1;
  const middle = (place: Place) => place.left + place.width / 2;
  let best = at;
  let row = Number.POSITIVE_INFINITY;
  let aside = Number.POSITIVE_INFINITY;
  places.forEach((place, i) => {
    const down = (place.top - from.top) * way;
    // Cards of one row share a top; less than half a card is the same row.
    if (down < from.height / 2) return;
    const off = Math.abs(middle(place) - middle(from));
    if (
      down < row - from.height / 2 ||
      (down < row + from.height / 2 && off < aside)
    ) {
      best = i;
      row = down;
      aside = off;
    }
  });
  return best;
}

/** `4×4` and `4x4`, `WV F' U F` and `wvfuf` are one. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/×/g, "x")
    .replace(/ё/g, "е")
    .replace(/[\s'’]/g, "");

/**
 * What a key adds to a word: its own letter, and the Latin one on the same key, since the
 * names stay Latin under a Russian layout. Null for a key that writes nothing.
 */
export function typedKeys(
  key: string,
  code: string,
): { word: string; key: string } | null {
  if ([...key].length !== 1) return null;
  const latin = /^(?:Key|Digit)(.)$/.exec(code)?.[1]?.toLowerCase();
  return { word: key, key: latin ?? key };
}

/**
 * The card a word begins: by its own name, by its puzzle's, or by both (`2x2 pbl`). One
 * letter looks on from the card after this one, so pressing it again goes through all of
 * them; a longer word may stay where it is. -1 when nothing begins so.
 */
export function cardTyped(
  typed: string,
  cards: readonly { name: string; group: string }[],
  at: number,
): number {
  const word = plain(typed);
  if (!word) return -1;
  // The same letter again and again is that letter pressed again, not a word.
  const again = word.length > 1 && [...word].every((c) => c === word[0]);
  const look = (what: string, from: number) => {
    for (const begins of [
      (card: { name: string; group: string }) =>
        plain(card.name).startsWith(what),
      (card: { name: string; group: string }) =>
        plain(card.group + card.name).startsWith(what),
    ])
      for (let i = 0; i < cards.length; i++) {
        const index = (from + i) % cards.length;
        if (begins(cards[index] as { name: string; group: string }))
          return index;
      }
    return -1;
  };
  const found = look(word, word.length === 1 ? at + 1 : Math.max(at, 0));
  return found < 0 && again ? look(word[0] as string, at + 1) : found;
}
