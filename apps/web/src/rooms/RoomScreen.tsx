import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { signInFrom } from "../account/return-to";
import { apiFetch, nativeAccount } from "../account/transport";
import { handOff } from "../backup-file";
import { Compete } from "../competition/Compete";
import { readPlatform } from "../db/safety";
import { useOver } from "../input/over";
import type { Keymap } from "../keys/keymap";
import { inPhoneApp } from "../phone-app";
import { Choice } from "../screens/Choice";
import { LinkCode } from "../screens/LinkCode";
import { Switch } from "../screens/Switch";
import { useEscapeBack, WayBack } from "../screens/WayBack";
import type { Settings } from "../settings";
import type { SocialClient } from "../social/client";
import type { Text } from "../text";
import { Ask } from "./Ask";
import { Attempt, connectAttempt, time, useRoomCube } from "./Attempt";
import { outbox, type Submission } from "./outbox";
import { Practice } from "./Practice";
import { clearExpired, roomMemory } from "./recovery";
import { type Format, type Room, standings } from "./score";
import "./rooms.css";

const pickLink = (field: HTMLInputElement | null) => field?.focus();

let temporaryKey: string | undefined;
function guestKey() {
  try {
    const storage = "cubehaus.room.guest";
    const value = localStorage.getItem(storage);
    if (value && /^[a-f0-9]{32}$/.test(value)) return value;
    const key = crypto.randomUUID().replaceAll("-", "");
    localStorage.setItem(storage, key);
    return key;
  } catch {
    temporaryKey ??= crypto.randomUUID().replaceAll("-", "");
    return temporaryKey;
  }
}

