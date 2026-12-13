import { bestFront, crossAnswers, type Fronted } from "@cubehaus/algs/cross";
import type { Slot } from "@cubehaus/cube/pieces";
import {
  type CrossLevel,
  type CrossPlan,
  drawCross,
  drawPlan,
  type Plan,
  pairsAfter,
  planOf,
  type XLevel,
} from "@cubehaus/cube/plan";

/**
 * The trainers' solver work, run in plan-worker.ts off the page's thread: a scramble
 * drawn for a level with its cross and xcross answers, and the pairs after a cross. The
 * tables (about 1.2 MB) are built on the first message and kept while the worker lives.
 */
export type PlanMessage =
  | { id: number; type: "draw"; level: XLevel; pairs?: boolean; seed?: number }
  | { id: number; type: "plan"; held: string }
  | { id: number; type: "pairs"; held: string; cross: readonly string[] }
  | { id: number; type: "cross"; level: CrossLevel; seed?: number }
  | {
      /** The crosses to show for `held`, each from its quickest front, quickest first. */
      id: number;
      type: "answers";
      held: string;
      /** The holding `held` is written for, and the fronts the answers may take. */
      holding: string;
      fronts: readonly string[];
    }
  | {
      id: number;
      type: "fronts";
      answers: readonly (readonly string[])[];
      holding: string;
      fronts: readonly string[];
    };

export type Drawn = Plan & { pairs?: Record<Slot, string[]> };
export type PlanReply =
  | {
      id: number;
      ok: true;
      value: Drawn | CrossPlan | Fronted[] | Record<Slot, string[]>;
    }
  | { id: number; ok: false; error: string };

const random = () => {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return (value[0] as number) / 2 ** 32;
};

/** A fixed sequence for a seed: a test build draws the same scramble every time. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function handlePlan(
  message: PlanMessage,
  rng: () => number = random,
): PlanReply {
  try {
    if (message.type === "cross")
      return {
        id: message.id,
        ok: true,
        value: drawCross(
          message.level,
          message.seed === undefined ? rng : seeded(message.seed),
        ),
      };
    if (message.type === "answers")
      return {
        id: message.id,
        ok: true,
        value: crossAnswers(message.held, message.holding, message.fronts),
      };
    if (message.type === "fronts")
      return {
        id: message.id,
        ok: true,
        value: message.answers.map((moves) =>
          bestFront(moves, message.holding, message.fronts),
        ),
      };
    if (message.type === "pairs")
      return {
        id: message.id,
        ok: true,
        value: pairsAfter(message.held, message.cross),
      };
    const plan =
      message.type === "plan"
        ? planOf(message.held)
        : drawPlan(
            message.level,
            message.seed === undefined ? rng : seeded(message.seed),
          );
    return {
      id: message.id,
      ok: true,
      value:
        message.type === "draw" && message.pairs
          ? { ...plan, pairs: pairsAfter(plan.held, plan.cross) }
          : plan,
    };
  } catch (error) {
    return {
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
