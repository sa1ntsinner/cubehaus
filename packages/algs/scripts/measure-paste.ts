import { readdirSync, readFileSync } from "node:fs";
import { type Catalogue, pasteAlgorithms } from "../src/base";

const dir = new URL("../src/data/base/", import.meta.url);
const sets = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map(
    (file) =>
      (JSON.parse(readFileSync(new URL(file, dir), "utf8")) as Catalogue).cases,
  );
const input = new Set<string>();
for (let i = 0; input.size < 500; i++) {
  if (!sets.some((set) => set[i])) throw Error("Insufficient words");
  for (const set of sets) {
    const c = set[i];
    if (c) input.add(c.preferred);
    if (input.size === 500) break;
  }
}
const block = [...input]
  .map((w, i) => `${i + 1}. Пара:\t${w} // paste`)
  .join("\n");
for (const phase of ["cold", "warm", "warm"]) {
  const start = performance.now();
  const result = await pasteAlgorithms(block);
  console.log(
    phase,
    performance.now() - start,
    "ms",
    result.filter((r) => r.status === "recognised").length,
    "recognised",
  );
}
