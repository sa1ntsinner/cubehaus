import { frontsOf, turnsFor } from "@cubehaus/algs/cross";
import { solveCross } from "@cubehaus/cube/cross";
import { holdingFaces } from "@cubehaus/cube/holding";
import type { TrainerAttempt } from "@cubehaus/storage";
import {
  createStore,
  installSyncJournal,
  migrate,
  restore,
  snapshot,
} from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { accountRows } from "@cubehaus/sync";
import { outbox } from "@cubehaus/sync/local";
import { describe, expect, it } from "vitest";
import { accountBackup } from "../account/download";
import {
  checkOwnCross,
  crossLengths,
  lengthFigures,
  lengthSummary,
  longPlansByOptimum,
  typeCount,
  weekStart,
} from "./cross-length";
import { crossAttempt, LOG } from "./log";

const attempt = (
  at: number,
  shortest: number,
  own: {
    count: number;
    moves: readonly string[] | null;
    holding?: string;
  } | null,
  caseId = "seven",
): TrainerAttempt =>
  crossAttempt(
    {
      caseId,
      scramble: "R U F",
      cross: shortest,
      best: shortest + 1,
      planMs: 5000,
      execMs: 2000,
      crossSolved: true,
      pairSolved: null,
      limit: "15",
      own,
    },
    at,
  );

/** A row as kept before the length was recorded (2026-12-10). */
const old = (at: number, shortest: number): TrainerAttempt => ({
  id: `old-${at}`,
  setId: LOG.cross,
  caseId: "seven",
  mode: "scramble",
  auf: 0,
  scramble: `R U F // ${shortest} // ${shortest + 1} // 15`,
  recogMs: 5000,
  execMs: 2000,
  missed: false,
  grade: "good",
  at,
});

describe("the person's own cross length, kept with the attempt", () => {
  it("adds a count after the inspection, and nothing when none was given", () => {
    expect(attempt(1, 7, { count: 8, moves: null }).scramble).toBe(
      "R U F // 7 // 8 // 15 // 8",
    );
    // No length: the row is written exactly as before.
    expect(attempt(1, 7, null).scramble).toBe("R U F // 7 // 8 // 15");
  });

  it("keeps the moves themselves when they were typed", () => {
    const row = attempt(1, 6, {
      count: 7,
      moves: ["y", "F", "R", "D", "L'", "B", "D2", "R2"],
    });
    expect(row.scramble).toBe("R U F // 6 // 7 // 15 // y F R D L' B D2 R2");
    expect(crossLengths(row)).toEqual({
      optimum: 6,
      own: 7,
      moves: ["y", "F", "R", "D", "L'", "B", "D2", "R2"],
    });
  });

  it("reads a count, and old rows as a length not known", () => {
    expect(crossLengths(attempt(1, 7, { count: 9, moves: null }))).toEqual({
      optimum: 7,
      own: 9,
      moves: null,
    });
    expect(crossLengths(old(1, 5))).toEqual({
      optimum: 5,
      own: null,
      moves: null,
    });
    expect(crossLengths({ ...old(1, 5), scramble: null })).toEqual({
      optimum: null,
      own: null,
      moves: null,
    });
    // Another trainer's row is not a cross attempt.
    expect(crossLengths({ ...old(1, 5), setId: LOG.xcross }).optimum).toBe(
      null,
    );
  });
});

