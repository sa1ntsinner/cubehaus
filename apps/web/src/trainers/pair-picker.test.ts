import { loadBase, pairSets } from "@cubehaus/algs/base";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { pairRows } from "../f2l-cards";
import { knowledge } from "../learn/know";
import {
  editCards,
  filterGroups,
  PickerSheet,
  readPick,
  writePick,
} from "./CasePicker";
import { pairGroups } from "./pair-picker";
import { trainerWords } from "./words";

test("clearing a selection does not smuggle the first card into the next selection", () => {
  const before = new Set(["a", "b"]);
  const empty = editCards(before, ["a", "b"], false);
  expect(empty.size).toBe(0);
  expect(editCards(empty, ["c"], true)).toEqual(new Set(["c"]));
  expect(before.size).toBe(2);
});

test("old slot selections and mixed open positions survive regrouping and saving", async () => {
  const groups = await Promise.all(
    Object.entries(pairSets).map(async ([slot, set]) => ({
      id: slot,
      name: slot,
      cases: (await loadBase(set)).cases.map((c) => ({
        id: c.id,
        label: c.label,
      })),
    })),
  );
  const display = pairGroups(groups, "Open slots");
  const all = display.flatMap((g) => g.cases.map((c) => c.id));
  expect(new Set(all).size).toBe(668);
  expect(all.length).toBe(668);
  const old = readPick("g:FR g:BL", groups);
  expect(old.size).toBe(334);
  const row = display[0]?.rows?.[12];
  expect(row?.label).toBe("F2L 13");
  expect(row?.cards.filter((c) => old.has(c.id)).map((c) => c.label)).toEqual([
    "FR",
    "BL",
  ]);
  const next = editCards(old, row?.cards.map((c) => c.id) ?? [], true);
  expect(readPick(writePick(next, groups), groups)).toEqual(next);
  expect(next.size).toBe(336);
});

test.each(["ru", "en"] as const)(
  "the %s picker renders 41 numbered groups of four independent controls",
  (language) => {
    const groups = pairGroups(
      ["FL", "FR", "BL", "BR"].map((slot) => ({
        id: slot,
        name: slot,
        cases: pairRows.flatMap((row) => row.filter((c) => c.slot === slot)),
      })),
      "open",
    );
    const words = trainerWords[language].picker;
    const html = renderToStaticMarkup(
      createElement(PickerSheet, {
        title: "F2L",
        words,
        groups,
        know: knowledge([]),
        chosen: new Set([pairRows[0]?.[0]?.id ?? ""]),
        count: 1,
        total: 164,
        back: "F2L",
        onChange: () => {},
        onClose: () => {},
      }),
    );
    expect(html.match(/data-part="pair-row"/g)).toHaveLength(41);
    expect(html.match(/data-action="pick-case"/g)).toHaveLength(164);
    expect(html).toContain('aria-label="F2L 41, BR, ');
    expect(html).toMatch(/aria-pressed="mixed"[^>]*>F2L</);
  },
);

test("search keeps a whole F2L row, its heading and its four distinct slots", () => {
  const rows = ["F2L 1", "F2L 12", "F2L 13"].map((label, i) => ({
    label,
    heading: i === 0 ? "Connected" : undefined,
    cards: ["FR", "FL", "BR", "BL"].map((slot) => ({
      label: slot,
      id: label + slot,
    })),
  }));
  const groups = [
    { id: "basic", name: "F2L", rows, cases: rows.flatMap((r) => r.cards) },
  ];
  const match = filterGroups(groups, "  f2l12 ");
  expect(match[0]?.cases).toEqual(rows[1]?.cards);
  expect(match[0]?.rows?.[0]?.heading).toBe("Connected");
  expect(filterGroups(groups, "connected")[0]?.cases).toHaveLength(12);
  expect(filterGroups(groups, "missing")).toEqual([]);
  expect(filterGroups(groups, " ")).toBe(groups);
  expect(
    filterGroups(
      [
        {
          id: "a",
          name: "Треугольники",
          cases: [
            { id: "a", label: "Ua" },
            { id: "b", label: "Ub" },
          ],
        },
      ],
      "ua",
    )[0]?.cases,
  ).toHaveLength(1);
});
