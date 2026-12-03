import type { Face } from "@cubehaus/cube";
import { CORNER_NAMES, EDGE_NAMES, placeFaces } from "@cubehaus/cube/pieces";
import { Swatch } from "./shared";
import type { TrainerWords } from "./words";

export type Placed = { place: number | null; facing: Face | null };

/**
 * Where each place stands in a layer seen from above, the front at the bottom: row and
 * column of a 3 × 3 grid, whose four edges carry the colours of the sides they face. A corner can be in the top or the bottom layer, an edge that
 * is not the cross's in the top or the middle one.
 */
const LAYERS = {
  corner: [
    { layer: "top", cells: { 2: [0, 0], 3: [0, 2], 1: [2, 0], 0: [2, 2] } },
    { layer: "bottom", cells: { 6: [0, 0], 7: [0, 2], 5: [2, 0], 4: [2, 2] } },
  ],
  edge: [
    { layer: "top", cells: { 2: [0, 1], 3: [1, 0], 1: [1, 2], 0: [2, 1] } },
    {
      layer: "middle",
      cells: { 11: [0, 0], 10: [0, 2], 9: [2, 0], 8: [2, 2] },
    },
  ],
} as const;

/**
 * A place on the cube, chosen on drawings of its layers, then the way one sticker of the
 * piece faces. After the answer the right place is marked (`right`).
 */
export function PlacePicker({
  kind,
  value,
  onChange,
  faces,
  colour,
  t,
  right,
}: {
  kind: "corner" | "edge";
  value: Placed;
  onChange(next: Placed): void;
  /** The colour of each face as the cube is held. */
  faces: Readonly<Record<Face, Face>>;
  /** The piece's colour whose facing is asked, as a held face's letter. */
  colour: Face;
  t: TrainerWords;
  /** Once answered: where it is, and nothing can be changed. */
  right?: { place: number; facing: Face } | undefined;
}) {
  const names = kind === "corner" ? CORNER_NAMES : EDGE_NAMES;
  const done = right !== undefined;
  return (
    <div data-part="tr-picker" data-kind={kind} data-done={done || undefined}>
      <div data-part="tr-layers">
        {LAYERS[kind].map(({ layer, cells }) => (
          <fieldset
            key={layer}
            data-part="tr-layer"
            aria-label={`${kind === "corner" ? t.p.corner : t.p.edge}: ${t.p.layer[layer]}`}
          >
            <div
              data-part="tr-grid"
              style={{
                borderColor: (["B", "R", "F", "L"] as const)
                  .map((side) => `var(--pz-${faces[side]})`)
                  .join(" "),
              }}
            >
              {Object.entries(cells).map(([index, [row, col]]) => {
                const place = Number(index);
                const chosen = value.place === place;
                return (
                  <button
                    key={index}
                    type="button"
                    data-action="tr-place"
                    data-place={names[place]}
                    aria-pressed={chosen}
                    aria-label={t.p.place(
                      t.p.layer[layer],
                      names[place] as string,
                    )}
                    data-right={done && right.place === place ? "" : undefined}
                    data-wrong={
                      done && chosen && right.place !== place ? "" : undefined
                    }
                    disabled={done}
                    style={{ gridRow: row + 1, gridColumn: col + 1 }}
                    onClick={() =>
                      onChange({
                        place,
                        facing: chosen ? value.facing : null,
                      })
                    }
                  />
                );
              })}
              {layer !== "middle" && (
                <span
                  data-part="tr-centre"
                  style={{ gridRow: 2, gridColumn: 2 }}
                >
                  <Swatch face={faces[layer === "top" ? "U" : "D"]} />
                </span>
              )}
            </div>
            <span data-part="tr-layer-name" aria-hidden="true">
              {t.p.layerShort[layer]}
            </span>
          </fieldset>
        ))}
      </div>
      {value.place !== null && (
        <fieldset
          data-part="tr-facing"
          aria-label={t.p.faces(t.colour[faces[colour]])}
        >
          <span data-part="tr-facing-ask" aria-hidden="true">
            <Swatch face={faces[colour]} />
          </span>
          {placeFaces(kind, value.place).map((face) => (
            <button
              key={face}
              type="button"
              data-action="tr-face"
              data-face={face}
              aria-pressed={value.facing === face}
              aria-label={t.p.facing[face]}
              data-right={
                done && right.place === value.place && right.facing === face
                  ? ""
                  : undefined
              }
              disabled={done}
              onClick={() => onChange({ ...value, facing: face })}
            >
              {face}
            </button>
          ))}
        </fieldset>
      )}
    </div>
  );
}
