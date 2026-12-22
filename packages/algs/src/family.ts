import { cubeState } from "@cubehaus/cube";
import type { Entry } from "./catalog";

const faces = "URFDLB";
const frame = (rotation: string) => {
  const s = cubeState(3, rotation);
  return faces
    .split("")
    .map((f) => s[f as keyof typeof s][4])
    .join("");
};
const frames = ["", "x", "x2", "x'", "z", "z'"].flatMap((x) =>
  ["", "y", "y2", "y'"].map((y) => frame(`${x} ${y}`)),
);
const rotations = new Map(
  ["x", "y", "z"].flatMap((f) =>
    ["", "2", "'"].map((p) => [f + p, frame(f + p)] as const),
  ),
);
const opposite = (f: string) => faces[(faces.indexOf(f) + 3) % 6] as string;
const slices: Record<string, string> = { M: "L", E: "D", S: "F" };

function rename(token: string, map: string, reflect = false) {
  const [, prefix = "", letter = "", wide = "", power = ""] =
    /^(\d*)([a-zA-Z])(w?)(.*)$/.exec(token) ?? [];
  const direction = slices[letter] ?? letter.toUpperCase();
  let name = map[faces.indexOf(direction)] as string;
  let reverse = reflect;
  if (slices[letter]) {
    const slice = Object.keys(slices).find(
      (k) => slices[k] === name || slices[k] === opposite(name),
    ) as string;
    if (slices[slice] !== name) reverse = !reverse;
    name = slice;
  } else if (letter === letter.toLowerCase() || wide) name = name.toLowerCase();
  return (
    prefix + name + (power === "2" ? "2" : reverse ? (power ? "" : "'") : power)
  );
}

export function fixedFrame(moves: string) {
  let map = faces;
  const out: string[] = [];
  for (const t of moves.split(" ")) {
    const r = rotations.get(t);
    if (r) map = [...r].map((f) => map[faces.indexOf(f)]).join("");
    else out.push(rename(t, map));
  }
  return out;
}

/** A key without a grip as it reads in each way of holding the cube. */
export const inEveryFrame = (key: string) =>
  frames.map((map) =>
    key
      .split(" ")
      .map((t) => rename(t, map))
      .join(" "),
  );

// The first directed face fixes two axes of freedom. Only four rolls
// around it remain. A reflection reverses the sense of each turn.
function familyKey(tokens: string[], mirrors = true) {
  while (tokens[0]?.startsWith("U")) tokens.shift();
  while (tokens.at(-1)?.startsWith("U")) tokens.pop();
  if (!tokens.length) return "identity";
  let best = "";
  for (const reflect of mirrors ? [false, true] : [false]) {
    for (const map of frames) {
      const first = rename(tokens[0] as string, map, reflect);
      if (best && first > (best.split(" ", 1)[0] as string)) continue;
      const key = tokens.map((t) => rename(t, map, reflect)).join(" ");
      if (!best || key < best) best = key;
    }
  }
  return best;
}

/** An execution ignores AUF and changes of frame, but a mirror is a different algorithm. */
export function executionId(moves: string) {
  return familyKey(fixedFrame(moves.replaceAll("2'", "2")), false);
}

export function storedFamilyId(moves: string) {
  return familyKey(fixedFrame(moves));
}

/** A wide turn or a slice as outer turns and the rotation that goes with them. */
function outerTurns(token: string) {
  const power = token.slice(1);
  const reverse = power === "2" ? "2" : power ? "" : "'";
  switch (token[0]) {
    case "u":
      return `D${power} y${power}`;
    case "d":
      return `U${power} y${reverse}`;
    case "r":
      return `L${power} x${power}`;
    case "l":
      return `R${power} x${reverse}`;
    case "f":
      return `B${power} z${power}`;
    case "b":
      return `F${power} z${reverse}`;
    case "S":
      return `F${reverse} B${power} z${power}`;
    case "E":
      return `U${power} D${reverse} y${reverse}`;
    case "M":
      return `L${reverse} R${power} x${reverse}`;
    default:
      return token;
  }
}

