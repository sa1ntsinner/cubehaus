import type { Trace } from "@cubehaus/coach/rhythm";
import { useEffect, useRef } from "react";
import {
  analyse,
  forgetAnalysis,
  preparePractice,
} from "../advice/advice-client";

// Practice has no durable solve ids yet. Tie these records to their actual
// history entries (including a validated practice file), never to a timer solve.
export function usePracticeAnalysis(history: readonly Trace[]) {
  const ids = useRef(new Map<Trace, string>());
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    const live = ids.current;
    preparePractice();
    const clear = () => {
      if (live.size) void forgetAnalysis([...live.values()]);
      live.clear();
    };
    window.addEventListener("pagehide", clear);
    return () => {
      window.removeEventListener("pagehide", clear);
      clear();
    };
  }, []);
  useEffect(() => {
    const live = ids.current;
    for (const [trace, id] of live)
      if (!history.includes(trace)) {
        live.delete(trace);
        void forgetAnalysis([id]);
      }
    for (const trace of history) {
      if (live.has(trace)) continue;
      const id = `practice:${crypto.randomUUID()}`;
      live.set(trace, id);
      // One at a time, so a file of solves never stands before an open solve's advice in
      // the worker, and leaving practice drops the rest. A solve the engine cannot read
      // stays listed: asking again would give the same answer.
      queue.current = queue.current.then(async () => {
        if (live.get(trace) !== id) return;
        await analyse(id, trace).catch(() => undefined);
      });
    }
  }, [history]);
}
