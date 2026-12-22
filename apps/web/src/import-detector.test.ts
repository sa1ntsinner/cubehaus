import { expect, test } from "vitest";
import { detectImport } from "./import";

test.each([
  ["cstimer", '{"session1":[[[0,12345],"R U","",1735689600]]}'],
  [
    "cubedesk",
    '{"sessions":[{"id":"a","name":"3x3","cube_type":"3x3"}],"solves":[{"id":"s","session_id":"a","cube_type":"333","plus_two":false,"dnf":false,"raw_time":12.345,"scramble":"R U","started_at":1735689600000}]}',
  ],
  [
    "twisty",
    "Puzzle,Category,Time(millis),Date(millis),Scramble,Penalty,Comment\n333;Normal;12345;1735689600000;R U;0;",
  ],
  [
    "twisty",
    'Puzzle,Category,Time(millis),Date(millis),Scramble,Penalty,Comment\n333,Normal,12345,1735689600000,R U,0,"a,b"',
  ],
  ["prisma", "1\t2025-01-01T00:00:00Z\t12.345\t\t\tR U"],
  ["twisty", '12.345;"R U";1735689600000'],
  [
    "prisma",
    "Solution,Start,End,Penalty,Scramble\n12.345,2025-01-01T00:00:00Z,2025-01-01T00:00:12Z,,R U",
  ],
  ["csv", "Date;Scramble;Time\n2025-01-01T00:00:00Z;R U;12.345"],
  ["csv", "Time,Scramble,Date\n12.345,R U,2025-01-01"],
  ["cubetime", "Time,Comment,Scramble,Date\n12.345,,R U,2025-01-01T00:00:00Z"],
])("detects %s from its contents", async (source, contents) => {
  const result = await detectImport(new File([contents], "Practice.txt"));
  expect(result).toMatchObject({
    source,
    sessions: [
      {
        solves: [{ timeMs: 12345, scramble: "R U", startedAt: 1735689600000 }],
      },
    ],
  });
});

test("detects a cubehaus backup and leaves its data intact", async () => {
  const document = { format: "cubehaus", schema: 1, exportedAt: 0, tables: {} };
  await expect(
    detectImport(new File([JSON.stringify(document)], "history.txt")),
  ).resolves.toEqual({ source: "cubehaus", document });
});

test("recognizes CubeTime exports saved with carriage-return line endings", async () => {
  const csv = [
    '"Time","Comment","Scramble","Date"',
    '"12.345","Warm-up","R U","2026-11-20T12:00:00Z"',
  ];
  const readFile = (lineEnding: string) =>
    detectImport(new File([csv.join(lineEnding)], "CubeTime - practice.csv"));

  const original = await readFile("\n");
  expect(original).toMatchObject({ source: "cubetime" });
  expect(await readFile("\r")).toEqual(original);
});

test("rejects an unrelated CSV", async () => {
  await expect(
    detectImport(new File(["Name,Level\nExample,1"], "other.csv")),
  ).rejects.toMatchObject({ problem: "unsupported-shape" });
});

/** The solves a file reads as: session name, then time, penalties and scramble. */
async function read(contents: string, name = "practice.csv") {
  const result = await detectImport(new File([contents], name));
  if (result.source === "cubehaus") throw new Error("A backup");
  return {
    named: result.named,
    undated: result.undated,
    sessions: result.sessions.map((session) => ({
      name: session.name,
      event: session.event,
      solves: session.solves.map(({ timeMs, plus2, dnf, scramble }) =>
        [timeMs, plus2, Number(dnf), scramble].join(" "),
      ),
    })),
    issues: result.issues.map(({ row, code }) => `${row} ${code}`),
  };
}

test.each([
  ["a heading with no date", "time,scramble\n12.34,R U\n13.10,F2"],
  ["no heading", "12.34,R U\n13.10,F2"],
  ["semicolons and decimal commas", "time;scramble\n12,34;R U\n13,10;F2"],
  ["tabs", "time\tscramble\n12.34\tR U\n13.10\tF2"],
  ["a byte order mark", "﻿time,scramble\n12.34,R U\n13.10,F2"],
  ["a numbered list", "1. 12.34 R U\n2. 13.10 F2"],
  ["minutes", "Time,Scramble\n0:12.34,R U\n0:13.10,F2"],
])("a table with %s reads", async (_, contents) => {
  expect(await read(contents)).toEqual({
    named: "file",
    undated: 2,
    sessions: [
      {
        name: "practice",
        event: "333",
        solves: ["12340 0 0 R U", "13100 0 0 F2"],
      },
    ],
    issues: [],
  });
});

