import { execFileSync } from "node:child_process";

/**
 * The short commit a build is made from, for Settings' Version row (`1.0.0 · d196a2d`).
 * A test build (VITE_TEST_HOOKS=1) gets a fixed one, so its screenshots do not change
 * with every commit. CUBEHAUS_COMMIT names it where git cannot answer (a build from a
 * `git archive` tarball); with neither, the row shows the version alone.
 */
export function buildCommit(env = process.env, cwd = process.cwd()) {
  if (env.VITE_TEST_HOOKS === "1") return "0000000";
  let revision = env.CUBEHAUS_COMMIT?.trim();
  if (!revision) {
    try {
      revision = execFileSync("git", ["rev-parse", "HEAD"], {
        cwd,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      return "";
    }
  }
  return /^[0-9a-f]{7,40}$/i.test(revision)
    ? revision.slice(0, 7).toLowerCase()
    : "";
}
