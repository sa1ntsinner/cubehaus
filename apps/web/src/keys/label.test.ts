import { describe, expect, it } from "vitest";
import { keyLabel, keyParts } from "./label";

describe("keyLabel", () => {
  it("names letters and digits by what is printed on the key", () => {
    expect(keyLabel("KeyD", true)).toBe("D");
    expect(keyLabel("Digit2", false)).toBe("2");
    expect(keyLabel("F2", true)).toBe("F2");
  });

  it("draws arrows, brackets and the erase key as on the keyboard (DESIGN.md §8, §18)", () => {
    expect(keyLabel("ArrowUp", true)).toBe("↑");
    expect(keyLabel("ArrowDown", false)).toBe("↓");
    expect(keyLabel("ArrowLeft", true)).toBe("←");
    expect(keyLabel("ArrowRight", true)).toBe("→");
    expect(keyLabel("BracketLeft", true)).toBe("[");
    expect(keyLabel("BracketRight", false)).toBe("]");
    expect(keyLabel("Backspace", true)).toBe("⌫");
    expect(keyLabel("Delete", false)).toBe("Del");
    expect(keyLabel("Escape", true)).toBe("Esc");
    expect(keyLabel("Space", true)).toBe("Space");
  });

  it("writes Mod as ⌘ on a Mac and Ctrl elsewhere", () => {
    expect(keyLabel("Mod+KeyZ", true)).toBe("⌘Z");
    expect(keyLabel("Mod+KeyZ", false)).toBe("Ctrl+Z");
    expect(keyLabel("Mod+KeyK", false)).toBe("Ctrl+K");
  });

  it("writes Alt as ⌥ on a Mac and Alt elsewhere", () => {
    expect(keyLabel("Alt+Digit6", true)).toBe("⌥6");
    expect(keyLabel("Alt+Digit6", false)).toBe("Alt+6");
  });

  it("names a shifted key by the character it types", () => {
    expect(keyLabel("Shift+Slash", true)).toBe("?");
    expect(keyLabel("Shift+Slash", false)).toBe("?");
  });

  it("writes the size keys by what is printed on them", () => {
    expect(keyLabel("Shift+Equal", true)).toBe("+");
    expect(keyLabel("Equal", false)).toBe("=");
    expect(keyLabel("Minus", true)).toBe("-");
    expect(keyLabel("NumpadAdd", true)).toBe("Num +");
    expect(keyLabel("NumpadSubtract", false)).toBe("Num -");
  });

  it("leaves a code it does not know as it is", () => {
    expect(keyLabel("NumpadEnter", true)).toBe("NumpadEnter");
  });
});

describe("keyParts", () => {
  it("draws one cap per key, with the Mac's signs on a Mac and names elsewhere", () => {
    expect(keyParts("Mod+KeyK", true).map((p) => p.label)).toEqual(["⌘", "K"]);
    expect(keyParts("Mod+KeyK", false).map((p) => p.label)).toEqual([
      "Ctrl",
      "K",
    ]);
    expect(keyParts("Mod+KeyK", false)[0]?.wide).toBe("word");
    expect(keyParts("Shift+KeyS", true).map((p) => p.label)).toEqual([
      "⇧",
      "S",
    ]);
  });

  it("gives the shifted character a person looks for as one cap", () => {
    expect(keyParts("Shift+Slash", true)).toEqual([
      { label: "?", codes: ["ShiftLeft", "Slash"] },
    ]);
  });

  it("makes Space a wide cap and names it in Russian", () => {
    expect(keyParts("Space", true)).toEqual([
      { label: "Space", codes: ["Space"], wide: "space" },
    ]);
    expect(keyParts("Space", true, "ru")[0]?.label).toBe("Пробел");
  });

  it("stands for both sides of a modifier and every digit of a run", () => {
    expect(keyParts("Alt+Digit1-9", true)).toEqual([
      { label: "⌥", codes: ["AltLeft", "AltRight"] },
      {
        label: "1–9",
        codes: Array.from({ length: 9 }, (_, i) => `Digit${i + 1}`),
      },
    ]);
    expect(keyParts("Mod+KeyZ", true)[0]?.codes).toEqual([
      "MetaLeft",
      "MetaRight",
    ]);
    expect(keyParts("Mod+KeyZ", false)[0]?.codes).toEqual([
      "ControlLeft",
      "ControlRight",
    ]);
  });
});
