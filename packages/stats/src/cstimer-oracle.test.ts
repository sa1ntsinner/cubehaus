import { describe, expect, test } from "vitest";
import oracle from "./cstimer-oracle.json";
import { best, parseStat, rolling, statOf } from "./index";

// The release gate "averages match csTimer": made-up solves run through csTimer's public
// page, and what it showed kept beside them (cstimer-oracle.json says how). Here the same
// solves go through this package; every value csTimer showed must come out the same.
type Session = {
  name: string;
  solves: [penalty: number, ms: number][];
  single: [current: string, best: string];
  indicators: Record<string, [current: string, best: string]>;
  rolling: Record<string, string[]>;
};
const sessions = oracle.sessions as unknown as Session[];

const effective = (solves: Session["solves"]) =>
  Float64Array.from(solves, ([penalty, ms]) =>
    penalty === -1 ? Infinity : ms + penalty,
  );

/** A value as csTimer shows it with milliseconds on. */
function shown(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  if (value === Infinity) return "DNF";
  return (Math.round(value) / 1000).toFixed(3);
}

function stat(id: string) {
  const parsed = parseStat(id);
  if (!parsed) throw new Error(`not a stat: ${id}`);
  return parsed;
}

describe.each(sessions)("$name", (session) => {
  const values = effective(session.solves);

  test("every solve's rolling values are the ones csTimer showed", () => {
    for (const [id, expected] of Object.entries(session.rolling))
      expect([id, ...Array.from(rolling(values, stat(id)), shown)]).toEqual([
        id,
        ...expected,
      ]);
  });

  test("current and best of each indicator are the ones csTimer showed", () => {
    const ours = Object.fromEntries(
      ["mo3", "ao5", "ao12", "ao25", "ao50", "ao100"]
        // csTimer leaves out an indicator the session has too few solves for.
        .filter((id) => values.length >= stat(id).n)
        .map((id) => {
          const series = rolling(values, stat(id));
          return [
            id,
            [
              shown(statOf(values, stat(id))),
              shown(best(series)?.value ?? Infinity),
            ],
          ];
        }),
    );
    expect(ours).toEqual(session.indicators);
    expect([
      shown(values.at(-1)),
      shown(best(values)?.value ?? Infinity),
    ]).toEqual(session.single);
  });
});

test("the golden sets hold the cases the gate names", () => {
  const all = sessions.flatMap(({ solves }) => solves);
  expect(all.some(([penalty]) => penalty === -1)).toBe(true);
  expect(all.some(([penalty]) => penalty === 2000)).toBe(true);
  const ids = new Set(sessions.flatMap(({ rolling }) => Object.keys(rolling)));
  for (const id of [
    "mo3",
    "ao5",
    "ao12",
    "ao25",
    "ao50",
    "ao100",
    "ao20",
    "mo10",
  ])
    expect(ids).toContain(id);
});
