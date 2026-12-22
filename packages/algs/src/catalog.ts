import type { Slot } from "@cubehaus/cube/pieces";
import type { LibrarySet } from "./execution";
import type { TrainerCaseData } from "./types";

export type Variant = {
  moves: string;
  auf: number;
  htm: number;
  stm: number;
  qtm: number;
  regrips: number;
  seconds: number;
  generators: string[];
  source:
    | "catalogue"
    | "pair-paths"
    | "tracker"
    | `list${number}`
    | "own"
    | "cc0"
    | "search"
    | "regrip"
    | "personal"
    | "offset"
    /** Used in recorded solves (sources/solves.json), on no list. */
    | "solves";
  retired: boolean;
  requires: Slot[];
  // Turns from the canonical pair letters to this execution.
  setup?: number;
  /** A verified alternative to undoing the writing, at its own angle. */
  setupMoves?: string;
  /** Former choices for this execution, including the original search inputs. */
  aliases?: Pick<Variant, "moves" | "auf" | "source" | "sourceRank">[];
  /** Best position within the reference list for this execution. */
  sourceRank?: number;
  /** A direct observation of this execution, including an equivalent writing. */
  listed?: boolean;
  comparison?: { plain: string; auf: number; savedSeconds: number };
  keyhole?: Slot;
  offset?: string;
  restore?: string;
  crossLeaves?: boolean;
  preservesEO?: boolean;
  partner?: { piece: string; faces: string };
  pseudo?: { piece: string; faces: string };
};
export type Family = {
  sourceCount?: number;
  /** Listed in the trusted F2L reference. Breaks ties without adding a vote. */
  trusted?: boolean;
  id: string;
  canonicalId?: string;
  variants: Variant[];
};
export type Entry = {
  id: string;
  key: string;
  label: string;
  state: string;
  tags: string[];
  recognition?: {
    crossColour: string;
    cornerUp: boolean;
    edgeUp: boolean;
    visible: string[];
  };
  recognise: TrainerCaseData["recognise"];
  preferred: string;
  /** Fixed layer picture. Changing the default must not change saved AUFs. */
  pictureMoves?: string;
  setups?: string[];
  families: Family[];
  related?: string[];
  mirror?: string;
  inverse?: string[];
  probability?: number;
};
export type Catalogue = {
  set: LibrarySet;
  puzzle: number;
  expected: number;
  stage: string;
  name: string;
  goal: string;
  parent?: LibrarySet;
  enumeration: string;
  verified: string;
  cases: Entry[];
};

export function index(data: Catalogue) {
  const ids = new Map(data.cases.map((c) => [c.id, c]));
  const keys = new Map(data.cases.map((c) => [c.key, c]));
  const tags = new Map<string, Entry[]>();
  for (const c of data.cases)
    for (const tag of c.tags) {
      const group = tags.get(tag) ?? [];
      group.push(c);
      tags.set(tag, group);
    }
  return {
    ...data,
    byId: (id: string) => ids.get(id),
    byKey: (key: string) => keys.get(key),
    byTag: (tag: string) => tags.get(tag) ?? [],
  };
}
