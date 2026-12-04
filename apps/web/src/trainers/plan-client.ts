import type { Slot } from "@cubehaus/cube/pieces";
import type { CrossLevel, CrossPlan, XLevel } from "@cubehaus/cube/plan";
import type { WorkerLike } from "../scramble/training-client";
import type { Drawn, PlanMessage, PlanReply } from "./plan-work";

/** A message without its number: the client gives each its own. */
type Ask =
  | { type: "draw"; level: XLevel; pairs?: boolean; seed?: number }
  | { type: "plan"; held: string }
  | { type: "pairs"; held: string; cross: readonly string[] }
  | { type: "cross"; level: CrossLevel; seed?: number };

export type PlanClient = {
  /** A scramble for the level with its answers; `pairs`: the pairs after its cross too. */
  draw(level: XLevel, pairs?: boolean, seed?: number): Promise<Drawn>;
  plan(held: string): Promise<Drawn>;
  /** A scramble whose shortest cross fits the level, with its answers. */
  cross(level: CrossLevel, seed?: number): Promise<CrossPlan>;
  pairs(
    held: string,
    cross: readonly string[],
  ): Promise<Record<Slot, string[]>>;
  close(): void;
};

/**
 * The trainers' solver, in a worker started on first use so the page never waits on its
 * tables. A worker that fails to start or to answer rejects what waits for it.
 */
export function createPlanClient(spawn: () => WorkerLike): PlanClient {
  let worker: WorkerLike | null = null;
  let next = 0;
  const waiting = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void }
  >();
  const ask = <T>(message: Ask): Promise<T> => {
    if (!worker) {
      worker = spawn();
      worker.onmessage = ({ data }) => {
        const reply = data as PlanReply;
        const entry = waiting.get(reply.id);
        waiting.delete(reply.id);
        if (!entry) return;
        if (reply.ok) entry.resolve(reply.value);
        else entry.reject(new Error(reply.error));
      };
    }
    const id = ++next;
    const sent = worker;
    return new Promise<T>((resolve, reject) => {
      waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      sent.postMessage({ ...message, id } satisfies PlanMessage);
    });
  };
  return {
    draw: (level, pairs, seed) =>
      ask({
        type: "draw",
        level,
        ...(pairs ? { pairs } : {}),
        ...(seed === undefined ? {} : { seed }),
      }),
    plan: (held) => ask({ type: "plan", held }),
    cross: (level, seed) =>
      ask({ type: "cross", level, ...(seed === undefined ? {} : { seed }) }),
    pairs: (held, cross) => ask({ type: "pairs", held, cross }),
    close() {
      worker?.terminate();
      worker = null;
      for (const entry of waiting.values())
        entry.reject(new Error("The solver was closed"));
      waiting.clear();
    },
  };
}
