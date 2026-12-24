import { lastLayerCases } from "@cubehaus/scramble/last-layer";
import { generateTraining } from "@cubehaus/scramble/training";
import { expect, it, vi } from "vitest";
import { textFor } from "../text";
import {
  createTrainingClient,
  drillName,
  pictureFaces,
  solvingHold,
  type TrainingProfile,
  trainingReady,
  type WorkerLike,
} from "./training-client";

/** A worker stand-in whose replies are released by hand, in any order. */
function fakeWorker() {
  const held: { message: Record<string, unknown>; reply: () => void }[] = [];
  const workers: { terminated: boolean }[] = [];
  const spawn = (): WorkerLike => {
    const self = { terminated: false };
    workers.push(self);
    let listener: ((event: { data: unknown }) => void) | null = null;
    return {
      postMessage(message: Record<string, unknown>) {
        const reply = () => {
          if (self.terminated) return;
          if (message.type === "setup")
            listener?.({
              data: {
                id: message.id,
                ok: true,
                value: `scramble for ${JSON.stringify(message.ask)}`,
              },
            });
          else
            listener?.({
              data: {
                id: message.id,
                ok: true,
                value: { moves: ["R'"], length: 1 },
              },
            });
        };
        held.push({ message, reply });
      },
      set onmessage(handler: ((event: { data: unknown }) => void) | null) {
        listener = handler;
      },
      onerror: null,
      terminate() {
        self.terminated = true;
      },
    };
  };
  return { spawn, held, workers };
}

const pllH: TrainingProfile = { request: { kind: "pll", caseIds: ["pll-H"] } };
const oll27: TrainingProfile = {
  request: { kind: "oll", caseIds: ["oll-27"] },
};

it("late PLL result cannot replace the selected OLL scramble", async () => {
  const worker = fakeWorker();
  const client = createTrainingClient(
    worker.spawn,
    async ({ kind, caseIds }) => ({
      ask: { set: kind, moves: "R" },
      caseId: caseIds?.[0] ?? "",
    }),
  );

  const four = client.requestTraining(pllH, 4);
  await vi.waitFor(() => expect(worker.held).toHaveLength(1));
  const five = client.requestTraining(oll27, 5);
  await vi.waitFor(() => expect(worker.held).toHaveLength(2));
  // The newer request completes first, the older one after it.
  worker.held[1]?.reply();
  worker.held[0]?.reply();
  const [late, shown] = await Promise.all([four, five]);
  expect(late).toBeNull();
  expect(shown).toEqual({
    sequence: 5,
    scramble: `scramble for ${JSON.stringify({ set: "oll", moves: "R" })}`,
    caseId: "oll-27",
  });

  // A solution asked for, then the normal 3×3 chosen before it comes: never shown.
  const solution = client.requestSolution("R", "D", "cross", 6);
  client.reset(7);
  worker.held[2]?.reply();
  expect(await solution).toBeNull();

  // Nothing picked: no scramble, so the timer cannot start.
  expect(trainingReady({ request: { kind: "pll", caseIds: [] } })).toBe(false);
  expect(trainingReady(oll27)).toBe(true);
  expect(trainingReady({ request: null })).toBe(true);
  await expect(
    client.requestTraining({ request: { kind: "pll", caseIds: [] } }, 8),
  ).resolves.toBeNull();

  // A long search is ended for a newer one: its worker goes, the next one answers.
  const slow = client.requestSolution("R U F", "D", "xcross", 9);
  const quick = client.requestSolution("R", "D", "cross", 10);
  expect(worker.workers.filter((w) => w.terminated).length).toBeGreaterThan(0);
  worker.held.at(-1)?.reply();
  expect(await slow).toBeNull();
  expect(await quick).toEqual({ sequence: 10, moves: ["R'"], length: 1 });
});

it("a last-layer or F2L drill is drawn in the colours held, a cross drill is not", () => {
  // Written for the cube as held while solving: the picture shows that hold.
  expect(pictureFaces({ kind: "pll", caseIds: ["x"] }, "DF")).toEqual({
    U: "D",
    D: "U",
    F: "F",
    B: "B",
    R: "L",
    L: "R",
  });
  expect(solvingHold({ kind: "f2l", caseIds: ["x"] })).toBe(true);
  expect(solvingHold({ kind: "ls-front", caseIds: ["x"] })).toBe(true);
  expect(pictureFaces({ kind: "two-gen" }, "DF")).toBeUndefined();
  const cross = { kind: "easy-cross", face: "U", length: 3 } as const;
  expect(pictureFaces(cross, "DF")).toBeUndefined();
  expect(pictureFaces(null, "DF")).toBeUndefined();
});

it("every drill shows only the turns its name allows", async () => {
  let seed = 7;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const plain = /^[ULFRBD](2|')?$/;
  const pllCase = lastLayerCases().pll[1]?.id ?? "";
  const drills: [NonNullable<TrainingProfile["request"]>, RegExp][] = [
    [{ kind: "easy-cross", face: "D", length: 3 }, plain],
    [{ kind: "easy-xcross", face: "D", length: 2 }, plain],
    [{ kind: "cross-solved", face: "D" }, plain],
    [{ kind: "edges-only" }, plain],
    [{ kind: "corners-only" }, plain],
    [{ kind: "two-gen" }, /^[RU](2|')?$/],
    [{ kind: "pll", caseIds: [pllCase] }, plain],
  ];
  for (const [request, allowed] of drills) {
    const made = await generateTraining(request, random);
    expect(
      made.scramble.split(" ").filter((turn) => !allowed.test(turn)),
      request.kind,
    ).toEqual([]);
  }
}, 60_000);

it("a drill of one case names it once the names are loaded", () => {
  const words = textFor("en");
  const { oll, pll } = lastLayerCases();
  const names = new Map([...oll, ...pll].map((c) => [c.id, c.label]));
  const t = pll.find((c) => c.label === "T")?.id ?? "";
  const o = oll.find((c) => c.label === "OLL 31")?.id ?? "";
  const one = (kind: "pll" | "oll", id: string) =>
    ({ request: { kind, caseIds: [id] } }) as const;
  expect(drillName(one("pll", t), words)).toBe("PLL, 1 case");
  expect(drillName(one("pll", t), words, false, names)).toBe("PLL T");
  expect(drillName(one("oll", o), words, false, names)).toBe("OLL 31");
  const two = { request: { kind: "pll", caseIds: [t, o] } } as const;
  expect(drillName(two, words, false, names)).toBe("PLL, 2 cases");
});

it("a drill of cases is picked on the page and asks for its set-up", async () => {
  const { drillCase } = await import("./case-drill");
  const [first, second] = lastLayerCases().pll.map((c) => c.id);
  const met = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const { ask, caseId } = await drillCase({
      kind: "pll",
      caseIds: [first as string, second as string],
    });
    expect(ask.set).toBe("pll");
    expect(ask.algs?.length).toBeGreaterThan(0);
    met.add(caseId);
  }
  expect(met).toEqual(new Set([first, second]));
  await expect(
    drillCase({ kind: "pll", caseIds: ["not-a-case"] }),
  ).rejects.toThrow("Choose at least one case");
});
