import { expect, test } from "vitest";
import { recentForm } from "./progress-form";

test("uses disjoint windows and resists an isolated record", () => {
  const sample = [...Array(51).fill(16000), 5000, ...Array(49).fill(15000)];
  expect(recentForm(sample, null)).toMatchObject({
    count: 50,
    median: 15000,
    delta: -1000,
    low: 15000,
    high: 15000,
  });
  expect(recentForm(sample.slice(-99), null)?.delta).toBeNull();
});
test("DNFs count against the goal and never disguise a slower success rate", () => {
  const sample = [
    ...Array(50).fill(16000),
    ...Array(48).fill(14000),
    15000,
    Infinity,
  ];
  expect(recentForm(sample, 15000)).toMatchObject({
    hits: 48,
    count: 50,
    dnf: 1,
    delta: null,
  });
  expect(recentForm(sample.slice(-12), null)).toBeNull();
  expect(recentForm(Array(12).fill(12000), null)?.count).toBe(12);
});

test("review opens the latest unusual attempt without suggesting routine variation", () => {
  const steady = [...Array(20).fill(15000), 15100];
  expect(recentForm(steady, null)?.review).toBeNull();
  expect(recentForm([...steady, 24000, 14900], null)?.review).toEqual({
    fromEnd: 2,
    value: 24000,
  });
  expect(recentForm([...steady, 24000, Infinity], null)?.review).toEqual({
    fromEnd: 1,
    value: Infinity,
  });
  expect(
    recentForm([Infinity, ...Array(50).fill(13000)], null)?.review,
  ).toBeNull();
});
