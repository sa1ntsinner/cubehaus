import { describe, expect, test } from "vitest";
import {
  isNewPerson,
  markTourSeen,
  placeCard,
  readTourSeen,
  showTourAtStart,
  stepAfter,
  TOUR_KEY,
  tourSteps,
} from "./tour";
import { TOUR_KEYS, tourWords } from "./tour-words";

function memory(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    values,
  };
}

describe("the steps for each device", () => {
  test("a touch screen is taught by touch, never by hover or keys", () => {
    expect(tourSteps("touch")).toEqual([
      "start",
      "swipe",
      "scramble",
      "stats",
      "session",
      "screens",
    ]);
  });

  test("a keyboard and mouse are taught by keys and pointing, never by swipes", () => {
    expect(tourSteps("keys")).toEqual([
      "start",
      "scramble",
      "penalty",
      "stats",
      "session",
      "screens",
      "commands",
    ]);
  });

  test("each device has a short tour", () => {
    for (const input of ["touch", "keys"] as const) {
      const steps = tourSteps(input);
      expect(steps.length).toBeGreaterThanOrEqual(5);
      expect(steps.length).toBeLessThanOrEqual(7);
      expect(new Set(steps).size).toBe(steps.length);
    }
    expect(tourSteps("touch")).not.toContain("penalty");
    expect(tourSteps("touch")).not.toContain("commands");
    expect(tourSteps("keys")).not.toContain("swipe");
  });
});

describe("who is new", () => {
  const fresh = { seen: false, started: false, solves: 0, sessions: 1 };

  test("a device that has never timed a solve and holds none is new", () => {
    expect(isNewPerson(fresh)).toBe(true);
    expect(isNewPerson({ ...fresh, sessions: 0 })).toBe(true);
  });

  test("anyone who used the app before is not", () => {
    expect(isNewPerson({ ...fresh, seen: true })).toBe(false);
    expect(isNewPerson({ ...fresh, started: true })).toBe(false);
    expect(isNewPerson({ ...fresh, solves: 1 })).toBe(false);
    expect(isNewPerson({ ...fresh, sessions: 2 })).toBe(false);
  });

  test("the tour waits for a timer it can point at", () => {
    const timer = { ...fresh, typing: false, timed: true };
    expect(showTourAtStart(timer)).toBe(true);
    expect(showTourAtStart({ ...timer, typing: true })).toBe(false);
    expect(showTourAtStart({ ...timer, timed: false })).toBe(false);
    expect(showTourAtStart({ ...timer, started: true })).toBe(false);
  });
});

