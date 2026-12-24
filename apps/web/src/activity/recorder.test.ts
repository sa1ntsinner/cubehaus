import { createActivityStore, migrate } from "@cubehaus/storage";
import { createNodeDb } from "@cubehaus/storage/node";
import { expect, test, vi } from "vitest";
import { activityScreen, createActivityRecorder } from "./recorder";

test("a queued checkpoint cannot bring back a stretch deleted by sync", async () => {
  const db = createNodeDb(":memory:");
  const recorder = createActivityRecorder();
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval }));
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { visibilityState: "visible" }),
  );
  const stop = recorder.mount();
  let markPersisted = () => {};
  const persisted = new Promise<void>((done) => {
    markPersisted = done;
  });
  let acknowledge = () => {};
  const acknowledged = new Promise<void>((done) => {
    acknowledge = done;
  });
  try {
    await migrate(db);
    const store = createActivityStore(db);
    await recorder.connect({
      ...store,
      async write(...args) {
        await store.write(...args);
        markPersisted();
        await acknowledged;
      },
    });
    recorder.solve({ input: "keyboard", timeMs: 1_000 });
    const first = recorder.flush(true);
    await persisted;
    expect(await store.read()).toMatchObject([{ counts: { solves: 1 } }]);

    await db.batch([{ sql: "DELETE FROM activity" }]);
    const second = recorder.flush(true);
    acknowledge();
    await Promise.all([first, second]);
    expect(await store.read()).toEqual([]);
  } finally {
    acknowledge();
    stop();
    await recorder.connect(undefined);
    await db.close();
    vi.unstubAllGlobals();
  }
});

