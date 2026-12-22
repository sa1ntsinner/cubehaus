import type { SplitPart } from "@cubehaus/core";
import { stepOf } from "@cubehaus/cube";
import type { AnalysisRecord } from "./analysis";
import norms from "./data/norms.json";
import type { Finding } from "./findings";

export type SplitNorms = typeof norms;
type Share = keyof SplitNorms["spread"];
export function loadNorms(): SplitNorms {
  return structuredClone(norms);
}

/** A gap under this is not worth a word, whatever the step. */
export const SPLIT_MARGIN_SECONDS = 0.2;
export type SplitInterval = {
  name: string;
  seconds: number;
  share: number;
  normSeconds: number;
  normShare: number;
  /** What the case met can add to the norm by itself. */
  spreadSeconds: number;
};
export type SplitEvidence = {
  kind: "split";
  interval: SplitInterval;
  source: string;
  version: number;
};
export type SplitReport = {
  source: string;
  version: number;
  levelSeconds: number;
  sampleSize: number;
  steps: SplitInterval[];
  findings: Finding<SplitEvidence>[];
};

const ordinals = ["1st pair", "2nd pair", "3rd pair", "4th pair"];
const pairs: Share[] = ["pair1", "pair2", "pair3", "pair4"];
const stages: Share[] = ["cross", ...pairs, "oll", "pll"];
function sharesOf(name: string): Share[] {
  if (/^x{1,4}cross$/.test(name)) return stages.slice(0, name.length - 4);
  if (name === "cross") return ["cross"];
  if (name === "F2L") return pairs;
  if (name === "OLL" || name === "COLL") return ["oll"];
  if (name === "PLL" || name === "AUF") return ["pll"];
  if (name === "LL" || name === "ZBLL") return ["oll", "pll"];
  const pair = pairs[ordinals.indexOf(name)];
  return pair ? [pair] : [];
}

function measured(record: AnalysisRecord): readonly SplitPart[] {
  // Prefer pressed intervals. A named F2L split may have no individual
  // measured pair, even when the solve has a complete reconstruction.
  if (record.input.splits) return record.input.splits;
  const result: SplitPart[] = [];
  let pair = 0;
  for (const { kind, slots, measuredMs } of record.steps) {
    if (measuredMs === null) return [];
    let name = kind.toUpperCase();
    if (kind === "pair") {
      name = ordinals.slice(pair, pair + slots.length).join(" + ");
      pair += slots.length;
    } else if (kind === "xcross") {
      pair = slots.length;
      name = `${"x".repeat(pair)}cross`;
    }
    result.push({ name, durationMs: measuredMs });
  }
  return result;
}

function intervals(parts: readonly SplitPart[]) {
  const result: { name: string; keys: Share[]; durationMs: number }[] = [];
  let last = -1;
  for (const part of parts) {
    const name = stepOf(part.name);
    if (!name || !Number.isFinite(part.durationMs) || part.durationMs < 0)
      return [];
    const previous = result.at(-1);
    if (name === "AUF" && previous?.keys.includes("pll")) {
      previous.durationMs += part.durationMs;
      continue;
    }
    const keys: Share[] = [];
    for (const label of name.split(" + ")) {
      if (label === "AUF" && keys.includes("pll")) continue;
      const group = sharesOf(label);
      if (!group.length || stages.indexOf(group[0] as Share) <= last) return [];
      keys.push(...group);
      last = stages.indexOf(group.at(-1) as Share);
    }
    result.push({ name, keys, durationMs: part.durationMs });
  }
  return result;
}

function target(keys: Share[]) {
  if (keys.includes("cross")) return keys.length > 1 ? "xcross" : "cross";
  if (keys.includes("oll")) return keys.includes("pll") ? "ll" : "oll";
  if (keys.includes("pll")) return "pll";
  return keys.length === 4 ? "f2l" : "pair";
}

/** Timed results in ms, oldest first. Only measured intervals contribute.
 * Norm seconds are relative to the person's average, shares to this solve. */
export function compareSplits(
  solve: AnalysisRecord | readonly SplitPart[],
  timedMs: readonly number[],
  hands?: "two" | "one",
): SplitReport | null {
  const style = "input" in solve ? (solve.input.style ?? "fast") : "fast";
  const sample = timedMs
    .filter((ms) => Number.isFinite(ms) && ms > 0)
    .slice(-100);
  if (sample.length < 50) return null;
  const levelSeconds = sample.reduce((a, b) => a + b, 0) / sample.length / 1000;
  const parts = intervals("input" in solve ? measured(solve) : solve);
  const total = parts.reduce((sum, p) => sum + p.durationMs, 0);
  if (total <= 0) return null;
  const { source, version, spread } = norms;
  const shares = norms.shares[hands ?? (style === "fast" ? "two" : "one")];
  const findings: Finding<SplitEvidence>[] = [];
  const steps = parts.map(({ name, durationMs, keys }) => {
    const normShare = keys.reduce((sum, key) => sum + shares[key], 0);
    const normSeconds = normShare * levelSeconds;
    // The luck of one pair does not follow the luck of another.
    const spreadSeconds =
      levelSeconds *
      Math.hypot(...keys.map((key) => shares[key] * spread[key]));
    const interval = {
      name,
      seconds: durationMs / 1000,
      share: durationMs / total,
      normShare,
      normSeconds,
      spreadSeconds,
    };
    const lossSeconds = interval.seconds - normSeconds;
    if (lossSeconds > Math.max(SPLIT_MARGIN_SECONDS, spreadSeconds) + 1e-9) {
      const step = target(keys);
      const trainer = step === "pair" ? "f2l" : step === "ll" ? "oll" : step;
      findings.push({
        step,
        evidence: { kind: "split", interval, source, version },
        lossSeconds,
        confidence: 0.7,
        exercise: `#/trainers/${trainer}/practice`,
      });
    }
    return interval;
  });
  return {
    source,
    version,
    levelSeconds,
    sampleSize: sample.length,
    steps,
    findings,
  };
}
