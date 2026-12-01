import { describe, expect, test } from "vitest";
import { countedSeries, formatAverage } from "../../core/src/format";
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

// At two decimals csTimer cuts each solve to hundredths before it averages; averaging
// the milliseconds and rounding the result differs by 0.01 about half the time. The
// expected values here are worked by hand from that rule alone.
test("at two decimals each solve is cut to hundredths before averaging", () => {
  // Cut: 9.99, 9.99, 10.00, 10.01, 12.34. The middle three average 10.00; from the
  // milliseconds (9.999 + 10.009 + 10.019) / 3 = 10.009, which would show 10.01.
  const five = Float64Array.of(9995, 9999, 10009, 10019, 12345);
  const ao5 = stat("ao5");
  expect(formatAverage(statOf(countedSeries(five, 2), ao5))).toBe("10.00");
  expect(formatAverage(statOf(five, ao5))).toBe("10.01");
  // A mean of three: 1.23 + 1.23 + 1.24 = 3.70, a third of it 1.2333: 1.23; from the
  // milliseconds 1.2387: 1.24.
  const three = Float64Array.of(1239, 1238, 1239 + 9);
  const mo3 = stat("mo3");
  expect(formatAverage(statOf(countedSeries(three, 2), mo3))).toBe("1.23");
  expect(formatAverage(statOf(three, mo3))).toBe("1.24");
  // At three decimals nothing is cut, as csTimer with milliseconds on (the sets above).
  expect(
    formatAverage(statOf(countedSeries(five, 3), ao5), { precision: 3 }),
  ).toBe("10.009");
});
