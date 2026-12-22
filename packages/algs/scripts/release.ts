import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { baseSets, ranked } from "../src/base";
import type { Catalogue } from "../src/catalog";
import { counts as layerCounts } from "../src/layer-key";
import { loadTrainerSet } from "../src/load-set";
import { loadOllcp } from "../src/ollcp-set";

const out = new URL("../src/data/base/", import.meta.url);
const release = new URL("../dist/algs/v1/", import.meta.url);
rmSync(new URL("sha256/", release), { recursive: true, force: true });
mkdirSync(release, { recursive: true });
const external = (v: { source: string }) =>
  v.source.startsWith("list") || v.source === "cc0" || v.source === "tracker";
const manifest = [];
const coverage = [];
for (const set of [...baseSets, ...Object.keys(layerCounts), "sb"]) {
  const file = `${set}.json`;
  const body = readFileSync(new URL(file, out), "utf8");
  const data = JSON.parse(body) as Catalogue;
  const layer = Object.hasOwn(layerCounts, set);
  const original =
    layer || set === "sb"
      ? []
      : data.set === "ollcp"
        ? await loadOllcp()
        : await loadTrainerSet(data.set);
  const { cases } = data;
  if (String(data.set) !== set || cases.length !== data.expected)
    throw Error(set);
  writeFileSync(new URL(file, release), body);
  const { cases: _, ...meta } = data;
  const counts = cases.map((c) => ({
    outsideFamilies: c.families.filter((f) =>
      f.sourceCount === undefined
        ? f.variants.every(external)
        : f.sourceCount > 0 && f.variants.some((v) => !v.retired),
    ).length,
    outsideFirst:
      c.families[0]?.sourceCount !== undefined
        ? c.families[0].sourceCount > 0
        : external(
            ranked(
              layer ? (set === "zbll" ? "pll" : "ls-right") : data.set,
              c,
            )[0]?.variant ?? { source: "" },
          ),
    id: c.id,
    options: c.families.filter((f) => f.variants.some((v) => !v.retired))
      .length,
    variants: c.families.reduce(
      (n, f) => n + f.variants.filter((v) => !v.retired).length,
      0,
    ),
    changed: original.some(
      (o) => o.id === c.id && o.algs[0]?.moves !== c.preferred,
    ),
  }));
  const info = {
    ...meta,
    covered: counts.filter((c) => c.options).length,
    single: counts.filter((c) => c.options === 1).length,
    changed: counts.filter((c) => c.changed).length,
    file,
    bytes: Buffer.byteLength(body),
    gzip: gzipSync(body).length,
    sha256: createHash("sha256").update(body).digest("hex"),
  };
  if ((!layer && info.covered !== info.expected) || info.changed)
    throw Error(set);
  console.log(set, info.covered, info.single, info.bytes, info.gzip);
  manifest.push(info);
  coverage.push(...counts);
}
for (const info of manifest) {
  const path = `sha256/${info.sha256}.json`;
  mkdirSync(new URL("sha256/", release), { recursive: true });
  writeFileSync(
    new URL(path, release),
    readFileSync(new URL(info.file, release)),
  );
  Object.assign(info, { immutable: path });
}
rmSync(new URL("NOTICE.txt", release), { force: true });
writeFileSync(
  new URL("index.json", release),
  JSON.stringify({ version: 1, sets: manifest }, null, 2),
);
writeFileSync(
  new URL("coverage.json", release),
  JSON.stringify(coverage, null, 2),
);
writeFileSync(
  new URL("GUIDE.md", release),
  readFileSync(new URL("../GUIDE.md", import.meta.url)),
);
