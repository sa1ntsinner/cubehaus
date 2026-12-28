import type { Trace } from "@cubehaus/coach/rhythm";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { backupFileName, handOff } from "../backup-file";
import { GanCapture } from "../hardware/gan-cube";
import type { CubeReading } from "../hardware/smart-cube";
import { REST_MS } from "../input/attempt";
import { strayControl } from "../input/focus-intent";
import { useAttemptScreen } from "../input/held-screen";
import { ScreenKeys } from "../keys/KeyLines";
import { actionKey, type Keymap, keysFor } from "../keys/keymap";
import { closeLevel, levelHere, openLevel } from "../navigation";
import { inPhoneApp } from "../phone-app";
import { Cube3D } from "../scramble/Cube3D";
import { Back } from "../screens/Back";
import { Chevron } from "../screens/Chevron";
import { PopMenu } from "../screens/PopMenu";
import { Moves } from "../screens/Timer";
import { WayBack } from "../screens/WayBack";
import type { Settings } from "../settings";
import type { Text } from "../text";
import {
  connectAttempt,
  reconnecting,
  time,
  useHandClock,
  useReadings,
  useRoomCube,
} from "./Attempt";
import {
  type CubeKind,
  CubePanel,
  canConnect,
  type Why,
  whyFailed,
} from "./CubePanel";
import { noteCube } from "./cube-known";
import { usePracticeAnalysis } from "./practice-analysis";
import {
  limit,
  maxBytes,
  type Practised,
  practiceFile,
  readPractice,
} from "./practice-file";
import { scrambleGuide } from "./practice-guide";
import { Facts, type Kept, REVIEW, Review, type ReviewTab } from "./Review";
import { Ticking } from "./Ticking";
import "../design/solve-window.css";
import "./practice.css";

/** The battery is worth a word from here down. */
const LOW = 15;
/** The levels over the first view (navigation.ts, `openLevel`). */
const HAND = "cube-hand";
const REVIEWED = "cube-review";

/**
 * Test builds only: `test-scramble` is the scramble, as on the timer, or several in turn
 * with a bar between them; a check that holds the page's `scrambleGate` holds the making.
 */
let given = 0;
async function test() {
  if (import.meta.env.VITE_TEST_HOOKS !== "1") return null;
  await (globalThis as { scrambleGate?: () => Promise<void> }).scrambleGate?.();
  const set = new URLSearchParams(location.search)
    .get("test-scramble")
    ?.split("|");
  return set?.[given++ % set.length] ?? null;
}

/** A scramble at a time, the next one made while this one is solved. */
function useScrambles() {
  const [scramble, set] = useState("");
  const [failed, fail] = useState(false);
  const ahead = useRef<Promise<string> | null>(null);
  const live = useRef(false);
  const next = useCallback(() => {
    const make = async () => {
      const set = await test();
      if (set) return set;
      const { cubingGenerate } = await import("@cubehaus/scramble/cubing");
      return cubingGenerate("333");
    };
    const wanted = ahead.current ?? make();
    ahead.current = null;
    set("");
    fail(false);
    wanted.then(
      (value) => {
        if (!live.current) return;
        set(value);
        ahead.current = make();
        ahead.current.catch(() => {
          ahead.current = null;
        });
      },
      () => {
        if (live.current) fail(true);
      },
    );
  }, []);
  useEffect(() => {
    live.current = true;
    next();
    return () => {
      live.current = false;
    };
  }, [next]);
  return { scramble, failed, next };
}

