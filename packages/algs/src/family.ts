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
  return fixedFrame(
    plain
      .map((t) => {
        const power = t.slice(1);
        const reverse = power === "2" ? "2" : power ? "" : "'";
        switch (t[0]) {
          case "u":
            return `D${power} y${power}`;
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
            return t;
        }
      })
      .join(" "),
  );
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
