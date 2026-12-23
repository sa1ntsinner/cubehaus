import { f2lKey, f2lState } from "@cubehaus/scramble/f2l-state";

/**
 * The 41 F2L cases under the numbers cubers know them by: 1 is `U R U' R'`, 4 is `R U R'`,
 * 37 is the pair in its slot with both pieces wrong. Read off the algorithms that two
 * public lists with this numbering give for each number (2026-12-22; they agree on all
 * 41), and kept here as case keys, so a number never moves when a default changes.
 * Ids never change either (they key stored progress).
 */
const NUMBERED: readonly {
  id: F2lWhere;
  en: string;
  ru: string;
  keys: readonly string[];
}[] = [
  {
    id: "basic",
    en: "Basic inserts",
    ru: "Простые вставки",
    keys: "0210 0101 0231 0120".split(" "),
  },
  {
    id: "top",
    en: "Both on top",
    ru: "Оба наверху",
    keys: (
      "0220 0131 0230 0121 0221 0130 0211 0100 0201 0110 " +
      "0200 0111 0010 0001 0020 0031 0030 0021 0000 0011"
    ).split(" "),
  },
  {
    id: "corner",
    en: "Corner in the slot",
    ru: "Угол в слоте",
    keys: "4000 4001 4100 4201 4101 4200".split(" "),
  },
  {
    id: "edge",
    en: "Edge in the slot",
    ru: "Ребро в слоте",
    keys: "0081 0080 0280 0180 0281 0181".split(" "),
  },
  {
    id: "slot",
    en: "Both in the slot",
    ru: "Оба в слоте",
    keys: "4081 4180 4280 4181 4281".split(" "),
  },
];

/** The four three-move inserts, then where the pair's two pieces are. */
export type F2lWhere = "basic" | "top" | "corner" | "edge" | "slot";

export type F2lSetId = "f2l" | "f2l-left" | "f2l-back" | "f2l-back-left";

const PREFIX: Record<F2lSetId, string> = {
  f2l: "f2l-",
  "f2l-left": "f2l-left-",
  "f2l-back": "f2l-back-",
  "f2l-back-left": "f2l-back-left-",
};

export type F2lPlace = {
  id: string;
  /** `F2L n`, n the case's number. */
  label: string;
};

export type F2lSection = {
  id: F2lWhere;
  en: string;
  ru: string;
  ids: string[];
};

// Left slots are stored as M reflections. To display the same physical
// case after a y rotation, first reflect the reference across the F/R
// diagonal. UFR stays put, UF swaps with UR, and UB with UL. The two
// side colours swap, so only a top edge changes flip. Re-anchor on U.
function storedKey(set: F2lSetId, key: string) {
  if (set !== "f2l-left" && set !== "f2l-back-left") return key;
  const s = f2lState(key);
  const top = s.edge < 4;
  const stored = f2lKey({
    corner: s.corner,
    twist: (3 - s.twist) % 3,
    edge: top ? (5 - s.edge) % 4 : s.edge,
    flip: top ? 1 - s.flip : s.flip,
  });
  if (!stored) throw new Error("Unexpected solved F2L case");
  return stored;
}

/** Numbers follow FR under rotation. Storage ids keep their original frame. */
export function f2lOrder(set: F2lSetId): F2lPlace[] {
  return f2lGroups(set)
    .flatMap((group) => group.ids)
    .map((id, i) => ({ id, label: `F2L ${i + 1}` }));
}

/** The cases in five groups, in the order of their numbers, for the list in Learn. */
export function f2lGroups(set: F2lSetId): F2lSection[] {
  return NUMBERED.map(({ keys, ...group }) => ({
    ...group,
    ids: keys.map((key) => `${PREFIX[set]}${storedKey(set, key)}`),
  }));
}
