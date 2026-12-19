import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import config from "../vite.config.ts";

test("the worker precaches every built file under its integrity and leaves the HTML as built", () => {
  const dir = mkdtempSync(join(tmpdir(), "cubehaus-precache-"));
  try {
    const workerPath = join(dir, "sw.js");
    const htmlPath = join(dir, "index.html");
    const html = "<html><head></head><body></body></html>";
    writeFileSync(workerPath, "[__CUBEHAUS_BUILD__, __CUBEHAUS_FILES__]");
    writeFileSync(htmlPath, html);

    const plugin = config.plugins.find(
      ({ name }) => name === "cubehaus-offline-precache",
    );
    plugin.writeBundle.handler.call({ info() {} }, { dir });

    const [build, files] = JSON.parse(readFileSync(workerPath, "utf8"));
    expect(build).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(htmlPath, "utf8")).toBe(html);
    expect(files).toEqual({
      "index.html": `sha256-${createHash("sha256").update(html).digest("base64")}`,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the page and worker emit the same default-only catalogue module", () => {
  const id = fileURLToPath(
    new URL("../../../packages/algs/src/data/base/pll.json", import.meta.url),
  );
  const catalogue = (plugins) =>
    plugins.find((plugin) => plugin.name === "cubehaus-catalogue");
  const page = catalogue(config.plugins);
  const worker = catalogue(config.worker.plugins());
  const code = page.transform("var page", id).code;
  expect(code).toBe(worker.transform("const worker", id).code);
  expect(code).toMatch(/^export default JSON.parse/);
  expect(page.transform("", `${id}.ts`)).toBeUndefined();
  expect(page.transform("", "/other/data/base/pll.json")).toBeUndefined();
});
