import { eventInfo } from "@cubehaus/core";
import { parseCsTimer } from "@cubehaus/importers";
import { describe, expect, it } from "vitest";
import {
  heavyFile,
  heavyHistory,
  heavyPerDay,
  heavySessions,
} from "./heavy-history";

const now = Date.UTC(2026, 11, 20, 18);

describe("the made-up history of someone who practises a lot", () => {
  const solves = [...heavyHistory(15_000, now)];

  it("is the same on every run and holds exactly what was asked", () => {
    expect(solves).toHaveLength(15_000);
    expect([...heavyHistory(15_000, now)]).toEqual(solves);
    expect(new Set(solves.map(({ id }) => id)).size).toBe(15_000);
  });

  it("runs forward in time, a month of about 450 a day, and ends before now", () => {
    for (let at = 1; at < solves.length; at++)
      expect(solves[at]?.startedAt).toBeGreaterThan(
        solves[at - 1]?.startedAt as number,
      );
    const [first, last] = [solves[0], solves.at(-1)];
    const days =
      ((last?.startedAt as number) - (first?.startedAt as number)) / 86_400_000;
    expect(15_000 / days).toBeGreaterThan(heavyPerDay * 0.95);
    expect(15_000 / days).toBeLessThan(heavyPerDay * 1.05);
    expect(last?.startedAt).toBeLessThan(now);
  });

  it("keeps most solves in the main session and some in every other", () => {
    const counts = heavySessions.map(
      (_, session) =>
        solves.filter((solve) => solve.session === session).length,
    );
    expect((counts[0] as number) / 15_000).toBeGreaterThan(0.7);
    for (const count of counts) expect(count).toBeGreaterThan(0);
    expect(heavySessions).toHaveLength(12);
    expect(solves.at(-1)?.session).toBe(0);
  });

  it("has penalties, comments, marks and written solutions", () => {
    const share = (test: (solve: (typeof solves)[number]) => boolean) =>
      solves.filter(test).length / solves.length;
    expect(share((solve) => solve.plus2 > 0)).toBeCloseTo(0.03, 1);
    expect(share((solve) => solve.dnf)).toBeCloseTo(0.02, 1);
    expect(share((solve) => solve.comment !== null)).toBeGreaterThan(0.02);
    expect(share((solve) => !!solve.mark)).toBeGreaterThan(0.05);
    expect(share((solve) => !!solve.solution)).toBeGreaterThan(0.004);
    for (const { event } of heavySessions)
      expect(eventInfo(event).kind).toBe("time");
  });

  it("comes as another timer's file too, read back whole", () => {
    const read = parseCsTimer(heavyFile(2_000, now));
    expect(read.issues).toEqual([]);
    expect(
      read.sessions.reduce((sum, { solves }) => sum + solves.length, 0),
    ).toBe(2_000);
    expect(read.sessions[0]?.name).toBe(heavySessions[0]?.name);
  });
});
