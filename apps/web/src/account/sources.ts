import type {
  SourceCount,
  SourceDecision,
  SourcePlan,
} from "@cubehaus/sync/choice";
import type { Device } from "./client";
import type { DeviceKind } from "./device-name";

/** One line of the choice: a device, or every device the account no longer lists. */
export type SourceRow = {
  key: string;
  /** The sync ids this line stands for. */
  devices: string[];
  kind: DeviceKind | "earlier";
  /** The account's name for it; null for this device and the earlier ones (worded). */
  name: string | null;
  current: boolean;
  solves: number;
  shared: number;
  trashed: number;
  first: number | null;
  last: number | null;
};

/** A device's picture from the name it carries in the account. */
export function kindOfName(name: string): DeviceKind {
  if (/iphone|android|phone|pixel|galaxy|телефон/i.test(name)) return "phone";
  if (/ipad|tablet|планшет/i.test(name)) return "tablet";
  if (
    /mac|windows|linux|chromebook|pc\b|desktop|laptop|компьютер|ноутбук/i.test(
      name,
    )
  )
    return "computer";
  return "browser";
}

export const earlierKey = "earlier";

/** This device first, then the account's devices by their newest solve, then the earlier ones. */
export function sourceRows(
  plan: SourcePlan,
  devices: readonly Device[],
  here: DeviceKind,
): SourceRow[] {
  const named = new Map(
    devices.flatMap((device) =>
      device.device && device.device !== plan.device
        ? [[device.device, device.name] as const]
        : [],
    ),
  );
  const rows: SourceRow[] = [];
  let earlier: SourceRow | undefined;
  for (const source of plan.sources) {
    if (source.device === plan.device) {
      rows.unshift(row(source, here, null, true));
      continue;
    }
    const name = named.get(source.device);
    if (name !== undefined) {
      rows.push(row(source, kindOfName(name), name, false));
      continue;
    }
    if (!earlier) {
      earlier = { ...row(source, "earlier", null, false), key: earlierKey };
      continue;
    }
    earlier.devices.push(source.device);
    earlier.solves += source.solves;
    earlier.shared += source.shared;
    earlier.trashed += source.trashed;
    earlier.first = least(earlier.first, source.first);
    earlier.last = most(earlier.last, source.last);
  }
  if (earlier) rows.push(earlier);
  return rows;
}

function row(
  source: SourceCount,
  kind: SourceRow["kind"],
  name: string | null,
  current: boolean,
): SourceRow {
  return {
    key: source.device || earlierKey,
    devices: [source.device],
    kind,
    name,
    current,
    solves: source.solves,
    shared: source.shared,
    trashed: source.trashed,
    first: source.first,
    last: source.last,
  };
}

const least = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : Math.min(a, b);
const most = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : Math.max(a, b);

/** What a line starts as: kept when it has solves; a line only in the trash starts unticked. */
export function initialTicks(rows: readonly SourceRow[]) {
  return new Set(rows.filter((row) => row.solves > 0).map((row) => row.key));
}

export type Outcome = {
  /** Solves there will be, each counted once. */
  kept: number;
  /** Solves that go to the trash. */
  trash: number;
  /** Solves that come back from the trash. */
  back: number;
  ticked: number;
  changed: boolean;
};

/**
 * In a first sign-in this device's solves and the account's overlap by `shared` (the same
 * solve on both sides): a shared solve stays while either side is kept.
 */
export function outcome(
  mode: SourcePlan["mode"],
  rows: readonly SourceRow[],
  ticked: ReadonlySet<string>,
): Outcome {
  const start = initialTicks(rows);
  const changed =
    start.size !== ticked.size || [...start].some((key) => !ticked.has(key));
  if (mode === "first") {
    const here = rows.find((row) => row.current);
    const others = rows.filter((row) => !row.current);
    const mine = here?.solves ?? 0;
    const all =
      mine + others.reduce((n, row) => n + row.solves - row.shared, 0);
    const kept =
      here && ticked.has(here.key)
        ? mine +
          others
            .filter((row) => ticked.has(row.key))
            .reduce((n, row) => n + row.solves - row.shared, 0)
        : others
            .filter((row) => ticked.has(row.key))
            .reduce((n, row) => n + row.solves, 0);
    return { kept, trash: all - kept, back: 0, ticked: ticked.size, changed };
  }
  let kept = 0;
  let trash = 0;
  let back = 0;
  for (const row of rows) {
    if (ticked.has(row.key)) {
      kept += row.solves;
      if (!start.has(row.key)) {
        kept += row.trashed;
        back += row.trashed;
      }
    } else if (start.has(row.key)) trash += row.solves;
  }
  return { kept, trash, back, ticked: ticked.size, changed };
}

export function decision(
  mode: SourcePlan["mode"],
  rows: readonly SourceRow[],
  ticked: ReadonlySet<string>,
): SourceDecision {
  const start =
    mode === "first" ? new Set(rows.map((row) => row.key)) : initialTicks(rows);
  const drop = rows
    .filter((row) => start.has(row.key) && !ticked.has(row.key))
    .flatMap((row) => row.devices);
  const restore = rows
    .filter((row) => !start.has(row.key) && ticked.has(row.key))
    .flatMap((row) => row.devices);
  return mode === "first" ? { drop } : { drop, restore };
}
