import { cubeState } from "@cubehaus/cube";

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
export function familyId(moves: string) {
  const tokens = fixedFrame(moves);
  while (tokens[0]?.startsWith("U")) tokens.shift();
  while (tokens.at(-1)?.startsWith("U")) tokens.pop();
  if (!tokens.length) return "identity";
  let best = "";
  for (const reflect of [false, true]) {
    for (const map of frames) {
      const first = rename(tokens[0] as string, map, reflect);
      if (best && first > (best.split(" ", 1)[0] as string)) continue;
      const key = tokens.map((t) => rename(t, map, reflect)).join(" ");
      if (!best || key < best) best = key;
    }
  }
  return best;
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
