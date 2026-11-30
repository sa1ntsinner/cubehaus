import { describe, expect, it } from "vitest";
import {
  admit,
  COMPUTER_GONE_MS,
  deadline,
  ENDED_KEPT_MS,
  expired,
  isPair,
  PAIR_IDLE_MS,
  parseMessage,
  validCode,
} from "./protocol";

describe("pad pairing", () => {
  it("only lets the computer open a code and reserves one place per device", () => {
    expect(admit(undefined, "phone", "phone-token", 0)).toBe("unknown");
    const created = admit(undefined, "computer", "computer-token", 0);
    expect(created).toEqual({ computer: "computer-token", lastUsed: 0 });
    if (typeof created === "string") throw new Error(created);
    const paired = admit(created, "phone", "phone-token", 1);
    expect(paired).toEqual({ ...created, phone: "phone-token", lastUsed: 1 });
    if (typeof paired === "string") throw new Error(paired);
    expect(admit(paired, "phone", "other", 2, false, true)).toBe("taken");
    expect(admit(paired, "computer", "other", 2)).toBe("taken");
    expect(admit(paired, "phone", "phone-token", 2)).toEqual(paired);
  });

  it("gives a disconnected phone's place to a new phone, never a connected one's", () => {
    const pair = { computer: "c", phone: "old", lastUsed: 0 };
    expect(admit(pair, "phone", "new", 5, false, true)).toBe("taken");
    expect(admit(pair, "phone", "new", 5, false, false)).toEqual({
      computer: "c",
      phone: "new",
      lastUsed: 5,
    });
  });

  it("expires at ten minutes idle and lets a new computer reuse the code", () => {
    const pair = { computer: "old", phone: "old-phone", lastUsed: 10 };
    expect(expired(pair, 10 + PAIR_IDLE_MS - 1)).toBe(false);
    expect(expired(pair, 10 + PAIR_IDLE_MS)).toBe(true);
    expect(admit(pair, "phone", "old-phone", 10 + PAIR_IDLE_MS)).toBe("ended");
    expect(admit(pair, "computer", "old", 10 + PAIR_IDLE_MS, true)).toBe(
      "ended",
    );
    expect(admit(pair, "computer", "new", 10 + PAIR_IDLE_MS)).toEqual({
      computer: "new",
      lastUsed: 10 + PAIR_IDLE_MS,
    });
  });

  it("keeps the code through a computer reload and ends it when the computer stays away", () => {
    const pair = { computer: "c", phone: "p", lastUsed: 0, computerLeft: 100 };
    expect(deadline(pair)).toBe(100 + COMPUTER_GONE_MS);
    expect(expired(pair, 100 + COMPUTER_GONE_MS - 1)).toBe(false);
    // The reloaded page resumes with its token and clears the mark.
    expect(admit(pair, "computer", "c", 3000, true)).toEqual({
      computer: "c",
      phone: "p",
      lastUsed: 0,
    });
    // Meanwhile the phone keeps its place.
    expect(admit(pair, "phone", "p", 3000)).toBe(pair);
    expect(expired(pair, 100 + COMPUTER_GONE_MS)).toBe(true);
    expect(admit(pair, "phone", "p", 100 + COMPUTER_GONE_MS)).toBe("ended");
    expect(admit(pair, "computer", "c", 100 + COMPUTER_GONE_MS, true)).toBe(
      "ended",
    );
  });

  it("tells a code that ended from one that never existed", () => {
    const ended = { endedAt: 1000 };
    expect(isPair(ended)).toBe(false);
    expect(admit(ended, "phone", "p", 1000 + ENDED_KEPT_MS - 1)).toBe("ended");
    expect(admit(ended, "phone", "p", 1000 + ENDED_KEPT_MS)).toBe("unknown");
    expect(admit(ended, "computer", "c", 2000, true)).toBe("ended");
    expect(admit(ended, "computer", "c", 2000)).toEqual({
      computer: "c",
      lastUsed: 2000,
    });
  });

  it("accepts only six characters from the pairing alphabet", () => {
    expect(validCode("ABC234")).toBe(true);
    for (const invalid of ["ABCDE", "ABC2345", "ABC10O", "abc234"])
      expect(validCode(invalid)).toBe(false);
  });
});

describe("pad messages", () => {
  const result = {
    type: "stop",
    seq: 2,
    attempt: 1,
    timeMs: 1234,
    inspectionMs: null,
  };
  const phone = (value: unknown) =>
    parseMessage(JSON.stringify(value), "phone");
  it("accepts a phone result and rejects forged roles, malformed fields and oversized frames", () => {
    expect(phone(result)).toEqual(result);
    expect(parseMessage(JSON.stringify(result), "computer")).toBeNull();
    expect(parseMessage("{", "phone")).toBeNull();
    expect(phone({ ...result, timeMs: 59 })).toBeNull();
    expect(phone({ ...result, inspectionMs: -1 })).toBeNull();
    expect(phone({ ...result, attempt: 0 })).toBeNull();
    expect(phone({ ...result, seq: 1.5 })).toBeNull();
    expect(phone({ ...result, extra: "x".repeat(600) })).toBeNull();
    expect(phone({ ...result, extra: true })).toBeNull();
    expect(phone({ type: "ack", seq: 2 })).toBeNull();
    expect(phone({ type: "end" })).toBeNull();
    expect(parseMessage('{"type":"end"}', "computer")).toEqual({ type: "end" });
    expect(phone({ type: "hold", phase: "ready" })).toEqual({
      type: "hold",
      phase: "ready",
    });
    expect(phone({ type: "hold", phase: "running" })).toBeNull();
    expect(phone({ type: "hold", phase: "none", seq: 3 })).toBeNull();
    expect(parseMessage('{"type":"ack","seq":2}', "computer")).toEqual({
      type: "ack",
      seq: 2,
    });
  });
});
