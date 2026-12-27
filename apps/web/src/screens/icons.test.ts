import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// An icon without a width of its own is as wide as the screen wherever its style is not
// there yet. So every one has it in its markup; the styles still say how large it is drawn.

const SRC = join(import.meta.dirname, "..");
/** Kept by others; reported to them. */
const ELSEWHERE = /^account\//;

test("every icon has a width in its markup", () => {
  const bare = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => path.endsWith(".tsx") && !ELSEWHERE.test(path))
    .flatMap((path) =>
      [
        ...readFileSync(join(SRC, path), "utf8").matchAll(
          /<svg\b([\s\S]*?)(?<!=)>/g,
        ),
      ]
        .map(([, given = ""]) => given)
        .filter((given) => {
          const [, size] = /viewBox="\S+ \S+ (\d+) \d+"/.exec(given) ?? [];
          return (
            Number(size) >= 10 && Number(size) <= 24 && !/\bwidth=/.test(given)
          );
        })
        .map((given) => `${path}: ${given.trim().split("\n")[0]}`),
    );
  expect(bare).toEqual([]);
});
