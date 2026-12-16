/// <reference lib="webworker" />
import type { AdviceRequest } from "./solve-advice";

/**
 * Advice after a solve, worked out off the page's thread (the base's data is kept). The
 * entry only loads the work: the base's own lazy chunks (classify) share code with it,
 * and a chunk that imported this entry would make WebKit run the worker twice
 * (scripts/check-worker.mjs).
 */
const work = import("./solve-advice");

self.onmessage = async ({
  data,
}: MessageEvent<{ id: number; request: AdviceRequest }>) => {
  try {
    const { adviseSolve } = await work;
    self.postMessage({
      id: data.id,
      ok: true,
      value: await adviseSolve(data.request),
    });
  } catch (error) {
    self.postMessage({
      id: data.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
