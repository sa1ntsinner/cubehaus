import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test } from "vitest";

const src = join(import.meta.dirname, "..");
const files = readdirSync(src, { recursive: true, encoding: "utf8" }).map(
  (file) => join(src, file),
);

test("every style sheet is asked for by something", () => {
  const asking = files
    .filter((file) => /\.(tsx?|css)$/.test(file) && !file.includes(".test."))
    .map((file) => readFileSync(file, "utf8"))
    .concat(readFileSync(join(src, "../index.html"), "utf8"));
  const alone = files
    .filter((file) => file.endsWith(".css"))
    .map((file) => basename(file))
    .filter((name) => !asking.some((text) => text.includes(`/${name}`)));
  expect(alone).toEqual([]);
});
