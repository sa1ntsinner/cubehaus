import { listen } from "@tauri-apps/api/event";
import { afterEach, expect, test, vi } from "vitest";
import { download } from "./backup-file";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a desktop download without a completion event fails after 30 seconds", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
  vi.stubGlobal("navigator", { platform: "MacIntel" });
  const link = { href: "", download: "", click: vi.fn() };
  vi.stubGlobal("document", { createElement: () => link });
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const unlisten = vi.fn().mockResolvedValue(undefined);
  vi.mocked(listen).mockResolvedValue(unlisten);

  const failed = vi.fn();
  const writing = download("backup.json", "{}");
  const settled = writing?.catch(failed);

  await vi.advanceTimersByTimeAsync(29_999);
  expect(link.click).toHaveBeenCalledOnce();
  expect(failed).not.toHaveBeenCalled();
  expect(unlisten).not.toHaveBeenCalled();
  expect(revoke).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  expect(failed).toHaveBeenCalledExactlyOnceWith(
    new Error("The download failed"),
  );
  await settled;
  expect(unlisten).toHaveBeenCalledOnce();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(link.href);
});

test("export names carry what they hold and the minute, safe on every system", async () => {
  const { backupFileName, exportFileName, fileNamePart } = await import(
    "./backup-file"
  );
  const at = new Date(2026, 10, 26, 2, 31);
  expect(backupFileName(at)).toBe("cubehaus-backup-2026-11-26-0231.json");
  expect(exportFileName("3×3 Practice", "csv", at)).toBe(
    "cubehaus-3x3-practice-2026-11-26-0231.csv",
  );
  expect(exportFileName(null, "json", at)).toBe(
    "cubehaus-all-sessions-2026-11-26-0231.json",
  );
  expect(fileNamePart('Тренировка: OH / "bld"?')).toBe("тренировка-oh-bld");
  expect(fileNamePart("..")).toBe("session");
  expect(fileNamePart("🧊 cube\u0007 night")).toBe("🧊-cube-night");
  expect(fileNamePart("a".repeat(80))).toHaveLength(40);
});

test("the phone app's share sheet says whether the file went anywhere", async () => {
  vi.resetModules();
  const sent: boolean[] = [];
  vi.doMock("./phone-app", () => ({
    inPhoneApp: () => true,
    shareFile: vi.fn(async () => sent.shift() ?? true),
  }));
  const { handOff } = await import("./backup-file");
  const { safetyMarks } = await import("./db/safety");
  const noted = vi.spyOn(safetyMarks, "noteSaved").mockImplementation(() => {});

  sent.push(false);
  await expect(handOff("cubehaus-backup-1.json", "{}")).resolves.toBe("left");
  // A backup the sheet did not send is not a saved copy.
  expect(noted).not.toHaveBeenCalled();
  sent.push(true);
  await expect(handOff("cubehaus-backup-2.json", "{}")).resolves.toBe("shared");
  expect(noted).toHaveBeenCalledOnce();
  await expect(handOff("cubehaus-3x3-1.csv", "a")).resolves.toBe("shared");
  expect(noted).toHaveBeenCalledOnce();
  vi.doUnmock("./phone-app");
});

test("a browser's download is handed off with nothing to wait for", async () => {
  vi.resetModules();
  vi.doMock("./phone-app", () => ({
    inPhoneApp: () => false,
    shareFile: vi.fn(),
  }));
  vi.stubGlobal("window", {});
  vi.stubGlobal("navigator", { platform: "MacIntel" });
  const link = { href: "", download: "", click: vi.fn() };
  vi.stubGlobal("document", { createElement: () => link });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const { handOff } = await import("./backup-file");
  expect(handOff("cubehaus-3x3-1.csv", "a")).toBeUndefined();
  expect(link.click).toHaveBeenCalledOnce();
  vi.doUnmock("./phone-app");
});
