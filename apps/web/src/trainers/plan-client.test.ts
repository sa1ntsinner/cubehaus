import { expect, test, vi } from "vitest";
import { createPlanKeeper } from "./plan-client";

/** A solver that answers when told to. */
class Solver extends EventTarget {
  asked: { id: number }[] = [];
  ended = false;
  postMessage(message: { id: number }) {
    this.asked.push(message);
  }
  terminate() {
    this.ended = true;
  }
  answer() {
    for (const { id } of this.asked.splice(0))
      this.dispatchEvent(
        new MessageEvent("message", { data: { id, ok: true, value: {} } }),
      );
  }
}

test("one exercise after another works with the same solver, which ends a minute after the last", async () => {
  vi.useFakeTimers();
  try {
    const solvers: Solver[] = [];
    const keeper = createPlanKeeper(() => {
      const solver = new Solver();
      solvers.push(solver);
      return solver;
    });
    for (let opened = 0; opened < 3; opened++) {
      const gone = keeper.use();
      const drawn = keeper.client.cross("any");
      await vi.advanceTimersByTimeAsync(0);
      solvers.at(-1)?.answer();
      await drawn;
      gone();
      await vi.advanceTimersByTimeAsync(20_000);
    }
    expect(solvers).toHaveLength(1);
    expect(solvers[0]?.ended).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(solvers[0]?.ended).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test("a solver still at work when its exercise closes is ended, so the next one does not wait behind it", async () => {
  const solvers: Solver[] = [];
  const keeper = createPlanKeeper(() => {
    const solver = new Solver();
    solvers.push(solver);
    return solver;
  });
  const gone = keeper.use();
  const lost = keeper.client.cross("any");
  gone();
  await expect(lost).rejects.toThrow("closed");
  expect(solvers[0]?.ended).toBe(true);
  keeper.use();
  const drawn = keeper.client.cross("any");
  solvers[1]?.answer();
  await drawn;
  expect(solvers).toHaveLength(2);
});
