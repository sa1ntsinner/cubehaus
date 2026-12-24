import {
  baseSets,
  type Entry,
  familyId,
  type LayerSet,
  type LibrarySet,
  loadBase,
  loadLayer,
  metricsOf,
  type PasteMatch,
  type PasteRow,
  type PersonalSet,
  pasteAlgorithms,
} from "@cubehaus/algs/base";

/**
 * The paste screen's reading, done in the paste worker: each pasted line through the
 * algorithm base's reader (`pasteAlgorithms`), and for each case it names what the screen
 * needs to weigh the line against the base and the person's own pick. Lines go in small
 * runs, so the rows come back while the rest is still read.
 */
export type OwnRecord = { set: PersonalSet; caseId: string; moves: string };

export type ReadMatch = PasteMatch & {
  /** Moves in the slice turn metric, as the trainer counts them. */
  moveCount: number;
  /** How many ways (families) the base knows for the case, this one counted if new. */
  of: number;
  /** A way the base does not know for the case. */
  fresh: boolean;
  /** This spelling is a live choice or an alias of one. */
  known: boolean;
  /** Already among the person's own for the case. */
  mine: boolean;
  /** The estimated time of the case's current pick: the person's choice, else the base's main. */
  current: number | null;
  /** This execution is the case's current pick. */
  main: boolean;
};
type Read<R> = R extends PasteRow
  ? Omit<R, "matches"> & { text: string; matches: ReadMatch[] }
  : never;
export type ReadRow = Read<PasteRow>;

export type ReadRequest = {
  block: string;
  /** The person's picks, `set/caseId` to moves (`trainer.algs`). */
  choices: Readonly<Record<string, string>>;
  own: readonly OwnRecord[];
};

/** A run of lines read at once: small enough that the first rows show at once. */
export const RUN = 12;

const layers = new Map<LayerSet, ReturnType<typeof loadLayer>>();
async function entryOf(set: PersonalSet, caseId: string) {
  if (baseSets.includes(set as LibrarySet))
    return (await loadBase(set as LibrarySet)).byId(caseId);
  let layer = layers.get(set as LayerSet);
  if (!layer) {
    layer = loadLayer(set as LayerSet);
    layers.set(set as LayerSet, layer);
  }
  return (await layer).byId(caseId);
}

const live = (c: Entry) =>
  c.families.filter((f) => f.variants.some((v) => !v.retired));

/** A pasted line's own time, for a pick that is the person's own and not the base's. */
const timed = new Map<string, Promise<number | null>>();
function timeOf(set: PersonalSet, caseId: string, moves: string) {
  const key = `${set}/${caseId}/${moves}`;
  let found = timed.get(key);
  if (!found) {
    found = readAs(set, caseId, moves).then((match) => match?.seconds ?? null);
    timed.set(key, found);
  }
  return found;
}

/** What the paste says of these moves for that case. */
const readAs = async (set: PersonalSet, caseId: string, moves: string) =>
  (await pasteAlgorithms(moves))[0]?.matches.find(
    (m) => m.set === set && m.caseId === caseId,
  );

/** Seen from above, a case takes the turn before its moves into its picture. */
const FROM_ABOVE = /^((oh-)?(oll|pll)|ollcp|coll|cmll|zbll|two-)/;
/** The moves without that turn, nor one of the top at their end: what the case's list writes. */
const listed = (moves: string) =>
  moves
    .replace(/^(?:[Uy](?:2'?|')?\s+)+/, "")
    .replace(/(?:\s+U(?:2'?|')?)+$/, "");

async function weigh(
  read: PasteMatch,
  choices: ReadRequest["choices"],
  own: readonly OwnRecord[],
): Promise<ReadMatch> {
  let m = read;
  const c = await entryOf(m.set, m.caseId);
  const families = c ? live(c) : [];
  const variants = families.flatMap((f) =>
    f.variants.filter((v) => !v.retired),
  );
  const lookup = (moves: string) =>
    variants.find((v) => v.moves === moves) ??
    variants.find((v) => v.aliases?.some((a) => a.moves === moves));
  // The same line in the list but for that turn is the same algorithm: kept, it would
  // stand there twice.
  if (
    FROM_ABOVE.test(m.set) &&
    !lookup(m.moves) &&
    !own.some((o) => o.caseId === m.caseId && o.moves === m.moves)
  ) {
    const line = listed(m.moves);
    const same =
      variants.find((v) => listed(v.moves) === line) ??
      own.find(
        (o) =>
          o.set === m.set && o.caseId === m.caseId && listed(o.moves) === line,
      );
    // Its time and its place are that line's too, not those of the turn pasted with it.
    if (same) m = (await readAs(m.set, m.caseId, same.moves)) ?? m;
  }
  const known = lookup(m.moves);
  const id = familyId(m.moves, c);
  const fresh = !known && !families.some((f) => f.id === id);
  const saved = choices[`${m.set}/${m.caseId}`] ?? c?.preferred;
  const personal = (moves: string) =>
    own.some(
      (o) => o.set === m.set && o.caseId === m.caseId && o.moves === moves,
    );
  const mine = personal(m.moves);
  const chosen = saved && !personal(saved) ? lookup(saved) : undefined;
  const current =
    saved === undefined
      ? m.bestSeconds
      : (chosen?.seconds ??
        (await timeOf(m.set, m.caseId, saved)) ??
        m.bestSeconds);
  return {
    ...m,
    moveCount: metricsOf(m.moves).moves,
    of: families.length + (fresh ? 1 : 0),
    fresh,
    known: !!known,
    mine,
    current,
    main: saved === m.moves || (!mine && !!chosen && known === chosen),
  };
}

/** A line with nothing on it but a comment or spaces: not a row at all. */
export const blank = (text: string) =>
  (text.split("//", 1)[0] ?? "").trim() === "";

export async function readBlock(
  request: ReadRequest,
  send: (rows: ReadRow[], read: number, total: number) => void,
  stale: () => boolean,
) {
  const lines = request.block.split(/\r\n?|\n/);
  for (let from = 0; from < lines.length; from += RUN) {
    if (stale()) return;
    const run = lines.slice(from, from + RUN);
    const read = await pasteAlgorithms(run.join("\n"));
    const rows: ReadRow[] = [];
    for (const row of read) {
      const text = run[row.line - 1] ?? "";
      if (blank(text)) continue;
      const matches = await Promise.all(
        row.matches.map((m) => weigh(m, request.choices, request.own)),
      );
      rows.push({ ...row, line: row.line + from, text, matches } as ReadRow);
    }
    send(rows, Math.min(lines.length, from + RUN), lines.length);
  }
}

export type OwnAlg = OwnRecord & {
  auf: number;
  metrics: ReturnType<typeof metricsOf>;
};

/**
 * The person's own algorithms as the trainer shows them: each read again for its case,
 * which gives the U turns before it from the case's picture. One that no longer reads
 * as its case is left out.
 */
export async function ownAlgs(records: readonly OwnRecord[]) {
  const found: OwnAlg[] = [];
  for (const r of records) {
    const [row] = await pasteAlgorithms(r.moves);
    const m = row?.matches.find(
      (x) => x.set === r.set && x.caseId === r.caseId,
    );
    if (m) found.push({ ...r, auf: m.auf, metrics: metricsOf(r.moves) });
  }
  return found;
}
