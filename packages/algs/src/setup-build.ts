import { cubeState } from "@cubehaus/cube";
import { topOf } from "./angles";
import listed from "./candidates/list29-setups.json";
import { closeFrame } from "./family";
import { inverse, simplify, turns } from "./pair-state";
import { pictureOf } from "./pictures";
import { startOf } from "./start";
import type { SetId, TrainerCaseData } from "./types";

type Layer = SetId | "ollcp";
const edges = [1, 3, 5, 7, 10, 13, 16, 19];
function visible(set: Layer, top: string) {
  return [...top]
    .map((c, i) => {
      if (set === "cmll" && edges.includes(i)) return "x";
      if (c === "U") return c;
      if (set === "oll" || set.startsWith("oh-oll")) return "x";
      if ((set === "coll" || set === "ollcp") && edges.includes(i)) return "x";
      return c;
    })
    .join("");
}

// Turning first selects the colours of the solved layer. Turning last
// selects the angle shown before the hands begin the execution.
function listedPictures(set: Layer) {
  const pictures = new Map<string, string>();
  if (set === "pll" || set === "oll" || set === "coll" || set === "cmll") {
    for (const { moves } of listed[set]) {
      const setup = inverse(closeFrame(inverse(moves)));
      for (const u of turns)
        for (const colour of turns) {
          const aligned = simplify(
            [colour, setup, u].filter(Boolean).join(" "),
          );
          const key = visible(set, topOf(cubeState(3, aligned)));
          if (!pictures.has(key)) pictures.set(key, aligned);
        }
    }
  }
  return pictures;
}

export function layerSetups(set: Layer, cases: readonly TrainerCaseData[]) {
  if (set.startsWith("f2l")) return cases;
  const pictures = listedPictures(set);
  return cases.map((c) => {
    function withSetup(a: TrainerCaseData["algs"][number]) {
      const { moves, turns: angle } = startOf(a);
      const target = visible(set, pictureOf(c, angle));
      const known = pictures.get(target);
      if (known) return { ...a, setup: known };
      const back = inverse(closeFrame(moves));
      for (const u of turns) {
        const setup = simplify([u, back].filter(Boolean).join(" "));
        if (visible(set, topOf(cubeState(3, setup))) === target)
          return setup === inverse(moves) ? a : { ...a, setup };
      }
      throw Error(`${c.id} ${a.moves}`);
    }
    return {
      ...c,
      algs: c.algs.map(withSetup),
      ...(c.retiredAlgs ? { retiredAlgs: c.retiredAlgs.map(withSetup) } : {}),
    };
  });
}