describe("the two figures", () => {
  it("counts only attempts with a known length", () => {
    expect(lengthFigures([old(1, 7), old(2, 6)])).toBe(null);
    expect(
      lengthFigures([
        attempt(1, 7, { count: 7, moves: null }),
        attempt(2, 7, { count: 8, moves: null }),
        attempt(3, 6, { count: 9, moves: null }),
        attempt(4, 5, { count: 8, moves: null }),
        old(5, 7),
      ]),
    ).toEqual({ count: 4, within: 0.5, excess: (0 + 1 + 3 + 3) / 4 });
  });

  it("splits this sitting from the last seven local days", () => {
    const now = new Date(2026, 11, 10, 15, 0).getTime();
    const sat = new Date(2026, 11, 10, 14, 30).getTime();
    const day = 24 * 3600 * 1000;
    const rows = [
      // Eight local days ago: outside the week.
      attempt(new Date(2026, 11, 3, 23, 59).getTime(), 7, {
        count: 12,
        moves: null,
      }),
      // The first moment of the week.
      attempt(new Date(2026, 11, 4, 0, 0).getTime(), 7, {
        count: 8,
        moves: null,
      }),
      attempt(now - 2 * day, 6, { count: 9, moves: null }),
      old(sat + 1000, 7),
      attempt(sat + 2000, 7, { count: 7, moves: null }),
      attempt(sat + 3000, 7, { count: 9, moves: null }),
    ];
    expect(weekStart(now)).toBe(new Date(2026, 11, 4, 0, 0).getTime());
    const { sitting, week } = lengthSummary(rows, sat, now);
    expect(sitting).toEqual({ count: 2, within: 0.5, excess: 1 });
    expect(week).toEqual({
      count: 4,
      within: 0.5,
      excess: (1 + 3 + 0 + 2) / 4,
    });
    expect(lengthSummary([old(sat + 1, 7)], sat, now)).toEqual({
      sitting: null,
      week: null,
    });
  });

  it("finds the week's start across a change of clocks", () => {
    // Whatever the zone, the week starts at a local midnight six days before today.
    const start = new Date(weekStart(new Date(2026, 2, 31, 1, 0).getTime()));
    expect([start.getFullYear(), start.getMonth(), start.getDate()]).toEqual([
      2026, 2, 25,
    ]);
    expect([start.getHours(), start.getMinutes()]).toEqual([0, 0]);
  });
});

describe("for a later page: where the plan runs long", () => {
  it("names the shortest-cross lengths most often planned over optimum + 1", () => {
    const rows = [
      attempt(1, 7, { count: 9, moves: null }),
      attempt(2, 7, { count: 10, moves: null }),
      attempt(3, 7, { count: 8, moves: null }),
      attempt(4, 6, { count: 7, moves: null }),
      attempt(5, 6, { count: 9, moves: null }),
      attempt(6, 5, { count: 5, moves: null }),
      old(7, 8),
    ];
    expect(longPlansByOptimum(rows)).toEqual([
      { optimum: 7, count: 3, long: 2, share: 2 / 3 },
      { optimum: 6, count: 2, long: 1, share: 0.5 },
      { optimum: 5, count: 1, long: 0, share: 0 },
    ]);
  });
});

