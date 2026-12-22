import { cubeState } from "@cubehaus/cube";
import { segments } from "./segments";

export type Trace = {
  timingQuality?: "cube-clock";
  moves: readonly string[];
  offsets: readonly number[];
  ms: number;
  scramble: string;
};

type Gap = { index: number; ms: number };
export type Single = {
  ms: number;
  moveCount: number;
  tps: number | null;
  medianMs: number | null;
  madMs: number | null;
  pauses: Gap[];
  bursts: (Gap & { count: number })[];
  reversals: number[];
  batched: number[];
  anomalies: Gap[];
  stages: ReturnType<typeof segments>;
};
export type Trend = {
  metric: string;
  count: number;
  previous: number;
  recent: number;
  delta: number;
};
export type Sequence = {
  moves: string;
  count: number;
  medianMs: number;
  madMs: number;
};

// The cube records timestamps at completed turns. No interval precedes turn 0.
// They describe the delivery rhythm, not hand acceleration or physical jerk.
function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return ((sorted[mid] ?? 0) + (sorted[sorted.length - 1 - mid] ?? 0)) / 2;
}
function spread(values: readonly number[]) {
  const medianMs = median(values);
  return { medianMs, madMs: median(values.map((v) => Math.abs(v - medianMs))) };
}

const face = (t: unknown) => typeof t === "string" && /^[URFDLB]2?'?$/.test(t);
function solved(alg: string) {
  return Object.entries(cubeState(3, alg)).every(([side, stickers]) =>
    stickers.every((s) => s === side),
  );
}
function valid(trace: Trace) {
  if (
    !trace ||
    !Array.isArray(trace.moves) ||
    !Array.isArray(trace.offsets) ||
    trace.moves.length < 2 ||
    trace.moves.length > 1000 ||
    trace.offsets.length !== trace.moves.length ||
    trace.offsets[0] !== 0 ||
    !Number.isSafeInteger(trace.ms) ||
    trace.ms <= 0 ||
    trace.ms !== trace.offsets.at(-1) ||
    typeof trace.scramble !== "string" ||
    trace.scramble.length > 512 ||
    !trace.scramble.trim().split(/\s+/).every(face)
  )
    return false;
  for (const [i, t] of trace.offsets.entries()) {
    if (
      !Number.isSafeInteger(t) ||
      t < (trace.offsets[i - 1] ?? 0) ||
      !face(trace.moves[i])
    )
      return false;
  }
  return (
    !solved(trace.scramble) &&
    solved(`${trace.scramble} ${trace.moves.join(" ")}`)
  );
}
function inverse(a: string, b: string) {
  return (
    a[0] === b[0] &&
    (a.includes("2")
      ? b.includes("2")
      : !b.includes("2") && a.endsWith("'") !== b.endsWith("'"))
  );
}

function rhythm(trace: Trace) {
  const { ms, moves, offsets } = trace;
  const gaps: Gap[] = [];
  const batched: number[] = [];
  const reversals: number[] = [];
  const excluded = new Set<number>();
  for (let i = 1; i < moves.length; i++) {
    const gap = (offsets[i] ?? 0) - (offsets[i - 1] ?? 0);
    gaps.push({ index: i, ms: gap });
    if (gap < 20) {
      batched.push(i);
      // A packet cluster can borrow time from the gap on either side.
      excluded.add(i - 1);
      excluded.add(i);
      excluded.add(i + 1);
    }
    if (inverse(moves[i - 1] ?? "", moves[i] ?? "")) reversals.push(i);
  }
  const clean = gaps.filter((g) => !excluded.has(g.index));
  const stats = clean.length >= 5 ? spread(clean.map((g) => g.ms)) : null;
  const pauses: Gap[] = [];
  const bursts: Single["bursts"] = [];
  const anomalies: Gap[] = [];
  if (stats) {
    const { medianMs: m, madMs: d } = stats;
    const threshold = Math.max(500, 3 * m, m + 4 * d);
    let run: Single["bursts"][number] | undefined;
    for (const gap of clean) {
      if (gap.ms >= threshold) pauses.push(gap);
      if (Math.abs(gap.ms - m) > Math.max(3 * d, m / 2)) anomalies.push(gap);
      if (gap.ms > 0.75 * m) continue;
      if (!run || run.index + run.count !== gap.index)
        run = { index: gap.index, count: 0, ms: 0 };
      run.count++;
      run.ms += gap.ms;
      if (run.count === 3) bursts.push(run);
    }
  }
  const timing = {
    ms,
    moveCount: moves.length,
    tps: batched.length ? null : (1000 * (moves.length - 1)) / ms,
    medianMs: stats?.medianMs ?? null,
    madMs: stats?.madMs ?? null,
    pauses,
    bursts,
    reversals,
    batched,
    anomalies,
  };
  return { timing, excluded };
}

