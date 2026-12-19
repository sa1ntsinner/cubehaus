import { defineConfig } from "@playwright/test";
import full from "./playwright.config";

// These browser flows need only the built preview. The deployment under /pad
// and its second server stay in the full suite.
export default defineConfig({
  ...full,
  projects:
    full.projects?.filter((project) => project.name === "chromium") ?? [],
  grep: /@smoke/,
  webServer: Array.isArray(full.webServer)
    ? full.webServer.slice(0, 1)
    : (full.webServer ?? []),
});
