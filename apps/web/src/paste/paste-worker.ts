/// <reference lib="webworker" />
import type { OwnRecord, ReadRequest } from "./paste-work";

/**
 * Pasted algorithms, read off the page's thread. The entry only loads the work: the
 * base's lazy chunks share code with it, and a chunk that imported this entry would make
 * WebKit run the worker twice (scripts/check-worker.mjs). A newer paste stops the one
 * before it between runs of lines.
 */
const work = import("./paste-work");
let latest = 0;

type Ask =
  | { id: number; kind: "read"; request: ReadRequest }
  | { id: number; kind: "own"; records: OwnRecord[] };

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    const { readBlock, ownAlgs } = await work;
    if (data.kind === "own") {
      self.postMessage({
        id: data.id,
        ok: true,
        value: await ownAlgs(data.records),
      });
      return;
    }
    latest = data.id;
    await readBlock(
      data.request,
      (rows, read, total) =>
        self.postMessage({ id: data.id, ok: true, rows, read, total }),
      () => latest !== data.id,
    );
    if (latest === data.id)
      self.postMessage({ id: data.id, ok: true, done: true });
  } catch (error) {
    self.postMessage({
      id: data.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
