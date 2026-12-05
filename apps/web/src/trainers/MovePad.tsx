/**
 * Move keys for a touch screen, in the reconstruction editor's form: a face writes a
 * turn, ′ and 2 change the last one, the last key takes it back.
 */
const FACES = ["R", "U", "F", "L", "D", "B"] as const;

export function padPress(text: string, key: string): string {
  const moves = text.trim().split(/\s+/).filter(Boolean);
  if (key === "erase") return moves.slice(0, -1).join(" ");
  const last = moves.at(-1);
  if (key === "'" || key === "2") {
    if (!last) return text;
    const face = last[0] as string;
    const now = last.slice(1);
    moves[moves.length - 1] = `${face}${now === key ? "" : key}`;
    return moves.join(" ");
  }
  return [...moves, key].join(" ");
}

export function MovePad({
  label,
  prime,
  erase,
  onKey,
}: {
  label: string;
  prime: string;
  erase: string;
  onKey(key: string): void;
}) {
  const key = (value: string) => ({
    type: "button" as const,
    "data-key": value,
    // The field keeps the focus: the keys only write.
    onPointerDown: (down: { preventDefault(): void }) => down.preventDefault(),
    onClick: () => onKey(value),
  });
  return (
    <fieldset data-part="tr-pad" aria-label={label}>
      {FACES.map((face) => (
        <button key={face} {...key(face)}>
          {face}
        </button>
      ))}
      <button {...key("'")} data-kind="prime" aria-label={prime}>
        ′
      </button>
      <button {...key("2")} data-kind="double">
        2
      </button>
      <button {...key("erase")} aria-label={erase}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 6.5h10.5a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H9L3.5 12z" />
          <path d="m12 10 4 4m0-4-4 4" />
        </svg>
      </button>
    </fieldset>
  );
}
