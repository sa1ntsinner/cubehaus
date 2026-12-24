import { defineConfig } from "@playwright/test";

// The performance spec measures budgets under a CPU throttle and checks that the throttle
// took effect; a second browser beside it skews both. It has a project of its own that
// waits for every other project, so a full run gives it the machine alone. To run it by
// itself: `playwright test --project=perf --no-deps`.
const perfSpec = /perf\.spec\.ts$/;
const mac = process.platform === "darwin";
const gpu = { args: ["--use-angle=metal", ...(mac ? ["--enable-gpu"] : [])] };
const chromium = {
  browserName: "chromium" as const,
  ...(mac ? { channel: "chromium" } : {}),
  launchOptions: gpu,
};
// 4173 unless PW_PORT names another, for a run beside a preview that holds it.
const port = Number(process.env.PW_PORT ?? 4173);
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  // Two at most on the dev Mac: Chromium's tests beside WebKit's one.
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
      testIgnore: perfSpec,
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
            testIgnore: perfSpec,
            use: { browserName: "firefox" as const },
          },
        ]
      : []),
    {
      name: "webkit",
      // Only what depends on the engine: touch and gestures, the timer's input, layout,
      // a scramble's lines, the first-run tour, storage, offline, the theme's first paint, the app's own menu of choices, the reconstruction's field, the sign-in invitation's place and where the keys go in the solve window. The rest is the same code in both,
      // and Chromium runs it (axe and the keyboard walks too: one engine is enough).
      testMatch:
        /(ios|gestures|timer|tour|voice|layout|landscape|storage|offline|theme|csp|choice|recon|sweep|sweep-touch|monkey|average|trainers|mastery|guide|solve-window-edits|scramble-lines|learn|learn-walk|practice-back|practice-case|practice-exercises|practice-hands|practice-lesson|practice-sets|invite|setups)\.spec\.ts$/,
      use: { browserName: "webkit" },
      // WebKit keeps an origin's file system outside the profile, shared by every WebKit
      // process on the machine (e2e/fixtures.ts): two workers' tests would open, and clear,
      // one database. Chromium's tests still run in parallel.
      workers: 1,
    },
    // The sign-in screen in WebKit. Every account spec talks to the one local Worker behind
    // the preview's /api, so this runs after Chromium's (which holds it), one at a time.
    // The full account (account-rich) is answered in the page and needs no Worker.
    {
      name: "webkit-account",
      testMatch: /account-(sign-in|rich)\.spec\.ts$/,
      use: { browserName: "webkit" },
      dependencies: ["chromium"],
      workers: 1,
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
          command: `VITE_TEST_HOOKS=1 pnpm build && PW_SYNC_API=http://127.0.0.1:${port + 2} pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
          url: origin,
          reuseExistingServer: false,
          timeout: 60_000,
        },
        {
          command: `until curl -fsS ${origin}/ -o /dev/null; do sleep 1; done; PW_PORT=${port + 1} sh ../../scripts/deploy-web.sh --local-dev`,
          url: `http://127.0.0.1:${port + 1}/pad`,
          reuseExistingServer: false,
          timeout: 60_000,
        },
      ],
});
