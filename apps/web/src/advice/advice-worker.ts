/// <reference lib="webworker" />

/**
 * Advice after a solve, worked out off the page's thread (the base's data is kept). The
 * entry only loads the work: the base's own lazy chunks (classify) share code with it,
 * and a chunk that imported this entry would make WebKit run the worker twice
 * (scripts/check-worker.mjs).
 */
const work = import("@cubehaus/coach");

export type CoachApi = Pick<
  Awaited<typeof work>,
  | "prepareCoach"
  | "analyseSolve"
  | "correctStep"
  | "beginGuided"
  | "applyTyped"
  | "proposeNext"
  | "coachCross"
  | "checkInspection"
  | "readReconstruction"
  | "compareSplits"
  | "loadNorms"
>;
type Request = {
  [M in keyof CoachApi]: {
    id: number;
    method: M;
    args: Parameters<CoachApi[M]>;
  };
}[keyof CoachApi];

let ready: Promise<void> | undefined;
async function execute({ method, args }: Request) {
  const coach = await work;
  if (method === "prepareCoach" || method === "proposeNext") {
    ready ??= coach.prepareCoach().catch((error) => {
      ready = undefined;
      throw error;
    });
    await ready;
  }
  switch (method) {
    case "prepareCoach":
      return;
    case "correctStep":
      return coach.correctStep(...args);
    case "analyseSolve":
      return coach.analyseSolve(...args);
    case "beginGuided":
      return coach.beginGuided(...args);
    case "applyTyped":
      return coach.applyTyped(...args);
    case "proposeNext":
      return coach.proposeNext(...args);
    case "coachCross":
      return coach.coachCross(...args);
    case "checkInspection":
      return coach.checkInspection(...args);
    case "readReconstruction":
      return coach.readReconstruction(...args);
    case "compareSplits":
      return coach.compareSplits(...args);
    case "loadNorms":
      return coach.loadNorms(...args);
  }
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    self.postMessage({ id: data.id, ok: true, value: await execute(data) });
  } catch (error) {
    self.postMessage({
      id: data.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
