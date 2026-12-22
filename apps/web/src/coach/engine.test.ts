import type { Candidate, CrossReport } from "@cubehaus/coach";
import { expect, it, vi } from "vitest";
import { groupsOf, likeliest, withBestX, withoutMoves } from "./engine";

// The worker's side, asked straight.
vi.mock("../advice/advice-client", async () => {
  const coach = await import("@cubehaus/coach");
  return {
    callCoach: async (method: "coachCross", ...args: never[]) =>
      (coach[method] as (...args: never[]) => unknown)(...args),
  };
});

const start = (
  step: "cross" | "xcross",
  colour: string,
  moves: string,
  slot: string | null = null,
  more?: true,
) => ({ step, colour, moves, slot, more }) as unknown as Candidate;
const best = (colour: string, slot: string, moves: string) =>
  ({ colour, slots: [slot], moves }) as unknown as CrossReport["xcross"];
const rows = (groups: ReturnType<typeof groupsOf>) =>
  groups.map(({ id, ways }) => [
    id,
    ...ways.map(({ moves, slot }) => (slot ? `${moves} ${slot}` : moves)),
  ]);

const groups = groupsOf([
  start("cross", "D", "L D"),
  start("cross", "D", "F D"),
  start("cross", "U", "z2 R"),
  start("xcross", "D", "R F2 L", "FR"),
  start("xcross", "D", "y' R D", "BR", true),
]);

it("offers the X-cross a start is measured by, in sight under the first cross", () => {
  expect(rows(withBestX(groups, best("D", "BR", "y' R D")))).toEqual([
    ["D", "L D", "R F2 L FR", "y' R D BR", "F D"],
    ["U", "z2 R"],
  ]);
  // In sight already, or none to name: the rest stay out of it.
  for (const none of [best("D", "FR", "R F2 L"), null, undefined])
    expect(rows(withBestX(groups, none))[0]).toEqual([
      "D",
      "L D",
      "R F2 L FR",
      "F D",
    ]);
});

it("calls a cross with a pair in it an X-cross", () => {
  expect(
    rows(
      groupsOf([
        start("cross", "D", "U F2"),
        start("xcross", "D", "U F2", "BL"),
      ]),
    ),
  ).toEqual([["D", "U F2 BL"]]);
});

it("opens at the pair that is quickest to make, not the one with the fewest turns", () => {
  const pair = (slot: string, moves: string, seconds: number) =>
    ({
      step: "pair",
      colour: "D",
      slot,
      moves,
      seconds,
    }) as unknown as Candidate;
  expect(
    likeliest(
      groupsOf([
        pair("FR", "B' U2 B", 0.9),
        pair("BR", "R' U' R U R' U' R", 0.6),
      ]),
    ),
  ).toBe(1);
});

it("weighs a solve known only by its cross, its plan and its step times", async () => {
  const context = {
    scramble: "R2 F' U' R U2 F2 R' F2 R2 U2 R2 U' R' F2 U2 F2 R U2 F R'",
    colours: ["D", "U"] as const,
    holding: "UF",
    style: "fast" as const,
  };
  const known = await withoutMoves({
    context,
    cross: { colour: "D", moveCount: 11 },
    plan: { colour: "U" },
    splits: [
      { name: "cross", durationMs: 2000 },
      { name: "F2L", durationMs: 14_000 },
      { name: "OLL", durationMs: 2000 },
      { name: "PLL", durationMs: 2000 },
    ],
    times: Array.from({ length: 60 }, () => 15_000),
  });
  expect(known.cross?.actual).toMatchObject({ colour: "D", turns: 11 });
  expect(known.cross?.finding.evidence.lossMoves).toBeGreaterThan(0);
  expect(known.inspection?.followed).toBe(false);
  expect(known.level?.findings.map(({ step }) => step)).toEqual(["f2l"]);
  expect(await withoutMoves({ context })).toEqual({
    cross: null,
    inspection: null,
    level: null,
  });
});
