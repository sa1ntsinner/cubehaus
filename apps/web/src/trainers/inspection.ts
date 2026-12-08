/**
 * How long the planning trainers inspect (DESIGN.md section 14c): the official 15
 * seconds, two longer steps for an x-cross or a cross with its pair, and no limit. With a
 * limit the clock counts the whole seconds left down to zero and holds there, over; with
 * none it counts the seconds spent up. Either way the time spent looking is what the
 * attempt keeps (`recogMs`), never the limit.
 */
export const INSPECTION_LIMITS = ["15", "30", "60", "0"] as const;
export type InspectionLimit = (typeof INSPECTION_LIMITS)[number];
export const isInspectionLimit = (value: string): value is InspectionLimit =>
  (INSPECTION_LIMITS as readonly string[]).includes(value);

/** The next length, for the key that steps through them. */
export function nextLimit(limit: InspectionLimit): InspectionLimit {
  const at = INSPECTION_LIMITS.indexOf(limit);
  return INSPECTION_LIMITS[
    (at + 1) % INSPECTION_LIMITS.length
  ] as InspectionLimit;
}

/** The judge's calls at 8 and 12 seconds belong to the official inspection alone. */
export const callsOn = (limit: string) => limit === "15";

/** What the clock shows after `goneMs` of inspection; `limit` in seconds, `0` for none. */
export function inspectionClock(
  limit: string,
  goneMs: number,
): { shown: number; over: boolean } {
  const seconds = Number(limit);
  if (seconds === 0)
    return { shown: Math.floor(Math.max(0, goneMs) / 1000), over: false };
  const shown = Math.max(0, Math.ceil(seconds - goneMs / 1000));
  return { shown, over: shown === 0 };
}
