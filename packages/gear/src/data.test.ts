import { describe, expect, it } from "vitest";
import { CUBES } from "./data/cubes";
import { BRANDS, LUBES, SETUPS, CUBES as SHOWN, SYSTEMS } from "./index";

const ALL = { BRANDS, CUBES, LUBES, SETUPS, SYSTEMS };
const ids = (list: readonly { id: string }[]) => new Set(list.map((x) => x.id));
const brands = ids(BRANDS);
const cubes = ids(CUBES);
const lubes = ids(LUBES);

/** Visits every object inside an entry. */
function walk(
  node: unknown,
  path: string,
  visit: (o: Record<string, unknown>, path: string) => void,
): void {
  if (Array.isArray(node)) {
    node.forEach((x, i) => {
      walk(x, `${path}[${i}]`, visit);
    });
  } else if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    visit(o, path);
    for (const [key, value] of Object.entries(o))
      walk(value, `${path}.${key}`, visit);
  }
}

describe.each(Object.entries(ALL))("%s", (_, list) => {
  it("has unique ids in one spelling", () => {
    expect(ids(list).size).toBe(list.length);
    for (const { id } of list) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("names at least one dated source per entry", () => {
    for (const { id, sources } of list) {
      expect(sources.length, id).toBeGreaterThan(0);
      for (const s of sources) {
        expect(s.url, id).toMatch(/^https:\/\/[^\s/]+\/\S*$/);
        expect(s.title, id).not.toBe("");
        expect(s.seen, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it("has every text in both languages and every scale in range", () => {
    for (const entry of list)
      walk(entry, entry.id, (o, path) => {
        if ("en" in o || "ru" in o) {
          expect(String(o.en ?? "").trim(), path).not.toBe("");
          expect(String(o.ru ?? ""), path).toMatch(/[а-яё]/i);
        }
        if ("confidence" in o) {
          expect(o.value, path).toBeGreaterThanOrEqual(0);
          expect(o.value, path).toBeLessThanOrEqual(5);
          expect(Number(o.value) * 2, path).toBe(
            Math.round(Number(o.value) * 2),
          );
        }
      });
  });
});

describe("references", () => {
  it("resolve from lubes and cubes", () => {
    for (const x of [...LUBES, ...CUBES])
      expect(brands.has(x.brand), x.id).toBe(true);
    for (const x of LUBES)
      for (const id of x.mixedWith ?? [])
        expect(lubes.has(id), `${x.id} > ${id}`).toBe(true);
    for (const x of CUBES)
      if (x.replaced)
        expect(cubes.has(x.replaced), `${x.id} > ${x.replaced}`).toBe(true);
  });

  it("resolve from set-ups and systems", () => {
    for (const x of SETUPS) {
      expect(cubes.has(x.cube), x.id).toBe(true);
      expect(x.basis === "maker", x.id).toBe(x.person === undefined);
      for (const { lube } of x.lubes) expect(lubes.has(lube), lube).toBe(true);
    }
    for (const x of SYSTEMS) {
      expect(brands.has(x.by), x.id).toBe(true);
      for (const id of x.cubes ?? []) expect(cubes.has(id), id).toBe(true);
      for (const step of x.steps)
        for (const id of step.lubes) expect(lubes.has(id), id).toBe(true);
    }
  });
});

describe("cubes", () => {
  it("say what a year rests on and keep weights in order", () => {
    for (const x of CUBES) {
      expect(x.year === undefined, x.id).toBe(x.yearBasis === undefined);
      if (x.weightMaxG !== undefined)
        expect(x.weightMaxG, x.id).toBeGreaterThan(x.weightG ?? Infinity);
    }
  });
});

describe("set-ups", () => {
  it("rest on opened pages and a check date when they name a person", () => {
    for (const x of SETUPS) {
      if (x.person === undefined) continue;
      expect(x.verified, x.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(x.settings.length + x.lubes.length, x.id).toBeGreaterThan(0);
      for (const s of x.sources)
        expect(s.read, `${x.id} > ${s.url}`).toBe("page");
    }
  });
});

it("the app is given 3x3 cubes alone, and every set-up is for one", () => {
  expect(new Set(SHOWN.map(({ puzzle }) => puzzle))).toEqual(new Set(["333"]));
  const shown = ids(SHOWN);
  for (const { cube } of SETUPS) expect(shown.has(cube), cube).toBe(true);
});
