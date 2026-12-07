import { isMacPlatform } from "./label";

/**
 * A small drawn keyboard for the key list (DESIGN.md section 18): the keys a command
 * uses are lit, and the keys of the row under the pointer or the keys stand in the ink;
 * a lit key under the pointer lights its rows in turn. Real proportions (a 15-unit main
 * block, the Mac's or a PC's bottom row), thin edges, no shading. It repeats what the list
 * says, so it is hidden from a screen reader.
 */
type Key = {
  code: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h?: number;
};

const P = 100; // one key unit in the drawing
const letters = (row: string, codes = row.split("").map((c) => `Key${c}`)) =>
  codes.map((code, i) => ({ code, label: row[i] ?? "" }));

function rows(mac: boolean): Key[] {
  const keys: Key[] = [];
  const run = (
    y: number,
    items: { code: string; label: string; w?: number; h?: number }[],
    x0 = 0,
  ) => {
    let x = x0;
    for (const { code, label, w = 1, h } of items) {
      keys.push({ code, label, x, y, w, ...(h ? { h } : {}) });
      x += w;
    }
  };
  const fw = 14 / 12;
  run(0, [
    { code: "Escape", label: "esc", w: 1, h: 0.62 },
    ...Array.from({ length: 12 }, (_, i) => ({
      code: `F${i + 1}`,
      label: `F${i + 1}`,
      w: fw,
      h: 0.62,
    })),
  ]);
  const y1 = 0.72;
  run(y1, [
    { code: "Backquote", label: "`" },
    ...Array.from({ length: 10 }, (_, i) => ({
      code: `Digit${(i + 1) % 10}`,
      label: String((i + 1) % 10),
    })),
    { code: "Minus", label: "-" },
    { code: "Equal", label: "=" },
    { code: "Backspace", label: mac ? "delete" : "backspace", w: 2 },
  ]);
  run(y1 + 1, [
    { code: "Tab", label: "tab", w: 1.5 },
    ...letters("QWERTYUIOP"),
    { code: "BracketLeft", label: "[" },
    { code: "BracketRight", label: "]" },
    { code: "Backslash", label: "\\", w: 1.5 },
  ]);
  run(y1 + 2, [
    { code: "CapsLock", label: "caps", w: 1.75 },
    ...letters("ASDFGHJKL"),
    { code: "Semicolon", label: ";" },
    { code: "Quote", label: "'" },
    { code: "Enter", label: mac ? "return" : "enter", w: 2.25 },
  ]);
  run(y1 + 3, [
    { code: "ShiftLeft", label: mac ? "⇧" : "shift", w: 2.25 },
    ...letters("ZXCVBNM"),
    { code: "Comma", label: "," },
    { code: "Period", label: "." },
    { code: "Slash", label: "/" },
    { code: "ShiftRight", label: mac ? "⇧" : "shift", w: 2.75 },
  ]);
  const y5 = y1 + 4;
  run(
    y5,
    mac
      ? [
          { code: "Fn", label: "fn" },
          { code: "ControlLeft", label: "⌃" },
          { code: "AltLeft", label: "⌥" },
          { code: "MetaLeft", label: "⌘", w: 1.25 },
          { code: "Space", label: "", w: 4.5 },
          { code: "MetaRight", label: "⌘", w: 1.25 },
          { code: "AltRight", label: "⌥" },
        ]
      : [
          { code: "ControlLeft", label: "Ctrl", w: 1.25 },
          { code: "MetaLeft", label: "Win", w: 1.25 },
          { code: "AltLeft", label: "Alt", w: 1.25 },
          { code: "Space", label: "", w: 4.75 },
          { code: "AltRight", label: "Alt", w: 1.25 },
          { code: "ContextMenu", label: "≡" },
          { code: "ControlRight", label: "Ctrl", w: 1.25 },
        ],
  );
  keys.push(
    { code: "ArrowLeft", label: "←", x: 12, y: y5 + 0.5, w: 1, h: 0.5 },
    { code: "ArrowUp", label: "↑", x: 13, y: y5, w: 1, h: 0.5 },
    { code: "ArrowDown", label: "↓", x: 13, y: y5 + 0.5, w: 1, h: 0.5 },
    { code: "ArrowRight", label: "→", x: 14, y: y5 + 0.5, w: 1, h: 0.5 },
  );
  return keys;
}

export function Keyboard({
  used,
  hot,
  onPoint,
}: {
  /** Keys some shown command uses. */
  used: ReadonlySet<string>;
  /** Keys of the row under the pointer or the keys. */
  hot: ReadonlySet<string>;
  /** A lit key under the pointer, or none. */
  onPoint: (code: string | null) => void;
}) {
  const mac = isMacPlatform();
  const keys = rows(mac);
  const height = (0.72 + 5) * P;
  return (
    <svg
      data-part="keys-board"
      viewBox={`0 0 ${15 * P} ${height}`}
      aria-hidden="true"
      onPointerLeave={() => onPoint(null)}
    >
      {keys.map((key) => {
        const state = hot.has(key.code)
          ? "hot"
          : used.has(key.code)
            ? "used"
            : "off";
        const h = (key.h ?? 1) * P;
        const half = (key.h ?? 1) < 0.7;
        return (
          <g
            key={key.code}
            data-key={key.code}
            data-state={state}
            onPointerEnter={() => onPoint(state === "off" ? null : key.code)}
          >
            <rect
              x={key.x * P + 5}
              y={key.y * P + 5}
              width={key.w * P - 10}
              height={h - 10}
              rx={half ? 9 : 13}
            />
            {key.label && (
              <text
                x={key.x * P + (key.w * P) / 2}
                y={key.y * P + h / 2}
                dominantBaseline="central"
                textAnchor="middle"
                data-size={half || key.label.length > 2 ? "small" : undefined}
              >
                {key.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