/**
 * The faces that turn, however it is spelt: `M` is `r R'` and `d` is `U y'`. Like
 * `executionId` it leaves out the grip and the first and last turn of the top.
 */
export function turnsId(moves: string) {
  const word = moves
    .replaceAll("2'", "2")
    .replace(/\b([URFDLB])w/g, (_, face) => face.toLowerCase());
  // Turns of two opposite faces commute: keep each such run as one group.
  const groups: number[][] = [];
  const trim = () => {
    if (groups.at(-1)?.every((n) => n % 4 === 0)) groups.pop();
  };
  for (const t of fixedFrame(word.split(" ").map(outerTurns).join(" "))) {
    const face = faces.indexOf(t.charAt(0));
    const last = groups.at(-1);
    const n = t.endsWith("2") ? 2 : t.endsWith("'") ? 3 : 1;
    if (last?.some((k, i) => k % 4 && i % 3 === face % 3)) {
      last[face] = (last[face] ?? 0) + n;
      trim();
    } else groups.push([...faces].map((_, i) => (i === face ? n : 0)));
  }
  for (const end of [0, -1])
    for (let g = groups.at(end); g?.[0]; g = groups.at(end)) {
      g[0] = 0;
      if (g[3]) break;
      groups.splice(end, 1);
    }
  return frames
    .map((map) =>
      groups
        .map((g) =>
          g
            .flatMap((n, i) =>
              n % 4 ? [map[i] + (["", "", "2", "'"][n % 4] as string)] : [],
            )
            .sort()
            .join("+"),
        )
        .join(" "),
    )
    .sort()[0] as string;
}

// On a 3×3 the lower two layers turn together in d = U y'.
// Expand before tracking the frame so subsequent turns use the new grip.
export function pairFrame(moves: string) {
  const word = moves.replace(/\b(?:d|Dw)(2|')?/g, (_, power) =>
    power === "2" ? "U2 y2" : power ? "U' y" : "U y'",
  );
  const plain = fixedFrame(word);
  if (!/[xyz]/.test(word) || frame(plain.join(" ")) === faces) return plain;
  // A rotation can cancel the centre motion of a wide turn or slice.
  // Expand in the held frame, where r = L x, f = B z and S = F' B z.
  return fixedFrame(plain.map(outerTurns).join(" "));
}

export function familyId(moves: string, entry?: Entry) {
  if (entry && !entry.id.startsWith("f2l-")) return storedFamilyId(moves);
  const id = familyKey(pairFrame(moves));
  // A few v1 families had only a wide-turn spelling. Keep their saved id.
  const saved = entry?.families.find((f) => f.canonicalId === id);
  if (saved) return saved.id;
  // Folding u y' into D can hide one of a pair of balancing wide turns.
  // The merged writing still belongs to the published wide-turn family.
  if (
    entry &&
    moves.startsWith("D") &&
    moves.includes("u") &&
    !entry.families.some((f) => f.id === id)
  ) {
    const wide = moves.replace(/^D([2']?) /, (_, power) =>
      power === "2" ? "u2 y2 " : power ? "u' y " : "u y' ",
    );
    const alternate = familyKey(pairFrame(wide));
    if (entry.families.some((f) => f.id === alternate)) return alternate;
  }
  return id;
}

// Include centre motion from slices and wide turns when reading backwards.
export function closeFrame(word: string) {
  const centres = frame(word);
  if (centres === faces) return word;
  for (const x of ["", "x", "x2", "x'", "z", "z'"])
    for (const y of ["", "y", "y2", "y'"]) {
      const r = frame(`${x} ${y}`);
      if ([...r].map((f) => centres[faces.indexOf(f)]).join("") === faces)
        return [word, x, y].filter(Boolean).join(" ");
    }
  throw Error(word);
}
