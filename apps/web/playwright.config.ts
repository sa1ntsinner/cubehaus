import { defineConfig } from "@playwright/test";
import { base, origin } from "./e2e/ports";

const env = { PW_RUN: String(process.pid) };

// The performance spec measures budgets under a CPU throttle and checks that the throttle
// took effect; a second browser beside it skews both. It has a project of its own that
// waits for every other project, and is skipped when one of them fails: `pnpm e2e` runs it
// afterwards by itself instead (scripts/e2e.mjs), with `--project=perf --no-deps`.
const perfSpec = /perf\.spec\.ts$/;
// The walks through everything run only when asked for by their variable; left in, they
// were some sixty "skipped" lines in every run, where one that matters is not seen.
const asked: [RegExp, string | undefined][] = [
  [/sweep(-touch)?\.spec\.ts$/, process.env.PW_SWEEP],
  [/monkey\.spec\.ts$/, process.env.PW_MONKEY_STEPS],
  [/soak\.spec\.ts$/, process.env.PW_SOAK_MINUTES],
];
const left = [
  perfSpec,
  ...asked.filter(([, value]) => !value).map(([spec]) => spec),
];
const mac = process.platform === "darwin";
const gpu = { args: ["--use-angle=metal", ...(mac ? ["--enable-gpu"] : [])] };
const chromium = {
  browserName: "chromium" as const,
  ...(mac ? { channel: "chromium" } : {}),
  launchOptions: gpu,
};

export default defineConfig({
  testDir: "./e2e",
  // Two at most on the dev Mac; `--workers` takes up to eight (e2e/ports.ts).
  workers: 2,
  // A hosted runner has two slow cores: a step that takes 5 s there is retried, never here.
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: origin,
    // The first run takes the browser's language.
    locale: "en-US",
    // Retaining failures records every test. Opt in locally with --trace retain-on-failure.
    trace: process.env.CI ? "retain-on-failure" : "off",
  },
  projects: [
    {
      name: "chromium",
      testIgnore: left,
      // The full Chromium on macOS uses ANGLE Metal in headless mode.
      use: chromium,
    },
    // Firefox, opt-in with PW_FIREFOX=1: Playwright's Firefox build does not start on macOS
    // 27 ("Could not find profile folder"), so it runs in the Linux image there.
    // The GPU flag above is Chromium's.
    ...(process.env.PW_FIREFOX === "1"
      ? [
          {
            name: "firefox",
            testIgnore: left,
            use: { browserName: "firefox" as const },
          },
        ]
      : []),
    {
      name: "webkit",
      // Only what depends on the engine: touch and gestures, the timer's input, layout,
      // a scramble's lines, the first-run tour, storage, the theme's first paint, the app's own menu of choices, the reconstruction's field, the sign-in invitation's place and where the keys go in the solve window. The rest is the same code in both,
      // and Chromium runs it (axe and the keyboard walks too: one engine is enough).
      testMatch:
        /(ios|gestures|timer|tour|voice|layout|landscape|storage|theme|csp|choice|recon|sweep|sweep-touch|monkey|average|trainers|mastery|guide|solve-advice|solve-window-edits|scramble-lines|learn|learn-walk|practice-back|practice-case|practice-exercises|practice-hands|practice-lesson|practice-sets|invite|setups|gear)\.spec\.ts$/,
      testIgnore: left,
      use: { browserName: "webkit" },
    },
    // The sign-in screen in WebKit, each check with a local Worker of its own.
    // The full account (account-rich) is answered in the page and needs none.
    {
      name: "webkit-account",
      testMatch: /account-(sign-in|rich)\.spec\.ts$/,
      use: { browserName: "webkit" },
    },
    {
      name: "perf",
      testMatch: perfSpec,
      // Keep the recording conditions under which the budgets were set.
      use: { ...chromium, trace: "retain-on-failure" },
      dependencies: ["chromium", "webkit", "webkit-account"],
      workers: 1,
    },
  ],
  webServer: process.env.PAD_TEST_ORIGIN
    ? []
    : [
        {
          command: `${process.env.PW_BUILT ? "" : "VITE_TEST_HOOKS=1 pnpm build && "}node e2e/serve.ts`,
          url: origin,
          env,
          reuseExistingServer: false,
          timeout: 60_000,
        },
        {
          command: "node e2e/serve-pad.ts",
          url: `http://127.0.0.1:${base + 1}/pad`,
          env,
          reuseExistingServer: false,
          timeout: 60_000,
        },
      ],
});
