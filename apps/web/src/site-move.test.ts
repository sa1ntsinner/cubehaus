import { expect, test } from "vitest";
import { moveDecision, moveOriginMatches } from "./site-move";

const current = "https://cubehaus.app";
const previous = "https://cubehaus.imslide.workers.dev";
const empty = {
  solves: 0,
  otherSessions: false,
  pending: false,
  persistent: true,
};

test("only a confirmed empty web origin redirects", () => {
  expect(moveDecision(previous, current, false, empty)).toBe("redirect");
  for (const origin of [
    current,
    "http://localhost:4173",
    "http://127.0.0.1",
    "http://[::1]",
    "https://timer.test",
  ]) {
    expect(moveDecision(origin, current, false, empty)).toBe("none");
  }
  expect(moveDecision(previous, current, true, empty)).toBe("none");
  expect(
    moveDecision(previous, current, false, { ...empty, persistent: false }),
  ).toBe("none");
});

test("solves, pending solves and other sessions get a move offer", () => {
  expect(moveDecision(previous, current, false, { ...empty, solves: 1 })).toBe(
    "move",
  );
  expect(
    moveDecision(previous, current, false, { ...empty, pending: true }),
  ).toBe("move");
  expect(
    moveDecision(previous, current, false, { ...empty, otherSessions: true }),
  ).toBe("move");
  expect(
    moveDecision("https://timer.example.org", current, false, {
      ...empty,
      solves: 1,
    }),
  ).toBe("move");
});

test("a transfer requires the exact opposite origin and the expected window", () => {
  const peer = {};
  for (const origin of [current, previous]) {
    expect(moveOriginMatches({ origin, source: peer }, origin, peer)).toBe(
      true,
    );
    for (const impostor of [
      origin.replace("https:", "http:"),
      `${origin}:8443`,
      `${origin}.example`,
      "null",
    ]) {
      expect(
        moveOriginMatches({ origin: impostor, source: peer }, origin, peer),
      ).toBe(false);
    }
    expect(moveOriginMatches({ origin, source: {} }, origin, peer)).toBe(false);
    expect(moveOriginMatches({ origin, source: null }, origin, null)).toBe(
      false,
    );
  }
});
