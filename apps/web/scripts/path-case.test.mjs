import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

/** Names that a Mac or Windows takes for one another: the same but for capitals. */
function clashes(names) {
  const seen = new Map();
  for (const name of new Set(names)) {
    const key = name.toLowerCase();
    seen.set(key, [...(seen.get(key) ?? []), name].sort());
  }
  return [...seen.values()].filter((same) => same.length > 1);
}

const root = fileURLToPath(new URL("../../..", import.meta.url));
const files = execFileSync("git", ["ls-files", "-z"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
})
  .split("\0")
  .filter(Boolean);
const withFolders = (path) =>
  path.split("/").map((_, i, parts) => parts.slice(0, i + 1).join("/"));
/** A module as an import without its ending names it. */
const modules = (paths) =>
  paths
    .filter((path) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path))
    .map((path) => path.replace(/(?:\.d)?\.[a-z]+$/, ""));

it("no two tracked files or folders differ only by capitals", () => {
  expect(files.length).toBeGreaterThan(0);
  expect(clashes(files.flatMap(withFolders))).toEqual([]);
});

// `./Sets` finds sets.ts before Sets.tsx where capitals do not count.
it("no two modules differ only by capitals and their ending", () => {
  expect(clashes(modules(["learn/Sets.tsx", "learn/sets.ts"]))).toEqual([
    ["learn/Sets", "learn/sets"],
  ]);
  expect(clashes(modules(files))).toEqual([
    // Every import of the component writes its ending.
    ["apps/web/src/scramble/Picture", "apps/web/src/scramble/picture"],
  ]);
});
