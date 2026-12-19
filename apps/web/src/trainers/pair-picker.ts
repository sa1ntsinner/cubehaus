import { pairSections } from "../catalogue";
import { pairRow } from "../f2l-cards";
import type { PickGroup } from "./CasePicker";

// Saved picks use the old slot groups, including the open positions.
// Only the view is transposed. Each id must occur exactly once.
export function pairGroups(
  groups: readonly PickGroup[],
  openLabel: string,
  ru = false,
): PickGroup[] {
  if (!groups.length) return [];
  const cards = new Map(
    groups.flatMap((g) => g.cases.map((c) => [c.id, c] as const)),
  );
  const rows = (pairSections("f2l", ru) ?? []).flatMap((section) =>
    section.ids.flatMap((id, index) => {
      const row = pairRow(id);
      if (!row) return [];
      const items = row.flatMap(({ id, slot }) => {
        const card = cards.get(id);
        return card ? [{ ...card, label: slot }] : [];
      });
      return items.length
        ? [
            {
              label: row[0]?.label ?? id,
              cards: items,
              heading: index === 0 ? section.name : undefined,
            },
          ]
        : [];
    }),
  );
  const rest = groups.flatMap((g) => {
    if (!g.cases.some((c) => pairRow(c.id))) return [g];
    const cases = g.cases.filter((c) => !pairRow(c.id));
    return cases.length
      ? [{ ...g, name: `${openLabel} · ${g.id}`, cases }]
      : [];
  });
  return [
    { id: "basic", name: "F2L", rows, cases: rows.flatMap((row) => row.cards) },
    ...rest,
  ];
}
