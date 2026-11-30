import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { buildCommit } from "./build-commit.mjs";

test("a build names the commit it was made from, seven hex digits", () => {
  const dir = mkdtempSync(join(tmpdir(), "cubehaus-git-"));
  const git = (...args) =>
    execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git(
      "-c",
      "user.name=test",
      "-c",
      "user.email=test",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-q",
      "--no-verify",
      "--allow-empty",
      "-m",
      "test",
    );
    expect(buildCommit({}, dir)).toBe(git("rev-parse", "HEAD").slice(0, 7));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CUBEHAUS_COMMIT names it where git cannot answer", () => {
  const dir = mkdtempSync(join(tmpdir(), "cubehaus-no-git-"));
  try {
    expect(buildCommit({}, dir)).toBe("");
    expect(
      buildCommit(
        { CUBEHAUS_COMMIT: "D196A2D03121134666BEF8B4D9FCF1B7581E0966\n" },
        dir,
      ),
    ).toBe("d196a2d");
    expect(buildCommit({ CUBEHAUS_COMMIT: "not a commit" }, dir)).toBe("");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a test build shows a fixed commit, so its screenshots keep still", () => {
  expect(
    buildCommit({ VITE_TEST_HOOKS: "1", CUBEHAUS_COMMIT: "d196a2d" }),
  ).toBe("0000000");
});
