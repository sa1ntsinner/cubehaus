/**
 * The last layer as it is seen without turning the cube: the top face and the top rows of
 * the front and the right, from above the corner they share. `view` is 15 letters
 * (`@cubehaus/algs` recognition.ts): the top row by row from the back left, the front's
 * row left to right, the right's row left to right; `x` is a sticker that says nothing.
 * Only the top layer is drawn: the rest of the cube is not part of the question.
 */
export function SideView({
  view,
  faces,
  label,
}: {
  view: string;
  /** The colour of each face as the person holds the cube (`holdingFaces`). */
  faces?: Readonly<Record<string, string>> | undefined;
  /** What a screen reader says; without one the picture is passed over. */
  label?: string | undefined;
}) {
  // x to the right, y up, z toward the front; the layer spans 0–3 across and 2–3 up.
  const cos = Math.cos(Math.PI / 6);
  const project = (x: number, y: number, z: number) =>
    [(x - z) * cos, (x + z) / 2 - y] as const;
  type Corner = readonly [number, number, number];
  const cells: { at: number; corners: Corner[] }[] = [];
  for (let i = 0; i < 9; i++) {
    const r = Math.floor(i / 3);
    const c = i % 3;
    cells.push({
      at: i,
      corners: [
        [c, 3, r],
        [c + 1, 3, r],
        [c + 1, 3, r + 1],
        [c, 3, r + 1],
      ],
    });
  }
  for (let c = 0; c < 3; c++) {
    cells.push({
      at: 9 + c,
      corners: [
        [c, 3, 3],
        [c + 1, 3, 3],
        [c + 1, 2, 3],
        [c, 2, 3],
      ],
    });
    cells.push({
      at: 12 + c,
      corners: [
        [3, 3, 3 - c],
        [3, 3, 2 - c],
        [3, 2, 2 - c],
        [3, 2, 3 - c],
      ],
    });
  }
  const inset = 0.86;
  const points = (corners: Corner[]) => {
    const flat = corners.map(([x, y, z]) => project(x, y, z));
    const cx = flat.reduce((sum, [px]) => sum + px, 0) / 4;
    const cy = flat.reduce((sum, [, py]) => sum + py, 0) / 4;
    return flat
      .map(
        ([px, py]) =>
          `${(cx + (px - cx) * inset).toFixed(3)},${(cy + (py - cy) * inset).toFixed(3)}`,
      )
      .join(" ");
  };
  const fill = (letter: string | undefined) =>
    !letter || letter === "x"
      ? "var(--pz-grey)"
      : `var(--pz-${faces?.[letter] ?? letter})`;
  const [left] = project(0, 3, 3);
  const [right] = project(3, 3, 0);
  const [, top] = project(0, 3, 0);
  const [, bottom] = project(3, 2, 3);
  const pad = 0.1;
  return (
    <svg
      data-part="side-view"
      viewBox={`${left - pad} ${top - pad} ${right - left + 2 * pad} ${bottom - top + 2 * pad}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <polygon
        points={(
          [
            [0, 3, 0],
            [3, 3, 0],
            [3, 2, 0],
            [3, 2, 3],
            [0, 2, 3],
            [0, 3, 3],
          ] as const
        )
          .map(([x, y, z]) => project(x, y, z).join(","))
          .join(" ")}
        fill="var(--pz-body)"
        stroke="var(--pz-body)"
        strokeWidth={0.16}
        strokeLinejoin="round"
      />
      {cells.map((cell) => {
        const colour = fill(view[cell.at]);
        return (
          <polygon
            key={cell.at}
            data-letter={view[cell.at]}
            points={points(cell.corners)}
            fill={colour}
            stroke={colour}
            strokeWidth={0.1}
            strokeLinejoin="round"
          />
        );
      })}
    </svg>
  );
}
