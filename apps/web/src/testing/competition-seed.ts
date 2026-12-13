import type { Store } from "@cubehaus/storage";
import { runKey } from "../competition/run";

/**
 * Test hooks only: `competition-rounds`, the results a person has after a while. A
 * five-round run kept in the first shape (`v: 1`, before one round was a choice), two
 * days ago; a round of one on 3×3 and a mean of three on 6×6, today. Each is written as
 * the app wrote it then, so the old shape is read as stored.
 */
export async function seedCompetition(store: Store): Promise<void> {
  const day = 86_400_000;
  const now = Date.now();
  const solves = (times: readonly number[], at: number) =>
    times.map((timeMs, index) => ({
      timeMs,
      plus2: 0,
      dnf: false,
      inspectionMs: 7000,
      startedAt: at + index * 60_000,
    }));
  const old = [
    [11_240, 12_870, 10_910, 13_520, 12_030],
    [12_400, 11_760, 14_210, 11_980, 12_650],
    [10_870, 12_110, 11_430, 12_900, 11_660],
    [13_050, 11_320, 12_480, 10_990, 12_240],
    [11_870, 12_560, 11_210, 12_030, 13_340],
  ].flat();
  const oldAt = now - 2 * day - 3_600_000;
  await store.settings.set(
    runKey("seed-old"),
    JSON.stringify({
      v: 1,
      id: "seed-old",
      event: "333",
      startedAt: oldAt,
      scrambles: old.map(() => "R U R' U'"),
      solves: solves(old, oldAt),
      stage: "done",
      begun: false,
      endedAt: oldAt + 30 * 60_000,
    }),
  );
  const one = [10_420, 11_870, 9_960, 12_310, 11_050];
  const oneAt = now - 2 * 3_600_000;
  await store.settings.set(
    runKey("seed-one"),
    JSON.stringify({
      v: 2,
      id: "seed-one",
      event: "333",
      rounds: 1,
      startedAt: oneAt,
      scrambles: one.map(() => "R U R' U'"),
      solves: solves(one, oneAt),
      stage: "done",
      begun: false,
      endedAt: oneAt + 6 * 60_000,
    }),
  );
  const six = [128_400, 121_900, 133_700];
  const sixAt = now - 3_600_000;
  await store.settings.set(
    runKey("seed-six"),
    JSON.stringify({
      v: 2,
      id: "seed-six",
      event: "666",
      rounds: 1,
      startedAt: sixAt,
      scrambles: six.map(() => "R U R' U'"),
      solves: solves(six, sixAt),
      stage: "done",
      begun: false,
      endedAt: sixAt + 8 * 60_000,
    }),
  );
}
