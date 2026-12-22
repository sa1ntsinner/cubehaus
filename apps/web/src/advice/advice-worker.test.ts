import { expect, it, vi } from "vitest";
import { callCoach } from "./advice-client";

it("routes interleaved coach requests, typed corrections and errors through the existing worker", async () => {
  // Keep the worker, engine and client real. Stand in only for the two
  // message ports and structured-clone both directions as the browser does.
  let port: EventTarget;
  const scope = {
    onmessage: (_event: MessageEvent) => {},
    postMessage: (data: unknown) => {
      port.dispatchEvent(
        new MessageEvent("message", { data: structuredClone(data) }),
      );
    },
  };
  class LocalPort extends EventTarget {
    constructor() {
      super();
      port = this;
    }
    postMessage(data: unknown) {
      scope.onmessage(
        new MessageEvent("message", { data: structuredClone(data) }),
      );
    }
  }
  vi.stubGlobal("self", scope);
  vi.stubGlobal("Worker", LocalPort);
  try {
    await import("./advice-worker");
    const context = { holding: "UF", colours: ["D"] as const, scramble: "R" };
    const done = { colour: "D", moves: "R'" } as const;
    await callCoach("prepareCoach");
    const start = await callCoach("beginGuided", "R");
    const [items, analysis, cross, check, read] = await Promise.all([
      callCoach("proposeNext", start, context),
      callCoach("analyseSolve", { ...context, solution: "R'" }),
      callCoach("coachCross", context, done),
      callCoach("checkInspection", context, done, done),
      callCoach("readReconstruction", "R' // cross"),
    ]);
    expect(items[0]?.after.cube).toEqual(
      (await callCoach("applyTyped", start, "R'")).cube,
    );
    expect(analysis.input.moves).toEqual(read.moves);
    expect(cross.best.turns).toBe(1);
    expect(check.followed).toBe(true);
    await expect(callCoach("applyTyped", start, "nope")).rejects.toThrow(
      "Invalid move",
    );
    const norms = await callCoach("loadNorms");
    expect(norms.source).toBe("reconstructions");
    expect(await callCoach("compareSplits", analysis, [])).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