export function Practice({
  words,
  holdMs,
  running: shows,
  keymap,
}: {
  keymap: Keymap;
  words: Text;
  holdMs: number;
  running: Settings["running"];
}) {
  const ru = words.language === "ru";
  const t = (en: string, translation: string) => (ru ? translation : en);
  const link = useRoomCube(false, true);
  const [log] = useState(() => new GanCapture());
  const { scramble, failed, next: another } = useScrambles();
  const [history, remember] = useState<Practised[]>([]);
  usePracticeAnalysis(history);

  // The cube: how its connection stands, and where it is on the scramble.
  const [phase, setPhase] = useState<CubeReading["phase"] | "asking">();
  const was = useRef(phase);
  const change = useCallback(
    (to: CubeReading["phase"] | "asking" | undefined) => {
      was.current = to;
      setPhase(to);
    },
    [],
  );
  const [kind, setKind] = useState<CubeKind>("i4");
  const [why, because] = useState<Why>();
  const entered = useRef(false);
  const [provide, ask] = useState<(mac: string) => void>();
  const [battery, charge] = useState<number>();
  const [position, setPosition] = useState<string>();
  const [next, setNext] = useState<string>();
  const [started, begin] = useState(0);
  /** The cube is out of reach in the middle of a solve and being called back. */
  const [away, setAway] = useState(false);
  const [recording, record] = useState(false);
  const [unsaved, fail] = useState(false);

  const [result, setResult] = useState<{ ms: number; cube: boolean }>();
  const [penalty, setPenalty] = useState(false);
  // Timing by hand and the last solves are levels over this screen: the system's Back and a
  // swipe from the edge come out of them as the way back does (navigation.ts, `openLevel`).
  const [byHand, setByHand] = useState(
    () => typeof window !== "undefined" && levelHere() === HAND,
  );
  const [reviewing, setReviewing] = useState(false);
  const [tab, setTab] = useState<ReviewTab>("steps");

  // The session's file, going out: what was saved is the session as it then stood.
  const [filed, setFiled] = useState<{ as: readonly Trace[]; ok: boolean }>();
  const saving = useRef(false);
  async function save() {
    if (saving.current) return;
    saving.current = true;
    const as = history;
    try {
      const sent = await handOff(
        backupFileName(new Date(), "practice"),
        practiceFile(as),
      );
      // A share sheet closed with no choice made changed nothing.
      if (sent !== "left") setFiled({ as, ok: true });
    } catch {
      setFiled({ as, ok: false });
    } finally {
      saving.current = false;
    }
  }
  const kept: Kept = {
    state: filed?.as !== history ? "unsaved" : filed.ok ? "saved" : "failed",
    save: () => void save(),
  };

  // And coming in: a file is opened only while nothing else was begun since.
  const opening = useRef(0);
  const [file, setFile] = useState<"reading" | "failed">();
  const forgetFile = () => {
    opening.current += 1;
    setFile(undefined);
  };
  useEffect(
    () => () => {
      opening.current += 1;
    },
    [],
  );
  async function openFile(chosen: File) {
    opening.current += 1;
    const mine = opening.current;
    setFile("reading");
    try {
      if (chosen.size > maxBytes) throw new Error("Too large");
      const rows = await readPractice(await chosen.text());
      if (mine !== opening.current) return;
      setFile(undefined);
      remember((old) => (old.length ? old : rows));
      setFiled({ as: rows, ok: true });
      setTab("session");
      openLevel(REVIEWED);
      setReviewing(true);
    } catch {
      if (mine === opening.current) setFile("failed");
    }
  }

  const receive = useCallback(
    (reading: CubeReading) => {
      const before = was.current;
      if (reading.phase === "invalid") {
        because(
          before === "asking"
            ? whyFailed(undefined, entered.current)
            : before === "running"
              ? "solve"
              : "lost",
        );
        ask(undefined);
      }
      const turned = link.current?.device?.position();
      setPosition(reading.phase === "ready" ? (turned ?? scramble) : turned);
      setNext(reading.phase === "setup" ? reading.next : undefined);
      if (reading.phase === "running" && before !== "running")
        begin(performance.now());
      setAway(reading.phase === "running" && reading.away === true);
      change(reading.phase);
      if (reading.phase === "done") {
        const { ms, moves, offsets, timingQuality, turnStream } = reading;
        remember((old) =>
          [
            ...old,
            {
              ms,
              moves,
              offsets,
              scramble,
              ...(turnStream ? { turnStream } : {}),
              ...(timingQuality ? { timingQuality } : {}),
            },
          ].slice(-limit),
        );
        setResult({ ms, cube: true });
      }
    },
    [scramble, link, change],
  );
  useReadings(link, scramble, receive, !scramble || !!result, () => {
    because("lost");
    change("invalid");
  });

  function connect(to: CubeKind) {
    // One link at a time, and none before there is a scramble to follow.
    const linked = () => link.current !== null;
    if (linked() || !scramble) return;
    forgetFile();
    entered.current = false;
    setKind(to);
    because(undefined);
    ask(undefined);
    charge(undefined);
    if (to === "i4") {
      if (recording) log.start();
      else log.stop();
    }
    // What a link says counts only while it is the room's.
    const mine: { link: ReturnType<typeof useRoomCube>["current"] } = {
      link: null,
    };
    void connectAttempt(
      link,
      scramble,
      receive,
      (state, error) => {
        if (state === "invalid") {
          because(whyFailed(error, entered.current));
          ask(undefined);
        }
        change(state);
      },
      to === "i4"
        ? {
            log,
            onInfo: (details) => {
              if (link.current === mine.link) charge(details.battery);
            },
            requestMac: () =>
              new Promise<string>((resolve, reject) => {
                const own = mine.link;
                if (!own || link.current !== own) {
                  reject(new Error("No longer connecting"));
                  return;
                }
                own.controller.signal.addEventListener(
                  "abort",
                  () => reject(own.controller.signal.reason),
                  { once: true },
                );
                ask(() => (mac: string) => {
                  entered.current = true;
                  ask(undefined);
                  resolve(mac);
                });
              }),
          }
        : undefined,
    );
    mine.link = link.current;
    if (mine.link)
      mine.link.lost = () => {
        because("lost");
        change("invalid");
      };
  }
  function disconnect() {
    link.current?.controller.abort();
    link.current = null;
    log.stop();
    ask(undefined);
    because(undefined);
    change(undefined);
  }
  // The penalty stands beside the solve's own time, which stays the cube's.
  const plus2 = result?.cube ? history.at(-1)?.plus2 === true : penalty;
  function penalise() {
    if (!result?.cube) {
      setPenalty(!penalty);
      return;
    }
    remember((old) => {
      const last = old.at(-1);
      if (!last) return old;
      const { plus2: had, ...raw } = last;
      return [...old.slice(0, -1), had ? raw : { ...raw, plus2: true }];
    });
  }
  function advance() {
    setResult(undefined);
    setPenalty(false);
    another();
  }

  const connected =
    phase === "setup" ||
    phase === "ready" ||
    phase === "running" ||
    (phase === "done" && !!link.current);
  // From now on the menu of a session leads here (rooms/cube-known.ts).
  useEffect(() => {
    if (connected) noteCube();
  }, [connected]);
  const stoppedAt = useRef(Number.NEGATIVE_INFINITY);
  const hand = useHandClock(
    byHand && !result && !!scramble,
    holdMs,
    useCallback((ms: number) => {
      stoppedAt.current = performance.now();
      setResult({ ms, cube: false });
    }, []),
  );
  const solving = phase === "running" || hand.running !== undefined;
  useAttemptScreen(solving || hand.clock.phase === "holding");
  const view = result
    ? "result"
    : reviewing
      ? "review"
      : failed
        ? "failed"
        : byHand
          ? "hand"
          : connected
            ? "live"
            : "cube";

  // The one press of each view, from the keyboard: Space or Enter.
  const main = useRef<HTMLElement>(null);
  const press = useRef<(event: KeyboardEvent) => void>(() => {});
  press.current = (event) => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.repeat) return;
    if (event.defaultPrevented || solving) return;
    const on = event.target instanceof HTMLElement ? event.target : null;
    if (event.key === "Escape") {
      const out = main.current?.querySelector<HTMLElement>(
        '[data-action="cube-cancel"], [data-look="back"]',
      );
      const cancel = main.current?.querySelector<HTMLElement>(
        '[data-action="cube-cancel"]',
      );
      event.preventDefault();
      (cancel ?? out)?.click();
      return;
    }
    if (on?.closest("input")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (!main.current?.querySelector('[data-part="cube-review"]')) return;
      const to =
        REVIEW[REVIEW.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1)];
      event.preventDefault();
      if (to) setTab(to);
      return;
    }
    if (view === "result" && actionKey(keymap, "solve.plus2", event)) {
      event.preventDefault();
      if (performance.now() - stoppedAt.current >= REST_MS) penalise();
      return;
    }
    if (event.key !== "Enter" && event.code !== "Space") return;
    if (on?.closest("button,a") && !strayControl(on)) return;
    // A second press of the hand that stopped the clock is not the next solve.
    if (view === "result" && performance.now() - stoppedAt.current < REST_MS) {
      event.preventDefault();
      return;
    }
    if (view === "result") advance();
    else if (view === "failed") another();
    else if (view === "cube" && phase !== "asking" && canConnect())
      connect(kind);
    else return;
    event.preventDefault();
  };
  useLayoutEffect(() => {
    const down = (event: KeyboardEvent) => press.current(event);
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
  // The ground round the time takes the press too.
  const ground = useRef<HTMLDivElement>(null);
  const onward = useRef(advance);
  onward.current = advance;
  useEffect(() => {
    const at = ground.current;
    if (view !== "result" || !at) return;
    const click = () => onward.current();
    at.addEventListener("click", click);
    return () => at.removeEventListener("click", click);
  }, [view]);

  const shown = result && time(result.ms + (plus2 ? 2000 : 0));
  const title = t("Smart cube", "Смарт-куб");
  const lines = [
    ...(view === "hand"
      ? [
          {
            id: "cube.time",
            title: t(
              "Hold and let go to start, any key to stop",
              "Зажмите и отпустите, чтобы начать. Остановит любая клавиша",
            ),
            keys: ["Space"],
          },
        ]
      : view === "result"
        ? [
            {
              id: "cube.next",
              title: t("Next solve", "Следующая сборка"),
              keys: ["Space", "Enter"],
            },
            {
              id: "cube.plus2",
              title: "+2",
              keys: keysFor(keymap, "solve.plus2"),
            },
          ]
        : view === "cube" && canConnect()
          ? [
              {
                id: "cube.connect",
                title: t("Connect the cube", "Подключить куб"),
                keys: ["Space", "Enter"],
              },
            ]
          : []),
    ...(view === "review" || (view === "result" && result?.cube)
      ? [
          {
            id: "cube.review",
            title: t("Another view of the solve", "Другой вид разбора"),
            keys: ["ArrowLeft", "ArrowRight"],
          },
        ]
      : []),
    { id: "cube.back", title: t("Back", "Назад"), keys: ["Escape"] },
  ];
  const leaveHand = () => {
    setByHand(false);
    if (result) advance();
  };
  const out = byHand
    ? () => {
        if (!closeLevel(HAND)) leaveHand();
      }
    : reviewing && !result
      ? () => {
          if (!closeLevel(REVIEWED)) setReviewing(false);
        }
      : null;
  const stepped = useRef(() => {});
  stepped.current = () => {
    const level = levelHere();
    if (byHand !== (level === HAND)) {
      if (byHand) leaveHand();
      else setByHand(true);
    }
    if (reviewing && level !== REVIEWED) setReviewing(false);
  };
  useEffect(() => {
    const step = () => stepped.current();
    window.addEventListener("popstate", step);
    return () => window.removeEventListener("popstate", step);
  }, []);
  return (
    <main
      ref={main}
      data-part="cube-room"
      data-look="page"
      data-no-timer=""
      data-view={view}
      data-solving={solving || undefined}
    >
      <ScreenKeys lines={lines} words={words} closeLabel={title} />
      <header data-part="cube-head">
        {solving ? null : out ? (
          <Back onClick={out}>{t("Smart cube", "Смарт-куб")}</Back>
        ) : (
          <WayBack />
        )}
        {!solving && !byHand && !reviewing && phase !== "asking" && (
          <CubeMenu
            ru={ru}
            log={log}
            connected={connected}
            name={
              kind === "i4"
                ? "GAN i4"
                : (link.current?.device?.name ?? t("Smart cube", "Смарт-куб"))
            }
            battery={battery}
            recording={recording}
            record={record}
            disconnect={disconnect}
            failed={fail}
          />
        )}
      </header>
      <h1 data-quiet={(view !== "cube" && view !== "failed") || undefined}>
        {view === "review" ? t("Last solves", "Последние сборки") : title}
      </h1>
      {/* Said once the time is final, never while it runs. */}
      <p data-part="cube-said" data-quiet="" role="status">
        {result &&
          `${t("Time", "Время")} ${shown}${plus2 ? t(", with +2", ", с +2") : ""}`}
      </p>
      {unsaved && (
        <p role="alert" data-part="cube-alert">
          {t(
            "Couldn’t save the log. Try again.",
            "Не удалось сохранить лог. Повторите попытку.",
          )}
        </p>
      )}
      {view === "result" && result ? (
        <>
          <div ref={ground} data-part="cube-result">
            <strong data-clock="">{shown}</strong>
            {result.cube && <Facts ru={ru} trace={history.at(-1)} />}
          </div>
          {result.cube && (
            <Review
              ru={ru}
              history={history}
              tab={tab}
              onTab={setTab}
              kept={kept}
            />
          )}
          <div data-part="cube-actions">
            <button
              type="button"
              data-look="toggle"
              aria-pressed={plus2}
              onClick={penalise}
            >
              +2
            </button>
            <button
              type="button"
              data-look="plate"
              data-weight="primary"
              onClick={advance}
            >
              {t("Next solve", "Следующая сборка")}
              <span data-part="cube-key" data-input="keys" aria-hidden="true">
                {t("Space", "Пробел")}
              </span>
            </button>
          </div>
        </>
      ) : view === "review" ? (
        <Review
          ru={ru}
          history={history}
          tab={tab}
          onTab={setTab}
          kept={kept}
        />
      ) : view === "failed" ? (
        <section data-part="cube-panel" data-state="scramble">
          <div role="status">
            <h2>{t("No scramble", "Нет скрамбла")}</h2>
            <p>{t("It could not be made.", "Не получилось его составить.")}</p>
          </div>
          <button
            type="button"
            data-look="plate"
            data-weight="primary"
            onClick={another}
          >
            {t("Try again", "Ещё раз")}
          </button>
        </section>
      ) : view === "hand" ? (
        <>
          {scramble && !solving && <Line scramble={scramble} />}
          <button
            type="button"
            data-part="cube-hand"
            data-clock=""
            data-phase={hand.clock.phase}
            onPointerDown={(e) => {
              if (e.isPrimary && e.button === 0) {
                e.currentTarget.setPointerCapture(e.pointerId);
                hand.input({ type: "press", at: e.timeStamp });
              }
            }}
            onPointerUp={(e) => {
              if (e.isPrimary) hand.input({ type: "release", at: e.timeStamp });
            }}
            onPointerCancel={(e) =>
              hand.input({ type: "blur", at: e.timeStamp })
            }
            onClick={(e) => {
              // A press with no pointer: Enter, or a screen reader's own.
              if (e.detail === 0)
                hand.input({ type: "activate", at: e.timeStamp });
            }}
          >
            <span>
              {hand.running === undefined ? (
                "0.00"
              ) : (
                <Ticking since={hand.running} shows={shows} />
              )}
            </span>
            {!solving && (
              <small>
                <span data-input="keys">
                  {t(
                    "Hold Space, release to start",
                    "Зажмите пробел и отпустите",
                  )}
                </span>
                <span data-input="touch">
                  {t("Hold, then lift to start", "Зажмите экран и отпустите")}
                </span>
              </small>
            )}
          </button>
        </>
      ) : view === "live" ? (
        phase === "running" ? (
          <Running away={away} started={started} shows={shows} ru={ru} />
        ) : (
          <Setup
            ru={ru}
            scramble={scramble}
            position={position}
            next={next}
            ready={phase === "ready"}
          />
        )
      ) : (
        <>
          <Picture turned="" ru={ru} />
          <CubePanel
            ru={ru}
            kind={kind}
            why={why}
            waiting={!scramble}
            asking={phase === "asking"}
            provide={provide}
            connect={connect}
            cancel={disconnect}
          />
          {!provide && (
            <Ways
              ru={ru}
              away={phase === "asking"}
              solves={history.length}
              other={() => connect(kind === "i4" ? "other" : "i4")}
              kind={kind}
              waiting={!scramble}
              hand={() => {
                forgetFile();
                openLevel(HAND);
                setByHand(true);
              }}
              review={() => {
                openLevel(REVIEWED);
                setReviewing(true);
              }}
              file={file}
              open={(chosen) => void openFile(chosen)}
            />
          )}
        </>
      )}
    </main>
  );
}

function Line({ scramble, at }: { scramble: string; at?: number | undefined }) {
  return (
    <p data-scramble="" lang="en">
      <Moves line={scramble} event="333" upto={null} now={at} />
    </p>
  );
}

function Picture({ turned, ru }: { turned: string | undefined; ru: boolean }) {
  const moves = useMemo(
    () => (turned ?? "").split(" ").filter(Boolean),
    [turned],
  );
  return (
    <div data-part="cube-picture">
      {turned !== undefined && (
        <div>
          <Cube3D
            size={3}
            scramble=""
            moves={moves}
            label={ru ? "Положение куба" : "Cube position"}
          />
        </div>
      )}
    </div>
  );
}

/**
 * From solved to scrambled, a turn at a time: the scramble with its place marked, the cube
 * as it is in the hands, and under it the one turn to make now, large enough to read with
 * the cube held over the screen.
 */
function Setup({
  ru,
  scramble,
  position,
  next,
  ready,
}: {
  ru: boolean;
  scramble: string;
  position: string | undefined;
  next: string | undefined;
  ready: boolean;
}) {
  const t = (en: string, translation: string) => (ru ? translation : en);
  const guide = useMemo(() => scrambleGuide(scramble), [scramble]);
  const where = useMemo(
    () => (position === undefined ? undefined : guide.read(position)),
    [guide, position],
  );
  if (!scramble) return null;
  const undo = next ? undefined : where?.undo;
  const state = ready ? "ready" : next ? "next" : undo ? "undo" : "lost";
  return (
    <>
      <Line scramble={scramble} at={ready ? guide.count : where?.at} />
      <Picture turned={position} ru={ru} />
      <div data-part="cube-guide" data-state={state} role="status">
        {ready ? (
          <b>{t("Ready. Turn to start", "Готово. Начинайте сборку")}</b>
        ) : state === "lost" ? (
          <b>{t("Solve the cube to begin", "Соберите куб, чтобы начать")}</b>
        ) : (
          <>
            <span>
              {undo ? t("Undo", "Верните") : t("Next turn", "Следующий ход")}
            </span>
            <strong data-turn="">{undo ?? next}</strong>
            {where && (
              <span data-part="cube-count">
                {Math.min(where.at + 1, guide.count)}
                {t(" of ", " из ")}
                {guide.count}
              </span>
            )}
          </>
        )}
      </div>
    </>
  );
}

/**
 * The time as it runs, for the eye alone: the result is the cube's own clock. While the
 * cube is being called back its line under the time says so.
 */
function Running({
  started,
  away,
  shows,
  ru,
}: {
  started: number;
  away: boolean;
  shows: Settings["running"];
  ru: boolean;
}) {
  return (
    <div data-part="cube-running">
      <span data-quiet={away ? undefined : ""} role="status">
        {away ? reconnecting(ru) : ru ? "Сборка…" : "Solving…"}
      </span>
      <strong data-clock="" aria-hidden="true">
        <Ticking since={started} shows={shows} />
      </strong>
    </div>
  );
}

/** The rest of what can be done here, one row each. */
function Ways({
  ru,
  away,
  solves,
  kind,
  other,
  hand,
  review,
  waiting,
  file,
  open,
}: {
  ru: boolean;
  /** Out of sight while a cube is on its way: nothing above moves. */
  away: boolean;
  solves: number;
  kind: CubeKind;
  other: () => void;
  hand: () => void;
  review: () => void;
  /** No scramble yet: a cube has nothing to follow. */
  waiting: boolean;
  file: "reading" | "failed" | undefined;
  open: (chosen: File) => void;
}) {
  const t = (en: string, translation: string) => (ru ? translation : en);
  const failed = file === "failed";
  const row = (
    name: string,
    act: () => void,
    { value, off = false }: { value?: ReactNode; off?: boolean } = {},
  ) => (
    <li>
      <button type="button" data-part="cube-way" disabled={off} onClick={act}>
        <span>{name}</span>
        {value !== undefined && <span data-part="cube-way-value">{value}</span>}
        <Chevron />
      </button>
    </li>
  );
  return (
    <ul data-look="group" data-part="cube-ways" data-away={away || undefined}>
      {canConnect() &&
        row(
          kind === "i4"
            ? inPhoneApp()
              ? "GiiKER 3×3"
              : t("Another cube", "Другой куб")
            : "GAN i4",
          other,
          { off: waiting },
        )}
      {row(t("Time by hand", "Ручной таймер"), hand)}
      {solves > 0 ? (
        row(t("Last solves", "Последние сборки"), review, { value: solves })
      ) : (
        <li>
          <label data-part="cube-way" data-kind="open">
            <span role={failed ? "alert" : undefined}>
              {failed
                ? t(
                    "Not a practice file. Choose another",
                    "Это не файл тренировки. Выберите другой",
                  )
                : t("Open practice file", "Открыть файл тренировки")}
            </span>
            <Chevron />
            <input
              type="file"
              accept=".json,application/json"
              disabled={file === "reading"}
              onChange={(e) => {
                const chosen = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (chosen) open(chosen);
              }}
            />
          </label>
        </li>
      )}
    </ul>
  );
}

/** The cube on show, with its charge; behind it, what is rarely wanted. */
function CubeMenu({
  ru,
  log,
  name,
  battery,
  connected,
  recording,
  record,
  disconnect,
  failed,
}: {
  ru: boolean;
  log: GanCapture;
  name: string;
  battery: number | undefined;
  connected: boolean;
  recording: boolean;
  record: (on: boolean) => void;
  disconnect: () => void;
  failed: (failed: boolean) => void;
}) {
  const t = (en: string, translation: string) => (ru ? translation : en);
  const low = battery !== undefined && battery <= LOW;
  const charge =
    battery === undefined
      ? ""
      : low
        ? t(`, battery low, ${battery} %`, `, батарея садится, ${battery} %`)
        : t(`, battery ${battery} %`, `, батарея ${battery} %`);
  return (
    <PopMenu
      part="cube-menu"
      label={connected ? `${name}${charge}` : t("More", "Ещё")}
      look={
        connected
          ? { "data-look": "plate", "data-size": "compact" }
          : { "data-look": "icon", "data-on": recording ? "" : undefined }
      }
      trigger={
        connected ? (
          <span data-part="cube-name">
            {name}
            {battery !== undefined && (
              <span data-part="cube-battery" data-low={low || undefined}>
                <svg width="24" viewBox="0 0 24 12" aria-hidden="true">
                  <rect x=".75" y=".75" width="19.5" height="10.5" rx="3" />
                  <path d="M22.5 4v4" />
                  <rect
                    data-part="cube-charge"
                    x="3"
                    y="3"
                    width={Math.max(1.5, (15 * battery) / 100)}
                    height="6"
                    rx="1"
                  />
                </svg>
                {battery} %
              </span>
            )}
          </span>
        ) : (
          <span data-part="more-dots" aria-hidden="true" />
        )
      }
      side="below-end"
    >
      {(close) => (
        <>
          {connected && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close();
                disconnect();
              }}
            >
              {t("Disconnect", "Отключить")}
            </button>
          )}
          {!connected && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={recording}
              onClick={() => record(!recording)}
            >
              {t("Packet log", "Лог пакетов")}
            </button>
          )}
          {log.size > 0 && (
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                close();
                log.stop();
                failed(false);
                try {
                  await handOff("cubehaus-gan-i4.json", log.file());
                } catch {
                  failed(true);
                }
              }}
            >
              {t("Save log", "Сохранить лог")}
            </button>
          )}
        </>
      )}
    </PopMenu>
  );
}
