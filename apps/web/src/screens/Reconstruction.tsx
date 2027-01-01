import { eventInfo, formatTime, type Solve, shownParts } from "@cubehaus/core";
import {
  caretAfter,
  countMoves,
  detectSteps,
  importText,
  isNotation,
  METHODS,
  METRICS,
  type Method,
  type Metric,
  methodOf,
  methodSteps,
  nextStep,
  parseReconstruction,
  type Reconstruction,
  stepName,
  stepOf,
  stepsAt,
  turnsPerSecond,
} from "@cubehaus/cube";
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppState } from "../app-state";
import { haptic, readyHaptic } from "../feel/haptics";
import { latinLetter } from "../keys/latin";
import { notRead } from "../own-recon";
import {
  type Edit,
  eraseBack,
  formatTps,
  labelLine,
  METRIC_NAME,
  modifyMove,
  nameSteps,
  namesOf,
  newStep,
  reconResult,
  shareBlock,
  splitTimes,
  typeMove,
} from "../recon";
import { Cube3D } from "../scramble/Cube3D";
import {
  madeAt,
  type ReplayPlan,
  replayPlan,
  SPEEDS,
  type Speed,
  slotOf,
} from "../scramble/replay";
import type { Text } from "../text";
import { Choice } from "./Choice";
import { formatFileResult } from "./file-result";
import { HandIcon, ShareButton } from "./ShareButton";
import { Moves, moveKind } from "./Timer";
import "../design/reconstruction.css";
import { Back } from "./Back";

const PREFS = "cubehaus.recon";
type Prefs = { metric: Metric; method: Method; speed: Speed };

function readPrefs(): Prefs {
  const prefs: Prefs = { metric: "stm", method: "cfop", speed: 1 };
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(PREFS) ?? "{}");
    if (kept && typeof kept === "object") {
      const { metric, method, speed } = kept as Partial<Prefs>;
      if (metric && METRICS.includes(metric)) prefs.metric = metric;
      if (method && METHODS.includes(method)) prefs.method = method;
      if (speed && SPEEDS.includes(speed)) prefs.speed = speed;
    }
  } catch {
    // No storage, or not ours: the defaults.
  }
  return prefs;
}
function keepPrefs(prefs: Prefs) {
  try {
    localStorage.setItem(PREFS, JSON.stringify(prefs));
  } catch {
    // Kept for this window only.
  }
}

const lineAt = (value: string, at: number) =>
  value.slice(0, at).split("\n").length - 1;
const coarse = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** What a solve's reconstruction starts from: its own, or a comment that is its moves. */
export function reconDraft(solve: Solve, size: number) {
  const own = solve.solution ?? "";
  if (own.trim() !== "") return { text: own, fromComment: false };
  return isNotation(solve.comment, size)
    ? { text: solve.comment ?? "", fromComment: true }
    : { text: "", fromComment: false };
}

/** One line's text in the scramble's colours, a span a token. */
function lineText(
  recon: Reconstruction,
  line: number,
  event: Solve["event"],
  made: number | null,
  firstStep: ReadonlyMap<number, number>,
): ReactNode[] {
  const row = recon.lines[line];
  if (!row) return [];
  const out: ReactNode[] = [];
  let at = row.start;
  const now = made === null ? -1 : (recon.steps[made - 1]?.token ?? -1);
  for (const [index, token] of recon.tokens.entries()) {
    if (token.line !== line) continue;
    if (token.start > at) out.push(recon.text.slice(at, token.start));
    const step = firstStep.get(index);
    out.push(
      token.kind === "move" ? (
        <span
          key={index}
          data-move={moveKind(token.move ?? token.text, event)}
          data-t={step}
          data-at={index === now || undefined}
          data-after={
            made !== null && step !== undefined && step >= made ? "" : undefined
          }
        >
          {token.text}
        </span>
      ) : (
        <span key={index} data-token={token.kind}>
          {token.text}
        </span>
      ),
    );
    at = token.end;
  }
  if (row.end > at) out.push(recon.text.slice(at, row.end));
  return out;
}

/** How many names stand under the line their `//` ends, and how many are broken inside. */
function broken(sheet: HTMLElement) {
  const range = document.createRange();
  const top = (text: Node, at: number) => {
    range.setStart(text, at);
    range.setEnd(text, at + 1);
    return range.getBoundingClientRect().top;
  };
  let parted = 0;
  let split = 0;
  for (const comment of sheet.querySelectorAll('[data-token="comment"]')) {
    const text = comment.firstChild;
    const all = text?.nodeValue?.trimEnd() ?? "";
    const name = all.slice(2).search(/\S/) + 2;
    if (!text || name < 2) continue;
    const from = top(text, 0);
    if (top(text, name) - from > 2) parted += 1;
    else if (top(text, all.length - 1) - from > 2) split += 1;
  }
  return { parted, split };
}

