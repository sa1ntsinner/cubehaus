import { defineConfig } from "@playwright/test";
import full from "./playwright.config";

// For every change, in both engines: the timer's rule, saving a solve and the main screens.
// Whole files, so that a new check beside an old one is in it at once. The full suite
// (`pnpm e2e`) has the rest: every width and language, accounts, rooms, competitions.
const engines =
  /(^|\/)(timer|inspection-plus2-timer|running-hidden-timer|attempt-ios|storage|write-fault-storage|gestures|touch-layout|theme)\.spec\.ts$/;
const chromiumOnly =
  /(^|\/)(entry|session-grid|settings|today|progress)\.spec\.ts$/;
// One rule walked through many sizes, places or strokes, and the lines about the history.
const long =
  /back on the same place at once|wherever the hand holds|where solves are kept|Home Screen hint|the account's offer|beside an older version's tab/;

export default defineConfig({
  ...full,
  grepInvert: long,
  projects: (full.projects ?? [])
    .filter(({ name }) => name === "chromium" || name === "webkit")
    .map((project) => ({
      ...project,
      testMatch: project.name === "webkit" ? engines : [engines, chromiumOnly],
    })),
  // The deployed site's Worker is the full suite's.
  webServer: Array.isArray(full.webServer)
    ? full.webServer.slice(0, 1)
    : (full.webServer ?? []),
});
