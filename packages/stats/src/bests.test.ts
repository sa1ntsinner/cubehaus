import { expect, test } from "vitest";
import { shownAverage } from "./average";
import { eventBests, sessionRolling } from "./bests";

/** Solves as `[session, value]`, in the order they were made. */
function bests(
  solves: readonly (readonly [number, number])[],
  kind: "time" | "moves" | "multi" = "time",
) {
  return Object.fromEntries(
    eventBests(
      {
        values: Float64Array.from(solves, ([, value]) => value),
        session: solves.map(([session]) => session),
      },
      kind,
    ).map(({ name, series, records }) => [
      name,
      [records.at(-1), series[records.at(-1) as number]],
    ]),
  );
}
const of = (session: number, ...values: number[]) =>
  values.map((value) => [session, value] as const);

test("two sessions taken in turns keep their own averages", () => {
  const solves = [];
  for (let i = 0; i < 5; i++) solves.push(...of(1, 10_000), ...of(2, 20_000));
  // Counted as one row the averages would be 13.33 and 16.67; each session has one.
  expect(bests(solves)).toEqual({ single: [0, 10_000], ao5: [8, 10_000] });
});

test("an average never straddles two sessions, however good it would be", () => {
  expect(
    bests([
      ...of(1, 20_000, 20_000, 20_000, 9_000, 9_000, 9_000),
      ...of(2, 9_000, 9_000, 20_000, 20_000, 20_000),
    ]),
  ).toEqual({ single: [3, 9_000], ao5: [5, (9_000 + 9_000 + 20_000) / 3] });
  // Four and four are no ao5 at all.
  expect(
    bests([
      ...of(1, 9_000, 9_000, 9_000, 9_000),
      ...of(2, 8_000, 8_000, 8_000),
    ]),
  ).toEqual({ single: [4, 8_000] });
});

test("the best is the best over the sessions, an older one's too, the first of equals", () => {
  const solves = [
    ...of(1, 8_000, 8_000, 8_000, 8_000, 8_000),
    ...of(2, 9_000, 9_000, 9_000, 9_000, 9_000),
    ...of(3, 8_000, 8_000, 8_000, 8_000, 8_000),
  ];
  expect(bests(solves)).toEqual({ single: [0, 8_000], ao5: [4, 8_000] });
});

test("one DNF is the slowest of an average, two are a DNF, and neither is a best", () => {
  expect(
    bests([
      ...of(1, Infinity, 9_000, 10_000, 11_000, 12_000),
      ...of(2, Infinity, Infinity, 5_000, 5_000, 5_000),
    ]),
  ).toEqual({ single: [7, 5_000], ao5: [4, 11_000] });
  expect(bests(of(1, Infinity, Infinity, Infinity))).toEqual({});
});

test("Fewest Moves has a mean of three and Multi-Blind a single alone", () => {
  expect(bests([...of(1, 30, 27, 30), ...of(2, 25, 25)], "moves")).toEqual({
    single: [3, 25],
    mo3: [2, 29],
  });
  expect(bests(of(1, 3, 2, 1), "multi")).toEqual({ single: [2, 1] });
});

test("an average better by digits nobody sees is no new best", () => {
  const values = Float64Array.of(
    ...[10_010, 10_000, 10_000, 9000, 12_000],
    ...[10_000, 10_000, 10_000, 9000, 12_000],
  );
  const solves = { values, session: new Float64Array(10) };
  const ao5 = eventBests(
    solves,
    "time",
    sessionRolling(solves, (average) => shownAverage(average)),
  ).find(({ name }) => name === "ao5");
  expect(ao5?.records).toEqual([4]);
});