/**
 * A step's `//` stays with its name. The field breaks its lines as any field does, and the
 * text under it has to break them in the same places: so both give up as many letters of
 * their width as it takes for `//` to go down too. Nothing in the text is changed.
 */
function keepNames(sheet: HTMLElement) {
  sheet.style.removeProperty("--hold");
  if (broken(sheet).parted === 0) return;
  const lines = sheet.querySelector('[data-part="recon-lines"]');
  let best: number[] | undefined;
  let chosen = 0;
  for (let hold = 0; hold <= 12; hold++) {
    sheet.style.setProperty("--hold", `${hold}ch`);
    const { parted, split } = broken(sheet);
    // No name parted, then the fewest lines, then whole names, then the least given up.
    const now = [parted, lines?.clientHeight ?? 0, split];
    const differs = now.findIndex((each, index) => each !== best?.[index]);
    if (
      !best ||
      (differs >= 0 && Number(now[differs]) < Number(best[differs]))
    ) {
      best = now;
      chosen = hold;
    }
  }
  sheet.style.setProperty("--hold", `${chosen}ch`);
}

function firstSteps(recon: Reconstruction): Map<number, number> {
  const first = new Map<number, number>();
  for (const [index, step] of recon.steps.entries())
    if (!first.has(step.token)) first.set(step.token, index);
  return first;
}

/** The numbers of a reconstruction, as its summary and its editor both show them. */
function useNumbers(
  recon: Reconstruction,
  solve: Solve,
  metric: Metric,
  precision: 2 | 3,
) {
  return useMemo(() => {
    const moves = countMoves(recon, metric);
    const tps = turnsPerSecond(moves, solve.timeMs);
    const times = splitTimes(
      recon,
      solve.splits && shownParts(solve.splits, precision),
    );
    return {
      moves,
      tps: tps === null ? null : formatTps(tps),
      lines: recon.lines.map((line, index) => ({
        moves: countMoves(recon, metric, line.from, line.to),
        time:
          times[index] == null
            ? null
            : formatTime(times[index] as number, { precision }),
      })),
      timed: times.some((time) => time !== null),
      result:
        recon.steps.length === 0 ? null : reconResult(recon, solve.scramble),
    };
  }, [recon, solve.timeMs, solve.splits, solve.scramble, metric, precision]);
}

/** A last layer left turned is eight pieces from solved: up to there the count is said. */
const NEAR = 8;

/**
 * Whether the moves solve the scramble. With a word among them that is no move it is that
 * word that is said: skipped, it leaves the cube wrong whatever the rest does.
 */
function Verdict({
  result,
  unread,
  words,
}: {
  result: { solved: boolean; off: number | null } | null;
  unread: string | null;
  words: Text;
}) {
  if (unread)
    return (
      <span data-part="recon-verdict" data-unread="">
        {unread}
      </span>
    );
  if (!result) return null;
  return (
    <span data-part="recon-verdict" data-solved={result.solved || undefined}>
      {result.solved
        ? words.recon.solved
        : result.off !== null && result.off <= NEAR
          ? words.recon.off(result.off)
          : words.recon.notSolved}
    </span>
  );
}

/**
 * A solve's reconstruction as the window shows it at rest (DESIGN.md section 8a): its
 * steps in the scramble's colours with their counts in a column, then whether it solves
 * the scramble, the total and the turns per second. The whole of it opens the editor.
 */
export function ReconSummary({
  solve,
  size,
  words,
  precision,
  onOpen,
}: {
  solve: Solve;
  size: number;
  words: Text;
  precision: 2 | 3;
  onOpen(): void;
}) {
  const { metric } = useMemo(readPrefs, []);
  const recon = useMemo(
    () => parseReconstruction(solve.solution ?? "", size),
    [solve.solution, size],
  );
  const numbers = useNumbers(recon, solve, metric, precision);
  const first = useMemo(() => firstSteps(recon), [recon]);
  return (
    <button
      type="button"
      data-part="recon-summary"
      data-action="recon-open"
      title={words.recon.title}
      onClick={onOpen}
    >
      <span data-part="recon-lines" data-timed={numbers.timed || undefined}>
        {recon.lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines keep their order.
          <span key={index} data-part="recon-line">
            <span data-part="recon-text">
              {lineText(recon, index, solve.event, null, first)}
              {line.start === line.end && "​"}
            </span>
            <span data-part="recon-count">
              {numbers.lines[index]?.moves || ""}
            </span>
            {numbers.timed && (
              <span data-part="recon-time">{numbers.lines[index]?.time}</span>
            )}
          </span>
        ))}
      </span>
      <Totals
        numbers={numbers}
        unread={notRead(recon, words)}
        metric={metric}
        words={words}
      />
    </button>
  );
}

