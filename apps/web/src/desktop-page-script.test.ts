import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// The script the desktop app runs in the page before the page's own (lib.rs, PAGE_SCRIPT).
const script = readFileSync(
  new URL("../../desktop/src-tauri/src/page.js", import.meta.url),
  "utf8",
);

type Key = {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
};

function page() {
  const handlers = new Map<string, (event: unknown) => void>();
  const window = {
    addEventListener(type: string, handler: (event: unknown) => void) {
      handlers.set(type, handler);
    },
    getSelection: () => null,
  };
  new Function("window", script)(window);
  return (key: Key) => {
    let prevented = false;
    handlers.get("keydown")?.({
      ...key,
      preventDefault() {
        prevented = true;
      },
    });
    return prevented;
  };
}

it("takes the web view's reload keys away, and no other key", () => {
  const press = page();
  for (const reload of [
    { key: "F5", code: "F5" },
    { key: "F5", code: "F5", ctrlKey: true },
    { key: "r", code: "KeyR", ctrlKey: true },
    { key: "R", code: "KeyR", ctrlKey: true, shiftKey: true },
    // A Russian layout: the same key says another letter.
    { key: "к", code: "KeyR", ctrlKey: true },
    { key: "r", code: "KeyR", metaKey: true },
    { key: "BrowserRefresh", code: "BrowserRefresh" },
  ])
    expect([reload, press(reload)]).toEqual([reload, true]);
  for (const other of [
    { key: "r", code: "KeyR" },
    { key: " ", code: "Space" },
    { key: "F4", code: "F4", altKey: true },
    { key: "f", code: "KeyF", ctrlKey: true },
    { key: "F6", code: "F6" },
    { key: "c", code: "KeyC", ctrlKey: true },
    // AltGr is Ctrl+Alt on Windows: a letter typed with it is not a reload.
    { key: "r", code: "KeyR", ctrlKey: true, altKey: true },
  ])
    expect([other, press(other)]).toEqual([other, false]);
});
