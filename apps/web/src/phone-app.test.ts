import { afterEach, describe, expect, it, vi } from "vitest";
import { nativeDatabase } from "./db/open";
import {
  followAppRoute,
  guardAppRoutes,
  inPhoneApp,
  keepBackupCopy,
  phoneCopyDate,
  phoneCopyStatus,
  recoveryFile,
  settlePhoneCopy,
  wakeLockHost,
  writeBackupCopy,
} from "./phone-app";
import { keepAwake } from "./wake-lock";

const { nativeAwake, info, launch, legacyWrite, safeWrite } = vi.hoisted(
  () => ({
    info: vi.fn(),
    legacyWrite: vi.fn(),
    safeWrite: vi.fn(),
    launch: vi.fn(),
    nativeAwake: vi.fn(async (_: { on: boolean }) => {}),
  }),
);
vi.mock("@capacitor/core", () => ({
  registerPlugin: () => ({
    keepAwake: nativeAwake,
    keepCopy: legacyWrite,
    keepProtectedCopy: safeWrite,
    copyInfo: info,
    openedRoute: launch,
  }),
}));

const backup = (exportedAt: number, solves: string) =>
  `{"format":"cubehaus","version":1,"schema":9,"exportedAt":${exportedAt},"tables":{"solve":[${solves}]}}`;

function host() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: "visibilitychange", f: () => void) =>
      listeners.add(f),
    removeEventListener: (_: "visibilitychange", f: () => void) =>
      listeners.delete(f),
    hide() {
      this.visibilityState = "hidden";
      for (const f of listeners) f();
    },
  };
}

afterEach(() => {
  nativeAwake.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the phone app", () => {
  it("keeps its history in the webview's OPFS, not in the desktop's native file", () => {
    vi.stubGlobal("window", globalThis);
    expect(inPhoneApp()).toBe(false);
    vi.stubGlobal("Capacitor", { isNativePlatform: () => true });
    expect(inPhoneApp()).toBe(true);
    expect(nativeDatabase()).toBe(false);
  });
  it("keeps the native screen awake while a second screen still needs it", async () => {
    vi.stubGlobal("Capacitor", { isNativePlatform: () => true });
    const native = wakeLockHost().wakeLock;
    if (!native) throw new Error("Missing native wake lock");
    const timer = await native.request("screen");
    const pad = await native.request("screen");
    await timer.release();
    expect(nativeAwake).toHaveBeenLastCalledWith({ on: true });
    await pad.release();
    expect(nativeAwake).toHaveBeenLastCalledWith({ on: false });
  });

  it("lets go of the native screen wake lock when the app goes to the background", async () => {
    vi.stubGlobal("Capacitor", { isNativePlatform: () => true });
    const doc = host();
    const stop = keepAwake(wakeLockHost(), doc);
    await vi.waitFor(() =>
      expect(nativeAwake).toHaveBeenLastCalledWith({ on: true }),
    );

    doc.hide();
    await vi.waitFor(() =>
      expect(nativeAwake).toHaveBeenLastCalledWith({ on: false }),
    );
    stop();
  });
});

