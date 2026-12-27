import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { checkStartup } from "./check-startup.mjs";

test("counts what index.html loads at once, each file once, and names what is too much", () => {
  const dist = mkdtempSync(join(tmpdir(), "startup-"));
  try {
    mkdirSync(join(dist, "assets"));
    writeFileSync(
      join(dist, "index.html"),
      `<script type="module" crossorigin src="./assets/a.js"></script>
       <link rel="modulepreload" crossorigin href="./assets/a.js">
       <link rel="modulepreload" crossorigin href="./assets/cases.js">
       <link rel="stylesheet" crossorigin href="./assets/a.css">
       <link rel="icon" href="./favicon.svg">`,
    );
    writeFileSync(join(dist, "assets/a.js"), "x".repeat(10));
    writeFileSync(join(dist, "assets/cases.js"), "x".repeat(100));
    writeFileSync(join(dist, "assets/a.css"), "x".repeat(5));
    expect(checkStartup(dist, 115)).toEqual({ files: 3, bytes: 115 });
    expect(() => checkStartup(dist, 114)).toThrow("assets/cases.js 100");
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