export default function RoomScreen({
  id,
  social,
  words,
  holdMs,
  running,
  keymap,
}: {
  id: string;
  keymap: Keymap;
  social: SocialClient;
  words: Text;
  holdMs: number;
  running: Settings["running"];
}) {
  const { account, me } = useSyncExternalStore(
    social.subscribe,
    social.snapshot,
  );
  const [asGuest, resumeGuest] = useState(false);
  const player = asGuest ? null : account;
  if (id === "practice")
    return (
      <Practice
        words={words}
        holdMs={holdMs}
        running={running}
        keymap={keymap}
      />
    );
  return (
    <Lobby
      key={player ?? ""}
      asGuest={() => resumeGuest(true)}
      id={id}
      owner={player ?? "guest"}
      profile={!!player}
      display={player ? me?.name || me?.handle || "" : ""}
      words={words}
      holdMs={holdMs}
      keymap={keymap}
    />
  );
}
function Lobby({
  asGuest,
  owner,
  id,
  profile,
  display,
  words,
  holdMs,
  keymap,
}: {
  keymap: Keymap;
  id: string;
  asGuest: () => void;
  owner: string;
  profile: boolean;
  display: string;
  words: Text;
  holdMs: number;
}) {
  const ru = words.language === "ru";
  const [room, setRoom] = useState<Room>();
  const [name, setName] = useState("");
  const [limit, setLimit] = useState(5);
  const [format, setFormat] = useState<Format>("ao5");
  const [count, setCount] = useState(5);
  const [smart, setSmart] = useState(false);
  // An address cut or mistyped is no room's, and nobody needs to be asked.
  const whole = !id || /^[a-f0-9]{32}$/.test(id);
  const [error, setError] = useState(
    whole
      ? ""
      : ru
        ? "Комната закрыта или ссылка неверна"
        : "Room expired or link invalid",
  );
  const [offline, setOffline] = useState(false);
  const [handing, setHanding] = useState(false);
  /** Who would be the host, while that is asked. */
  const [heir, setHeir] = useState<{ i: number; name: string }>();
  /** The round whose closing is asked: the next one begins unasked. */
  const [closing, setClosing] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [memory] = useState(() => roomMemory(owner));
  const [last, refreshLast] = useState(() => memory.last());
  const [guestRoom, refreshGuest] = useState(() =>
    profile ? roomMemory("guest").last() : undefined,
  );
  useEffect(() => {
    clearExpired();
  }, []);
  useEffect(() => {
    if (id) return;
    const interval = setInterval(() => {
      refreshLast(memory.last());
      if (profile) refreshGuest(roomMemory("guest").last());
    }, 30000);
    return () => clearInterval(interval);
  }, [id, profile, memory]);
  const [box] = useState(() => outbox(id));
  const [pending, setPending] = useState<Submission>();
  const [halted, halt] = useState(!whole);
  const [personal, savePersonal] = useState<Submission>();
  const current = useRef<{
    room?: Room | undefined;
    pending?: Submission | undefined;
  }>({});
  current.current = { room, pending };
  const linkCube = useRoomCube(
    halted || (room?.round === room?.count && !!room),
  );
  const [connection, change] = useState<"asking" | "invalid" | "connected">();
  const [copied, setCopied] = useState(false);
  const [byHand, setByHand] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timeout);
  }, [copied]);
  const serial = useRef(0);
  const active = useRef(false);
  const failures: Record<string, string> = {
    unready: ru
      ? "Ждём подключения всех кубов"
      : "Waiting for all cubes to connect",
    expired: ru
      ? "Комната закрыта или ссылка неверна"
      : "Room expired or link invalid",
    started: ru ? "Матч уже начался" : "Match already started",
    full: ru ? "Нет свободных мест" : "Room full",
    taken: ru ? "Имя занято" : "Name taken",
    changed: ru ? "Раунд изменился" : "Round changed",
    cube: ru
      ? "Ходы не совпадают со скрамблом"
      : "Moves do not solve this scramble",
    try_later: ru ? "Повторите позже" : "Try again later",
  };
  function stopPolling(expired: boolean) {
    serial.current++;
    const { room, pending } = current.current;
    const seat = room?.seat ?? -1;
    const draft =
      room && seat >= 0 ? memory.read(id, seat, room.round, true) : undefined;
    if (pending) savePersonal(pending);
    else if (draft && room)
      savePersonal({
        round: room.round,
        ms: draft.ms + (draft.penalty ? 2000 : 0),
        rawMs: draft.ms,
        penalty: !!draft.penalty,
        ...(draft.moves ? { moves: draft.moves } : {}),
      });
    if (expired) {
      memory.forget(id);
      if (seat >= 0) {
        box.clear(seat);
        memory.clear(id, seat);
      }
      clearExpired();
    }
    setRoom(undefined);
    setPending(undefined);
    setOffline(false);
    halt(true);
    setError(
      expired
        ? (failures.expired ?? "")
        : ru
          ? "Вернитесь с прежним профилем"
          : "Rejoin with your original profile",
    );
  }
  async function request(
    action: string,
    extra: object = {},
    seat?: number,
  ): Promise<void> {
    if (active.current) return;
    const reading = action === "read";
    const turn = ++serial.current;
    if (!reading) {
      active.current = true;
      setBusy(true);
      setError("");
    }
    try {
      if (action === "start") {
        const { cubingGenerate } = await import("@cubehaus/scramble/cubing");
        const scrambles: string[] = [];
        for (let i = 0; i < (room?.count ?? 0); i++)
          scrambles.push(await cubingGenerate("333"));
        extra = { scrambles };
      }
      if (turn !== serial.current) return;
      const response = await apiFetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...extra,
          id,
          action,
          seat,
          profile,
          ...(profile ? { owner } : {}),
          key: guestKey(),
          ...(reading ? { cubeReady: !!linkCube.current?.device } : {}),
        }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await response.json();
      if (turn !== serial.current) return;
      if (action === "solve" && response.status === 409) return; // Check the committed time on the next read.
      if (
        response.status >= 500 ||
        (response.status === 429 && action === "solve") ||
        response.status === 408
      )
        throw new Error("Unavailable");
      setOffline(false);
      if (data.error === "expired") return stopPolling(true);
      if (
        response.status === 401 ||
        (response.status === 403 && (action === "solve" || reading))
      )
        return stopPolling(false);
      if (
        reading &&
        response.ok &&
        current.current.room &&
        current.current.room.seat >= 0 &&
        data.seat !== current.current.room.seat
      )
        return stopPolling(false);
      if (action === "solve" && seat !== undefined) {
        box.clear(seat);
        setPending(undefined);
      }
      if (!response.ok) {
        setError(
          failures[data.error] ??
            (ru ? "Не удалось выполнить действие" : "Request failed"),
        );
        return;
      }
      if (action === "create") {
        location.hash = `#/rooms/${data.id}`;
        return;
      }
      if (data.seat >= 0) {
        const previous = current.current.room;
        if (
          previous &&
          previous.seat === data.seat &&
          previous.round < data.round &&
          action !== "solve" &&
          !current.current.pending
        ) {
          const draft = memory.read(id, data.seat, previous.round);
          if (draft) {
            savePersonal({
              round: previous.round,
              rawMs: draft.ms,
              penalty: !!draft.penalty,
              ms: draft.ms + (draft.penalty ? 2000 : 0),
              ...(draft.moves ? { moves: draft.moves } : {}),
            });
            setError(
              ru
                ? "Раунд закрыт. Ваша попытка не вошла в зачёт."
                : "Round closed. Your attempt was not counted.",
            );
            memory.clear(id, data.seat);
          }
        }
        if (data.round === data.count) memory.forget(id);
        else memory.remember(id, data.expiresAt);
        if (
          data.players[data.seat].times.length > data.round ||
          data.round === data.count ||
          action === "solve"
        )
          memory.clear(id, data.seat);
      }
      setRoom(data);
      if (reading && data.seat >= 0) {
        const retry = box.check(
          data.seat,
          data.round,
          data.players[data.seat].times,
          (item, recorded) => {
            savePersonal(item);
            setError(
              ru
                ? `Раунд ${item.round + 1} закрыт. В зачёте ${time(recorded)}, ваше время ${time(item.ms)}.`
                : `Round ${item.round + 1} closed. Recorded ${time(recorded)}, you submitted ${time(item.ms)}.`,
            );
          },
          data.receipts,
          data.expiresAt,
        );
        setPending(retry);
        if (retry) await request("solve", retry, data.seat);
      }
    } catch {
      if (turn === serial.current) setOffline(true);
    } finally {
      if (!reading) {
        active.current = false;
        setBusy(false);
      }
    }
  }
  const done = room && room.round === room.count;
  // A request in flight when leaving must not navigate back or replace a new room.
  useEffect(
    () => () => {
      serial.current++;
    },
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: reads depend only on the room and identity, both keyed by the parent.
  useEffect(() => {
    if (!id || done || halted) return;
    let alive = true;
    let timer: number;
    async function poll() {
      if (!document.hidden) await request("read");
      if (alive) timer = window.setTimeout(poll, 2000);
    }
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id, done, halted]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: stopPolling reads the latest room and draft via current
  useEffect(() => {
    if (!room?.expiresAt || halted) return;
    const timeout = setTimeout(
      () => stopPolling(true),
      Math.max(0, room.expiresAt - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [room?.expiresAt, halted]);
  const host = !!room && room.seat === room.host;
  const waiting = room?.round === -1;
  const labels = {
    best: ru ? "Лучшее время" : "Best time",
    wins: ru ? "Победы" : "Round wins",
    ao5: "Ao5",
  };
  const title = ru ? "Собирать вместе" : "Solve together";
  const link =
    (nativeAccount() ? "https://cubehaus.app" : location.origin) +
    "/#/rooms/" +
    id;
  const smartLabel = ru ? "Только смарт-кубы" : "Smart cubes only";
  const joined = room && room.seat >= 0;
  const ranked = room ? standings(room.players, room.format) : [];
  const missing = ranked.filter((p) => p.times.length === room?.round).length;
  const myPlace = ranked.find((p) => p.i === room?.seat)?.place;
  const page = useRef<HTMLElement>(null);
  useOver(page);
  useEscapeBack(!!joined && !done);
  const body = (
    <>
      {id &&
        !joined &&
        !nativeAccount() &&
        typeof navigator !== "undefined" &&
        readPlatform().ios && (
          <a href={`cubehaus://rooms/${id}`}>
            {ru ? "Открыть в приложении" : "Open in app"}
          </a>
        )}
      {guestRoom && !id && guestRoom !== last && (
        <a href={`#/rooms/${guestRoom}`}>
          {ru ? "Комната гостя" : "Guest room"}
        </a>
      )}
      {room?.guestSeat && profile && !joined && (
        <button type="button" onClick={asGuest}>
          {ru ? "Продолжить гостем" : "Resume as guest"}
        </button>
      )}
      {!id && last && (
        <a href={`#/rooms/${last}`}>
          {ru ? "Вернуться в комнату" : "Resume room"}
        </a>
      )}
      {room && !done && (
        <p data-part="room-terms">
          {labels[room.format]}
          {room.format !== "ao5" && ` · ×${room.count}`}
          {room.smart && ` · ${smartLabel}`}
        </p>
      )}
      {(!id || (room && !joined && !room.guestSeat && waiting)) && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!(display || name).trim()) {
              // Spaces pass `required`: they are cleared, and the keys go there.
              setName("");
              document.getElementById("room-name")?.focus();
              return;
            }
            request(id ? "join" : "create", {
              name: display || name,
              limit,
              format,
              count: format === "ao5" ? 5 : count,
              smart,
            });
          }}
        >
          <ul data-look="group">
            <li>
              {display ? (
                <>
                  <span>{ru ? "Имя" : "Name"}</span>
                  <bdi>{display}</bdi>
                </>
              ) : (
                <>
                  <label htmlFor="room-name">
                    {profile
                      ? ru
                        ? "Имя"
                        : "Display name"
                      : ru
                        ? "Имя гостя"
                        : "Guest name"}
                  </label>
                  <input
                    id="room-name"
                    type="text"
                    required
                    maxLength={24}
                    autoComplete="nickname"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </>
              )}
            </li>
            {!id && (
              <>
                <li>
                  <label htmlFor="room-seats">{ru ? "Места" : "Seats"}</label>
                  <Choice
                    id="room-seats"
                    data-look="menu"
                    value={limit}
                    onChange={(picked) => setLimit(+picked)}
                  >
                    {Array.from({ length: 19 }, (_, i) => i + 2).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </Choice>
                </li>
                <li>
                  <label htmlFor="room-scoring">
                    {ru ? "Зачёт" : "Scoring"}
                  </label>
                  <Choice
                    id="room-scoring"
                    data-look="menu"
                    value={format}
                    onChange={(picked) => setFormat(picked as Format)}
                  >
                    {(["ao5", "best", "wins"] as const).map((f) => (
                      <option key={f} value={f}>
                        {labels[f]}
                      </option>
                    ))}
                  </Choice>
                </li>
                {format !== "ao5" && (
                  <li>
                    <label htmlFor="room-solves">
                      {ru ? "Сборки" : "Solves"}
                    </label>
                    <Choice
                      id="room-solves"
                      data-look="menu"
                      value={count}
                      onChange={(picked) => setCount(+picked)}
                    >
                      {[1, 3, 5, 7, 10, 12].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </Choice>
                  </li>
                )}
                <li>
                  <label htmlFor="room-smart">{smartLabel}</label>
                  <Switch
                    id="room-smart"
                    checked={smart}
                    onChange={(on) => setSmart(on)}
                  />
                </li>
              </>
            )}
          </ul>
          <button data-primary="" disabled={busy} type="submit">
            {busy
              ? ru
                ? id
                  ? "Входим…"
                  : "Создаём…"
                : id
                  ? "Joining…"
                  : "Creating…"
              : id
                ? !profile
                  ? ru
                    ? "Войти как гость"
                    : "Join as guest"
                  : ru
                    ? "Войти в комнату"
                    : "Join room"
                : ru
                  ? "Создать комнату"
                  : "Create room"}
          </button>
          {!profile && (
            <button
              type="button"
              onClick={() => {
                signInFrom(location.hash);
                location.hash = "#/settings/account";
              }}
            >
              {ru ? "Войти" : "Sign in or sign up"}
            </button>
          )}
        </form>
      )}
      {id && !room && !error && !offline && (
        <p role="status">{ru ? "Открываем комнату…" : "Opening the room…"}</p>
      )}
      {room && !joined && !room.guestSeat && !waiting && (
        <p>
          {done ? (ru ? "Матч завершён" : "Match finished") : failures.started}
        </p>
      )}
      {room && joined && (
        <>
          {waiting ? (
            <>
              <button
                data-primary=""
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setCopied(true);
                    setByHand(false);
                  } catch {
                    setByHand(true);
                  }
                }}
              >
                {copied
                  ? ru
                    ? "Скопировано"
                    : "Copied"
                  : ru
                    ? "Копировать ссылку"
                    : "Copy invite link"}
              </button>
              {byHand && (
                <input
                  type="text"
                  data-part="room-link"
                  readOnly
                  aria-label={ru ? "Ссылка" : "Invite link"}
                  value={link}
                  // The browser keeps its clipboard shut: the link stands picked, to copy.
                  ref={pickLink}
                  onFocus={(e) => e.currentTarget.select()}
                />
              )}
              <p>
                {room.players.length} / {room.limit}
              </p>
              <LinkCode
                link={link}
                label={ru ? "QR-код приглашения" : "Invite QR code"}
              />
              {room.smart &&
                (!inBrowserWithCube() ? (
                  <p>
                    {ru
                      ? "Смарт-кубу нужен Chrome или приложение с GiiKER 3×3"
                      : "A smart cube needs Chrome, or the app with a GiiKER 3×3"}
                  </p>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={
                        connection === "asking" || connection === "connected"
                      }
                      onClick={() =>
                        connectAttempt(
                          linkCube,
                          "R U",
                          (reading) =>
                            change(
                              reading.phase === "invalid"
                                ? "invalid"
                                : "connected",
                            ),
                          change,
                        )
                      }
                    >
                      {connection === "asking"
                        ? "…"
                        : connection === "connected"
                          ? ru
                            ? "Куб подключён"
                            : "Cube connected"
                          : ru
                            ? "Подключить смарт-куб"
                            : "Connect smart cube"}
                    </button>
                    {connection === "invalid" && (
                      <p role="alert">
                        {ru
                          ? "Проверьте подключение куба"
                          : "Check cube connection"}
                      </p>
                    )}
                  </>
                ))}
            </>
          ) : (
            !done && (
              <>
                <h2>
                  {ru ? "Раунд" : "Round"} {room.round + 1} / {room.count}
                </h2>
                {pending ? (
                  <p role="status">
                    {time(pending.ms)} ·{" "}
                    {offline
                      ? ru
                        ? "Отправим при подключении"
                        : "Will send when online"
                      : ru
                        ? "Отправляем…"
                        : "Sending…"}
                  </p>
                ) : room.players[room.seat]?.times.length === room.round ? (
                  <Attempt
                    key={room.round}
                    link={linkCube}
                    memory={memory}
                    expiresAt={room.expiresAt}
                    id={id}
                    seat={room.seat}
                    round={room.round}
                    holdMs={holdMs}
                    words={words}
                    keymap={keymap}
                    ru={ru}
                    scramble={room.scramble}
                    smart={room.smart}
                    busy={busy}
                    submit={(result) => {
                      if (active.current) return;
                      const item = {
                        ...result,
                        receipt: crypto.randomUUID().replaceAll("-", ""),
                        round: room.round,
                      };
                      box.save(room.seat, item, room.expiresAt);
                      setPending(item);
                      void request("solve", item, room.seat);
                    }}
                  />
                ) : (
                  <p>{ru ? "Ждём остальных" : "Waiting for others"}</p>
                )}
              </>
            )
          )}
          {done && (
            <h2 role="status">
              {myPlace
                ? ru
                  ? `Ваше место — ${myPlace} из ${ranked.length}`
                  : `Your place · ${myPlace} of ${ranked.length}`
                : ru
                  ? "Без результата"
                  : "No result"}
            </h2>
          )}
          <ol aria-label={ru ? "Участники" : "Players"}>
            {ranked.map((p) => (
              <li
                key={p.i}
                data-self={p.i === room.seat || undefined}
                data-winner={(done && p.place === 1) || undefined}
              >
                {done && <b data-place="">{p.place ?? "—"}</b>}
                <div>
                  <bdi>{p.name}</bdi>{" "}
                  <small>
                    {waiting &&
                      room.smart &&
                      (p.cubeReady
                        ? ru
                          ? "Куб готов · "
                          : "Cube ready · "
                        : ru
                          ? "Нет куба · "
                          : "No cube · ")}
                    {!p.profile && (ru ? "Гость " : "Guest ")}
                    {p.i === room.host && (ru ? "Ведущий " : "Host ")}
                    {p.i === room.seat && (ru ? "Вы" : "You")}
                  </small>
                  {!waiting && (
                    <span>
                      {p.times
                        .map(
                          (ms, i) =>
                            time(ms) +
                            (p.results?.[i]?.penalty ? " (+2)" : "") +
                            (p.sources?.[i] === "moves" ? " ◇" : ""),
                        )
                        .join("  ·  ")}
                    </span>
                  )}
                </div>
                {!waiting && (
                  <strong>
                    {room.format === "wins"
                      ? -p.value
                      : Number.isFinite(p.value)
                        ? time(p.value)
                        : done
                          ? "DNF"
                          : "—"}
                  </strong>
                )}
              </li>
            ))}
          </ol>
          {ranked.some((p) => p.sources?.includes("moves")) && (
            <small>
              ◇{" "}
              {ru
                ? "Проверена последовательность ходов"
                : "Move sequence verified"}
            </small>
          )}
          {done && (
            <Personal
              value={{
                event: "333",
                times: room.players[room.seat]?.times,
                results: room.players[room.seat]?.results,
              }}
              ru={ru}
            />
          )}
          {room.canClaim && (
            <button
              type="button"
              disabled={busy}
              onClick={() => request("claim")}
            >
              {ru ? "Стать ведущим" : "Take over as host"}
            </button>
          )}
          {waiting &&
            (host && room.players.length < 2 ? (
              <p>{ru ? "Ждём остальных" : "Waiting for others"}</p>
            ) : host ? (
              <button
                type="button"
                disabled={
                  busy ||
                  (room.smart &&
                    (!linkCube.current?.device ||
                      ranked.some((p) => !p.cubeReady)))
                }
                onClick={() => request("start")}
              >
                {busy
                  ? ru
                    ? "Готовим скрамблы…"
                    : "Preparing scrambles…"
                  : ru
                    ? "Начать"
                    : "Start match"}
              </button>
            ) : (
              <p>{ru ? "Ждём старта" : "Waiting for host"}</p>
            ))}
          {host && !done && room.players.length > 1 && (
            <div data-part="room-transfer">
              <button
                type="button"
                aria-expanded={handing}
                onClick={() => {
                  setHeir(undefined);
                  setHanding(!handing);
                }}
              >
                {ru ? "Сменить ведущего" : "Transfer host"}
              </button>
              {handing &&
                ranked
                  .filter((p) => p.i !== room.seat)
                  .map((p) => (
                    <button
                      type="button"
                      disabled={busy}
                      key={p.i}
                      aria-expanded={heir?.i === p.i}
                      onClick={() => setHeir({ i: p.i, name: p.name })}
                    >
                      <bdi>{p.name}</bdi>
                    </button>
                  ))}
              {handing && heir && (
                <Ask
                  key={heir.i}
                  question={
                    ru
                      ? `Сделать ${heir.name} ведущим?`
                      : `Make ${heir.name} the host?`
                  }
                  yes={ru ? "Сделать ведущим" : "Make host"}
                  ru={ru}
                  disabled={busy}
                  onYes={() => {
                    setHeir(undefined);
                    void request("handoff", { next: heir.i });
                  }}
                  onNo={() => setHeir(undefined)}
                />
              )}
            </div>
          )}
          {host && !waiting && !done && !pending && (
            <>
              <button
                type="button"
                disabled={busy}
                aria-expanded={closing === room.round}
                onClick={() =>
                  setClosing(closing === room.round ? undefined : room.round)
                }
              >
                {ru ? "Закрыть раунд" : "Close round"}
              </button>
              {closing === room.round && (
                <Ask
                  question={
                    ru
                      ? `Участников без результата: ${missing}. Записать DNF?`
                      : `Players without a result: ${missing}. Give them DNF?`
                  }
                  yes={ru ? "Закрыть раунд" : "Close round"}
                  ru={ru}
                  disabled={busy}
                  onYes={() => {
                    setClosing(undefined);
                    void request("advance", { round: room.round });
                  }}
                  onNo={() => setClosing(undefined)}
                />
              )}
            </>
          )}
        </>
      )}
      {offline && !pending && (
        <p role="alert">
          {ru ? "Проверьте соединение" : "Check your connection"}
        </p>
      )}
      {personal && <Personal value={personal} ru={ru} />}{" "}
      {error && <p role="alert">{error}</p>}
      {(done || error || (room && !joined && !room.guestSeat && !waiting)) && (
        <a href="#/rooms">{ru ? "Новая комната" : "New room"}</a>
      )}
    </>
  );
  if (!id)
    return (
      <Compete
        ref={page}
        section="room"
        language={ru ? "ru" : "en"}
        data-part="room"
      >
        {body}
      </Compete>
    );
  return (
    <main
      ref={page}
      data-part="room"
      data-look="page"
      data-no-timer=""
      data-seated={(joined && !done) || undefined}
    >
      <WayBack />
      <h1>{done ? (ru ? "Итоги" : "Results") : title}</h1>
      {body}
    </main>
  );
}
function inBrowserWithCube() {
  return inPhoneApp() || "bluetooth" in navigator;
}
function Personal({ value, ru }: { value: object; ru: boolean }) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        type="button"
        data-look="plate"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setFailed(false);
          try {
            await handOff("cubehaus-333.json", JSON.stringify(value));
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {ru ? "Сохранить результат" : "Save my result"}
      </button>
      {failed && (
        <p role="alert">
          {ru ? "Не удалось сохранить файл" : "Couldn’t save the file"}
        </p>
      )}
    </>
  );
}
