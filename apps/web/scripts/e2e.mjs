import { spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";

// The whole browser suite: the checks in both engines, then the speed budgets on a machine
// that does nothing else. The budgets run whatever the checks said: as a project that
// waits for the others in one run they were skipped by the first failure anywhere.
// The checks take one worker for every two cores of the machine, six at most and one at
// least: a worker is a browser and what it draws, and past six they only wait for each
// other. The budgets take one. `PW_WORKERS=2 pnpm e2e` leaves room for other work.
// With arguments of its own (`pnpm e2e e2e/timer.spec.ts`) it is Playwright's plain command,
// with the two workers of its config.
const run = (args, env = {}) =>
  spawnSync("playwright", ["test", ...args], {
    stdio: "inherit",
    env: { ...process.env, ...env },
  }).status ?? 1;

const given = process.argv.slice(2);
if (given.length > 0) process.exit(run(given));
const workers =
  Number(process.env.PW_WORKERS) ||
  Math.min(6, Math.max(1, Math.floor(availableParallelism() / 2)));
const checks = run([
  `--workers=${workers}`,
  "--project=chromium",
  "--project=webkit",
  "--project=webkit-account",
]);
// Playwright empties its output folder as it starts: in one of their own the budgets leave
// the traces of the checks that failed.
const budgets = run(
  ["--project=perf", "--no-deps", "--output=test-results/budgets"],
  { PW_BUILT: "1" },
);
process.exit(checks || budgets);
