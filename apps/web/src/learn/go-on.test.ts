import type { TrainerAttempt } from "@cubehaus/storage";
import { beforeEach, expect, test, vi } from "vitest";
import type { AppView } from "../app-state";
import { loadPlainSet } from "../screens/grouped-sets";
import { texts } from "../text";
import type { TrainSet } from "../train-state";
import { goOnRoute, goOnWord, readGoing } from "./go-on";
import type { App } from "./read";
import { learnWords } from "./words";

/** The first screen's button as it is read from what is stored. */
const NOW = Date.now();
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
});

type Session = { solves: number; ms: number; at: number };
async function button(
  sessions: readonly Session[],
  tries: readonly TrainerAttempt[] = [],
) {
  const store = {
    sessions: {
      switchRows: async () =>
        sessions.map(({ at }, i) => ({
          id: String(i),
          event: "333",
          last: { startedAt: at },
        })),
    },
    solves: {
      page: async (id: string, { limit }: { limit: number }) => {
        const { solves, ms } = sessions[Number(id)] as Session;
        return Array.from({ length: Math.min(limit, solves) }, () => ({
          dnf: false,
          timeMs: ms,
          plus2: 0,
        }));
      },
    },
  };
  const app = {
    trainer: () => ({
      attempts: async (set: string) => tries.filter((a) => a.setId === set),
      cases: async () => [],
    }),
    storedSettings: () => null,
    store: () => store,
  } as unknown as App;
  const view = {
    dbState: { store },
    settings: { hiddenMenus: [], language: "en" },
  } as unknown as AppView;
  const { go } = await readGoing(app, view);
  return [goOnWord(go, learnWords.en, texts.en), goOnRoute(go)];
}
/** Each case right `n` times, a minute ago. */
const right = async (set: TrainSet, n: number, of?: number) =>
  (await loadPlainSet(set)).slice(0, of).flatMap(({ id }, i) =>
    Array.from(
      { length: n },
      (_, k) =>
        ({
          id: `${id}/${k}`,
          setId: set,
          caseId: id,
          at: NOW - 60_000 + i * 10 + k,
          execMs: 1500,
          recogMs: null,
          missed: false,
          grade: "good",
        }) as unknown as TrainerAttempt,
    ),
  );
const years = { solves: 300, ms: 12_000, at: 1 };

test("whoever solves already is not told to learn a part of the solve", async () => {
  const practise = ["Practise PLL", "#/train/pll/drill"];
  expect(await button([years])).toEqual(practise);
  expect(await button([{ ...years, ms: 20_000 }])).toEqual(practise);
  // A session begun today, with five solves in it, makes no beginner of them.
  expect(await button([years, { solves: 5, ms: 12_000, at: 2 }])).toEqual(
    practise,
  );
  expect((await button([]))[0]).toBe("Learn the cross");
});

test("the button goes on with the very set tried last, and never to an empty one", async () => {
  expect(await button([years], await right("f2l-left", 2, 3))).toEqual([
    "Go on with F2L",
    "#/train/f2l-left/drill",
  ]);
  expect((await button([years], await right("four-l2e", 1)))[0]).toBe(
    "Go on with 4×4 L2E",
  );
  expect((await button([years], await right("four-l2e", 3)))[0]).toBe(
    "Practise PLL",
  );
});
