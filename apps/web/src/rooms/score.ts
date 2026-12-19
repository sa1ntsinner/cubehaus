import { countedMs } from "@cubehaus/core";
import type { Format, Player } from "../../room-protocol";

export type { Format, Player, Room } from "../../room-protocol";
export function score(times: number[], format: Format, players: Player[] = []) {
  const ordered = times
    .map((t) => (t ? countedMs(t) : Infinity))
    .sort((a, b) => a - b);
  if (format === "wins")
    return -times.filter(
      (t, i) =>
        t &&
        players.every(
          (p) =>
            p.times[i] !== undefined &&
            (!p.times[i] || countedMs(t) <= countedMs(p.times[i] ?? 0)),
        ),
    ).length;
  if (format === "best") return ordered[0] ?? Infinity;
  if (times.length !== 5) return Infinity;
  const mean = ordered.slice(1, 4).reduce((a, b) => a + b, 0) / 3;
  const unit = mean >= 600000 ? 1000 : 10;
  return Math.round(mean / unit) * unit;
}

export function standings(players: Player[], format: Format) {
  const ordered = players
    .map((p, i) => ({ ...p, i, value: score(p.times, format, players) }))
    .sort((a, b) => a.value - b.value);
  let place = 0;
  const noWins = format === "wins" && ordered[0]?.value === 0;
  return ordered.map((p, i) => {
    if (p.value !== ordered[i - 1]?.value) place = i + 1;
    return { ...p, place: !noWins && Number.isFinite(p.value) ? place : null };
  });
}
