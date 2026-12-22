import { expect, it } from "vitest";
import { loadBase, loadLayer } from "./base";
import type { Entry } from "./catalog";
import { appendLists } from "./listings";
import { loadTrainerSet } from "./load-set";
import { loadZbll, loadZbllGroup } from "./more-sets";

const coll = {
  set: "coll",
  case: "coll-01230012",
  moves: "R U R' F' R U R' F' R U R' U' R' F R U' R' F R2 U' R'",
};

it("ships the verified COLL U 1 alternative with one listing and no star", async () => {
  const c = (await loadBase("coll")).byId(coll.case);
  const family = c?.families.find((f) =>
    f.variants.some((v) => v.moves === coll.moves),
  );
  expect(family).toMatchObject({
    sourceCount: 1,
    variants: [
      {
        moves: coll.moves,
        source: "own",
        auf: 0,
        listed: true,
        retired: false,
      },
    ],
  });
  const trainer = (await loadTrainerSet("coll")).find(
    (c) => c.id === coll.case,
  );
  expect(trainer?.algs[0]?.moves).toBe("R' U' R U' R' U2 R2 U R' U R U2 R'");
  expect(trainer?.algs.map((a) => a.moves)).toContain(coll.moves);
});

it("includes the exact ZBLL U 1-5 match at the picture's U' adjustment", async () => {
  const id = "zbll-0132000012301200";
  const c = (await loadLayer("zbll")).byId(id);
  expect(c?.preferred).not.toBe(coll.moves);
  const family = c?.families.find((f) =>
    f.variants.some((v) => v.moves === coll.moves),
  );
  expect(family).toMatchObject({
    sourceCount: 1,
    variants: [
      {
        moves: coll.moves,
        source: "own",
        auf: 3,
        listed: true,
        retired: false,
      },
    ],
  });
  const group = (await loadZbll()).find((g) => g.id === "u");
  expect.assert(group);
  const row = (await loadZbllGroup(group)).find((r) => r.id === id);
  expect(row?.label).toBe("U 1-5");
  expect(row?.algs.map((a) => a.moves)).toContain(coll.moves);
});

// These two second-block families start with one publisher each.
const second = { set: "sb", case: "sb-UBRDF", moves: "U2 r U r' F' U' F" };

it("counts repeated and equivalent own listings once without replacing the default", async () => {
  const rows = new Map<string, Entry>();
  const other = `${second.moves} U`;
  await appendLists("sb", rows, [second, second, { ...second, moves: other }]);
  const c = rows.get("UBRDF");
  expect(c?.preferred).toBe("R U' R' U2 M' r U r' M");
  expect(c?.families[0]).toMatchObject({
    sourceCount: 2,
    variants: [
      {
        moves: second.moves,
        sourceRank: 1,
        listed: true,
        aliases: [{ moves: other, source: "own" }],
      },
    ],
  });
});

it("rejects a valid solution named for a different case", async () => {
  await expect(
    appendLists("sb", new Map(), [{ ...second, case: "sb-UBRFU" }]),
  ).rejects.toThrow("sb-UBRFU");
});

it("rejects an own algorithm that breaks the first block", async () => {
  await expect(
    appendLists("sb", new Map(), [{ ...second, moves: "L" }]),
  ).rejects.toThrow("sb-UBRDF");
});

it("rejects unknown sets instead of silently skipping their entries", async () => {
  await expect(
    appendLists("sb", new Map(), [{ ...coll, set: "colll" }]),
  ).rejects.toThrow("colll");
});
