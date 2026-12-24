import type { Store } from "@cubehaus/storage";

/**
 * One puzzle in three sessions, for the person's bests: the long session on the timer; a
 * short one of four quick solves taken in turns with five of its fastest; and an older one,
 * archived, that holds the best average of twelve; and one of seven slower solves, each
 * faster than the last, so its newest is its best. Counted as one row of solves the four
 * and the five would make averages nobody ever did.
 */
export const bestsHistory: readonly {
  name: string | null;
  archived?: boolean;
  solves: readonly { at: number; timeMs: number; dnf?: boolean }[];
}[] = (() => {
  const start = Date.UTC(2026, 10, 3, 9);
  const minute = 60_000;
  const fastest = [8_300, 8_400, 8_450, 8_500, 9_000];
  return [
    {
      name: null,
      solves: Array.from({ length: 250 }, (_, i) => ({
        at: start + i * minute,
        timeMs:
          fastest[i - 40] ??
          (i === 200
            ? 6_310
            : i >= 150
              ? 10_760 + (i % 5) * 50
              : 11_500 + (i % 5) * 200),
      })),
    },
    {
      name: "Short",
      solves: [6_160, 7_000, 7_100, 7_200].map((timeMs, i) => ({
        at: start + (40 + i) * minute + minute / 2,
        timeMs,
      })),
    },
    {
      name: "Older",
      archived: true,
      solves: Array.from({ length: 14 }, (_, i) => ({
        at: start - 40 * 86_400_000 + i * minute,
        timeMs: 8_900 + (i % 3) * 100,
        // A DNF counts as the slowest of its average, and two make it a DNF.
        dnf: i >= 12,
      })),
    },
    {
      name: "Falling",
      solves: Array.from({ length: 7 }, (_, i) => ({
        at: start - 20 * 86_400_000 + i * minute,
        timeMs: 20_000 - i * 1_000,
      })),
    },
  ];
})();

/** The person's bests of `bestsHistory`, over its sessions: 6.16 of Short, 8.45 and 10.86 of the timer's, 9.00 of Older. */
export const bestsOfHistory = {
  single: 6_160,
  ao5: 8_450,
  ao12: 9_000,
  ao100: 10_860,
};

/** The bests of each session of `bestsHistory` alone; the open one by its given name. */
export const bestsOfSessions = {
  open: { single: 6_310, ao5: 8_450, ao12: 10_475, ao100: 10_860 },
  Short: { single: 6_160 },
  Older: { single: 8_900, ao5: 8_967, ao12: 9_000 },
  Falling: { single: 14_000, ao5: 16_000 },
};

/** Writes the history: its first session is `open`, the others are made. */
export async function seedBests(store: Store, open: { id: string }) {
  for (const { name, archived, solves } of bestsHistory) {
    const { id: sessionId } =
      name === null
        ? open
        : await store.sessions.create({ event: "333", name });
    await store.solves.addImported(
      solves.map(({ at, timeMs, dnf = false }, index) => {
        const id = `bests-${name ?? "open"}-${String(index).padStart(3, "0")}`;
        return {
          id,
          sessionId,
          event: "333" as const,
          timeMs,
          plus2: 0,
          dnf,
          scramble: "R U",
          startedAt: at,
          inspectionMs: null,
          comment: null,
          input: "keyboard" as const,
          importSource: "cubehaus-test-seed",
          importHash: id,
        };
      }),
    );
    if (archived) await store.sessions.setArchived(sessionId, true);
  }
}

const standard = "D2 B2 U' F2 L2 U R2 D' B2 U2 L' F D2 R B' U L2 D F' R2";
const pllCase = "R U R' U' R' F R2 U' R' U' R U R' F'";

/**
 * Full solves with PLL cases timed among them, and a session of cases: the open one has
 * 40 solves of 11 s to 12 s and five cases of 2 s after its 30th; `Cases` has 30 cases
 * and two full solves. The best single is 10.90 and the best ao5 11.03, none of a case.
 */
export async function seedDrills(store: Store, open: { id: string }) {
  const start = Date.UTC(2026, 10, 3, 9);
  const cases = await store.sessions.create({ event: "333", name: "Cases" });
  let made = 0;
  const add = (sessionId: string, timeMs: number, scramble: string) => {
    const id = `drills-${String(made).padStart(3, "0")}`;
    return store.solves.add({
      id,
      sessionId,
      event: "333",
      timeMs,
      plus2: 0,
      dnf: false,
      scramble,
      startedAt: start + made++ * 60_000,
      inspectionMs: null,
      comment: null,
      input: "keyboard",
    });
  };
  const fast = [10_900, 11_000, 11_100, 11_000, 11_200];
  for (let i = 0; i < 40; i++) {
    if (i === 30)
      for (let n = 0; n < 5; n++) await add(open.id, 2_000 + n * 100, pllCase);
    // The five fastest: two before the cases, three after them.
    await add(open.id, fast[i - 28] ?? 11_400 + (i % 5) * 100, standard);
  }
  for (let i = 0; i < 32; i++)
    await add(
      cases.id,
      i % 16 === 15 ? 12_500 : 1_900 + (i % 7) * 90,
      i % 16 === 15 ? standard : pllCase,
    );
}