test("a CSV time column keeps integer seconds with suffixes and DNF wrappers", async () => {
  expect(
    await read("time,scramble\n123,R\n123+2,U\nDNF(123),F\n123 DNF,B"),
  ).toMatchObject({
    sessions: [
      {
        solves: [
          "123000 0 0 R",
          "123000 1 0 U",
          "123000 0 1 F",
          "123000 0 1 B",
        ],
      },
    ],
  });
});

test("the plus2 column distinguishes written penalties from counts", async () => {
  expect(await read("time,plus2\n12.34,+2\n12.34,+4\n12.34,2")).toMatchObject({
    sessions: [{ solves: ["12340 1 0 ", "12340 2 0 ", "12340 2 0 "] }],
  });
});

test("a time and DNF header takes priority over decimal commas", async () => {
  expect(await read("time,dnf\n12,1\n13,0")).toMatchObject({
    sessions: [{ solves: ["12000 0 1 ", "13000 0 0 "] }],
  });
  expect(await read("12,1\n13,0")).toMatchObject({
    sessions: [{ solves: ["12100 0 0 ", "13000 0 0 "] }],
  });
});

test("a plain list of times, one a line, keeps every penalty form", async () => {
  expect(
    await read(
      "12.34\n13.10+\nDNF\nDNF(12.34)\n1:02.34\n11.02+2\n",
      "times.txt",
    ),
  ).toMatchObject({
    named: "file",
    undated: 6,
    sessions: [
      {
        name: "times",
        solves: [
          "12340 0 0 ",
          "13100 1 0 ",
          "0 0 1 ",
          "12340 0 1 ",
          "62340 0 0 ",
          "11020 1 0 ",
        ],
      },
    ],
  });
});

test("impossible calendar dates and clock fields are reported instead of rolling over", async () => {
  expect(
    await read(
      [
        "date,time",
        "2025-02-29,9.00",
        "20240431,10.00",
        "2026-02-30T00:30:00+02:00,11.00",
        "01.03.2026 12:75,12.00",
        "2024-02-29T00:30:00+02:00,13.00",
      ].join("\n"),
    ),
  ).toMatchObject({
    sessions: [{ solves: ["13000 0 0 "] }],
    issues: [
      "1 invalid-row",
      "2 invalid-row",
      "3 invalid-row",
      "4 invalid-row",
    ],
  });
});

test("dated lines and German tables read with their dates and penalty column", async () => {
  const dated = await detectImport(
    new File(["2026-11-20 12.34 R U R' U'\n2026-11-20 13.10 F2 L D"], "a.txt"),
  );
  if (dated.source === "cubehaus") throw new Error("A backup");
  expect(dated.undated).toBeUndefined();
  // One day for both: they keep the file's order a millisecond apart.
  expect(dated.sessions[0]?.solves.map(({ startedAt }) => startedAt)).toEqual([
    Date.UTC(2026, 10, 20),
    Date.UTC(2026, 10, 20) + 1,
  ]);
  expect(
    await read(
      "date;time;scramble;penalty\n20.11.2026;12,34;R U;+2\n21.11.2026;1:02,34;F;DNF\n",
    ),
  ).toMatchObject({
    sessions: [{ solves: ["12340 1 0 R U", "62340 0 1 F"] }],
  });
});

test("a table with a session column keeps the file's sessions in its order", async () => {
  expect(
    await read(
      "session,time,scramble\nZeta OH,12.34,R\nAlpha,2:01.00,U\nZeta OH,13.00,F\n",
    ),
  ).toMatchObject({
    named: undefined,
    sessions: [
      {
        name: "Zeta OH",
        event: "333oh",
        solves: ["12340 0 0 R", "13000 0 0 F"],
      },
      { name: "Alpha", solves: ["121000 0 0 U"] },
    ],
  });
});

test.each([
  ["", "empty"],
  ["  \n\n", "empty"],
  ["hello this is not a solve file\nlorem ipsum", "unsupported-shape"],
  [`riGp,58WAm dX3a5I,1,yMK:Ye9F,{x}${",q".repeat(40)}`, "unsupported-shape"],
  ["Name,Level\nExample,1\nOther,2", "unsupported-shape"],
  ["time,scramble\nfast,R U\n", "no-times"],
  ['{"session1":[["broken"]]}', "no-times"],
  ["\u0089PNG\r\n\u001a\n\u0000\u0000", "unsupported-shape"],
])("refuses %j as %s", async (contents, problem) => {
  await expect(
    detectImport(new File([contents], "x.csv")),
  ).rejects.toMatchObject({ problem });
});

test("a file over the size the app reads is refused before it is read", async () => {
  const file = new File(["12.34\n"], "big.txt");
  Object.defineProperty(file, "size", { value: 300 * 1024 * 1024 });
  await expect(detectImport(file)).rejects.toMatchObject({
    problem: "too-large",
  });
});
