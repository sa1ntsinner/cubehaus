import { f2lOrder, newCard } from "@cubehaus/algs/trainer";
import type { SolveMark } from "@cubehaus/core";
import type { Store } from "@cubehaus/storage";
import { addDays, dayOfMs, dayRange, weekStart } from "../goals/model";
import { saidNow, writeWords } from "../learn/know-store";

/**
 * Test hooks only: the marks "what cost time" in a full state (`goals-marks`): a day of 120
 * solves, a third of them marked, the newest marked F2L; three earlier days of the week
 * with marks; and four F2L cases being learnt, two in the front right slot and two in the front
 * left. Today is the pinned clock's day (`?now=`).
 */
export async function seedMarks(store: Store, sessionId: string) {
  const today = dayOfMs(Date.now());
  const weights: readonly SolveMark[] = [
    "f2l",
    "f2l",
    "f2l",
    "cross",
    "f2l",
    "lockup",
    "cross",
    "pll",
    "f2l",
    "oll",
  ];
  const day = async (date: string, count: number, prefix: string) => {
    const [start] = dayRange(date);
    let at = start + 9 * 3600_000;
    for (let index = 0; index < count; index++) {
      at += 37_000;
      const marked = index % 3 === 0 || index === count - 1;
      const mark =
        index === count - 1
          ? "f2l"
          : marked
            ? weights[(index / 3) % weights.length]
            : null;
      await store.solves.add({
        id: `${prefix}-${String(index).padStart(4, "0")}`,
        sessionId,
        event: "333",
        timeMs: 10_400 + ((index * 937) % 3600),
        plus2: 0,
        dnf: false,
        scramble: "R U R' U' F2 D L2",
        startedAt: at,
        inspectionMs: 8_000 + ((index * 311) % 4000),
        comment: index % 17 === 5 ? "Lost the last pair" : null,
        ...(mark ? { mark } : {}),
        input: "keyboard",
      });
    }
  };
  const monday = weekStart(today);
  for (let back = 3; back >= 1; back--) {
    const date = addDays(today, -back);
    if (date >= monday) await day(date, 40, `marks-${back}`);
  }
  await day(today, 120, "marks-0");
  const now = Date.now();
  const cases = async (set: string, ids: string[]) =>
    store.trainer.setCaseMembership(
      set,
      await Promise.all(
        ids.map(async (caseId) => ({
          caseId,
          ...(await newCard(caseId, now)),
        })),
      ),
      [],
    );
  const fr = f2lOrder("f2l").map((place) => place.id);
  const fl = f2lOrder("f2l-left").map((place) => place.id);
  // Said to be being learnt, as a press on them says it.
  for (const [set, ids] of [
    ["f2l", [fr[4], fr[26]]],
    ["f2l-left", [fl[9], fl[31]]],
  ] as const)
    await writeWords(
      store.settings,
      set,
      new Map(ids.flatMap((id) => (id ? [[id, saidNow("learning")]] : []))),
    );
  await cases("f2l", [fr[4], fr[26]].filter(Boolean) as string[]);
  await cases("f2l-left", [fl[9], fl[31]].filter(Boolean) as string[]);
}
