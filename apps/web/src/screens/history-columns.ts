import { type EventId, eventInfo, formatAverage } from "@cubehaus/core";

export function historyColumns(event: EventId, count: number) {
  if (eventInfo(event).kind !== "time" || count < 5) return "clock";
  return count < 12 ? "five" : "both";
}

export function historyValues(
  columns: ReturnType<typeof historyColumns>,
  ao5: number,
  ao12: number,
  precision: 2 | 3,
) {
  const format = (value: number) => formatAverage(value, { precision }) || "—";
  return columns === "both"
    ? [format(ao5), format(ao12)]
    : columns === "five"
      ? [format(ao5)]
      : [];
}
