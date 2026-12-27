import {
  loadTrainerSet,
  newCard,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import type { Store, TrainerAttempt } from "@cubehaus/storage";
import { CROSS_SET, CROSS_STEPS, frontRight } from "../learn/parts";

/**
 * Test hooks only: how far a person is on the path of learning (`learn-…`).
 * `learn-pairs`: the cross is made, no pair yet. `learn-ten`: a tenth day, two of F2L's
 * ideas and some of its cases, the first of OLL. `learn-fast`: a fast solver's years, all
 * of it as an older build stored it: ticks, chosen algorithms, one of his own, results, nothing else.
 * `learn-swift`: the same fast solver, who has tried nothing here yet.
 * `learn-missed`: the same as `learn-fast`, and the T and F perms went wrong four times
 * of twelve. `learn-once`: six cases of OLL tried once each, one of them wrong.
 * `learn-slow-1` to `learn-slow-6`: the same as `learn-fast` with so many slow PLLs, no two
 * by the same time; with `-long` after it they take more than ten seconds.
 * `learn-known`: every part told to be known, and nothing tried yet.
 */
export async function seedLearn(
  store: Store,
  state: string,
  sessionId: string,
): Promise<void> {
  const now = Date.now();
  const DAY = 86_400_000;
  let n = 0;
  const tried = (
    setId: string,
    caseId: string,
    execMs: number,
    missed: boolean,
    at: number,
  ): TrainerAttempt => ({
    id: `learn-${n++}`,
    setId,
    caseId,
    mode: "scramble",
    auf: 0,
    scramble: "R U R' U'",
    recogMs: null,
    execMs: Math.round(execMs),
    missed,
    grade: missed ? "again" : "good",
    at,
  });
  const add = (attempt: TrainerAttempt) => store.trainer.addAttempt(attempt);
  const tick = async (setId: string, ids: readonly string[]) =>
    store.trainer.setCaseMembership(
      setId,
      await Promise.all(
        ids.map(async (caseId) => ({
          caseId,
          ...(await newCard(caseId, now - DAY)),
        })),
      ),
      [],
    );
  /** Three days of right tries: known; two on one day: being learnt. */
  const known = async (set: string, id: string, ms: number) => {
    for (let i = 0; i < 6; i++)
      await add(
        tried(set, id, ms, false, now - (5 - (i >> 1)) * DAY + i * 60_000),
      );
  };
  const learning = async (set: string, id: string, ms: number) => {
    await add(tried(set, id, ms * 1.4, true, now - DAY));
    await add(tried(set, id, ms, false, now - DAY + 60_000));
  };

  if (state === "learn-known") {
    const words: Record<string, string> = {};
    for (const step of CROSS_STEPS)
      words[`trainer.know.${CROSS_SET}/${step}`] = `known ${now - DAY}`;
    for (const set of ["f2l", "oll", "pll"] as const)
      for (const c of await loadTrainerSet(set))
        words[`trainer.know.${set}/${c.id}`] = `known ${now - DAY}`;
    await store.settings.setAll(words);
    return;
  }
  if (state === "learn-once") {
    for (const [i, c] of (await loadTrainerSet("oll")).slice(0, 6).entries())
      await add(
        tried(
          "oll",
          c.id,
          2400 + i * 900,
          i === 5,
          now - DAY / 24 + i * 60_000,
        ),
      );
    return;
  }
  const slowOnes = /^learn-slow-([1-6])(-long)?$/.exec(state);
  if (
    !slowOnes &&
    !["learn-fast", "learn-swift", "learn-missed"].includes(state)
  ) {
    for (const step of CROSS_STEPS.slice(0, 4))
      for (let i = 0; i < 3; i++)
        await add(
          tried(
            CROSS_SET,
            step,
            5200 + i * 300,
            false,
            now - 9 * DAY + n * 60_000,
          ),
        );
    if (state !== "learn-ten") return;
    // One of them takes a quarter longer than the rest: known, and weak.
    for (const n of [1, 2, 3, 4, 5, 7, 10, 17])
      await known("f2l", frontRight(n), n === 7 ? 4200 : 3400);
    await learning("f2l", frontRight(33), 5200);
    for (const n of [6, 8, 9]) await learning("f2l", frontRight(n), 4600);
    return;
  }

  await store.solves.addImported(
    Array.from({ length: 160 }, (_, i) => ({
      id: `learn-solve-${String(i).padStart(4, "0")}`,
      sessionId,
      event: "333" as const,
      timeMs: 10_300 + ((i * 7919) % 2600),
      plus2: 0,
      dnf: false,
      scramble: "R U R' U' F2 L D2 B' R2 U F D' L2",
      startedAt: now - 12 * DAY + i * 90 * 60_000,
      inspectionMs: null,
      comment: null,
      input: "keyboard" as const,
      importSource: "cubehaus-test-seed",
      importHash: `learn-solve-${i}`,
    })),
  );
  if (state === "learn-swift") return;
  const cases = async (set: "pll" | "oll" | "coll") => loadTrainerSet(set);
  const whole = async (
    set: "pll" | "oll",
    msOf: (c: TrainerCaseData, i: number) => number,
    missedOf: (c: TrainerCaseData, turn: number) => boolean,
  ) => {
    const all = await cases(set);
    for (const [i, c] of all.entries())
      for (let turn = 0; turn < 12; turn++)
        await add(
          tried(
            set,
            c.id,
            msOf(c, i) + ((turn * 37) % 5) * 22,
            missedOf(c, turn),
            now - (13 - turn) * DAY + i * 45_000,
          ),
        );
    return all;
  };
  const slow: Record<string, number> = slowOnes
    ? Object.fromEntries(
        Object.entries({
          Y: 2410,
          Aa: 2060,
          Jb: 1890,
          V: 2750,
          Na: 3180,
          E: 2230,
        })
          .slice(0, Number(slowOnes[1]))
          .map(([name, ms]) => [name, slowOnes[2] ? ms * 3 + 6000 : ms]),
      )
    : { Y: 2410, Aa: 2060, Jb: 1890 };
  const pll = await whole(
    "pll",
    (c, i) => slow[c.label] ?? 980 + ((i * 53) % 7) * 60,
    (c, turn) =>
      (c.label === "Y" && turn === 5) ||
      (state === "learn-missed" && /^[TF]$/.test(c.label) && turn % 3 === 1),
  );
  await whole(
    "oll",
    (_, i) => 900 + ((i * 31) % 9) * 50,
    () => false,
  );
  await tick(
    "pll",
    pll.slice(0, 9).map((c) => c.id),
  );
  const coll = await cases("coll");
  await tick(
    "coll",
    coll.slice(0, 12).map((c) => c.id),
  );
  for (const c of coll.slice(0, 6)) await known("coll", c.id, 1500);
  for (const c of coll.slice(6, 9)) await learning("coll", c.id, 1900);
  // A chosen algorithm of an older build: the second of the T perm's.
  const t = pll.find((c) => c.label === "T");
  const second = t?.algs[1]?.moves;
  if (t && second)
    await store.settings.set(
      "trainer.algs",
      JSON.stringify({ [`pll/${t.id}`]: second }),
    );
  // And one of the person's own, as db/personal-algs.ts has always kept it.
  if (t)
    await store.settings.set(
      "trainer.personal.learn-seed",
      JSON.stringify({
        set: "pll",
        caseId: t.id,
        moves: "r' F' r F U' R U R2 F' R U R U' R'",
        addedAt: now - 40 * DAY,
      }),
    );
}
