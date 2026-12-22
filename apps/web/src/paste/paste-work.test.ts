import { expect, it } from "vitest";
import { ownAlgs, type ReadRow, RUN, readBlock } from "./paste-work";

it("reads a messy block in runs, skips blank lines and keeps each line's number", async () => {
  const block = [
    "PLL",
    "1. T-perm: (R U R' U') R' F R2 U' R' U' R U R' F' // mine",
    "",
    "// comment only",
    "(R U R' U')x2",
    ...Array.from({ length: RUN }, () => "R U R' U R U2 R'"),
    "hello there",
    "R U R' U' R",
  ].join("\n");
  const runs: ReadRow[][] = [];
  await readBlock(
    {
      block,
      choices: {},
      own: [
        {
          set: "pll",
          caseId: "pll-03210132",
          moves: "R U R' U' R' F R2 U' R' U' R U R' F'",
        },
      ],
    },
    (rows) => runs.push(rows),
    () => false,
  );
  expect(runs.length).toBeGreaterThan(1);
  const rows = runs.flat();
  expect(rows.map((r) => r.line)).not.toContain(3);
  expect(rows.map((r) => r.line)).not.toContain(4);
  const t = rows.find((r) => r.line === 2);
  const tPll = t?.matches.find((m) => m.set === "pll");
  expect(tPll).toMatchObject({ rank: 1, known: true, mine: true });
  expect(tPll?.moveCount).toBe(14);
  const sune = rows
    .find((r) => r.line === 6)
    ?.matches.find((m) => m.set === "oll");
  expect(sune?.current).not.toBeNull();
  expect(rows.find((r) => r.text === "hello there")?.status).toBe("unreadable");
  const last = rows.at(-1);
  expect(last?.status).toBe("unknown");
});

it("gives the person's own algorithms their U turns from the case's picture", async () => {
  const [own] = await ownAlgs([
    {
      set: "pll",
      caseId: "pll-03210132",
      moves: "R U R' U' R' F R2 U' R' U' R U R' F'",
    },
  ]);
  expect(own).toMatchObject({ auf: 0 });
  expect(own?.metrics.moves).toBe(14);
  expect(
    await ownAlgs([{ set: "pll", caseId: "pll-03210132", moves: "R U R'" }]),
  ).toEqual([]);
});

it("knows a turned insertion even when the family originally shipped with d alone", async () => {
  const rows: ReadRow[] = [];
  await readBlock(
    { block: "R U R' U y' R' U2 R", choices: {}, own: [] },
    (batch) => rows.push(...batch),
    () => false,
  );
  expect(rows[0]?.matches.find((m) => m.set === "f2l")).toMatchObject({
    caseId: "f2l-4201",
    fresh: false,
    known: true,
  });
});

it("compares a paste with the kept execution when the saved pick was merged", async () => {
  const rows: ReadRow[] = [];
  const moves = "R U R' U R U2 R2 U' R U' R' U2 R";
  await readBlock(
    {
      block: `y2 ${moves} y2\n${moves}`,
      choices: { "coll/coll-01230012": moves },
      own: [],
    },
    (batch) => rows.push(...batch),
    () => false,
  );
  const match = rows[0]?.matches.find((m) => m.set === "coll");
  expect(match?.main).toBe(true);
  // The list writes it without the turns of the cube, which the paste is timed with.
  const kept = rows[1]?.matches.find((m) => m.set === "coll");
  expect(match?.current).toBe(kept?.seconds);
  expect(match?.seconds).toBeGreaterThan(kept?.seconds ?? Infinity);
  expect(kept).toMatchObject({
    main: true,
    known: true,
    fresh: false,
    current: kept?.seconds,
  });
});
