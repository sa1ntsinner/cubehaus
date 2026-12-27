import { expect, test, vi } from "vitest";
import { ACTIONS, bindActions } from "./actions";
import { createKeyEngine, type KeyEvent } from "./engine";
import {
  clashFor,
  parseKeymap,
  resolveBindings,
  validateBindings,
} from "./keymap";

const press = (code: string): KeyEvent => ({
  code,
  repeat: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
});

test("rebound actions share one effective map in all contexts", () => {
  const map = {
    "solve.dnf": ["KeyJ"],
    "picture.zoom": ["KeyY"],
    "timer.start": ["KeyB"],
    "timer.handLeft": ["ShiftLeft"],
    "timer.handRight": ["ShiftRight"],
    "progress.close": ["KeyX"],
  };
  const dnf = vi.fn();
  const resolved = resolveBindings(ACTIONS, map);
  const engine = createKeyEngine({
    state: () => "idle",
    actions: () => bindActions({ "solve.dnf": dnf }, vi.fn(), resolved),
    isMac: true,
  });
  expect(engine.handle(press("KeyD"))).toBe(false);
  const russianJ = { ...press("KeyJ"), key: "о" };
  expect(engine.handle(russianJ)).toBe(true);
  expect(dnf).toHaveBeenCalledTimes(1);
  for (const [id, keys] of Object.entries(map))
    expect(resolved.find((spec) => spec.id === id)?.keys).toEqual(keys);

  expect(validateBindings(map, "mac")).toEqual([]);
  expect(validateBindings({ ...map, "solve.plus2": ["KeyJ"] }, "mac")).toEqual([
    { state: "idle", key: "KeyJ", ids: ["solve.dnf", "solve.plus2"] },
    { state: "stopped", key: "KeyJ", ids: ["solve.dnf", "solve.plus2"] },
  ]);
  expect(
    resolveBindings(ACTIONS, {}).find(({ id }) => id === "solve.dnf")?.keys,
  ).toEqual(["KeyD"]);
});

test("reserved browser keys and native Tab cannot replace commands", () => {
  const conflicts = validateBindings(
    { palette: ["Mod+KeyL"], "solve.dnf": ["Tab"] },
    "mac",
  );
  expect(conflicts.map(({ reason }) => reason)).toEqual([
    "reserved",
    "reserved",
  ]);
});

test("restoring a malformed keymap preserves independent bindings", () => {
  expect(
    parseKeymap(
      JSON.stringify({
        "solve.dnf": ["KeyJ"],
        "solve.plus2": ["KeyJ"],
        "picture.zoom": ["KeyD"],
        "progress.close": ["KeyX"],
      }),
    ),
  ).toEqual({ "progress.close": ["KeyX"] });
});

test("a clash names only the other holder of the key, not the action being changed", () => {
  const clash = clashFor(validateBindings({ undo: ["Space"] }, "mac"), "undo");
  expect(clash?.conflict.key).toBe("Space");
  expect(clash?.others).toEqual(["timer.start"]);
});

test("no default is a key the browser keeps for itself", () => {
  // Tab steps the event of a new session, and nothing else.
  const defaults = ACTIONS.flatMap(({ keys }) => keys).filter(
    (key) => !/(^|\+)Tab$/.test(key),
  );
  // Asked of an action whose own default it is not: a default is never refused.
  const refused = (["mac", "other"] as const).flatMap((platform) =>
    defaults.filter((key) =>
      validateBindings({ "theme.dark": [key] }, platform).some(
        ({ reason }) => reason === "reserved",
      ),
    ),
  );
  expect(refused).toEqual([]);
});

test("a folder's own key stays; the old default gives way to the new one", () => {
  expect(parseKeymap('{"sheet.group":["Alt+KeyF"]}')).toEqual({
    "sheet.group": ["Alt+KeyF"],
  });
  expect(parseKeymap('{"sheet.group":["Mod+Shift+KeyN"]}')).toEqual({});
  expect(parseKeymap('{"sheet.group":["Mod+Shift+KeyN","Alt+KeyF"]}')).toEqual({
    "sheet.group": ["Alt+KeyF"],
  });
  // Taken off, it stays off.
  expect(parseKeymap('{"sheet.group":[]}')).toEqual({ "sheet.group": [] });
  // The new key given to something else before: that stays, the folder has none.
  expect(parseKeymap('{"sheet.rename":["Alt+KeyG"]}')).toEqual({
    "sheet.rename": ["Alt+KeyG"],
    "sheet.group": [],
  });
});
