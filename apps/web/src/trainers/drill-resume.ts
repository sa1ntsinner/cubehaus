import { type Start, U_TURN } from "@cubehaus/algs/trainer";

export type Later = { id: string; wait: number };
export function delayCase(pending: Later[], id: string) {
  return [...pending.filter((x) => x.id !== id), { id, wait: 2 }];
}
// Prefer two intervening questions. A smaller pool can exhaust the alternatives.
export function drawDelayed(pending: Later[], pool: readonly string[]) {
  const ids = new Set(pool);
  const scheduled = pending.filter((x) => ids.has(x.id));
  for (const item of scheduled) ids.delete(item.id);
  const next =
    scheduled.find((x) => x.wait === 0)?.id ??
    (ids.size === 0 ? scheduled[0]?.id : undefined) ??
    null;
  return {
    next,
    allowed: [...ids],
    pending: scheduled
      .filter((x) => x.id !== next)
      .map((x) => ({ ...x, wait: Math.max(0, x.wait - 1) })),
  };
}
export function leadFor(own: Pick<Start, "turns" | "rotation">, shown: number) {
  return [
    U_TURN[(own.turns - shown + 4) % 4],
    ["", "y", "y2", "y'"][own.rotation],
  ]
    .filter(Boolean)
    .join(" ");
}
export function alignSetup(moves: string, turn: string) {
  const words = moves.split(" ");
  const top = (word: string) => (U_TURN as readonly string[]).indexOf(word);
  let offset = -Math.max(0, top(turn));
  while (words.length && top(words[0] ?? "") >= 0)
    offset += top(words.shift() ?? "");
  return [U_TURN[(offset + 4) % 4], ...words].filter(Boolean).join(" ");
}

export type Position = {
  caseId: string;
  auf: number;
  colour: number;
  scramble: string | null;
};
export type Checkpoint = {
  scope: string;
  day: number;
  queue: string[];
  reviewed: string[];
  repeat: string[];
  pending: Later[];
  current: Position | null;
};
export function decodeDrill(
  raw: string,
  scope: string,
  day: number,
  ids: ReadonlySet<string>,
): Checkpoint | null {
  try {
    const x: Checkpoint = JSON.parse(raw);
    if (!x || x.scope !== scope || x.day !== day) return null;
    for (const list of [x.queue, x.reviewed, x.repeat]) {
      if (
        !Array.isArray(list) ||
        list.length > 2000 ||
        !list.every((id) => ids.has(id))
      )
        return null;
    }
    if (
      !Array.isArray(x.pending) ||
      x.pending.length > ids.size ||
      !x.pending.every(
        (item) => ids.has(item.id) && [0, 1, 2].includes(item.wait),
      )
    )
      return null;
    let current: Position | null = null;
    if (x.current !== null) {
      const { caseId, auf, colour, scramble } = x.current;
      if (
        !ids.has(caseId) ||
        ![0, 1, 2, 3].includes(auf) ||
        ![0, 1, 2, 3].includes(colour)
      )
        return null;
      if (
        scramble !== null &&
        (typeof scramble !== "string" ||
          !scramble.length ||
          scramble.length > 1500)
      )
        return null;
      current = { caseId, auf, colour, scramble };
    }
    return {
      scope,
      day,
      current,
      queue: x.queue,
      reviewed: x.reviewed,
      repeat: x.repeat,
      pending: x.pending,
    };
  } catch {
    return null;
  }
}

export function preferVariant<
  T extends {
    moves: string;
    variant: { moves: string; aliases?: readonly { moves: string }[] };
  },
>(ways: T[], preferred: string | undefined) {
  const chosen =
    preferred &&
    (ways.find((x) => x.moves === preferred || x.variant.moves === preferred) ??
      ways.find((x) => x.variant.aliases?.some((a) => a.moves === preferred)));
  return chosen ? [chosen, ...ways.filter((x) => x !== chosen)] : ways;
}
