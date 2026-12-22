import { loadTrainerSet } from "@cubehaus/algs/trainer";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { pairAngle, pairPictureAt, pairRows } from "../f2l-cards";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import { texts } from "../text";
import { PairCards } from "./PairCards";

test("an open case stands large at its algorithm's angle over the four slots", async () => {
  const data = await Promise.all(
    (pairRows[0] ?? []).map((c) => loadTrainerSet(c.set)),
  );
  const byId = new Map(data.flat().map((c) => [c.id, c]));
  const drawn = (
    current: NonNullable<ReturnType<typeof byId.get>>,
    words = texts.en,
    quick = false,
  ) =>
    renderToStaticMarkup(
      createElement(PairCards, { current, words, quick, onSelect: () => {} }),
    );
  for (const card of pairRows.flat()) {
    const current = byId.get(card.id);
    if (!current) throw Error(card.id);
    const pictures = drawn(current).match(/<svg.*?<\/svg>/g);
    expect(pictures, card.id).toEqual([
      renderToStaticMarkup(
        createElement(SlotDiagram, {
          stickers: pairPictureAt(card, pairAngle(current)),
          mirrored: card.slot.endsWith("L"),
        }),
      ),
    ]);
  }
  for (const words of [texts.ru, texts.en]) {
    const current = byId.get(pairRows[12]?.[3]?.id ?? "");
    if (!current) throw Error("missing case");
    const html = drawn(current, words);
    expect(html).toContain('aria-label="F2L 13"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/data-slot="br"[^>]+aria-pressed="true"/);
    // Where a case is only chosen, each slot is its picture.
    const quick = drawn(current, words, true);
    expect(quick.match(/data-shape="slot"/g)).toHaveLength(4);
    expect(quick.match(/data-mirrored/g)).toHaveLength(2);
  }
});
