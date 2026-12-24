// How a binding is written on screen (DESIGN.md sections 8 and 18): by what is printed
// on the key, with the Mac's modifier signs on a Mac and their names elsewhere.

const keys: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  BracketLeft: "[",
  BracketRight: "]",
  Backspace: "⌫",
  Delete: "Del",
  Escape: "Esc",
  Slash: "/",
  Comma: ",",
  Period: ".",
  Equal: "=",
  Minus: "-",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num -",
  Space: "Space",
  Enter: "Enter",
  ContextMenu: "Menu",
};

// Russian keyboards print these in Russian or not at all; Enter, Esc, Del, Home and End
// stay as on the keycaps.
const russianKeys: Record<string, string> = {
  Space: "Пробел",
  ContextMenu: "Меню",
};

// Keys whose shifted character is what a person looks for.
const shifted: Record<string, string> = { Slash: "?", Equal: "+" };

const mac: Record<string, string> = {
  Mod: "⌘",
  Meta: "⌘",
  Ctrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
};
const other: Record<string, string> = {
  Mod: "Ctrl",
  Meta: "Win",
  Ctrl: "Ctrl",
  Alt: "Alt",
  Shift: "Shift",
};

const sideNames = {
  en: { Left: "Left", Right: "Right" },
  ru: { Left: "Левый", Right: "Правый" },
};

function keyName(code: string, language: "en" | "ru"): string {
  const match = /^(Control|Alt|Shift|Meta)(Left|Right)$/.exec(code);
  if (match) {
    const [, name, side] = match;
    const label = name === "Control" ? "Ctrl" : name === "Meta" ? "Meta" : name;
    return `${sideNames[language][side as "Left" | "Right"]} ${label}`;
  }
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1] as string;
  const digit = /^Digit(\d)$/.exec(code);
  if (digit) return digit[1] as string;
  return (
    (language === "ru" ? russianKeys[code] : undefined) ?? keys[code] ?? code
  );
}

export function keyLabel(
  binding: string,
  isMac: boolean,
  language: "en" | "ru" = "en",
): string {
  const parts = binding.split("+");
  const code = parts.pop() as string;
  if (parts.length === 1 && parts[0] === "Shift" && shifted[code])
    return shifted[code];
  const names = isMac ? mac : other;
  const modifiers = parts.map((part) => names[part] ?? part);
  const key = keyName(code, language);
  return isMac ? modifiers.join("") + key : [...modifiers, key].join("+");
}

/** One keycap of a binding: what is printed on it, and the physical keys it stands for. */
export type KeyPart = {
  label: string;
  /** `KeyboardEvent.code` values this cap is (a modifier is either side). */
  codes: readonly string[];
  /** A cap wider than a letter's: Space, and words such as Enter or Left Ctrl. */
  wide?: "space" | "word";
};

const modifierCodes: Record<string, (mac: boolean) => string[]> = {
  Mod: (mac) =>
    mac ? ["MetaLeft", "MetaRight"] : ["ControlLeft", "ControlRight"],
  Meta: () => ["MetaLeft", "MetaRight"],
  Ctrl: () => ["ControlLeft", "ControlRight"],
  Alt: () => ["AltLeft", "AltRight"],
  Shift: () => ["ShiftLeft", "ShiftRight"],
};

/**
 * A binding as keycaps (DESIGN.md section 18): one cap per key, the Mac's signs on a Mac
 * (⌘ ⌥ ⇧ ⌃) and their names elsewhere (Ctrl Alt Shift), the shifted character where that
 * is what a person looks for (`?`), Space as a wide cap. `keyLabel` writes the same
 * binding as one string.
 */
export function keyParts(
  binding: string,
  isMac: boolean,
  language: "en" | "ru" = "en",
): KeyPart[] {
  const parts = binding.split("+");
  const code = parts.pop() as string;
  if (parts.length === 1 && parts[0] === "Shift" && shifted[code])
    return [{ label: shifted[code], codes: ["ShiftLeft", code] }];
  const names = isMac ? mac : other;
  const caps: KeyPart[] = parts.map((part) => {
    const label = names[part] ?? part;
    return {
      label,
      codes: modifierCodes[part]?.(isMac) ?? [part],
      ...(label.length > 2 ? { wide: "word" as const } : {}),
    };
  });
  // A run of digits on one row of the list (sessions 1–9): one cap, every digit's key.
  const run = /^Digit(\d)-(\d)$/.exec(code);
  if (run) {
    const [from, to] = [Number(run[1]), Number(run[2])];
    caps.push({
      label: `${from}–${to}`,
      codes: Array.from(
        { length: to - from + 1 },
        (_, i) => `Digit${from + i}`,
      ),
    });
    return caps;
  }
  const label = keyName(code, language);
  caps.push({
    label,
    codes: [code],
    ...(code === "Space"
      ? { wide: "space" as const }
      : label.length > 2
        ? { wide: "word" as const }
        : {}),
  });
  return caps;
}

export const isMacPlatform = (): boolean =>
  /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "");