/** Whether it solves the scramble, the count and the turns per second: one line. */
function Totals({
  numbers,
  unread,
  metric,
  words,
  unfinished,
}: {
  numbers: ReturnType<typeof useNumbers>;
  unread: string | null;
  metric: Metric;
  words: Text;
  unfinished?: boolean | undefined;
}) {
  return (
    <span data-part="recon-totals">
      {(!unfinished || unread) && (
        <Verdict result={numbers.result} unread={unread} words={words} />
      )}
      {numbers.moves > 0 && (
        <span>
          {numbers.moves} {METRIC_NAME[metric]}
        </span>
      )}
      {!unfinished && numbers.tps && (
        <span>
          {numbers.tps} {words.recon.tps}
        </span>
      )}
    </span>
  );
}

/**
 * A reconstruction in one line, as the average window lists a solve (DESIGN.md section 8,
 * *The average window*): the summary's own totals, nothing new said.
 */
export function ReconTotals({
  solve,
  size,
  words,
  precision,
  unfinished,
}: {
  solve: Solve;
  size: number;
  words: Text;
  precision: 2 | 3;
  /** Still being entered: how long it is so far, and no verdict on it. */
  unfinished?: boolean;
}) {
  const { metric } = useMemo(readPrefs, []);
  const recon = useMemo(
    () => parseReconstruction(solve.solution ?? "", size),
    [solve.solution, size],
  );
  const numbers = useNumbers(recon, solve, metric, precision);
  return (
    <Totals
      unfinished={unfinished}
      numbers={numbers}
      unread={notRead(recon, words)}
      metric={metric}
      words={words}
    />
  );
}

const FACE_KEYS = ["R", "U", "F", "L", "D", "B"] as const;
const AGAIN_MS = 450;

/**
 * The reconstruction editor (DESIGN.md section 8a): the solve's window turned into a
 * place to write how it was solved. The text is one field, a step a line, coloured as
 * the scramble is; beside it the cube stands at the caret. A touch screen writes with
 * the move keys under the text instead of the system's keyboard.
 */