type Sample = ReturnType<typeof rhythm> & {
  trace: Trace;
  stages?: Single["stages"];
};
// A new solve reuses the same immutable history entries. Do not retain deleted
// history, nor replay every prefix for entries outside the two trend windows.
const cache = new WeakMap<Trace, Sample>();
function sample(trace: Trace): Sample | null {
  const kept = cache.get(trace);
  if (
    kept &&
    kept.trace.ms === trace.ms &&
    kept.trace.scramble === trace.scramble &&
    Array.isArray(trace.moves) &&
    Array.isArray(trace.offsets) &&
    kept.trace.moves.length === trace.moves.length &&
    kept.trace.offsets.length === trace.offsets.length &&
    kept.trace.moves.every(
      (move, i) =>
        move === trace.moves[i] && kept.trace.offsets[i] === trace.offsets[i],
    )
  )
    return kept;
  if (!valid(trace)) return null;
  const snapshot = {
    ms: trace.ms,
    scramble: trace.scramble,
    moves: [...trace.moves],
    offsets: [...trace.offsets],
  };
  const result = { trace: snapshot, ...rhythm(snapshot) };
  cache.set(trace, result);
  return result;
}
function details(s: Sample): Single {
  const { scramble, moves, offsets } = s.trace;
  s.stages ??= s.timing.batched.length
    ? []
    : segments(scramble, moves, offsets);
  return { ...s.timing, stages: s.stages };
}

// A repeated trigger contributes one median per solve. No sequence spans
// a pause or the uncertain edges of a delivery batch.
function sequences(samples: readonly Sample[]): Sequence[] {
  const bySequence = new Map<string, number[]>();
  for (const {
    trace: { moves, offsets },
    timing,
    excluded,
  } of samples) {
    if (timing.medianMs === null) continue;
    const pauses = new Set(timing.pauses.map((g) => g.index));
    const local = new Map<string, number[]>();
    for (let i = 0; i + 3 < moves.length; i++) {
      for (let j = i + 1; j < Math.min(moves.length, i + 8); j++) {
        if (excluded.has(j) || pauses.has(j)) break;
        if (j - i < 3) continue;
        const key = moves.slice(i, j + 1).join(" ");
        const elapsed = (offsets[j] ?? 0) - (offsets[i] ?? 0);
        const row = local.get(key);
        if (row) row.push(elapsed);
        else local.set(key, [elapsed]);
      }
    }
    for (const [key, durations] of local) {
      const value = median(durations);
      const group = bySequence.get(key);
      if (group) group.push(value);
      else bySequence.set(key, [value]);
    }
  }
  const rows: Sequence[] = [];
  for (const [moves, values] of bySequence) {
    if (values.length >= 3)
      rows.push({ moves, count: values.length, ...spread(values) });
  }
  rows.sort(
    (a, b) =>
      b.count - a.count ||
      b.moves.split(" ").length - a.moves.split(" ").length,
  );
  // Hide shorter slices when their longer sequence has the same support.
  const selected: Sequence[] = [];
  for (const row of rows) {
    if (
      !selected.some(
        (s) =>
          s.count === row.count && ` ${s.moves} `.includes(` ${row.moves} `),
      )
    )
      selected.push(row);
    if (selected.length === 12) break;
  }
  return selected;
}
export function algorithmMetrics(history: readonly Trace[]): Sequence[] {
  return sequences(history.map(sample).filter((s) => s !== null));
}

function measures(s: Single) {
  const values = new Map<string, number>([
    ["ms", s.ms],
    ["moveCount", s.moveCount],
    ["reversals", s.reversals.length],
  ]);
  if (!s.batched.length && s.medianMs !== null && s.madMs !== null) {
    values.set("medianMs", s.medianMs);
    values.set("madMs", s.madMs);
    values.set(
      "pauseMs",
      s.pauses.reduce((sum, g) => sum + g.ms, 0),
    );
    for (const stage of s.stages) {
      if (stage.label && stage.ms > 0)
        values.set(`stage:${stage.label}`, stage.ms);
    }
  }
  return values;
}

export function analyze(history: readonly Trace[]) {
  const entries = history.map(sample);
  const samples = entries.filter((s) => s !== null);
  const last = entries.at(-1);
  const trends: Trend[] = [];
  const strengths: Trend[] = [];
  const weaknesses: Trend[] = [];
  const width = Math.min(10, Math.floor(samples.length / 2));
  if (width >= 5) {
    const rows = samples.slice(-2 * width).map((s) => measures(details(s)));
    const keys = new Set(rows.flatMap((row) => [...row.keys()]));
    for (const metric of keys) {
      const values = rows
        .map((row) => row.get(metric))
        .filter((v) => v !== undefined);
      if (values.length !== rows.length) continue;
      const before = spread(values.slice(0, width));
      const after = spread(values.slice(width));
      const previous = before.medianMs;
      const recent = after.medianMs;
      const delta = recent - previous;
      const trend = { metric, count: values.length, previous, recent, delta };
      trends.push(trend);
      if (
        Math.abs(delta) >= previous * 0.1 &&
        Math.abs(delta) > Math.max(before.madMs, after.madMs)
      )
        (delta < 0 ? strengths : weaknesses).push(trend);
    }
  }
  return {
    valid: samples.length,
    rejected: history.length - samples.length,
    last: last ? structuredClone(details(last)) : null,
    trends,
    strengths,
    weaknesses,
    sequences: sequences(samples),
  };
}
