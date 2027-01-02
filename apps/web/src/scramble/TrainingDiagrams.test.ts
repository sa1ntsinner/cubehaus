import { loadTrainerSet, pictureOf, pllArrows } from "@cubehaus/algs/trainer";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ArrowLine } from "./TrainingDiagrams";

type Point = { x: number; y: number };

/** How near a point comes to one side of another arrow, including the ends. */
function distance(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

test("PLL arrowheads stay on their stickers, clear of seams and other arrows", async () => {
  for (const c of await loadTrainerSet("pll")) {
    const outlines = pllArrows(pictureOf(c)).map((arrow) => {
      const svg = renderToStaticMarkup(createElement(ArrowLine, { arrow }));
      const shapes = [...svg.matchAll(/<polygon points="([^"]+)"/g)];
      expect(shapes, c.label).toHaveLength(1);
      const points = (shapes[0]?.[1] ?? "").split(" ").map((pair) => {
        const [x, y] = pair.split(",").map(Number);
        if (x === undefined || y === undefined) throw Error(pair);
        return { x, y };
      });
      const tail = arrow.both ? 5 : 2;
      expect(points, c.label).toHaveLength(tail + 5);
      for (const [i, { x, y }] of points.entries()) {
        const sticker = i < tail ? arrow.from : arrow.to;
        expect(Math.abs(x - 1.5 - (sticker % 3)), c.label).toBeLessThan(0.41);
        expect(
          Math.abs(y - 1.5 - Math.floor(sticker / 3)),
          c.label,
        ).toBeLessThan(0.41);
      }
      return points;
    });
    // Shafts may cross, but the vertices of either head must stay apart.
    for (const outline of outlines) {
      for (const other of outlines) {
        if (other === outline) continue;
        const gaps = outline.flatMap((p) =>
          other.map((a, i) =>
            distance(p, a, other[(i + 1) % other.length] as Point),
          ),
        );
        expect(Math.min(...gaps), c.label).toBeGreaterThan(0.08);
      }
    }
  }
});
