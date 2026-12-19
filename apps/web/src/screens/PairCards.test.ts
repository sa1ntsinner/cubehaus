import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { pairAngle, pairPictureAt, pairRows } from "../f2l-cards";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import { texts } from "../text";
import { PairCards } from "./PairCards";

test("the four cards follow the active algorithm together", async () => {
  const data = await Promise.all(
    (pairRows[0] ?? []).map((c) => loadTrainerSet(c.set)),
  );
  const byId = new Map(data.flat().map((c) => [c.id, c]));
  for (const row of pairRows) {
    const first = byId.get(row[0]?.id ?? "");
    if (!first) throw Error("missing case");
    const html = renderToStaticMarkup(
      createElement(PairCards, {
        current: first,
        words: texts.en,
        onSelect: () => {},
      }),
    );
    const images = html.match(/<svg.*?<\/svg>/g);
    for (const [index, card] of row.entries()) {
      const c = byId.get(card.id);
      if (!c) throw Error(card.id);
      const expected = renderToStaticMarkup(
        createElement(SlotDiagram, {
          stickers: pairPictureAt(card, pairAngle(first)),
          mirrored: card.slot.endsWith("L"),
        }),
      );
      expect(images?.[index], card.id).toBe(expected);
    }
  }
  for (const words of [texts.ru, texts.en]) {
    const current = byId.get(pairRows[12]?.[3]?.id ?? "");
    if (!current) throw Error("missing case");
    const html = renderToStaticMarkup(
      createElement(PairCards, {
        current,
        words,
        onSelect: () => {},
      }),
    );
    expect(html).toContain('aria-label="F2L 13"');
    expect(html.match(/data-shape="slot"/g)).toHaveLength(4);
    expect(html.match(/data-mirrored/g)).toHaveLength(2);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/data-slot="br"[^>]+aria-pressed="true"/);
  }
});
