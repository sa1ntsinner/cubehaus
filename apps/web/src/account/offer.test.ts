import { describe, expect, it } from "vitest";
import {
  accountOffer,
  DAY_MS,
  noteOffered,
  noteSaidNo,
  OFFER_SOLVES,
  type OfferMarks,
  readOfferMarks,
  seen,
} from "./offer";

const start = Date.UTC(2026, 11, 1, 9);
const fresh: OfferMarks = { first: start, offered: [], refused: [] };
const ready = {
  signedIn: false,
  available: true,
  solves: OFFER_SOLVES,
  now: start + DAY_MS,
  marks: fresh,
};

describe("accountOffer", () => {
  it("offers once there are enough solves to miss and the first day is over", () => {
    expect(accountOffer(ready)).toBe(true);
    expect(accountOffer({ ...ready, solves: OFFER_SOLVES - 1 })).toBe(false);
    // The same day as the first visit: the first session is the person's own.
    expect(accountOffer({ ...ready, now: start + DAY_MS - 1 })).toBe(false);
  });

  it("never offers to someone signed in, or where accounts cannot work", () => {
    expect(accountOffer({ ...ready, signedIn: true })).toBe(false);
    expect(accountOffer({ ...ready, available: false })).toBe(false);
  });

  it("rests two weeks after an offer left alone, and three months after Not now", () => {
    const once = noteOffered(fresh, ready.now);
    expect(accountOffer({ ...ready, marks: once, now: ready.now + 1 })).toBe(
      false,
    );
    expect(
      accountOffer({ ...ready, marks: once, now: ready.now + 14 * DAY_MS }),
    ).toBe(true);
    const no = noteSaidNo(once, ready.now);
    expect(
      accountOffer({ ...ready, marks: no, now: ready.now + 89 * DAY_MS }),
    ).toBe(false);
    expect(
      accountOffer({ ...ready, marks: no, now: ready.now + 90 * DAY_MS }),
    ).toBe(true);
  });

  it("asks three times in all, and never again after two Not nows", () => {
    let marks = fresh;
    let now = ready.now;
    for (let i = 0; i < 3; i++) {
      expect(accountOffer({ ...ready, marks, now })).toBe(true);
      marks = noteOffered(marks, now);
      now += 30 * DAY_MS;
    }
    expect(accountOffer({ ...ready, marks, now: now + 365 * DAY_MS })).toBe(
      false,
    );
    let refused = noteSaidNo(noteOffered(fresh, now), now);
    refused = noteSaidNo(noteOffered(refused, now + 100 * DAY_MS), now);
    expect(
      accountOffer({ ...ready, marks: refused, now: now + 999 * DAY_MS }),
    ).toBe(false);
  });
});

describe("the marks", () => {
  it("start with the first visit and survive a damaged store", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    };
    const first = seen(storage, start);
    expect(first).toEqual(fresh);
    // Later visits keep the first one.
    expect(seen(storage, start + DAY_MS).first).toBe(start);
    store.set("cubehaus.account.offer", "{not json");
    expect(readOfferMarks(storage)).toBeNull();
    store.set(
      "cubehaus.account.offer",
      JSON.stringify({ first: "x", offered: [1, "y"], refused: null }),
    );
    expect(readOfferMarks(storage)).toBeNull();
  });
});
