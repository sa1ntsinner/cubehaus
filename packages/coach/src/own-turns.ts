import {
  type Entry,
  type LibrarySet,
  loadBase,
  readPair,
  type Style,
} from "@cubehaus/algs/base";
import {
  bestFront,
  crossSeconds,
  type Fronted,
  frontsOf,
} from "@cubehaus/algs/cross";
import {
  layerAngles,
  layerSeconds,
  layerStep,
  stepSeconds,
} from "@cubehaus/algs/steps";
import { cubeState, type Part } from "@cubehaus/cube";
import { eitherOrder, regrip, SPINS } from "./grip";
import { played, type Reading, wordsOf } from "./held-ways";

/** What a person's own turns were, as they are weighed and shown beside the base's. */
type Own = { words: string; seconds: number };

/**
 * A cross as it was made: from the grip it was written in, or, where none was written,
 * from the front it is quickest from, as the base's own answers are.
 */
export function ownCross(
  moves: readonly string[],
  tilt: string | null,
  style: Style,
): Own {
  const turns = (list: readonly string[]) =>
    list.filter((move) => !/^[xyz]/.test(move));
  if (tilt === null)
    return {
      words: moves.join(" "),
      seconds: crossSeconds(turns(moves), style),
    };
  const down = turns(regrip(moves, tilt));
  if (down.some((turn) => !/^[ULFRBD]/.test(turn)))
    return { words: down.join(" "), seconds: crossSeconds(down, style) };
  // Opposite faces turn in either order, and the cube may have told it the longer way.
  const [first, ...others] = eitherOrder(down).map((way) =>
    bestFront(way, "UF", frontsOf("UF"), style),
  );
  const best = others.reduce(
    (a, b) => (b.seconds < a.seconds - 1e-9 ? b : a),
    first as Fronted,
  );
  return { words: best.moves.join(" "), seconds: best.seconds };
}

/** A new front between two steps is a turn of the cube nobody recorded: weigh it so. */
const SPIN_SECONDS = 0.1;

/** The quickest of the ways a step could have been held, near the last known front. */
function likeliest<T extends { reading: Reading; own: Own }>(
  ways: readonly T[],
  front: string | null,
): T {
  const cost = ({ reading, own }: T) =>
    own.seconds + (front !== null && reading.spin !== front ? SPIN_SECONDS : 0);
  return ways.reduce((a, b) => (cost(b) < cost(a) - 1e-9 ? b : a));
}

/**
 * The quickest algorithm of the case that these turns could be. A smart cube reports
 * `r U R'` as `L F R'`, so its turns alone are not what the hands did.
 */
function asWritten(
  reading: Reading,
  writings: Iterable<string>,
  weigh: (words: string) => number,
): Own {
  const plain = reading.moves.join(" ");
  let own = { words: plain, seconds: weigh(plain) };
  if (!reading.seen) return own;
  if (reading.hands) {
    const words = reading.hands.join(" ");
    const seconds = weigh(words);
    if (seconds < own.seconds) own = { words, seconds };
  }
  for (const writing of writings) {
    const found = played(reading, writing);
    if (!found) continue;
    const words = wordsOf(found, writing);
    const seconds = weigh(words);
    if (seconds < own.seconds) own = { words, seconds };
  }
  return own;
}

async function pairWay(reading: Reading, style: Style) {
  const cases = [];
  for (const slot of reading.slots) {
    const found = await readPair(reading.start, slot);
    if (found) cases.push({ slot, ...found });
  }
  const weigh = (words: string) => stepSeconds(words, "f2l", style).seconds;
  // Never compare a multi-slot insertion to the cost of just one pair.
  const only = reading.slots.length === 1 ? cases[0] : undefined;
  const entry = only && (await loadBase(only.set)).byId(only.id);
  if (!only || !entry)
    return { reading, cases, own: asWritten(reading, [], weigh), loss: null };
  const safe = entry.families
    .flatMap((family) => family.variants)
    .filter((v) => v.requires.every((slot) => only.free.includes(slot)))
    .map((v) => v.moves);
  const own = asWritten(reading, safe, weigh);
  if (!only.preferred) return { reading, cases, own, loss: null };
  const seconds = weigh(only.preferred);
  const star = played(reading, entry.preferred);
  if (star && !star.extra)
    return {
      reading,
      cases,
      own: { ...own, seconds: Math.min(own.seconds, seconds) },
      loss: 0,
      star: true,
    };
  return { reading, cases, own, loss: Math.max(0, own.seconds - seconds) };
}

/**
 * A pair in the grip it was made in, with its case and what it lost to the star there.
 * Having played the star settles which grip that was.
 */
export async function ownPair(
  readings: readonly Reading[],
  loose: boolean,
  style: Style,
  front: string | null,
) {
  const ways: Awaited<ReturnType<typeof pairWay>>[] = [];
  for (const reading of readings) {
    const way = await pairWay(reading, style);
    // A written grip stands unless the case before its rotation says otherwise.
    if (way.star && !loose) return way;
    ways.push(way);
  }
  if (!loose) return ways[0] as (typeof ways)[number];
  const stars = ways.filter((way) => way.star);
  return likeliest(stars.length ? stars : ways, front);
}

/** OLL or PLL as it was made, and what it lost to the star set up for the same angle. */
export function ownLayer(
  step: "oll" | "pll",
  set: LibrarySet,
  entry: Entry,
  readings: readonly Reading[],
  front: string | null,
) {
  const writings = entry.families.flatMap((f) => f.variants);
  const weigh = (words: string) => layerSeconds(set, words);
  const { reading, own } = likeliest(
    readings.map((reading) => ({
      reading,
      own: asWritten(
        reading,
        writings.map((v) => v.moves),
        weigh,
      ),
    })),
    front,
  );
  const from = layerAngles(step, entry, reading.start);
  const plays = (writing: string) =>
    readings.some((each) => played(each, writing)?.extra === "");
  const result = { reading, own, from, plays };
  const starred = writings.find((v) => v.moves === entry.preferred);
  if (!starred || !from.length) return { ...result, loss: null };
  const at = (angles: readonly number[]) =>
    layerStep(set, starred.moves, starred.auf, angles).seconds;
  for (const each of readings) {
    const star = played(each, starred.moves);
    if (!star || star.extra) continue;
    // The person's own turn of the top fits the case from the front they held it at.
    // Any loss is a longer turn than a symmetric case needed.
    const seconds = layerStep(set, starred.moves, star.before, [0]).seconds;
    const losses = SPINS.flatMap((spin) => {
      const angles = layerAngles(
        step,
        entry,
        cubeState(3, spin, reading.start),
      );
      return angles.some((a) => (starred.auf + 4 - a) % 4 === star.before)
        ? [seconds - at(angles)]
        : [];
    });
    return {
      ...result,
      own: { ...own, seconds },
      loss: Math.max(0, Math.min(...losses, seconds)),
    };
  }
  return { ...result, loss: Math.max(0, own.seconds - at(from)) };
}

/** Whether nothing in the solve says how the cube was held for this step. */
export const isLoose = (parts: readonly Part[], part: Part, seen: boolean) =>
  seen ||
  (part.tilt !== "" &&
    // A cross made on top and then turned down was made on top.
    (!/cross/.test(part.step) ||
      parts.every((each) => /cross/.test(each.step) || each.tilt !== "")));