describe("keepBackupCopy", () => {
  it("writes after the delay and on hiding, only when the history changed", async () => {
    vi.useFakeTimers();
    let text = backup(1, '{"id":"a"}');
    const written: string[] = [];
    const doc = host();
    let settled = 0;
    const stop = keepBackupCopy(
      async () => text,
      async (t) => void written.push(t),
      doc,
      1000,
      async () => void settled++,
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(written).toHaveLength(1);
    text = backup(2, '{"id":"a"}'); // Only the export time differs.
    doc.hide();
    await vi.advanceTimersByTimeAsync(0);
    expect(written).toHaveLength(1);
    text = backup(3, '{"id":"a"},{"id":"b"}');
    doc.hide();
    await vi.advanceTimersByTimeAsync(0);
    expect(written).toEqual([backup(1, '{"id":"a"}'), text]);
    // Each time the app left, it was told once the copy had settled.
    expect(settled).toBe(2);
    stop();
  });

  it("never replaces the copy with a history that has no solves", async () => {
    vi.useFakeTimers();
    const write = vi.fn(async () => {});
    keepBackupCopy(async () => backup(1, ""), write, host(), 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(write).not.toHaveBeenCalled();
  });

  it("tries again after a failed write", async () => {
    vi.useFakeTimers();
    const write = vi
      .fn<(text: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error("disk"))
      .mockResolvedValue();
    const doc = host();
    keepBackupCopy(async () => backup(1, '{"id":"a"}'), write, doc, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    doc.hide();
    await vi.advanceTimersByTimeAsync(0);
    expect(write).toHaveBeenCalledTimes(2);
  });
});

it("checks the phone backup timestamp without reading the full history", async () => {
  info
    .mockResolvedValueOnce({ exportedAt: 1710000000000 })
    .mockResolvedValueOnce({ solves: 0 })
    .mockRejectedValueOnce(new Error("not available"));
  expect(await phoneCopyDate()).toBe(1710000000000);
  expect(info).toHaveBeenCalledWith({ metadataOnly: true });
  expect(await phoneCopyDate()).toBeNull();
  expect(await phoneCopyDate()).toBeNull();
});

it("opens only a complete room invite on a cold launch", async () => {
  const go = vi.fn();
  const route = `#/rooms/${"a".repeat(32)}`;
  for (const value of [
    route,
    `${route}/more`,
    `${route}?key=abc`,
    route.slice(0, -1),
    "#/rooms/invalid",
  ]) {
    launch.mockResolvedValueOnce({ route: value });
    await followAppRoute(go);
  }
  expect(go.mock.calls).toEqual([[route]]);
});

it("reports protected files independently of the current backup timestamp", async () => {
  info.mockResolvedValueOnce({
    exportedAt: 123,
    recovery: ["cubehaus-recovery-1.json"],
  });
  expect(await phoneCopyStatus()).toMatchObject({
    at: 123,
    recovery: ["cubehaus-recovery-1.json"],
  });
});

it("accepts only canonical F2L lesson routes on cold launch", async () => {
  const go = vi.fn();
  const prefix = "#/train/f2l/learn/";
  const valid = [
    "v1/f2l-0001/0",
    "v1/f2l-back-left-9999/3",
    "v1/f2l-left-0123/2",
    "scdb/1/FR",
    "scdb/41/BL",
    "scdb/10/BR",
    "scdb/40/FL",
  ];
  for (const suffix of [
    ...valid,
    "v1/f2l-0123/4",
    "v1/f2l-left-back-0123/1",
    "v1/f2l-0123/1/",
    "scdb/42/FR",
    "scdb/0/FR",
    "scdb/01/BL",
    "scdb/41/br",
    "scdb/2/BR?x",
    "scdb/2/BL#x",
  ]) {
    launch.mockResolvedValueOnce({ route: prefix + suffix });
    await followAppRoute(go);
  }
  expect(go.mock.calls).toEqual(valid.map((s) => [prefix + s]));
});

it("reads only a named recovery slot for the existing import preview", async () => {
  info.mockClear().mockResolvedValueOnce({ text: backup(1, '{"id":"a"}') });
  await expect(recoveryFile("../other")).rejects.toThrow();
  expect(info).not.toHaveBeenCalled();
  const file = await recoveryFile("cubehaus-recovery-1.json");
  expect(await file.text()).toBe(backup(1, '{"id":"a"}'));
  expect(info).toHaveBeenCalledWith({ recoveryFile: file.name });
});

it("a web update cannot fall back to an old shell's destructive writer", async () => {
  const text = backup(3, '{"id":"a"}');
  safeWrite.mockRejectedValueOnce(new Error("unsupported"));
  await expect(writeBackupCopy(text)).rejects.toThrow("unsupported");
  expect(legacyWrite).not.toHaveBeenCalled();
  await writeBackupCopy(text);
  expect(safeWrite).toHaveBeenLastCalledWith({ text });
});

it("defers warm links until the running attempt ends and opens only the last one", () => {
  const target = new EventTarget();
  const go = vi.fn();
  let active = true;
  const gate = guardAppRoutes(target, () => active, go);
  const send = (detail: string) =>
    target.dispatchEvent(
      new CustomEvent("cubehaus-open-route", { cancelable: true, detail }),
    );
  expect(send("#/capture")).toBe(false);
  expect(send("#/train/f2l/learn/scdb/41/FR")).toBe(false);
  send("#/untrusted");
  gate.flush();
  expect(go).not.toHaveBeenCalled();
  active = false;
  gate.flush();
  gate.flush();
  expect(go.mock.calls).toEqual([["#/train/f2l/learn/scdb/41/FR"]]);
  gate.stop();
  expect(send("#/capture")).toBe(true);
});

it("network failure, timeout and a newer background visit do not strand or end the wrong copy", async () => {
  vi.useFakeTimers();
  const done = vi.fn(async () => {});
  await settlePhoneCopy(
    () => Promise.reject(new Error("offline")),
    () => true,
    done,
  );
  expect(done).toHaveBeenCalledTimes(1);
  const pending = settlePhoneCopy(
    () => new Promise<void>(() => {}),
    () => true,
    done,
  );
  await vi.advanceTimersByTimeAsync(2100);
  await pending;
  expect(done).toHaveBeenCalledTimes(2);
  await settlePhoneCopy(
    async () => {},
    () => false,
    done,
  );
  expect(done).toHaveBeenCalledTimes(2);
});
