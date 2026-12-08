import { describe, expect, it } from "vitest";
import {
  type AttemptLike,
  gradeOf,
  newCard,
  recall,
  recogMedian,
  review,
} from "./schedule";

const attempt = (
  caseId: string,
  execMs: number,
  at: number,
  missed = false,
): AttemptLike => ({ caseId, execMs, missed, at });

describe("schedule", () => {
  it("a slow attempt is Hard and a missed one Again", async () => {
    const before = [
      attempt("T", 2000, 1),
      attempt("T", 2200, 2),
      attempt("T", 1800, 3),
      attempt("Y", 9000, 4),
      // A missed attempt does not count in the median.
      attempt("T", 30_000, 5, true),
    ];
    // T's median is 2000 ms.
    expect(gradeOf(3100, false, before, "T")).toBe("hard");
    expect(gradeOf(2900, false, before, "T")).toBe("good");
    expect(gradeOf(1500, false, before, "T")).toBe("easy");
    expect(gradeOf(1500, true, before, "T")).toBe("again");
    // Under three clean attempts the person has no median yet: good.
    expect(gradeOf(9000, false, before.slice(0, 2), "T")).toBe("good");
    expect(gradeOf(1, false, before, "Y")).toBe("good");

    // A new card is due at once; Good moves it days ahead, Again keeps it within the day.
    const now = Date.UTC(2026, 10, 22, 10);
    const fresh = await newCard("T", now);
    expect(fresh.dueAt).toBe(now);
    const good = await review(fresh.card, "good", now);
    expect(good.dueAt - now).toBeGreaterThan(86_400_000);
    const again = await review(fresh.card, "again", now);
    expect(again.dueAt - now).toBeLessThan(86_400_000);
    // The same history gives the same schedule (no fuzz).
    expect((await review(fresh.card, "good", now)).dueAt).toBe(good.dueAt);
    // Recall falls with time after a review.
    const soon = await recall(good.card, now + 86_400_000);
    const later = await recall(good.card, now + 30 * 86_400_000);
    expect(soon).toBeGreaterThan(later);
    expect(await recall(fresh.card, now)).toBe(1);
  });

  it("a slow recognition makes an attempt Hard where recognition was timed", () => {
    const timed = (execMs: number, recogMs: number | null, at: number) => ({
      ...attempt("T", execMs, at),
      recogMs,
    });
    const before = [
      timed(2000, 600, 1),
      timed(2000, 500, 2),
      timed(2000, 700, 3),
      // Without recognition (a scramble drill), it counts for execution only.
      timed(2000, null, 4),
    ];
    expect(recogMedian(before, "T")).toBe(600);
    expect(recogMedian(before.slice(0, 2), "T")).toBeNull();
    // Execution as usual, recognition far slower than its median: Hard.
    expect(gradeOf(2000, false, before, "T", 1000)).toBe("hard");
    // Fast execution only earns Easy when the recognition was fast too.
    expect(gradeOf(1500, false, before, "T", 600)).toBe("good");
    expect(gradeOf(1500, false, before, "T", 400)).toBe("easy");
    // No recognition on this attempt, or none timed before: execution alone.
    expect(gradeOf(1500, false, before, "T", null)).toBe("easy");
    const untimed = before.map((a) => ({ ...a, recogMs: null }));
    expect(gradeOf(1500, false, untimed, "T", 5000)).toBe("easy");
    expect(gradeOf(2000, true, before, "T", 100)).toBe("again");
  });
});
