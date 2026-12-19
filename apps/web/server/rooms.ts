import type { Player, Room } from "../room-protocol";
import { hash, random, rate, session } from "./auth";
import { ApiError, type Env, json, readBody } from "./platform";
import { validateSolution } from "./room-solution";

type State = Omit<Room, "seat" | "scramble" | "players" | "canClaim"> & {
  hostUntil: number;
  players: (Player & {
    identity: string;
    readyUntil?: number;
    receipts?: (string | null)[];
  })[];
  scrambles: string[];
};
function view(state: State, seat: number, guestSeat = false) {
  const { players, scrambles, hostUntil, ...rest } = state;
  return json({
    ...rest,
    seat,
    guestSeat,
    receipts: players[seat]?.receipts ?? [],
    canClaim:
      seat >= 0 &&
      state.host !== seat &&
      state.round < state.count &&
      hostUntil <= Date.now(),
    players:
      seat < 0
        ? []
        : players.map(
            ({ name, profile, times, sources, results, readyUntil }) => ({
              name,
              profile,
              times,
              ...(state.smart && state.round === -1
                ? { cubeReady: (readyUntil ?? 0) > Date.now() }
                : {}),
              ...(results ? { results } : {}),
              ...(sources ? { sources } : {}),
            }),
          ),
    scramble: seat < 0 ? "" : (scrambles[state.round] ?? ""),
  } satisfies Room);
}
function integer(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
}
const invalid = () => new ApiError(400, "invalid");
const conflict = () => new ApiError(409, "changed");
const token = /^[a-f0-9]{32}$/;
export async function roomApi(request: Request, env: Env) {
  if (
    request.method !== "POST" ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    throw invalid();
  const body = await readBody(request, 16000);
  const {
    action,
    key,
    profile,
    id,
    limit,
    count,
    smart,
    format,
    scrambles,
    ms,
    moves,
    round,
  } = body;
  if (typeof key !== "string" || !token.test(key)) throw invalid();
  if (action === "create" || action === "join")
    await rate(env, "rooms", [
      [
        request.headers.get("cf-connecting-ip") ?? "local",
        action === "create" ? 30 : 120,
      ],
    ]);
  const account =
    profile === true ? (await session(request, env)).account : null;
  if (account && body.owner !== undefined && body.owner !== account)
    throw new ApiError(401, "signed_out");
  const guest = account ? await hash(`guest:${key}`) : null;
  const identity = await hash(account ? `profile:${account}` : `guest:${key}`);
  async function player() {
    const me = account
      ? await env.DB.prepare(
          "SELECT name, handle FROM profile WHERE account=? AND hidden=0",
        )
          .bind(account)
          .first<{ name: string; handle: string | null }>()
      : null;
    const value = me?.name || me?.handle || body.name;
    if (typeof value !== "string") throw invalid();
    const name = value.trim();
    if (!name || name.length > 60 || /[\p{Cc}\p{Cf}]/u.test(name))
      throw invalid();
    return { identity, name, profile: !!account, times: [] };
  }
  if (action === "create") {
    if (
      !integer(limit, 2, 20) ||
      !integer(count, 1, 12) ||
      typeof smart !== "boolean" ||
      !(
        format === "best" ||
        format === "wins" ||
        (format === "ao5" && count === 5)
      )
    )
      throw invalid();
    const state: State = {
      id: random(16),
      expiresAt: Date.now() + 86400000,
      limit,
      count,
      smart,
      format,
      players: [await player()],
      host: 0,
      hostUntil: Date.now() + 120000,
      round: -1,
      scrambles: [],
    };
    await env.DB.prepare(
      "INSERT INTO solve_room(id,state,expires) VALUES (?,?,?)",
    )
      .bind(state.id, JSON.stringify(state), state.expiresAt)
      .run();
    return view(state, 0);
  }
  if (typeof id !== "string" || !token.test(id)) throw invalid();
  // A concurrent result or join changes the revision. Reapply against the new seats and round.
  for (let retry = 0; retry < 20; retry++) {
    const row = await env.DB.prepare(
      "SELECT expires,state,revision FROM solve_room WHERE id=? AND expires>?",
    )
      .bind(id, Date.now())
      .first<{ expires: number; state: string; revision: number }>();
    if (!row) throw new ApiError(404, "expired");
    const state = JSON.parse(row.state) as State;
    state.expiresAt = row.expires;
    const { players } = state;
    const guestSeat =
      guest !== null && players.some((p) => p.identity === guest);
    let seat = players.findIndex((p) => p.identity === identity);
    state.host ??= 0;
    state.hostUntil ??= 0;
    const live = state.round < state.count;
    const now = Date.now();
    // Refresh the lease sparingly while the host is present. A transfer never reorders seats.
    if (action === "read") {
      const player = players[seat];
      let changed = false;
      if (
        state.smart &&
        state.round === -1 &&
        player &&
        typeof body.cubeReady === "boolean"
      ) {
        const until = player.readyUntil ?? 0;
        if (body.cubeReady ? until < now + 15000 : until > 0) {
          player.readyUntil = body.cubeReady ? now + 30000 : 0;
          changed = true;
        }
      }
      if (live && seat === state.host && state.hostUntil <= now + 90000) {
        state.hostUntil = now + 120000;
        changed = true;
      }
      if (!changed) return view(state, seat, guestSeat);
    } else if (action === "claim" || action === "handoff") {
      if (seat < 0 || (action === "handoff" && seat !== state.host))
        throw new ApiError(403, "forbidden");
      if (!live || (action === "claim" && state.hostUntil > now))
        throw conflict();
      const next = action === "claim" ? seat : body.next;
      if (!integer(next, 0, players.length - 1) || next === state.host)
        throw invalid();
      state.host = next;
      state.hostUntil = now + 120000;
    } else if (action === "join") {
      if (seat >= 0) return view(state, seat, guestSeat);
      if (guestSeat) throw conflict();
      if (state.round !== -1) throw new ApiError(409, "started");
      if (players.length >= state.limit) throw new ApiError(409, "full");
      const next = await player();
      if (players.some((p) => p.name.toLowerCase() === next.name.toLowerCase()))
        throw new ApiError(409, "taken");
      seat = players.push(next) - 1;
    } else {
      const self = players[seat];
      if (!self || (action !== "solve" && seat !== state.host))
        throw new ApiError(403, "forbidden");
      if (seat === state.host) state.hostUntil = now + 120000;
      if (action === "start") {
        if (state.smart && players.some((p) => (p.readyUntil ?? 0) <= now))
          throw new ApiError(409, "unready");
        if (state.round !== -1 || players.length < 2) throw conflict();
        if (
          !Array.isArray(scrambles) ||
          scrambles.length !== state.count ||
          !scrambles.every(
            (s) =>
              typeof s === "string" &&
              /^[URFDLB]2?'?( [URFDLB]2?'?){9,39}$/.test(s),
          )
        )
          throw invalid();
        state.scrambles = scrambles;
        state.round = 0;
      } else {
        if (round !== state.round || round < 0 || round >= state.count)
          throw conflict();
        if (action === "solve") {
          if (body.seat !== undefined && body.seat !== seat)
            throw new ApiError(403, "identity");
          if (self.times.length !== round) throw conflict();
          if (!integer(ms, 0, 86400000)) throw invalid();
          if (
            ms &&
            (state.smart || moves !== undefined) &&
            (!Array.isArray(moves) ||
              moves.length > 1000 ||
              !moves.every(
                (m) => typeof m === "string" && /^[URFDLB]2?'?$/.test(m),
              ) ||
              !validateSolution(state.scrambles[round] ?? "", moves))
          )
            throw new ApiError(400, "cube");
          const { rawMs, penalty, receipt } = body;
          if (
            receipt !== undefined &&
            (typeof receipt !== "string" || !token.test(receipt))
          )
            throw invalid();
          if (
            (rawMs !== undefined || penalty !== undefined) &&
            (!integer(rawMs, 0, 86400000) ||
              typeof penalty !== "boolean" ||
              (penalty && rawMs === 0) ||
              rawMs + (penalty ? 2000 : 0) !== ms)
          )
            throw invalid();
          self.receipts ??= Array(round).fill(null);
          self.receipts.push(typeof receipt === "string" ? receipt : null);
          self.results ??= Array(round).fill(null);
          self.results.push(
            typeof rawMs === "number"
              ? { rawMs, penalty: penalty === true }
              : null,
          );
          self.sources ??= Array(self.times.length).fill(null);
          self.sources.push(
            ms ? (moves !== undefined ? "moves" : "timer") : null,
          );
          self.times.push(ms);
        } else if (action === "advance") {
          for (const p of players)
            if (p.times.length === round) {
              p.times.push(0);
              p.sources?.push(null);
              p.results?.push(null);
              p.receipts?.push(null);
            }
        } else throw invalid();
        if (players.every((p) => p.times.length > round)) state.round++;
      }
    }
    const result = await env.DB.prepare(
      "UPDATE solve_room SET state=?,revision=revision+1 WHERE id=? AND revision=? AND expires>?",
    )
      .bind(JSON.stringify(state), id, row.revision, Date.now())
      .run();
    if (result.meta.changes) return view(state, seat, guestSeat);
  }
  throw conflict();
}