test("practice after the device slept is dated by the wall clock", async () => {
  const db = createNodeDb(":memory:");
  // The monotonic clock stands still while the device sleeps; the wall clock does not.
  let wall = new Date(2026, 11, 7, 21, 0).getTime();
  let mono = 1_000;
  const advance = (ms: number, asleep = false) => {
    wall += ms;
    if (!asleep) mono += ms;
  };
  vi.spyOn(Date, "now").mockImplementation(() => wall);
  vi.stubGlobal("performance", { timeOrigin: wall - mono, now: () => mono });
  vi.stubGlobal("navigator", {});
  let tick = () => {};
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), {
      setInterval: (run: () => void) => {
        tick = run;
        return 0;
      },
    }),
  );
  const page = Object.assign(new EventTarget(), {
    visibilityState: "visible",
  });
  vi.stubGlobal("document", page);
  const show = (state: "visible" | "hidden") => {
    page.visibilityState = state;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  const recorder = createActivityRecorder();
  const stop = recorder.mount();
  try {
    await migrate(db);
    const store = createActivityStore(db);
    await recorder.connect(store);
    recorder.solve({ input: "keyboard", timeMs: 1_000 });

    // A phone locked overnight: the page is hidden, then the device sleeps.
    show("hidden");
    advance(11 * 3_600_000, true);
    show("visible");
    advance(1_000);
    recorder.solve({ input: "keyboard", timeMs: 1_000 });

    // A lid closed with the page on show: no hidden page, only the clocks apart.
    recorder.timing("timer", { phase: "running", inspectionStartedAt: null });
    advance(2_000);
    advance(3 * 3_600_000, true);
    tick();
    advance(1_000);
    recorder.timing("timer", { phase: "stopped", inspectionStartedAt: null });
    recorder.solve({ input: "keyboard", timeMs: 3_000 });
    await recorder.flush(true);

    const rows = await store.read();
    const solvesOn = (day: string) =>
      rows
        .filter((row) => row.day === day)
        .reduce((sum, row) => sum + (row.counts.solves ?? 0), 0);
    expect(solvesOn("2026-12-07")).toBe(1);
    expect(solvesOn("2026-12-08")).toBe(2);
    const latest = rows.reduce((a, b) => (a.endedAt > b.endedAt ? a : b));
    expect(latest.endedAt).toBe(wall);
    // Nothing is earned across either sleep.
    const active = rows.reduce((sum, row) => sum + row.activeMs, 0);
    expect(active).toBeLessThan(10 * 60_000);
  } finally {
    stop();
    await recorder.connect(undefined);
    await db.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

test("a competition run is timed practice, as the timer's solves are", () => {
  expect(activityScreen("#/competition", "333")).toEqual({
    section: "timer",
    event: "333",
  });
});

test("a PLL time attack earns its run and getting ready for it, as one drill attempt", async () => {
  const db = createNodeDb(":memory:");
  let mono = 1_000;
  const wall = new Date(2026, 11, 12, 18, 0).getTime();
  vi.spyOn(Date, "now").mockImplementation(() => wall - 1_000 + mono);
  vi.stubGlobal("performance", { timeOrigin: wall - 1_000, now: () => mono });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval }));
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { visibilityState: "visible" }),
  );
  const recorder = createActivityRecorder();
  const stop = recorder.mount();
  try {
    await migrate(db);
    const store = createActivityStore(db);
    await recorder.connect(store);
    recorder.screen(activityScreen("#/trainers/pll/practice/attack", null));
    mono += 5 * 60_000;
    recorder.attempt({
      id: "run",
      setId: "tr-pll-attack",
      caseId: "all/order",
      mode: "picture",
      auf: 0,
      scramble: "Aa Ab",
      recogMs: null,
      execMs: 50_000,
      missed: false,
      grade: "good",
      at: wall,
    });
    await recorder.flush(true);
    const rows = (await store.read()).filter((row) => row.section === "pll");
    expect(rows.reduce((sum, row) => sum + row.activeMs, 0)).toBe(140_000);
    expect(rows[0]?.counts).toEqual({ drillAttempts: 1 });
  } finally {
    stop();
    await recorder.connect(undefined);
    await db.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

test("a PLL predicted counts right or wrong, as a PLL named at a look", async () => {
  const db = createNodeDb(":memory:");
  let mono = 1_000;
  const wall = new Date(2026, 11, 15, 18, 0).getTime();
  vi.spyOn(Date, "now").mockImplementation(() => wall - 1_000 + mono);
  vi.stubGlobal("performance", { timeOrigin: wall - 1_000, now: () => mono });
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval }));
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { visibilityState: "visible" }),
  );
  const recorder = createActivityRecorder();
  const stop = recorder.mount();
  try {
    await migrate(db);
    const store = createActivityStore(db);
    await recorder.connect(store);
    recorder.screen(activityScreen("#/trainers/pll/practice/predict", null));
    for (const missed of [false, true, false]) {
      mono += 10_000;
      recorder.attempt({
        id: `p${mono}`,
        setId: "tr-pll-predict",
        caseId: "oll-00001212",
        mode: "picture",
        auf: 0,
        scramble: "pll-t // lights // R U R' U R U2 R'",
        recogMs: 2_000,
        execMs: 0,
        missed,
        grade: missed ? "again" : "good",
        at: wall,
      });
    }
    await recorder.flush(true);
    const rows = (await store.read()).filter((row) => row.section === "pll");
    const counts = rows.reduce<Record<string, number>>((all, row) => {
      for (const [key, value] of Object.entries(row.counts ?? {}))
        all[key] = (all[key] ?? 0) + (value as number);
      return all;
    }, {});
    expect(counts).toEqual({ right: 2, wrong: 1 });
  } finally {
    stop();
    await recorder.connect(undefined);
    await db.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

test("a solve timed while the database opens counts once recording is known to be on", async () => {
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval }));
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), { visibilityState: "visible" }),
  );
  const on = createNodeDb(":memory:");
  const off = createNodeDb(":memory:");
  try {
    await migrate(on);
    await migrate(off);
    for (const [db, enabled] of [
      [on, true],
      [off, false],
    ] as const) {
      const store = createActivityStore(db);
      await store.enable(enabled);
      const recorder = createActivityRecorder();
      const stop = recorder.mount();
      // Before any database: a cold start, the timer already works.
      recorder.solve({ input: "keyboard", timeMs: 9_000 });
      await recorder.connect(store);
      recorder.solve({ input: "keyboard", timeMs: 9_000 });
      await recorder.flush(true);
      const rows = await store.read();
      expect(rows.map((row) => row.counts)).toEqual(
        enabled ? [{ solves: 2 }] : [],
      );
      stop();
      await recorder.connect(undefined);
    }
  } finally {
    await on.close();
    await off.close();
    vi.unstubAllGlobals();
  }
});
test("choosing an exercise does not count as cross practice", () => {
  expect(activityScreen("#/trainers", null).section).toBe("other");
  expect(activityScreen("#/trainers/all", null).section).toBe("other");
  expect(activityScreen("#/trainers/worst", null).section).toBe("drill");
  expect(activityScreen("#/train/pll/drill", null).section).toBe("drill");
  expect(activityScreen("#/train/cross/learn", null)).toEqual({
    section: "algorithms",
    event: "333",
  });
  expect(activityScreen("#/train/cross/drill/cross-4", null)).toEqual({
    section: "cross",
    event: "333",
  });
});
