import type { Fronted } from "@cubehaus/algs/cross";
import type { Slot } from "@cubehaus/cube/pieces";
import type { CrossLevel, CrossPlan, XLevel } from "@cubehaus/cube/plan";
import type { Drawn, PlanMessage, PlanReply } from "./plan-work";

/** A message without its number: the client gives each its own. */
type Ask =
  | { type: "draw"; level: XLevel; pairs?: boolean; seed?: number }
  | { type: "plan"; held: string }
  | { type: "pairs"; held: string; cross: readonly string[] }
  | { type: "cross"; level: CrossLevel; seed?: number }
  | {
      type: "answers";
      held: string;
      holding: string;
      fronts: readonly string[];
    }
  | {
      type: "fronts";
      answers: readonly (readonly string[])[];
      holding: string;
      fronts: readonly string[];
    };

type PlanWorker = EventTarget & {
  postMessage(message: PlanMessage): void;
  terminate(): void;
};

export type PlanClient = {
  /** A scramble for the level with its answers; `pairs`: the pairs after its cross too. */
  draw(level: XLevel, pairs?: boolean, seed?: number): Promise<Drawn>;
  plan(held: string): Promise<Drawn>;
  /** A scramble whose shortest cross fits the level, with its shortest answers. */
  cross(level: CrossLevel, seed?: number): Promise<CrossPlan>;
  /**
   * The crosses to show for `held` (written for `holding`), each from its quickest of
   * `fronts`. Asked once the scramble is on screen: the search runs while the person
   * inspects, and the scramble does not wait for it.
   */
  answers(
    held: string,
    holding: string,
    fronts: readonly string[],
  ): Promise<Fronted[]>;
  /** Each answer (written for `holding`) from its quickest of `fronts`. */
  fronts(
    answers: readonly (readonly string[])[],
    holding: string,
    fronts: readonly string[],
  ): Promise<Fronted[]>;
  pairs(
    held: string,
    cross: readonly string[],
  ): Promise<Record<Slot, string[]>>;
  /** Nothing asked for is still being worked out. */
  idle(): boolean;
  close(): void;
};

/**
 * The trainers' solver, in a worker started on first use so the page never waits on its
 * tables. A worker that fails to start or to answer rejects what waits for it.
 */
export function createPlanClient(spawn: () => PlanWorker): PlanClient {
  let worker: PlanWorker | null = null;
  let next = 0;
  const waiting = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void }
  >();
  const stop = (error: Error) => {
    worker?.terminate();
    worker = null;
    for (const entry of waiting.values()) entry.reject(error);
    waiting.clear();
  };
  const ask = async <T>(message: Ask): Promise<T> => {
    if (!worker) {
      const created = spawn();
      worker = created;
      const failed = (event: Event) => {
        event.preventDefault();
        if (worker === created) stop(new Error("The solver stopped"));
      };
      created.addEventListener("error", failed);
      created.addEventListener("messageerror", failed);
      created.addEventListener("message", (event) => {
        const reply = (event as MessageEvent<PlanReply>).data;
        const entry = waiting.get(reply.id);
        waiting.delete(reply.id);
        if (!entry) return;
        if (reply.ok) entry.resolve(reply.value);
        else entry.reject(new Error(reply.error));
      });
    }
    const id = ++next;
    const sent = worker;
    return new Promise<T>((resolve, reject) => {
      waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      try {
        sent.postMessage({ ...message, id } satisfies PlanMessage);
      } catch (error) {
        waiting.delete(id);
        reject(error);
      }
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
    answers: (held, holding, fronts) =>
      ask({ type: "answers", held, holding, fronts }),
    fronts: (answers, holding, fronts) =>
      ask({ type: "fronts", answers, holding, fronts }),
    pairs: (held, cross) => ask({ type: "pairs", held, cross }),
    idle: () => waiting.size === 0,
    close() {
      stop(new Error("The solver was closed"));
    },
  };
}

/** How long a solver nobody uses is kept: its tables are most of an exercise's wait. */
const KEPT_MS = 60_000;

/**
 * One solver for one exercise after another. Left with nothing to do it stays a minute for
 * the next exercise; left at work it is ended, and nobody waits behind what it was asked.
 * The client is the same all along: closed, it starts a new worker when asked again.
 */
export function createPlanKeeper(spawn: () => PlanWorker) {
  const client = createPlanClient(spawn);
  let users = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    client,
    /** An exercise is on screen; the returned function says it has gone. */
    use(): () => void {
      users++;
      clearTimeout(timer);
      return () => {
        users--;
        if (users > 0) return;
        if (client.idle()) timer = setTimeout(client.close, KEPT_MS);
        else client.close();
      };
    },
  };
}
