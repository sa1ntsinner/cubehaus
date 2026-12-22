import { expect, it } from "vitest";
import {
  baseSets,
  loadBase,
  loadLayer,
  pasteAlgorithms,
  personalAlgorithm,
} from "./base";

it("reads bilingual numbered lines and checks overlapping pictures", async () => {
  const rows = await pasteAlgorithms(`1. Пара FR:\tU R U R’ // ok
2) OLL 21: F (R U R' U')2 F'
H perm\tM2 U M2 U2 M2 U M2
R rubbish U R'
R
(R U)999999999
Sune: y y' Rw U R' U' r' F R F'
R U (R'`);
  expect(rows.map((r) => r.status)).toEqual([
    "recognised",
    "recognised",
    "recognised",
    "unreadable",
    "unknown",
    "unreadable",
    "recognised",
    "unreadable",
  ]);
  expect(rows[0]?.matches).toContainEqual(
    expect.objectContaining({
      slot: "FR",
      caseId: "f2l-0120",
      rank: expect.any(Number),
      auf: expect.any(Number),
    }),
  );
  expect(rows[2]?.matches.map((m) => m.set)).toEqual(
    expect.arrayContaining(["pll", "oh-pll", "oh-pll-right", "zbll"]),
  );
  expect(rows[4]).toMatchObject({ crossSolved: false });
  for (const row of rows)
    for (const m of row.matches)
      await personalAlgorithm(m.set, m.caseId, m.moves, 1);
});
it("recognises pictures across every set without labels", async () => {
  for (const set of [
    ...baseSets,
    "wv",
    "vhls",
    "vls",
    "zbls",
    "zbll",
  ] as const) {
    const db =
      set === "wv" ||
      set === "vhls" ||
      set === "vls" ||
      set === "zbls" ||
      set === "zbll"
        ? await loadLayer(set)
        : await loadBase(set);
    const c = db.cases[0];
    expect.assert(c);
    const [row] = await pasteAlgorithms(c.preferred);
    expect(
      row?.matches.map((m) => m.caseId),
      set,
    ).toContain(c.id);
  }
}, 30000);
it("handles compact labels, attached punctuation and malformed turns", async () => {
  const rows = await pasteAlgorithms(
    "1) F2L:RUR'\nR U R' Q\nR U R' 2\nR U R' (broken\n2. F2L FR R U R'\nOLL 21 (R U R' U') 2",
  );
  expect(rows.map((r) => r.status)).toEqual([
    "recognised",
    "unreadable",
    "unreadable",
    "unreadable",
    "recognised",
    "recognised",
  ]);
  expect(rows[5]?.matches[0]?.moves).toBe("R U R' U' R U R' U'");
});
it("agrees with the forward checks for rotated 2x2 pictures", async () => {
  const db = await loadBase("two-oll");
  for (const c of db.cases) {
    for (const u of ["", "U", "U2", "U'"]) {
      const word = `${u} ${c.preferred}`.trim();
      const [row] = await pasteAlgorithms(word);
      const hit = row?.matches.find((m) => m.set === "two-oll");
      expect.assert(hit);
      expect(hit.caseId).toBe(c.id);
      const { pictureSetup } = await import("./classify");
      expect(hit.auf).toBe(await pictureSetup("two-oll", c, word));
    }
  }
});
it("ranks against complete picture executions including their adjustments", async () => {
  const { ranked } = await import("./base");
  const db = await loadBase("oll");
  const rows = await pasteAlgorithms(
    db.cases.map((c) => `U ${c.preferred}`).join("\n"),
  );
  for (const row of rows) {
    const m = row.matches.find((m) => m.set === "oll");
    expect.assert(m);
    const c = db.byId(m.caseId);
    expect.assert(c);
    const list = ranked("oll", c);
    expect(m.bestSeconds).toBe(Math.min(...list.map((o) => o.cost)));
    expect(m.rank).toBe(1 + list.filter((o) => o.cost < m.seconds).length);
  }
});
it("counts setup from the displayed picture for each hand", async () => {
  for (const set of [
    "pll",
    "oh-pll",
    "oh-pll-right",
    "oll",
    "oh-oll",
    "oh-oll-right",
    "ollcp",
    "cmll",
    "coll",
  ] as const) {
    const db = await loadBase(set);
    const c = db.cases.find((c) => c.id.endsWith("-01320132")) ?? db.cases[0];
    expect.assert(c);
    const v = c.families[0]?.variants[0];
    expect.assert(v);
    const [row] = await pasteAlgorithms(v.moves);
    expect(row?.matches.find((m) => m.set === set)?.auf, set).toBe(v.auf);
  }
});
it("describes unrecognised reductions and separates a depth from a repeat", async () => {
  const rows = await pasteAlgorithms(
    "2R\n(2R U) 3Rw\nOLL 27 (Sune): R U R' U R U2 R'\nПара (FR) R U R'",
  );
  expect(rows[0]).toMatchObject({
    status: "unknown",
    reductions: [
      { size: 4, mixedCentres: 4 },
      { size: 5, mixedCentres: 4 },
    ],
  });
  expect(rows[1]).toMatchObject({ moves: "2R U 3Rw" });
  expect(rows.slice(2).every((r) => r.status === "recognised")).toBe(true);
});
it("preserves grouped wide turns and rejects invalid text in the middle", async () => {
  const rows = await pasteAlgorithms("(Rw) U R' U' r' F R F'\nR (oops) U R'");
  expect(rows[0]?.matches.some((m) => m.moves.startsWith("Rw "))).toBe(true);
  expect(rows[1]?.status).toBe("unreadable");
});

it("reads a count after a closing bracket as a repeat, a lone rotation as a rotation", async () => {
  const { parseLine } = await import("./paste");
  const twice = "R U R' U' R U R' U'";
  for (const line of [
    "(R U R' U')x2",
    "(R U R' U') x2",
    "(R U R' U')×2",
    "(R U R' U') *2",
    "(R U R' U')X2",
    "(R U R' U')2",
  ])
    expect(parseLine(line), line).toBe(twice);
  expect(parseLine("(R U R' U')x3 R")).toBe(`${twice} R U R' U' R`);
  expect(parseLine("(R U R' U') y")).toBe("R U R' U' y");
  expect(parseLine("(R U R' U') y2")).toBe("R U R' U' y2");
  expect(parseLine("R U R' U' x2")).toBe("R U R' U' x2");
  const [row] = await pasteAlgorithms("(R U R' U')x2");
  expect(row?.matches.find((m) => m.set === "f2l")?.moves).not.toMatch(/x/);
});

it("recognises listed last-slot writings from their own U angle", async () => {
  for (const set of ["wv", "vls"] as const) {
    const db = await loadLayer(set);
    const c = db.cases.find((c) => c.families[0]?.variants[0]?.auf !== 0);
    expect.assert(c);
    const [row] = await pasteAlgorithms(c.preferred);
    expect(row?.matches.find((x) => x.caseId === c.id)?.auf).toBe(
      c.families[0]?.variants[0]?.auf,
    );
  }
});
