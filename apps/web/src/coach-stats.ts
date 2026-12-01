/**
 * The tests the session analyser (coach.ts) rests on: Welch's and the one-sample t test
 * with exact two-sided p values, a two-proportion z test, the Mann–Kendall trend test and
 * the Theil–Sen slope. Plain textbook statistics, no dependency.
 */

/** ln Γ(x), by Lanczos' approximation (g = 7, nine terms). */
function lnGamma(x: number): number {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5)
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  const z = x - 1;
  let sum = c[0] as number;
  for (let i = 1; i < 9; i++) sum += (c[i] as number) / (z + i);
  const t = z + 7.5;
  return (
    0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum)
  );
}

/** The continued fraction of the incomplete beta function (modified Lentz). */
function betaFraction(a: number, b: number, x: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let step = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + step * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + step / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    step = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + step * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + step / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const change = d * c;
    h *= change;
    if (Math.abs(change - 1) < 1e-14) break;
  }
  return h;
}

/** The regularised incomplete beta function I_x(a, b). */
function betaShare(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(
    lnGamma(a + b) -
      lnGamma(a) -
      lnGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  return x < (a + 1) / (a + b + 2)
    ? (front * betaFraction(a, b, x)) / a
    : 1 - (front * betaFraction(b, a, 1 - x)) / b;
}

/** The two-sided p value of Student's t with `df` degrees of freedom. */
export function tTwoSided(t: number, df: number): number {
  if (!Number.isFinite(t)) return Number.isNaN(t) ? 1 : 0;
  if (!(df > 0)) return 1;
  return betaShare(df / 2, 0.5, df / (df + t * t));
}

/** The two-sided p value of a standard normal z. */
export function zTwoSided(z: number): number {
  return tTwoSided(z, 1e6);
}

export function mean(list: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < list.length; i++) sum += list[i] as number;
  return list.length ? sum / list.length : NaN;
}

/** The sample variance (n − 1). */
export function variance(list: ArrayLike<number>, around = mean(list)): number {
  if (list.length < 2) return NaN;
  let squares = 0;
  for (let i = 0; i < list.length; i++) {
    const d = (list[i] as number) - around;
    squares += d * d;
  }
  return squares / (list.length - 1);
}

/** The median; the list is copied, not sorted in place. */
export function median(list: ArrayLike<number>): number {
  const sorted = Float64Array.from(list as ArrayLike<number>).sort();
  const n = sorted.length;
  if (!n) return NaN;
  const middle = n >> 1;
  return n % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/** A quantile of an ascending list, linear between its neighbours. */
export function quantileOf(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (!n) return NaN;
  const at = (n - 1) * q;
  const low = Math.floor(at);
  const high = Math.min(n - 1, low + 1);
  return (
    (sorted[low] as number) +
    ((sorted[high] as number) - (sorted[low] as number)) * (at - low)
  );
}

export type Test = { effect: number; p: number; n: number };

/** Whether the mean of `list` differs from zero. */
export function oneSample(list: ArrayLike<number>): Test {
  const n = list.length;
  const m = mean(list);
  if (n < 2) return { effect: m, p: 1, n };
  const se = Math.sqrt(variance(list, m) / n);
  if (!(se > 0)) return { effect: m, p: m === 0 ? 1 : 0, n };
  return { effect: m, p: tTwoSided(m / se, n - 1), n };
}

/** Welch's test: the mean of `a` less the mean of `b`, variances not assumed equal. */
export function welch(a: ArrayLike<number>, b: ArrayLike<number>): Test {
  const na = a.length;
  const nb = b.length;
  const effect = mean(a) - mean(b);
  if (na < 2 || nb < 2) return { effect, p: 1, n: na };
  const qa = variance(a) / na;
  const qb = variance(b) / nb;
  const se = Math.sqrt(qa + qb);
  if (!(se > 0)) return { effect, p: effect === 0 ? 1 : 0, n: na };
  const df = (qa + qb) ** 2 / (qa ** 2 / (na - 1) + qb ** 2 / (nb - 1));
  return { effect, p: tTwoSided(effect / se, df), n: na };
}

/** Two shares against each other (pooled z): `x1` of `n1` less `x2` of `n2`. */
export function twoShares(
  x1: number,
  n1: number,
  x2: number,
  n2: number,
): Test {
  const effect = x1 / n1 - x2 / n2;
  const pooled = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (!(se > 0)) return { effect, p: 1, n: n1 };
  return { effect, p: zTwoSided(effect / se), n: n1 };
}

export type Trend = {
  /** The median of the slopes between every pair of points (Theil–Sen). */
  slope: number;
  /** The slope's 95 % interval. */
  low: number;
  high: number;
  /** The fitted value at the last x. */
  last: number;
  /** Mann–Kendall's two-sided p value: whether there is a monotonic trend at all. */
  p: number;
};

/** A robust line through points with ascending, distinct x. */
export function trendOf(
  x: ArrayLike<number>,
  y: ArrayLike<number>,
): Trend | null {
  const n = x.length;
  if (n < 4) return null;
  const slopes: number[] = [];
  let s = 0;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const dy = (y[j] as number) - (y[i] as number);
      s += Math.sign(dy);
      slopes.push(dy / ((x[j] as number) - (x[i] as number)));
    }
  slopes.sort((a, b) => a - b);
  const spread = Math.sqrt((n * (n - 1) * (2 * n + 5)) / 18);
  const z = s === 0 ? 0 : (s - Math.sign(s)) / spread;
  const pairs = slopes.length;
  const reach = 1.96 * spread;
  const slope = quantileOf(slopes, 0.5);
  const offsets: number[] = [];
  for (let i = 0; i < n; i++)
    offsets.push((y[i] as number) - slope * (x[i] as number));
  return {
    slope,
    low: slopes[Math.max(0, Math.floor((pairs - reach) / 2) - 1)] as number,
    high: slopes[Math.min(pairs - 1, Math.ceil((pairs + reach) / 2))] as number,
    last: median(offsets) + slope * (x[n - 1] as number),
    p: zTwoSided(z),
  };
}