describe("entering the length", () => {
  it("takes one digit, or two typed close together", () => {
    expect(typeCount(null, 8, true)).toBe(8);
    expect(typeCount(1, 2, false)).toBe(12);
    // A second digit after a pause starts again.
    expect(typeCount(1, 2, true)).toBe(2);
    // Never three digits; a zero alone is no length.
    expect(typeCount(12, 3, false)).toBe(3);
    expect(typeCount(null, 0, true)).toBe(null);
    expect(typeCount(8, 0, true)).toBe(8);
    expect(typeCount(1, 0, false)).toBe(10);
  });

  it("checks typed moves on the cube model: they must make the cross", () => {
    // The held scramble R makes the D cross need one turn: R'.
    expect(checkOwnCross("R", "DF", "R'")).toEqual({
      ok: true,
      moves: ["R'"],
      count: 1,
      holding: "DF",
    });
    expect(checkOwnCross("R", "DF", "  ")).toEqual({
      ok: false,
      why: "empty",
    });
    expect(checkOwnCross("R", "DF", "hello")).toEqual({
      ok: false,
      why: "notMoves",
    });
    expect(checkOwnCross("R", "DF", "U")).toMatchObject({
      ok: false,
      why: "noCross",
      edges: 3,
    });
    // A turn of the whole cube is not a move.
    expect(checkOwnCross("R", "DF", "x2 x2 R'")).toMatchObject({
      ok: true,
      count: 1,
    });
  });

  // A scramble and its shortest white cross, read from green in front.
  const held = "R U F' L2 D B' R2 U' F D2 L' B U2 R' D'";
  const shortest = solveCross(held, "D").moves;

  it("finds the front a typed cross was started from, any of the four", () => {
    for (const front of frontsOf("DF")) {
      const typed = turnsFor(shortest, "DF", front).join(" ");
      expect(checkOwnCross(held, "DF", typed)).toMatchObject({
        ok: true,
        count: shortest.length,
        holding: front,
      });
    }
  });

  it("reads a cross of another colour from that colour's own four fronts", () => {
    // Yellow at the bottom: white on top, blue in front.
    for (const front of frontsOf("UB")) {
      const typed = turnsFor(shortest, "UB", front).join(" ");
      expect(checkOwnCross(held, "UB", typed)).toMatchObject({
        ok: true,
        holding: front,
      });
    }
  });

  it("refuses moves that make the cross from no front", () => {
    expect(checkOwnCross(held, "DF", "R U R' U'")).toMatchObject({
      ok: false,
      why: "noCross",
    });
  });

  it("takes a leading whole-cube turn as one of the moves", () => {
    // From green in front, y brings the right side's colour to the front.
    const right = holdingFaces("DF").R;
    const typed = `y ${turnsFor(shortest, "DF", `D${right}`).join(" ")}`;
    expect(checkOwnCross(held, "DF", typed)).toMatchObject({
      ok: true,
      count: shortest.length,
      holding: "DF",
    });
  });

  it("with a front fixed, reads the moves from it alone", () => {
    const fromRed = turnsFor(shortest, "DF", "DR").join(" ");
    expect(checkOwnCross(held, "DF", fromRed, { choice: "R" })).toMatchObject({
      ok: true,
      holding: "DR",
    });
    expect(checkOwnCross(held, "DF", fromRed, { choice: "F" })).toMatchObject({
      ok: false,
      why: "noCross",
    });
    // A colour that cannot be in front with this bottom (white, the cross itself) is any.
    expect(checkOwnCross(held, "DF", fromRed, { choice: "U" })).toMatchObject({
      ok: true,
      holding: "DR",
    });
  });

  it("breaks a tie by the fixed front, then a listed answer, then the scramble's own", () => {
    // A solved cube: U keeps the cross from every front.
    expect(checkOwnCross("", "DF", "U")).toMatchObject({ holding: "DF" });
    expect(
      checkOwnCross("", "DF", "U", {
        listed: [{ holding: "DL", moves: ["U"] }],
      }),
    ).toMatchObject({ holding: "DL" });
    expect(
      checkOwnCross("", "DF", "U", {
        choice: "B",
        listed: [{ holding: "DL", moves: ["U"] }],
      }),
    ).toMatchObject({ holding: "DB" });
  });

  it("keeps the front read in the attempt, after the typed moves", () => {
    const row = attempt(0, 6, {
      count: 6,
      moves: shortest,
      holding: "DR",
    });
    expect(row.scramble?.split(" // ").slice(4)).toEqual([
      shortest.join(" "),
      "DR",
    ]);
    // An older row's reader looks no further than the fifth part.
    expect(crossLengths(row)).toMatchObject({
      own: shortest.length,
      moves: shortest,
    });
  });
});

describe("kept through a backup and through sync", () => {
  it("restores the length from a backup file and from what sync sent", async () => {
    const source = createNodeDb(":memory:");
    const fromFile = createNodeDb(":memory:");
    const fromSync = createNodeDb(":memory:");
    try {
      await migrate(source);
      await installSyncJournal(source);
      const store = createStore(source);
      const rows = [
        attempt(1000, 7, { count: 9, moves: null }),
        attempt(2000, 6, {
          count: 7,
          moves: ["F", "R", "D", "L'", "B", "D2", "R2"],
        }),
        old(3000, 7),
      ];
      for (const row of rows) await store.trainer.addAttempt(row);

      await migrate(fromFile);
      await restore(
        fromFile,
        JSON.parse(JSON.stringify(await snapshot(source))),
      );
      await migrate(fromSync);
      const account = {
        id: "account",
        email: "a@example.invalid",
        devices: [],
      };
      await restore(
        fromSync,
        JSON.parse(
          JSON.stringify(
            accountBackup(accountRows(await outbox(source)), account, 9),
          ),
        ),
      );
      for (const db of [fromFile, fromSync]) {
        const back = await createStore(db).trainer.attempts(LOG.cross);
        expect(back.map(crossLengths)).toEqual(rows.map(crossLengths));
        expect(back.map((row) => row.scramble)).toEqual(
          rows.map((row) => row.scramble),
        );
      }
    } finally {
      await source.close();
      await fromFile.close();
      await fromSync.close();
    }
  });
});
