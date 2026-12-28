import {
  type CrossColour,
  drillEvidence,
  effectiveMs,
  eventInfo,
  resultValue,
  type Solve,
} from "@cubehaus/core";
import type { ProgressScope, ProgressSeries, Store } from "@cubehaus/storage";
import { mainKind } from "../event-solves";

type Series = Pick<
  Store["solves"],
  "atRows" | "colourSeries" | "scopedScrambles" | "scopedSeries" | "splitSeries"
>;

/** Solves asked for by their rows in one read. */
const ROWS = 500;

/**
 * What Progress, the bests and the profile read, with the waiting solves in it as if they
 * were stored. A waiting solve has no row yet: it goes by a number under zero.
 */
export function withWaitingSeries(
  { solves }: Store,
  shown: () => Iterable<Solve>,
): Series {
  const rowOf = new Map<string, number>();
  const idAt = new Map<number, string>();
  const numbered = ({ id }: Solve) => {
    const known = rowOf.get(id);
    if (known !== undefined) return known;
    const row = -1 - rowOf.size;
    rowOf.set(id, row);
    idAt.set(row, id);
    return row;
  };

  async function read(scope: ProgressScope) {
    const stored = await solves.scopedSeries(scope);
    const places = new Map(
      Object.entries(stored.sessionIds ?? {}).map(([no, id]) => [
        id,
        Number(no),
      ]),
    );
    const waiting = [...shown()]
      .filter(
        ({ event, sessionId }) =>
          event === scope.event && places.has(sessionId),
      )
      .sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1));
    if (!waiting.length) return { stored, waiting, all: stored };
    // Where each comes from: a stored one's place, or a waiting one's under zero. No two
    // solves are timed at one moment; were they, the stored one comes first.
    const from: number[] = [];
    let next = 0;
    for (const [i, { startedAt }] of waiting.entries()) {
      while (
        next < stored.startedAt.length &&
        (stored.startedAt[next] as number) <= startedAt
      )
        from.push(next++);
      from.push(-1 - i);
    }
    while (next < stored.startedAt.length) from.push(next++);
    const column = (
      kept: Float64Array | undefined,
      own: (solve: Solve) => number,
    ) =>
      Float64Array.from(from, (i) =>
        i < 0 ? own(waiting[-1 - i] as Solve) : (kept?.[i] ?? 0),
      );
    const timed = eventInfo(scope.event).kind === "time";
    const session = column(
      stored.session,
      ({ sessionId }) => places.get(sessionId) as number,
    );
    const drill =
      scope.event === "333"
        ? drillsWith(stored.drill, from, waiting, session)
        : undefined;
    const all: ProgressSeries = {
      values: column(stored.values, timed ? effectiveMs : resultValue),
      startedAt: column(stored.startedAt, ({ startedAt }) => startedAt),
      ...(timed && {
        plus2: column(stored.plus2, ({ plus2 }) => plus2),
        inspectionMs: column(
          stored.inspectionMs,
          ({ inspectionMs }) => inspectionMs ?? -1,
        ),
      }),
      session,
      ...(stored.sessionIds && { sessionIds: stored.sessionIds }),
      row: column(stored.row, numbered),
      ...(drill && { drill }),
    };
    return { stored, waiting, all };
  }

  async function atRows(rows: readonly number[]): Promise<Solve[]> {
    const ids = new Set(rows.flatMap((row) => idAt.get(row) ?? []));
    if (!ids.size) return solves.atRows(rows);
    const found = new Map<number, Solve>();
    for (const solve of shown())
      if (ids.has(solve.id)) found.set(rowOf.get(solve.id) as number, solve);
    // One stored since is asked for by its name.
    for (const id of ids) {
      const row = rowOf.get(id) as number;
      const solve = found.has(row) ? undefined : await solves.get(id);
      if (solve) found.set(row, solve);
    }
    const kept = rows.filter((row) => row > 0);
    for (const [i, solve] of (await solves.atRows(kept)).entries())
      found.set(kept[i] as number, solve);
    return rows.flatMap((row) => found.get(row) ?? []);
  }

  /**
   * The solves of a scope that Progress takes the times of, from the first that `of` picks
   * among the waiting ones. `before`: how many of what the store answered come before them.
   */
  async function tail<T>(
    scope: ProgressScope,
    of: (solve: Solve) => T | undefined,
  ): Promise<{ picked: T[]; before(stored: number): number } | null> {
    const { stored, waiting, all } = await read(scope);
    if (!waiting.some((solve) => of(solve) !== undefined)) {
      if (mainKind(stored) === mainKind(all)) return null;
    }
    const wanted = mainKind(all) === "drill" ? 1 : 0;
    const rows = Array.from(all.row ?? []);
    const kept = rows.filter((_, i) => (all.drill?.[i] ?? 0) === wanted);
    // Most of them are of the other kind now: the store left out the wrong ones.
    const whole =
      stored.values.length > 0 && mainKind(stored) !== mainKind(all);
    const own = new Set(
      waiting.filter((solve) => of(solve) !== undefined).map(numbered),
    );
    const first = whole ? 0 : kept.findIndex((row) => own.has(row));
    if (first < 0) return null;
    const picked: T[] = [];
    let known = 0;
    for (let i = first; i < kept.length; i += ROWS) {
      const part = kept.slice(i, i + ROWS);
      for (const solve of await atRows(part)) {
        const value = of(solve);
        if (value === undefined) continue;
        picked.push(value);
        if (!own.has(rowOf.get(solve.id) ?? 0)) known++;
      }
    }
    return { picked, before: (n) => (whole ? 0 : Math.max(0, n - known)) };
  }

  return {
    scopedSeries: async (scope) => (await read(scope)).all,
    atRows,
    async scopedScrambles(scope, signal) {
      const [answer, { waiting, all }] = [
        await solves.scopedScrambles(scope, signal),
        await read(scope),
      ];
      if (scope.event !== "333" || !waiting.length) return answer;
      const own = new Map(waiting.map((solve) => [numbered(solve), solve]));
      const scrambles: string[] = [];
      const crossColours: (CrossColour | null)[] = [];
      let next = 0;
      for (const row of all.row ?? []) {
        const solve = own.get(row);
        scrambles.push(solve?.scramble ?? answer.scrambles[next] ?? "");
        crossColours.push(
          (solve ? solve.crossColour : answer.crossColours[next]) ?? null,
        );
        if (!solve) next++;
      }
      return { scrambles, crossColours };
    },
    async colourSeries(scope) {
      const [answer, more] = [
        await solves.colourSeries(scope),
        await tail(scope, (solve) =>
          solve.crossColour
            ? { ...solve, colour: solve.crossColour }
            : undefined,
        ),
      ];
      if (!more) return answer;
      const before = more.before(answer.colours.length);
      const joined = (
        kept: Float64Array,
        own: (solve: Solve) => number,
      ): Float64Array =>
        Float64Array.from([...kept.slice(0, before), ...more.picked.map(own)]);
      return {
        colours: [
          ...answer.colours.slice(0, before),
          ...more.picked.map(({ colour }) => colour),
        ],
        values: joined(answer.values, effectiveMs),
        startedAt: joined(answer.startedAt, ({ startedAt }) => startedAt),
      };
    },
    async splitSeries(sessionId) {
      const answer = await solves.splitSeries(sessionId);
      const event = [...shown()].find(
        (solve) => solve.sessionId === sessionId,
      )?.event;
      const more =
        event &&
        (await tail(
          { kind: "session", id: sessionId, event },
          ({ splits }) => splits,
        ));
      if (!more) return answer;
      return [...answer.slice(0, more.before(answer.length)), ...more.picked];
    },
  };
}

/**
 * Which of them were made on a drill's scramble, as the store tells it (`drill` of
 * `ProgressSeries`): a cross that came solved is one only beside another of its session.
 */
function drillsWith(
  stored: Uint8Array | undefined,
  from: readonly number[],
  waiting: readonly Solve[],
  session: Float64Array,
): Uint8Array | undefined {
  const evidence = waiting.map((solve) =>
    solve.drill ? "drill" : drillEvidence(solve.scramble),
  );
  if (!stored && !evidence.some(Boolean)) return undefined;
  const out = new Uint8Array(from.length);
  const before = new Map<number, number>();
  const odd = (i: number) => {
    const at = from[i] as number;
    return at < 0 ? !!evidence[-1 - at] : stored?.[at] === 1;
  };
  let any = false;
  for (let i = 0; i < from.length; i++) {
    const of = session[i] as number;
    const previous = before.get(of);
    before.set(of, i);
    if (!odd(i)) continue;
    const at = from[i] as number;
    if (at >= 0 || evidence[-1 - at] === "drill") out[i] = 1;
    if (previous !== undefined && odd(previous)) out[i] = out[previous] = 1;
    if (out[i]) any = true;
  }
  return any ? out : undefined;
}
