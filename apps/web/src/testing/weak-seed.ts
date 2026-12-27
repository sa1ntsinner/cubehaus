import { f2lOrder, loadTrainerSet, newCard } from "@cubehaus/algs/trainer";
import type { SolveMark } from "@cubehaus/core";
import type { Store, TrainerAttempt } from "@cubehaus/storage";
import { dayOfMs, dayRange } from "../goals/model";
import { crossAttempt, lookAttempt } from "../trainers/log";

/**
 * Test hooks only: weak spots (`weak-…`) over a month of made-up practice. `weak-full`:
 * Cross with lengths at four levels (eights mostly too long, a few sevens too long, the
 * sixes too long only in the older weeks), six F2L cases in Mine over two slots, two of
 * them slow and one often missed, PLL answers with Ga taken for Gc in All and Aa for Ab
 * in the bars group, OLL 33 taken for OLL 45, and a week of marks on solves. `weak-thin`:
 * a few tries of each, not enough to judge. `weak-empty`: nothing. Today is the pinned
 * clock's day (`?now=`).
 */
export async function seedWeak(store: Store, state: string, sessionId: string) {
  if (state === "weak-empty") return;
  const thin = state === "weak-thin";
  const today = dayOfMs(Date.now());
  const [todayStart] = dayRange(today);
  const DAY = 86_400_000;
  // `back` days before today, from the morning on, a step 20 s apart.
  const when = (back: number, minute: number) =>
    todayStart - back * DAY + 9 * 3600_000 + minute * 20_000;
  let n = 0;
  const add = (attempt: TrainerAttempt) => store.trainer.addAttempt(attempt);

  // Cross: [shortest, own lengths, days back].
  const crosses: [number, number[], number][] = thin
    ? [
        [7, [9, 8], 1],
        [6, [6], 2],
      ]
    : [
        [8, [10, 11, 9, 12, 8, 10, 11, 9, 10, 9], 1],
        [7, [9, 8, 10, 8, 7, 9, 8, 10, 8, 7, 8, 9, 8, 7], 2],
        [6, [7, 6, 7, 6, 7, 8, 6, 7, 6, 7, 6, 7, 6, 7, 6], 3],
        [5, [6, 5, 6, 5, 7, 6, 5, 6, 5, 6, 5, 6], 4],
        // Older weeks: the sixes were worse then.
        [6, [9, 8, 9, 8, 7, 9, 9, 8, 7, 9], 16],
        [7, [9, 8, 9, 10, 9, 8, 9, 8], 20],
      ];
  for (const [shortest, owns, back] of crosses)
    for (const [index, own] of owns.entries())
      await add({
        ...crossAttempt(
          {
            caseId:
              shortest <= 5
                ? "five"
                : (["six", "seven", "eight"][shortest - 6] ?? "any"),
            scramble: "R U F2 D' L B2 U R' F",
            cross: shortest,
            best: shortest + 1,
            planMs: 9000 + index * 300,
            execMs: 2600 + index * 40,
            crossSolved: true,
            pairSolved: null,
            limit: "15",
            own: { count: own, moves: null },
          },
          when(back, index),
        ),
        id: `weak-cross-${n++}`,
      });

  // F2L: six cases in Mine, front right and front left.
  const fr = f2lOrder("f2l").map((place) => place.id);
  const fl = f2lOrder("f2l-left").map((place) => place.id);
  const mine: [string, string[]][] = [
    ["f2l", [fr[22], fr[4], fr[30]].filter(Boolean) as string[]],
    ["f2l-left", [fl[9], fl[17], fl[31]].filter(Boolean) as string[]],
  ];
  const now = Date.now();
  for (const [set, ids] of mine)
    await store.trainer.setCaseMembership(
      set,
      await Promise.all(
        ids.map(async (caseId) => ({
          caseId,
          ...(await newCard(caseId, now)),
        })),
      ),
      [],
    );
  const drill = (
    setId: string,
    caseId: string,
    execMs: number,
    missed: boolean,
    at: number,
  ): TrainerAttempt => ({
    id: `weak-f2l-${n++}`,
    setId,
    caseId,
    mode: "scramble",
    auf: 0,
    scramble: "R U R' U' R U2 R'",
    recogMs: null,
    execMs,
    missed,
    grade: missed ? "again" : "good",
    at,
  });
  const tries = thin ? 2 : 8;
  for (const [set, ids] of mine)
    for (const [index, caseId] of ids.entries())
      for (let i = 0; i < tries; i++) {
        // The first case of each slot is slow; front left's second is often missed.
        const slow = index === 0;
        const missed = set === "f2l-left" && index === 1 && i % 2 === 0;
        await add(
          drill(
            set,
            caseId,
            slow
              ? (set === "f2l" ? 2300 : 2100) + (i % 3) * 180
              : 1350 + ((i * 7 + index * 3) % 5) * 90,
            missed,
            when(i % 6, 200 + index * 10 + i),
          ),
        );
      }

  // Recognise.
  const pll = await loadTrainerSet("pll");
  const oll = await loadTrainerSet("oll");
  const pllId = (label: string) =>
    pll.find((c) => c.label === label)?.id ?? label;
  const ollId = (label: string) =>
    oll.find((c) => c.label === label)?.id ?? label;
  const look = (
    set: "pll" | "oll",
    caseId: string,
    chose: string | null,
    at: number,
    group: string | undefined,
    auf: number,
  ) =>
    add({
      ...lookAttempt(
        set,
        {
          caseId,
          auf,
          ms: 1100,
          wrong: chose !== null,
          ...(chose ? { chose } : {}),
          group,
        },
        at,
      ),
      id: `weak-look-${n++}`,
    });
  const answers: [
    "pll" | "oll",
    string,
    string,
    number,
    number,
    string | undefined,
  ][] = thin
    ? [["pll", pllId("Ga"), pllId("Gc"), 2, 1, undefined]]
    : [
        // [set, shown, taken for, right, wrong, group]
        ["pll", pllId("Ga"), pllId("Gc"), 8, 6, undefined],
        ["pll", pllId("Aa"), pllId("Ab"), 9, 4, "two-blocks"],
        ["pll", pllId("T"), pllId("Ja"), 14, 1, undefined],
        ["oll", ollId("OLL 33"), ollId("OLL 45"), 7, 5, undefined],
        ["oll", ollId("OLL 21"), ollId("OLL 22"), 12, 0, undefined],
      ];
  for (const [set, shown, taken, right, wrong, group] of answers)
    for (let i = 0; i < right + wrong; i++)
      // Seen at every angle: in All, a confusion met in several groups' views.
      await look(
        set,
        shown,
        i < wrong ? taken : null,
        when(i % 5, 400 + i),
        group,
        i % 4,
      );

  // A week of marks on solves.
  const marks: [SolveMark, number][] = thin
    ? [["f2l", 2]]
    : [
        ["f2l", 21],
        ["cross", 9],
        ["lockup", 4],
        ["pll", 3],
        ["oll", 2],
      ];
  let solve = 0;
  for (const [mark, count] of marks)
    for (let i = 0; i < count; i++) {
      await store.solves.add({
        id: `weak-solve-${solve}`,
        sessionId,
        event: "333",
        timeMs: 10_600 + ((solve * 613) % 2900),
        plus2: 0,
        dnf: false,
        scramble: "R U R' U' F2 D L2",
        startedAt: when(solve % 7, 600 + solve),
        inspectionMs: 7_400 + ((solve * 271) % 3000),
        comment: null,
        mark,
        input: "keyboard",
      });
      solve++;
    }
}