export function ReconEditor({
  app,
  solve,
  size,
  no,
  words,
  precision,
  meta,
  copyHead,
  onKeep,
  onBack,
  onClose,
}: {
  app: AppState;
  solve: Solve;
  size: number;
  no: number;
  words: Text;
  precision: 2 | 3;
  /** What the head says in place of the solve's number and result (an own scramble). */
  meta?: ReactNode;
  /** The first line Copy gives, in place of the solve's result and puzzle. */
  copyHead?: string;
  /** Keeps the text somewhere else than the stored solve (a draft not saved yet). */
  onKeep?: (text: string) => void;
  /** Back to the solve; the text is kept. */
  onBack(): void;
  onClose(): void;
}) {
  const language = words.language;
  const draft = useMemo(() => reconDraft(solve, size), [solve, size]);
  const start = useRef(draft);
  const [text, setText] = useState(start.current.text);
  const [caret, setCaret] = useState(start.current.text.length);
  const [hover, setHover] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [prefs, setPrefs] = useState(readPrefs);
  const [touch] = useState(coarse);
  // On a touch screen the move keys write; the system's keyboard is for words.
  const [system, setSystem] = useState(false);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  const recon = useMemo(() => parseReconstruction(text, size), [text, size]);
  // The method chosen here; else the one the steps' names say; else the last one used.
  const [picked, setPicked] = useState<Method | null>(null);
  const method = picked ?? methodOf(recon) ?? prefs.method;
  const found = useMemo(
    () => detectSteps(recon, solve.scramble, method),
    [recon, solve.scramble, method],
  );
  const numbers = useNumbers(recon, solve, prefs.metric, precision);
  // While the field is written in, the word at the caret is not said to be wrong, neither
  // on the screen nor to a screen reader: it is not finished.
  const [writing, setWriting] = useState(false);
  const unread = notRead(recon, words, writing ? caret : null);
  const first = useMemo(() => firstSteps(recon), [recon]);
  const total = recon.steps.length;
  const atCaret = stepsAt(recon, caret);
  const made = hover ?? atCaret;
  const moves = useMemo(
    () => recon.steps.slice(0, made).map((step) => step.move),
    [recon, made],
  );
  const caretLine = Math.max(
    0,
    recon.lines.findIndex((line) => caret >= line.start && caret <= line.end),
  );

  // ---- keeping it: as it is written, and when the editor is left ----
  const saved = useRef(solve.solution ?? "");
  const latest = useRef({ text, solve });
  latest.current = { text, solve };
  const keep = useRef(onKeep);
  keep.current = onKeep;
  const save = useCallback(() => {
    const { text: now, solve: target } = latest.current;
    if (now === saved.current && !start.current.fromComment) return;
    // A comment that was the moves themselves moves here with the first save.
    const moved = start.current.fromComment && now.trim() !== "";
    saved.current = now;
    start.current = { ...start.current, fromComment: false };
    if (keep.current) keep.current(now);
    else void app.setReconstruction(target, now, moved ? null : undefined);
  }, [app]);
  useEffect(() => {
    if (text === saved.current) return;
    const timer = setTimeout(save, 600);
    return () => clearTimeout(timer);
  }, [text, save]);
  useEffect(() => save, [save]);
  // Changed elsewhere (an undo, another device): shown, unless it is what was written here.
  const stored = useRef(solve.solution ?? "");
  if ((solve.solution ?? "") !== stored.current) {
    stored.current = solve.solution ?? "";
    if (stored.current !== saved.current) {
      saved.current = stored.current;
      setText(stored.current);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: each change of the text is a reason to look.
  useLayoutEffect(() => {
    if (sheet.current) keepNames(sheet.current);
  }, [recon]);
  useEffect(() => {
    const room = scroller.current;
    if (!room) return;
    const look = () => {
      if (sheet.current) keepNames(sheet.current);
    };
    const watch = new ResizeObserver(look);
    watch.observe(room);
    void document.fonts.ready.then(look);
    return () => watch.disconnect();
  }, []);

  // ---- edits: one place, with the editor's own undo ----
  const past = useRef<{ edit: Edit; at: number }[]>([]);
  const future = useRef<Edit[]>([]);
  const wanted = useRef<number | null>(null);
  const put = useCallback((edit: Edit) => {
    wanted.current = edit.caret;
    setText(edit.text);
    setCaret(edit.caret);
  }, []);
  const apply = useCallback(
    (edit: Edit, merge = false) => {
      const current = latest.current.text;
      if (edit.text !== current) {
        const now = performance.now();
        const last = past.current.at(-1);
        // A run of typing is one step back.
        if (!(merge && last && now - last.at < 700))
          past.current.push({
            edit: { text: current, caret: field.current?.selectionStart ?? 0 },
            at: now,
          });
        else last.at = now;
        if (past.current.length > 200) past.current.shift();
        future.current = [];
      }
      put(edit);
    },
    [put],
  );
  useLayoutEffect(() => {
    const at = wanted.current;
    const area = field.current;
    if (at === null || !area) return;
    wanted.current = null;
    area.setSelectionRange(at, at);
    // The caret's line stays in sight.
    const row = scroller.current?.querySelector<HTMLElement>(
      `[data-part="recon-line"][data-current]`,
    );
    row?.scrollIntoView({ block: "nearest" });
  });

  const naming = useCallback(
    (busy: number) => ({
      size,
      scramble: solve.scramble,
      method,
      language,
      busy,
    }),
    [size, solve.scramble, method, language],
  );
  /** A step was finished: the steps before the caret's line take their names. */
  const finish = useCallback(
    (edit: Edit) =>
      nameSteps(edit.text, edit.caret, naming(lineAt(edit.text, edit.caret))),
    [naming],
  );

  /** Where the transport last put the caret: the field's own word of it is no one's hand. */
  const placed = useRef(-1);
  const moveTo = useCallback(
    (steps: number) => {
      const at = caretAfter(recon, Math.max(0, Math.min(total, steps)));
      placed.current = at;
      field.current?.setSelectionRange(at, at);
      setCaret(at);
      setHover(null);
    },
    [recon, total],
  );
  // ---- the replay: the solve again, on its own clock ----
  const plan = useMemo<ReplayPlan>(
    () =>
      replayPlan(
        recon.steps.map((step) => step.move),
        recon.lines,
        solve.timeMs,
        splitTimes(recon, solve.splits),
      ),
    [recon, solve.timeMs, solve.splits],
  );
  /** Where the solve's clock stands, in its own ms; before zero inspection is shown. */
  const clock = useRef(plan.totalMs);
  const clockFace = useRef<HTMLSpanElement>(null);
  const showClock = useCallback(() => {
    const face = clockFace.current;
    if (!face) return;
    const said = formatTime(
      Math.max(0, Math.min(plan.totalMs, clock.current)),
      { precision },
    );
    if (face.textContent !== said) face.textContent = said;
  }, [plan, precision]);
  const live = useRef({ plan, atCaret, moveTo, speed: prefs.speed });
  live.current = { plan, atCaret, moveTo, speed: prefs.speed };
  // The cube was put somewhere by hand, or the moves changed: the clock goes there too.
  if (!playing && madeAt(plan, clock.current) !== atCaret)
    clock.current =
      atCaret >= total ? plan.totalMs : (plan.starts[atCaret] as number);
  useLayoutEffect(showClock);
  // The clock is what runs; the cube is put where the clock says. A frame that comes
  // late, or a tab left and come back to, lands on the right move at once.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const { plan, atCaret, moveTo, speed } = live.current;
      clock.current += Math.max(0, now - last) * speed;
      last = now;
      const made = madeAt(plan, clock.current);
      if (made !== atCaret) moveTo(made);
      showClock();
      if (clock.current >= plan.totalMs) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, showClock]);
  const ended = total > 0 && atCaret >= total;
  const playLabel = playing
    ? words.recon.pause
    : ended
      ? words.recon.replay
      : words.recon.play;
  const play = (fromStart = false) => {
    if (total === 0) return;
    if (playing && !fromStart) {
      setPlaying(false);
      return;
    }
    // From the scramble when the solve has been watched to its end, or was not begun.
    if (fromStart || ended) {
      moveTo(0);
      clock.current = plan.starts[0] as number;
    }
    setPlaying(true);
  };
  // The move being made stays in sight; the keyboard stays where it was.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each move made is a reason to look.
  useLayoutEffect(() => {
    if (!playing) return;
    scroller.current
      ?.querySelector<HTMLElement>("[data-at]")
      ?.scrollIntoView({ block: "nearest" });
  }, [playing, atCaret]);

  useEffect(() => {
    const area = field.current;
    area?.setSelectionRange(area.value.length, area.value.length);
    area?.focus({ preventScroll: true });
    // Opened at the end of what is written: that line is the one in sight.
    scroller.current
      ?.querySelector(`[data-part="recon-line"][data-current]`)
      ?.scrollIntoView({ block: "nearest" });
    if (touch) readyHaptic("step");
  }, [touch]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const block = () =>
    shareBlock({
      head:
        copyHead ??
        `${formatFileResult(solve, precision)}  ${eventInfo(solve.event).label}`,
      scramble: solve.scramble,
      text,
      size,
      method,
      metric: prefs.metric,
      timeMs: solve.timeMs,
      language,
    });
  const copy = () => {
    navigator.clipboard.writeText(block()).then(
      () => setCopied("done"),
      () => setCopied("failed"),
    );
  };

  // ---- the step's name: what the caret's line has, and what to offer it ----
  const line = recon.lines[caretLine];
  const typed = line ? stepOf(line.comment) : null;
  const offered =
    line && line.to > line.from && line.comment === null
      ? (found[caretLine] ??
        nextStep(
          method,
          size,
          namesOf({ ...recon, lines: recon.lines.slice(0, caretLine) }),
        ))
      : null;
  const stepValue = typed ?? line?.comment ?? "";
  const steps = methodSteps(method, size);
  const setStep = (value: string) => {
    const edit = labelLine(
      text,
      caretLine,
      value === ""
        ? null
        : steps.includes(value) || stepOf(value)
          ? stepName(value, language)
          : value,
    );
    apply(edit);
    field.current?.focus({ preventScroll: true });
  };

  // ---- the move keys ----
  const lastKey = useRef({ key: "", at: 0 });
  // `now`: when the key went down (the event's own time), so a busy page that answers
  // two quick presses late still reads them as quick.
  const press = (key: string, now = performance.now()) => {
    const area = field.current;
    const from = area?.selectionStart ?? caret;
    const to = area?.selectionEnd ?? from;
    haptic("step");
    setPlaying(false);
    setHover(null);
    if (key === "erase") {
      apply(eraseBack(text, from, to), true);
    } else if (key === "step") {
      apply(finish(newStep(text.slice(0, from) + text.slice(to), from)));
    } else if (key === "'" || key === "2" || key === "w") {
      apply(modifyMove(text, from, key, size), true);
    } else {
      const again =
        lastKey.current.key === key && now - lastKey.current.at < AGAIN_MS;
      const base = to > from ? text.slice(0, from) + text.slice(to) : text;
      apply(typeMove(base, from, key, again && to === from), true);
    }
    lastKey.current = { key, at: now };
  };
  const held = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pressed = useRef(false);
  const pressRef = useRef(press);
  pressRef.current = press;
  const keyProps = (key: string, label?: string) => ({
    type: "button" as const,
    "data-key": key,
    "aria-label": label,
    onPointerDown: (down: ReactPointerEvent) => {
      // The field keeps the caret; the key answers as it goes down.
      down.preventDefault();
      pressed.current = true;
      pressRef.current(key, down.timeStamp);
      if (key !== "erase") return;
      const repeat = () => {
        pressRef.current(key);
        held.current = setTimeout(repeat, 70);
      };
      held.current = setTimeout(repeat, 380);
    },
    onPointerUp: () => clearTimeout(held.current),
    onPointerLeave: () => clearTimeout(held.current),
    onPointerCancel: () => clearTimeout(held.current),
    onClick: (click: ReactMouseEvent) => {
      // A press that was not a pointer's (a switch, a screen reader).
      if (!pressed.current) pressRef.current(key, click.timeStamp);
      pressed.current = false;
    },
  });
  useEffect(() => () => clearTimeout(held.current), []);

  const toggleSystem = () => {
    const area = field.current;
    setSystem((on) => !on);
    // The keyboard comes, or goes, as the field is taken up again.
    area?.blur();
    requestAnimationFrame(() => area?.focus({ preventScroll: true }));
  };

  const result = formatFileResult(solve, precision);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc on any of its controls goes back to the solve, as in the field.
    <div
      data-part="recon"
      data-touch={touch || undefined}
      data-system={system || undefined}
      onKeyDown={(key) => {
        if (key.defaultPrevented) return;
        if (key.key === "Enter" && (key.metaKey || key.ctrlKey)) {
          key.preventDefault();
          key.stopPropagation();
          play(key.shiftKey);
          return;
        }
        if (key.key !== "Escape") return;
        key.preventDefault();
        key.stopPropagation();
        onBack();
      }}
    >
      <header data-part="solve-window-head" data-mode="recon">
        {/* The way back names the solve it goes back to; the head keeps its result. */}
        <Back
          data-action="recon-back"
          // Its name is the words on show (the solve it goes back to); the pointer's tip
          // says where.
          title={words.recon.back}
          onClick={onBack}
        >
          {meta ? words.recon.backWord : words.solveNo(no)}
        </Back>
        <p data-part="solve-window-meta">
          {meta ?? <span data-part="recon-result">{result}</span>}
        </p>
        <span data-part="recon-head-end">
          <Choice
            value={method}
            aria-label={words.recon.method}
            data-look="menu"
            data-action="recon-method"
            onChange={(value) => {
              const next = { ...prefs, method: value as Method };
              setPicked(next.method);
              setPrefs(next);
              keepPrefs(next);
            }}
          >
            {METHODS.map((each) => (
              <option key={each} value={each}>
                {words.recon.methods[each]}
              </option>
            ))}
          </Choice>
          {/* Copy, and Share beside it where there is a system sheet, as in the average's
              window. */}
          <button
            type="button"
            data-action="recon-copy"
            data-look="icon"
            data-done={copied === "done" || undefined}
            aria-label={words.solveWindow.copy}
            title={
              copied === "failed"
                ? words.history.copyFailed
                : copied === "done"
                  ? words.history.copied
                  : words.solveWindow.copy
            }
            onClick={copy}
          >
            <HandIcon kind={copied === "done" ? "done" : "copy"} />
          </button>
          <ShareButton
            label={words.solveWindow.share}
            look={{ "data-look": "icon" }}
            icon={<HandIcon kind="share" />}
            text={block}
          />
        </span>
        <button
          type="button"
          data-action="dialog-close"
          data-look="icon"
          aria-label={words.close}
          title={words.close}
          onClick={onClose}
        />
      </header>

      <div
        data-part="recon-stage"
        onPointerDown={(event) => {
          // Return a mouse drag to the same caret without cancelling the press.
          const editor = field.current;
          if (
            event.pointerType !== "mouse" ||
            !editor ||
            document.activeElement !== editor ||
            !(event.target instanceof Element) ||
            !event.target.hasPointerCapture(event.pointerId) ||
            !event.target.matches('[data-part="cube-grip"]')
          )
            return;
          const { selectionStart, selectionEnd, selectionDirection } = editor;
          event.target.addEventListener(
            "lostpointercapture",
            () => {
              if (!document.activeElement?.contains(editor)) return;
              editor.focus({ preventScroll: true });
              editor.setSelectionRange(
                selectionStart,
                selectionEnd,
                selectionDirection,
              );
            },
            { once: true },
          );
        }}
      >
        <Cube3D
          size={size}
          scramble={solve.scramble}
          moves={moves}
          label={words.recon.cube}
          slot={
            playing && made > 0
              ? slotOf(plan, made - 1) / prefs.speed
              : undefined
          }
        />
        <div data-part="recon-under">
          <span
            ref={clockFace}
            data-part="recon-clock"
            role="timer"
            aria-label={words.recon.elapsed}
            data-running={playing || undefined}
          />
          <div data-part="recon-transport" data-look="track">
            <button
              type="button"
              data-action="recon-earlier"
              aria-label={words.recon.earlier}
              title={words.recon.earlier}
              aria-disabled={atCaret <= 0 || undefined}
              onClick={() => {
                setPlaying(false);
                moveTo(atCaret - 1);
              }}
            >
              <svg width="20" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M12.5 4.5 7 10l5.5 5.5" />
              </svg>
            </button>
            <button
              type="button"
              data-action="recon-play"
              aria-label={playLabel}
              title={playLabel}
              aria-disabled={total === 0 || undefined}
              onClick={() => play()}
            >
              <svg width="20" viewBox="0 0 20 20" aria-hidden="true" data-fill>
                {playing ? (
                  <path d="M6 4.5h2.6v11H6zM11.4 4.5H14v11h-2.6z" />
                ) : ended ? (
                  <path d="M10 4.2a5.8 5.8 0 1 0 5.6 7.3l-1.7-.5A4 4 0 1 1 10 6v2.6l4.2-3.5L10 1.6z" />
                ) : (
                  <path d="M7 4.2v11.6L16 10z" />
                )}
              </svg>
            </button>
            <button
              type="button"
              data-action="recon-later"
              aria-label={words.recon.later}
              title={words.recon.later}
              aria-disabled={atCaret >= total || undefined}
              onClick={() => {
                setPlaying(false);
                moveTo(atCaret + 1);
              }}
            >
              <svg width="20" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M7.5 4.5 13 10l-5.5 5.5" />
              </svg>
            </button>
          </div>
          <Choice
            value={prefs.speed}
            aria-label={words.recon.speed}
            data-look="menu"
            data-action="recon-speed"
            onChange={(value) => {
              const next = { ...prefs, speed: Number(value) as Speed };
              setPrefs(next);
              keepPrefs(next);
            }}
          >
            {SPEEDS.map((each) => (
              <option key={each} value={each} label={`${each}×`}>
                {each === 1 ? words.recon.realTime : `${each}×`}
              </option>
            ))}
          </Choice>
        </div>
      </div>

      <div data-part="recon-side">
        <p
          data-part="recon-scramble"
          data-event={solve.event}
          data-on={made === 0 || undefined}
        >
          <Moves line={solve.scramble} event={solve.event} upto={null} />
        </p>
        <div data-part="recon-scroll" ref={scroller}>
          <div
            ref={sheet}
            data-part="recon-sheet"
            data-timed={numbers.timed || undefined}
            onPointerMove={(move) => {
              if (move.pointerType !== "mouse" || move.buttons !== 0) return;
              const under = document
                .elementsFromPoint(move.clientX, move.clientY)
                .find((each) => each instanceof HTMLElement && each.dataset.t);
              const at = under
                ? Number((under as HTMLElement).dataset.t) + 1
                : null;
              if (at !== hover) {
                setHover(at);
                if (at !== null) setPlaying(false);
              }
            }}
            onPointerLeave={() => setHover(null)}
          >
            <div data-part="recon-lines" aria-hidden="true">
              {recon.lines.map((row, index) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines keep their order.
                  key={index}
                  data-part="recon-line"
                  data-current={index === caretLine || undefined}
                >
                  <span data-part="recon-text">
                    {lineText(recon, index, solve.event, made, first)}
                    {row.start === row.end && "​"}
                    {index === caretLine && offered && (
                      <span data-part="recon-offer">
                        <span>
                          {text[row.end - 1] === " " ? "" : " "}
                          {words.commentPrefix}
                          {stepName(offered, language)}
                        </span>
                      </span>
                    )}
                  </span>
                  <span
                    data-part="recon-count"
                    title={
                      numbers.lines[index]?.moves
                        ? words.recon.lineMoves(
                            numbers.lines[index]?.moves ?? 0,
                            METRIC_NAME[prefs.metric],
                          )
                        : undefined
                    }
                  >
                    {numbers.lines[index]?.moves || ""}
                  </span>
                  {numbers.timed && (
                    <span data-part="recon-time">
                      {numbers.lines[index]?.time}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <textarea
              ref={field}
              data-part="recon-field"
              data-field="bare"
              name="solve-reconstruction"
              aria-label={words.recon.title}
              aria-invalid={unread ? true : undefined}
              placeholder={`z2 ${words.commentPrefix}${stepName("inspection", language)}`}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              inputMode={touch && !system ? "none" : "text"}
              enterKeyHint="enter"
              maxLength={20000}
              value={text}
              onChange={(change) => {
                setPlaying(false);
                setWriting(true);
                apply(
                  {
                    text: change.currentTarget.value,
                    caret: change.currentTarget.selectionStart,
                  },
                  true,
                );
              }}
              onSelect={(select) => {
                const at = select.currentTarget.selectionStart;
                if (at === placed.current) return;
                if (at !== caret) {
                  setCaret(at);
                  setPlaying(false);
                  setWriting(false);
                }
              }}
              onBlur={() => {
                setWriting(false);
                // Left: every finished step takes its name, and the text is kept.
                const named = nameSteps(text, caret, naming(-1));
                if (named.text !== text) apply(named);
                save();
              }}
              onPaste={(paste) => {
                const pasted = paste.clipboardData.getData("text/plain");
                if (!pasted.includes("\n")) return;
                // A block from a forum or another tool: its steps, without the rest.
                paste.preventDefault();
                const area = paste.currentTarget;
                const kept = importText(pasted, size, solve.scramble);
                const from = area.selectionStart;
                apply(
                  finish({
                    text:
                      text.slice(0, from) +
                      kept +
                      text.slice(area.selectionEnd),
                    caret: from + kept.length,
                  }),
                );
              }}
              onKeyDown={(key) => {
                const mod = key.metaKey || key.ctrlKey;
                if (key.key === "Escape") {
                  // Esc goes back to the solve; nothing written is lost.
                  key.preventDefault();
                  key.stopPropagation();
                  onBack();
                } else if (key.key === "Enter" && mod) {
                  // ⌘/Ctrl+Enter plays and pauses; with Shift, from the scramble.
                  key.preventDefault();
                  key.stopPropagation();
                  play(key.shiftKey);
                } else if (key.key === "Enter" && !mod && !key.altKey) {
                  key.preventDefault();
                  const area = key.currentTarget;
                  const from = area.selectionStart;
                  apply(
                    finish(
                      newStep(
                        text.slice(0, from) + text.slice(area.selectionEnd),
                        from,
                      ),
                    ),
                  );
                } else if (key.key === "Tab" && !key.shiftKey && offered) {
                  // Tab takes the name on offer.
                  key.preventDefault();
                  apply(
                    labelLine(text, caretLine, stepName(offered, language)),
                  );
                } else if (mod && latinLetter(key)?.toLowerCase() === "z") {
                  key.preventDefault();
                  key.stopPropagation();
                  const redo = key.shiftKey;
                  const back = redo
                    ? future.current.pop()
                    : past.current.pop()?.edit;
                  if (!back) return;
                  if (redo) past.current.push({ edit: { text, caret }, at: 0 });
                  else future.current.push({ text, caret });
                  put(back);
                } else key.stopPropagation();
              }}
            />
          </div>
        </div>

        <div data-part="recon-foot">
          <p data-part="recon-totals" role="status">
            <Verdict result={numbers.result} unread={unread} words={words} />
            <span data-part="recon-measures">
              {numbers.moves > 0 && (
                <button
                  type="button"
                  data-action="recon-metric"
                  title={words.recon.metric}
                  aria-label={`${numbers.moves} ${METRIC_NAME[prefs.metric]}. ${words.recon.metric}`}
                  onClick={() => {
                    const next = {
                      ...prefs,
                      metric: METRICS[
                        (METRICS.indexOf(prefs.metric) + 1) % METRICS.length
                      ] as Metric,
                    };
                    setPrefs(next);
                    keepPrefs(next);
                  }}
                >
                  {numbers.moves} {METRIC_NAME[prefs.metric]}
                </button>
              )}
              {numbers.tps && (
                <span>
                  {numbers.tps} {words.recon.tps}
                </span>
              )}
            </span>
          </p>
          <Choice
            value={stepValue}
            aria-label={words.recon.step}
            data-action="recon-step"
            data-empty={stepValue === "" || undefined}
            onChange={setStep}
            variants={{
              cross: [
                {
                  value: "xcross",
                  label: "x",
                  full: stepName("xcross", language),
                },
                {
                  value: "xxcross",
                  label: "xx",
                  full: stepName("xxcross", language),
                },
                {
                  value: "xxxcross",
                  label: "xxx",
                  full: stepName("xxxcross", language),
                },
              ],
            }}
          >
            <option value="">
              {stepValue === "" ? words.recon.step : words.recon.noStep}
            </option>
            {stepValue !== "" &&
              !steps.includes(stepValue) &&
              !/^x+cross$/.test(stepValue) && (
                <option value={stepValue}>
                  {stepName(stepValue, language)}
                </option>
              )}
            {steps.map((each) => (
              <option key={each} value={each}>
                {stepName(each, language)}
              </option>
            ))}
          </Choice>
        </div>

        {touch && !system && (
          <fieldset
            data-part="recon-pad"
            data-slices={size % 2 === 1 ? "" : undefined}
            aria-label={words.recon.pad}
          >
            {FACE_KEYS.map((key) => (
              <button key={key} {...keyProps(key)}>
                {key}
              </button>
            ))}
            <button {...keyProps("'")} data-kind="prime">
              ′
            </button>
            <button {...keyProps("2")} data-kind="double">
              2
            </button>
            <button {...keyProps("w")} data-kind="wide">
              w
            </button>
            {/* Only a cube with a middle layer has the slices. */}
            {(size % 2 === 1 ? ["M", "E", "S"] : []).map((key) => (
              <button key={key} {...keyProps(key)} data-kind="wide">
                {key}
              </button>
            ))}
            {["x", "y", "z"].map((key) => (
              <button key={key} {...keyProps(key)} data-kind="rotation">
                {key}
              </button>
            ))}
            <button
              type="button"
              data-key="keyboard"
              aria-label={words.recon.keyboard}
              onPointerDown={(down) => down.preventDefault()}
              onClick={toggleSystem}
            >
              <svg width="24" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="6.5" width="18" height="11" rx="2.5" />
                <path d="M7 10h.01M10.3 10h.01M13.7 10h.01M17 10h.01M8.5 14h7" />
              </svg>
            </button>
            <button {...keyProps("erase", words.recon.erase)}>
              <svg width="24" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 6.5h10.5a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H9L3.5 12z" />
                <path d="m12 10 4 4m0-4-4 4" />
              </svg>
            </button>
            <button {...keyProps("step", words.recon.newStep)}>
              <svg width="24" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M19 6.5v5a2.5 2.5 0 0 1-2.5 2.5H6m3.5-3.5L6 14l3.5 3.5" />
              </svg>
            </button>
          </fieldset>
        )}
        {touch && system && (
          <button
            type="button"
            data-action="recon-pad-back"
            onPointerDown={(down) => down.preventDefault()}
            onClick={toggleSystem}
          >
            {words.recon.movePad}
          </button>
        )}
      </div>
    </div>
  );
}