describe("seen, per device", () => {
  test("unseen until marked; marked, it stays seen", () => {
    const storage = memory();
    expect(readTourSeen(storage)).toBe(false);
    markTourSeen(storage);
    expect(readTourSeen(storage)).toBe(true);
    expect(storage.values.get(TOUR_KEY)).toBe("seen");
  });

  test("a device that closed the first-run pictures before has seen it", () => {
    expect(readTourSeen(memory({ "cubehaus.welcome": "seen" }))).toBe(true);
  });

  test("a storage that throws or is missing reads as unseen and marks nothing", () => {
    const broken = {
      getItem: () => {
        throw new Error("closed");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(readTourSeen(broken)).toBe(false);
    expect(() => markTourSeen(broken)).not.toThrow();
    expect(readTourSeen(null)).toBe(false);
    expect(() => markTourSeen(null)).not.toThrow();
  });
});

describe("going through the steps", () => {
  test("forward to the end, then done", () => {
    expect(stepAfter(0, 6, 1)).toBe(1);
    expect(stepAfter(4, 6, 1)).toBe(5);
    expect(stepAfter(5, 6, 1)).toBe("done");
  });

  test("back stops at the first step", () => {
    expect(stepAfter(3, 6, -1)).toBe(2);
    expect(stepAfter(0, 6, -1)).toBe(0);
  });
});

describe("where the card stands", () => {
  const view = { width: 390, height: 844 };
  const card = { width: 320, height: 140 };

  test("below a part in the top half, centred on it and kept on the screen", () => {
    const place = placeCard(
      { x: 52, y: 12, width: 286, height: 105 },
      card,
      view,
    );
    expect(place.side).toBe("below");
    expect(place.y).toBeGreaterThan(12 + 105);
    expect(place.x).toBe((390 - 320) / 2);
  });

  test("above a part in the bottom half", () => {
    const place = placeCard(
      { x: 188, y: 788, width: 200, height: 44 },
      card,
      view,
    );
    expect(place.side).toBe("above");
    expect(place.y + card.height).toBeLessThan(788);
    // Centred on the nav would cross the right edge: it keeps the margin.
    expect(place.x + card.width).toBeLessThanOrEqual(390 - 16);
  });

  test("with no part to point at, in the middle of the screen", () => {
    const place = placeCard(null, card, view);
    expect(place.side).toBe("centre");
    expect(place.x).toBe(35);
    expect(place.y).toBe((844 - 140) / 2);
  });

  test("a part too tall for room above or below: the card goes on the roomier side, on screen", () => {
    const short = { width: 844, height: 390 };
    const place = placeCard(
      { x: 300, y: 60, width: 240, height: 280 },
      { width: 320, height: 150 },
      short,
    );
    expect(place.y).toBeGreaterThanOrEqual(16);
    expect(place.y + 150).toBeLessThanOrEqual(390 - 16);
  });
});

describe("the words of each step", () => {
  const options = [
    { phone: true, algorithms: true, inspection: true },
    { phone: false, algorithms: false, inspection: false },
  ];

  test("every step on every device has its words in both languages", () => {
    for (const language of ["en", "ru"] as const) {
      const words = tourWords[language];
      for (const step of tourSteps("touch"))
        for (const option of options)
          expect(
            words.touch[step as keyof typeof words.touch](option),
          ).not.toBe("");
      for (const step of tourSteps("keys"))
        for (const option of options)
          expect(words.keys[step as keyof typeof words.keys](option)).not.toBe(
            "",
          );
    }
  });

  test("a touch screen is never told of keys, hovering or clicks; a keyboard never of swipes", () => {
    for (const language of ["en", "ru"] as const) {
      const words = tourWords[language];
      for (const step of tourSteps("touch")) {
        const line = words.touch[step as keyof typeof words.touch]({
          phone: true,
          algorithms: true,
          inspection: true,
        });
        expect(line).not.toMatch(/\{|point at|click|навед|правой кнопкой/i);
      }
      for (const step of tourSteps("keys")) {
        const line = words.keys[step as keyof typeof words.keys]({
          algorithms: true,
          inspection: true,
        });
        expect(line).not.toMatch(/swipe|tap|смахн/i);
        for (const [, key] of line.matchAll(/\{(\w+)\}/g))
          expect(Object.keys(TOUR_KEYS)).toContain(key);
      }
    }
  });

  test("the comment swipe is a phone's alone", () => {
    const options = { algorithms: true, inspection: true };
    expect(tourWords.en.touch.swipe({ phone: true, ...options })).toMatch(
      "comment",
    );
    expect(tourWords.en.touch.swipe({ phone: false, ...options })).not.toMatch(
      "comment",
    );
  });

  test("with inspection on, the start step says the first release starts inspection", () => {
    for (const language of ["en", "ru"] as const) {
      const words = tourWords[language];
      const on = { phone: true, algorithms: true, inspection: true };
      const off = { ...on, inspection: false };
      expect(words.touch.start(on)).toMatch(/inspection|инспекция/);
      expect(words.touch.start(off)).not.toMatch(/inspection|инспекция/);
      expect(words.keys.start(on)).not.toBe(words.keys.start(off));
    }
  });
});
