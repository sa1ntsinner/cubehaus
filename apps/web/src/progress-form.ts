// Inputs are chronological, with penalties and counting precision already applied.
export function recentForm(times: readonly number[], target: number | null) {
  const valid = (values: readonly number[]) =>
    values.filter(Number.isFinite).sort((a, b) => a - b);
  const medianOf = (values: number[]) =>
    ((values[Math.floor((values.length - 1) / 2)] ?? 0) +
      (values[Math.floor(values.length / 2)] ?? 0)) /
    2;
  const last = times.slice(-50);
  const current = valid(last);
  if (current.length < 12) return null;
  const previous = valid(times.slice(-100, -50));
  const median = medianOf(current);
  const low = current[Math.floor(current.length / 4)] ?? median;
  const high = current[Math.ceil((current.length * 3) / 4) - 1] ?? median;
  // Tukey upper fence with a relative floor for very narrow or rounded samples.
  const limit = Math.max(high + 1.5 * (high - low), median * 1.1);
  let review: { fromEnd: number; value: number } | null = null;
  for (let i = last.length - 1; i >= 0; i--) {
    const value = last[i];
    if (value !== undefined && value > limit) {
      review = { fromEnd: last.length - i, value };
      break;
    }
  }
  return {
    median,
    count: last.length,
    dnf: last.length - current.length,
    low,
    high,
    review,
    hits: target === null ? null : current.filter((x) => x < target).length,
    delta:
      times.length >= 100 &&
      previous.length >= 12 &&
      previous.length <= current.length
        ? median - medianOf(previous)
        : null,
  };
}
