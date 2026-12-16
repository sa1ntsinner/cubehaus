// Run after the worker manifest has been sealed. Only requested files go offline.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// The build output folder: the first argument, or apps/web/dist.
const out = process.argv[2]
  ? pathToFileURL(`${process.argv[2].replace(/\/$/, "")}/`)
  : new URL("../dist/", import.meta.url);
const source = new URL("../../../packages/algs/dist/algs/v1/", import.meta.url);
const target = new URL("algs/v1/", out);
const worker = readFileSync(new URL("sw.js", out), "utf8");
if (worker.includes('"algs/v1/index.json"'))
  throw Error("Algorithm export in precache");
mkdirSync(new URL("sha256/", target), { recursive: true });
function copy(file, digest) {
  const src = new URL(file, source);
  if (
    digest &&
    createHash("sha256").update(readFileSync(src)).digest("hex") !== digest
  )
    throw Error(file);
  copyFileSync(src, new URL(file, target));
}
for (const file of ["index.json", "coverage.json", "GUIDE.md"]) copy(file);
for (const set of JSON.parse(
  readFileSync(new URL("index.json", source), "utf8"),
).sets) {
  copy(set.file, set.sha256);
  copy(set.immutable, set.sha256);
}
