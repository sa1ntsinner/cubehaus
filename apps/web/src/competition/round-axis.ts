import { localDayKey } from "../day";

/**
 * The competition line's x axis (DESIGN.md section 14e): rounds one step apart in their
 * order, as the practice trend places solves, so five rounds of one run do not stand on
 * one date. A date is written only under the first round of its day, and at most `most`
 * of them, spread evenly over the days.
 */
export function roundTicks(
  ats: readonly number[],
  label: (at: number) => string,
  most: number,
  timeZone?: string,
): { at: number; label: string }[] {
  const starts: number[] = [];
  let was = "";
  ats.forEach((at, index) => {
    const day = localDayKey(at, timeZone);
    if (day !== was) starts.push(index);
    was = day;
  });
  const keep = Math.max(1, most);
  const step = Math.ceil(starts.length / keep);
  return starts
    .filter((_, order) => order % step === 0)
    .map((index) => ({ at: index, label: label(ats[index] as number) }));
}
