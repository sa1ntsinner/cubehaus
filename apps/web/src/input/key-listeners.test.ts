import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const src = join(import.meta.dirname, "..");
const BIND = /addEventListener\(\s*"key|\bbindKeyboard\(/g;

/**
 * A key pressed right after a change of screen or state has to find its listener. A passive
 * effect binds it after the paint, and a fast hand is sooner: keys are bound in a layout
 * effect, with the change itself.
 */
test("no key listener is bound in a passive effect", () => {
  const late: string[] = [];
  for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || file.includes(".test.")) continue;
    const text = readFileSync(join(src, file), "utf8");
    for (const bound of text.matchAll(BIND)) {
      const before = text.slice(0, bound.index);
      const hook = [...before.matchAll(/\buse(Layout)?Effect\(/g)].at(-1);
      if (hook && !hook[1]) late.push(`${file}:${before.split("\n").length}`);
    }
  }
  expect(late).toEqual([]);
});
