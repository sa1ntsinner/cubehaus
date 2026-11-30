import { HOLDINGS } from "@cubehaus/cube/holding";
import { lastLayerCases } from "@cubehaus/scramble/last-layer";
import { generateTraining } from "@cubehaus/scramble/training";
import { expect, it } from "vitest";
import { textFor } from "../text";
import {
  createTrainingClient,
  drillName,
  heldScramble,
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
          if (message.type === "training")
            listener?.({
              data: {
                id: message.id,
                ok: true,
                value: {
                  scramble: `scramble for ${JSON.stringify(message.profile)}`,
                  caseId: (
                    message.profile as { request: { caseIds: string[] } }
                  ).request.caseIds[0],
                },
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
  const client = createTrainingClient(worker.spawn);

  const four = client.requestTraining(pllH, 4);
  const five = client.requestTraining(oll27, 5);
  // The newer request completes first, the older one after it.
  worker.held[1]?.reply();
  worker.held[0]?.reply();
  const [late, shown] = await Promise.all([four, five]);
  expect(late).toBeNull();
  expect(shown).toEqual({
    sequence: 5,
    scramble: `scramble for ${JSON.stringify(oll27)}`,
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

it("a last-layer drill is renamed for the colours held, a cross drill is not", () => {
  const ll = { kind: "pll", caseIds: ["x"] } as const;
  // Yellow on top, green in front: the case must come up on the yellow side.
  expect(heldScramble(ll, "R U R' F2 D", "DF")).toBe("L D L' F2 U");
  expect(heldScramble(ll, "R U R'", "UF")).toBe("R U R'");
  expect(heldScramble({ kind: "two-gen" }, "R U2 R'", "DF")).toBe("R U2 R'");
  const cross = { kind: "easy-cross", face: "U", length: 3 } as const;
  expect(heldScramble(cross, "R U F", "DF")).toBe("R U F");
  expect(heldScramble(null, "R U F", "DF")).toBe("R U F");
});

it("every drill shows only the turns its name allows, whatever the colours held", async () => {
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
    for (const holding of HOLDINGS) {
      const shown = heldScramble(request, made.scramble, holding).split(" ");
      expect(
        shown.filter((turn) => !allowed.test(turn)),
        `${request.kind} held ${holding}`,
      ).toEqual([]);
    }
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
