import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { keepFocusInside, loopTab } from "../input/tab-loop";
import { isInteractive } from "../input/target";
import { matchesBinding } from "../keys/engine";
import { type Keymap, keysFor } from "../keys/keymap";
import { isMacPlatform, keyLabel } from "../keys/label";
import {
  type CardPlace,
  placeCard,
  stepAfter,
  type TourInput,
  type TourStepId,
  tourSteps,
} from "../tour";
import { TOUR_KEYS, type TourWords } from "../tour-words";
import "../design/tour.css";
import "../input/tour-behavior.css";

/**
 * The tour (tour.ts): a card beside the real part of the timer it is about, the rest of
 * the screen dimmed. The timer sleeps under it (no key or touch reaches it), so nothing
 * here starts a solve or writes one, but for the first step: it says how to start, and
 * whoever does it has started, the tour gone and waiting on its plate. Two steps are tried for real: the scramble's moves
 * under the pointer or a finger, and the time's swipes or penalty keys on a demo time in
 * the card, which is never saved.
 */

/** The part each step points at: the first that is on the screen, or all of a list. */
const TARGETS: Record<TourStepId, readonly string[]> = {
  start: ['main > output[data-part="time"]'],
  swipe: ['main > output[data-part="time"]'],
  penalty: ['main > output[data-part="time"]'],
  scramble: ['main > [data-part="scramble"]'],
  stats: [
    'main[data-touch-phone] :is([data-part="stats-now"]:has([data-stat]:not(:empty)), [data-part="solves"] > [data-card])',
    'main [data-part="stats-now"]:has([data-stat]:not(:empty))',
    'main [data-part="solves"] > li',
  ],
  session: ['main [data-action="session-switch"]'],
  commands: ['[data-part="rail"]'],
};

/**
 * What else stays lit, without the card pointing at it: the picture, where the cube after
 * the move under the pointer or the finger shows.
 */
const ALSO: Partial<
  Record<TourStepId, readonly { selector: string; ring: boolean }[]>
> = {
  scramble: [
    { selector: 'main > [data-part="scramble-picture"]', ring: true },
    // A finger's look stands in a lens beside the fingertip (input/use-scrub.ts).
    { selector: 'main [data-part="scrub-lens"]', ring: false },
  ],
};

/** Steps whose part takes the pointer and the finger while the step shows. */
const LIVE: readonly TourStepId[] = ["scramble"];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function targetBox(selectors: readonly string[], digits?: Range): Box | null {
  for (const selector of selectors) {
    const boxes = [...document.querySelectorAll(selector)]
      .map((element) => {
        const box = element.getBoundingClientRect();
        // Text adjustment can widen the zeros beyond their centred box.
        if (
          digits &&
          document.documentElement.hasAttribute("data-large-text")
        ) {
          digits.selectNodeContents(element);
          const ink = digits.getBoundingClientRect();
          const right = Math.max(box.right, ink.right);
          box.x = Math.min(box.left, ink.left);
          box.width = right - box.x;
        }
        return box;
      })
      .filter((box) => box.width > 0 && box.height > 0);
    if (boxes.length === 0) continue;
    const left = Math.min(...boxes.map((box) => box.left));
    const top = Math.min(...boxes.map((box) => box.top));
    const right = Math.max(...boxes.map((box) => box.right));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    return { x: left, y: top, width: right - left, height: bottom - top };
  }
  return null;
}

const PAD = 8;

function padded(box: Box | null): Box | null {
  return (
    box && {
      x: box.x - PAD,
      y: box.y - PAD,
      width: box.width + 2 * PAD,
      height: box.height + 2 * PAD,
    }
  );
}

function same(a: Box | null, b: Box | null) {
  if (!a || !b) return a === b;
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

export function Tour({
  words,
  language,
  input,
  phone,
  inspection,
  keymap,
  onTimerOnly,
  onClose,
}: {
  words: TourWords;
  language: "en" | "ru";
  input: TourInput;
  phone: boolean;
  /** Inspection runs before the time: the start step says so. */
  inspection: boolean;
  keymap: Keymap;
  /** `finished`: Done on the last step, not Skip or Escape. */
  onTimerOnly?: (() => void) | undefined;
  onClose(finished?: boolean): void;
}) {
  const steps = tourSteps(input);
  const [index, setIndex] = useState(0);
  const step = steps[index] as TourStepId;
  const last = index === steps.length - 1;
  const card = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLParagraphElement>(null);
  const [hole, setHole] = useState<Box | null>(null);
  const [also, setAlso] = useState<
    readonly ({ box: Box; ring: boolean } | null)[]
  >([]);
  // A plain name: url(#…) does not take the colons and guillemets of an id from useId.
  const maskId = `tour-dim-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const [coverPicture, setCoverPicture] = useState(false);
  const [place, setPlace] = useState<CardPlace | null>(null);
  const [view, setView] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });

  const go = (direction: 1 | -1) => {
    const next = stepAfter(index, steps.length, direction);
    if (next === "done") closeRef.current(true);
    else setIndex(next);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const closeRef = useRef(onClose);
  // On its way out it holds nothing: the timer has the keys before the tour is gone.
  const leaving = useRef(false);
  closeRef.current = (finished) => {
    leaving.current = true;
    onClose(finished);
  };

  // The part may move under the card (a scramble arriving, the screen turning): it is
  // followed each frame while the tour is open, and the state changes only when it moved.
  useLayoutEffect(() => {
    let frame = 0;
    let shown: Box | null | undefined;
    let shownAlso: readonly ({ box: Box; ring: boolean } | null)[] | undefined;
    const besides = ALSO[step] ?? [];
    const digits = phone && step === "start" ? new Range() : undefined;
    const follow = () => {
      const box = padded(targetBox(TARGETS[step], digits));
      // A short phone can show only part of the instructions. Let the
      // finger scroll them and fade the cut edge until the last line.
      const words = said.current;
      if (digits && words) {
        const rest = words.scrollHeight - words.clientHeight;
        words.toggleAttribute("data-no-timer", rest > 1);
        words.toggleAttribute("data-more", rest - words.scrollTop > 1);
      }
      if (shown === undefined || !same(shown, box)) {
        shown = box;
        setHole(box);
      }
      const others = besides.map(({ selector, ring }) => {
        const found = targetBox([selector]);
        return found
          ? { box: ring ? (padded(found) as Box) : found, ring }
          : null;
      });
      if (
        shownAlso === undefined ||
        others.some(
          (other, at) =>
            !same(other?.box ?? null, shownAlso?.[at]?.box ?? null),
        )
      ) {
        shownAlso = others;
        setAlso(others);
      }
      setView((before) =>
        before.width === window.innerWidth &&
        before.height === window.innerHeight
          ? before
          : { width: window.innerWidth, height: window.innerHeight },
      );
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [phone, step]);

  // The card goes where it fits, once its own size is known.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the step changes the card's size.
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    // Measure without the preceding step's height limit, including on rotation.
    element.style.removeProperty("--tour-limit");
    element.removeAttribute("data-limited");
    const box = element.getBoundingClientRect();
    const next = placeCard(
      // No times yet to point at: clear of the big figure all the same.
      hole ?? (step === "stats" ? padded(targetBox(TARGETS.start)) : null),
      { width: box.width, height: box.height },
      view,
      phone && (step === "start" || step === "scramble"),
    );
    if (next.maxHeight) {
      element.setAttribute("data-limited", "");
      element.style.setProperty("--tour-limit", `${next.maxHeight}px`);
    }
    const picture = also.find((other) => other?.ring)?.box;
    setCoverPicture(
      Boolean(
        picture &&
          next.x < picture.x + picture.width &&
          next.x + box.width > picture.x &&
          next.y < picture.y + picture.height &&
          next.y + element.offsetHeight > picture.y,
      ),
    );
    setPlace((before) =>
      before &&
      before.x === next.x &&
      before.y === next.y &&
      before.side === next.side
        ? before
        : next,
    );
  }, [hole, view, step, language, phone, also]);

  // Each step is read as it comes: the keyboard and a screen reader land on its words.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per step.
  useEffect(() => {
    if (card.current) card.current.scrollTop = 0;
    said.current?.focus({ preventScroll: true });
  }, [step]);

  // Every key is the tour's while it is open: none reaches the timer or its shortcuts.
  // Escape skips, arrows and Enter or Space walk the steps; the penalty step tries the
  // person's own keys on the demo time.
  const demo = useRef<((action: DemoAction) => void) | null>(null);
  useLayoutEffect(() => {
    const mac = isMacPlatform();
    const own = (id: string, event: KeyboardEvent) =>
      keysFor(keymap, id).some((key) => matchesBinding(key, event, mac));
    const onKey = (event: KeyboardEvent) => {
      const inCard =
        event.target instanceof Node && !!card.current?.contains(event.target);
      const onButton =
        inCard &&
        event.target instanceof Element &&
        event.target.closest("button") !== null;
      if (onButton && (event.key === "Enter" || event.key === " ")) return;
      // Told to hold it, a person holds it: the press is the timer's.
      if (
        step === "start" &&
        event.type === "keydown" &&
        !event.repeat &&
        own(TOUR_KEYS.start, event)
      ) {
        flushSync(() => closeRef.current());
        return;
      }
      event.stopPropagation();
      if (event.type !== "keydown") return;
      if (event.key === "Tab") {
        if (card.current) loopTab(card.current, event);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (demo.current && !event.repeat) {
        const action: DemoAction | null = own(TOUR_KEYS.plus2, event)
          ? "plus2"
          : own(TOUR_KEYS.dnf, event)
            ? "dnf"
            : own(TOUR_KEYS.delete, event)
              ? "delete"
              : own(TOUR_KEYS.undo, event)
                ? "undo"
                : null;
        if (action) {
          event.preventDefault();
          demo.current(action);
          return;
        }
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (
        event.key === "ArrowRight" ||
        event.key === "PageDown" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        if (!event.repeat) goRef.current(1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        if (!event.repeat) goRef.current(-1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
    };
  }, [keymap, step]);

  // The same by a finger, on the card's words too: on a small phone it covers the middle.
  // Or by a mouse on the time. A control under the dim stays shut.
  useLayoutEffect(() => {
    if (step !== "start") return;
    const press = (event: PointerEvent) => {
      const { target } = event;
      const inCard = target instanceof Node && card.current?.contains(target);
      const mouse = event.pointerType === "mouse";
      if (inCard && (mouse || isInteractive(target))) return;
      const time = targetBox(TARGETS.start);
      const onTime =
        time !== null &&
        event.clientX >= time.x &&
        event.clientX <= time.x + time.width &&
        event.clientY >= time.y &&
        event.clientY <= time.y + time.height;
      if (isInteractive(target) || (mouse && !onTime)) {
        event.stopPropagation();
        return;
      }
      flushSync(() => closeRef.current());
    };
    const click = (event: MouseEvent) => {
      const { target } = event;
      if (target instanceof Node && card.current?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("click", click, true);
    };
  }, [step]);

  const options = { phone, inspection };
  const text =
    input === "touch"
      ? words.touch[step as keyof TourWords["touch"]](options)
      : words.keys[step as keyof TourWords["keys"]](options);
  const live = LIVE.includes(step) && hole !== null;
  const lit = [
    ...(hole ? [{ box: hole, ring: true }] : []),
    ...also
      .filter((other) => other !== null)
      .filter((other) => !other.ring || !coverPicture),
  ];
  const mac = isMacPlatform();
  const keyName = (name: keyof typeof TOUR_KEYS) => {
    const [binding] = keysFor(keymap, TOUR_KEYS[name]);
    return binding ? keyLabel(binding, mac, language) : "—";
  };

  return (
    <div
      data-part="tour"
      // The first step's press is the timer's, though its words have the focus.
      data-no-timer={step === "start" ? undefined : ""}
      data-step={step}
      data-input={input}
      role="dialog"
      aria-modal="true"
      aria-label={words.title}
      onBlur={(blur) => {
        if (!leaving.current) keepFocusInside(blur);
      }}
    >
      {/* The dim with the parts cut out of it, and a hairline round each; no pointer. */}
      <svg
        data-part="tour-dim"
        aria-hidden="true"
        width={view.width}
        height={view.height}
      >
        <defs>
          <mask id={maskId}>
            <rect width={view.width} height={view.height} fill="#fff" />
            {lit.map(({ box }, at) => (
              <rect
                // biome-ignore lint/suspicious/noArrayIndexKey: the part, then what else is lit.
                key={at}
                x={box.x}
                y={box.y}
                width={box.width}
                height={box.height}
                rx={12}
                fill="#000"
              />
            ))}
          </mask>
        </defs>
        <rect
          width={view.width}
          height={view.height}
          mask={`url(#${maskId})`}
        />
      </svg>
      {lit.map(
        ({ box, ring }, at) =>
          ring && (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: the part, then what else is lit.
              key={at}
              data-part="tour-ring"
              aria-hidden="true"
              style={{
                transform: `translate(${box.x}px, ${box.y}px)`,
                width: `${box.width}px`,
                height: `${box.height}px`,
              }}
            />
          ),
      )}
      {/* What a press outside the card meets: nothing, or the live part in its hole. */}
      {step === "start" ? null : live && hole ? (
        <Blockers hole={hole} view={view} />
      ) : (
        <div data-part="tour-block" style={{ inset: 0 }} />
      )}
      <div
        ref={card}
        data-part="tour-card"
        data-side={place?.side}
        style={
          {
            "--tour-x": `${place?.x ?? 0}px`,
            "--tour-y": `${place?.y ?? 0}px`,
            "--tour-clock":
              step === "start" && hole ? `${hole.x}px` : undefined,
            // Not hidden: its words take the focus before the first place is known.
            opacity: place ? undefined : 0,
          } as CSSProperties
        }
      >
        <div key={step} data-part="tour-step">
          {(step === "start" || step === "scramble") && (
            <TourPicture
              step={step}
              input={input}
              startKey={keyName("start")}
            />
          )}
          <p ref={said} tabIndex={-1} data-part="tour-said">
            <span data-heard>{words.of(index + 1, steps.length)}. </span>
            {withKeys(text.replace(/([←→↓↑]) /g, "$1\u00a0"), keyName)}
          </p>
          {step === "start" && onTimerOnly && (
            <button
              type="button"
              data-action="tour-timer-only"
              data-look="plate"
              onClick={() => {
                leaving.current = true;
                onTimerOnly();
              }}
            >
              {language === "ru" ? "Только таймер" : "Timer only"}
            </button>
          )}
          {(step === "swipe" || step === "penalty") && (
            <DemoTime
              words={words}
              input={input}
              phone={phone}
              bind={(act) => {
                demo.current = act;
              }}
            />
          )}
          {step === "stats" && hole === null && (
            <p data-part="tour-stats" aria-hidden="true">
              <span>ao5</span> <b>10.84</b>
            </p>
          )}
        </div>
        <div data-part="tour-foot">
          <span>
            {!last && (
              <button
                type="button"
                data-action="tour-skip"
                data-look="word"
                onClick={() => closeRef.current(false)}
              >
                {words.skip}
              </button>
            )}
          </span>
          <span data-part="tour-dots" aria-hidden="true">
            {steps.map((id, at) => (
              <i key={id} data-on={at === index || undefined} />
            ))}
          </span>
          <span>
            {index > 0 && (
              <button
                type="button"
                data-action="tour-back"
                data-look="plate"
                data-size="compact"
                onClick={() => go(-1)}
              >
                {words.back}
              </button>
            )}
            <button
              type="button"
              data-action={last ? "tour-done" : "tour-next"}
              data-look="plate"
              data-size="compact"
              data-weight="primary"
              onClick={() => go(1)}
            >
              {last ? words.done : words.next}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * A step's small drawing (DESIGN.md section 18d, 2026-12-07): lines in `dim` and `ink`
 * that act out what the words say, on a calm loop. Hold to start: a key or a fingertip
 * held while its bar fills, let go, the watch runs. A scramble: the pointer or a finger
 * rests on one move after another and the face beside it turns. Under reduced motion it
 * stands still at its telling moment.
 */
function TourPicture({
  step,
  input,
  startKey,
}: {
  step: "start" | "scramble";
  input: TourInput;
  startKey: string;
}) {
  if (step === "start")
    return (
      <svg
        data-part="tour-picture"
        data-step="start"
        data-input={input}
        viewBox="0 0 240 64"
        aria-hidden="true"
        focusable="false"
      >
        {input === "keys" ? (
          <g data-part="tour-press">
            <rect
              data-part="tour-fill"
              x="36"
              y="18"
              width="100"
              height="28"
              rx="6"
            />
            <rect x="34" y="16" width="104" height="32" rx="8" />
            <text x="86" y="36.5">
              {startKey}
            </text>
          </g>
        ) : (
          <g data-part="tour-press">
            <circle data-part="tour-tip" cx="86" cy="32" r="10" />
            <circle
              data-part="tour-hold"
              cx="86"
              cy="32"
              r="18"
              pathLength="100"
            />
          </g>
        )}
        <path data-part="tour-arrow" d="M152 32h16m-5-5l5 5-5 5" />
        <g data-part="tour-watch">
          <circle cx="196" cy="34" r="14" />
          <path d="M196 16v-3M192 13h8" />
          <path data-part="tour-hand" d="M196 34v-9" />
        </g>
      </svg>
    );
  const moves = ["R", "U", "R'", "F2", "D'"];
  return (
    <svg
      data-part="tour-picture"
      data-step="scramble"
      data-input={input}
      viewBox="0 0 240 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect data-part="tour-lit" x="34" y="18" width="28" height="28" rx="7" />
      {moves.map((move, at) => (
        <text key={move} x={48 + at * 30} y="37.5" data-part="tour-move">
          {move}
        </text>
      ))}
      {input === "keys" ? (
        <path data-part="tour-pointer" d="M52 38l0 15 4-4 3 6 3-1.5-3-6h5.5z" />
      ) : (
        <circle data-part="tour-pointer" cx="50" cy="50" r="6" />
      )}
      <g data-part="tour-face">
        {[0, 1, 2].flatMap((row) =>
          [0, 1, 2].map((column) => (
            <rect
              key={`${row}${column}`}
              data-cell={row * 3 + column}
              x={196 + column * 10}
              y={17 + row * 10}
              width="8.5"
              height="8.5"
              rx="2"
            />
          )),
        )}
      </g>
    </svg>
  );
}

/** The dim's four sides round a live part: presses there meet nothing, the part its own. */
function Blockers({
  hole,
  view,
}: {
  hole: Box;
  view: { width: number; height: number };
}) {
  const right = hole.x + hole.width;
  const bottom = hole.y + hole.height;
  const sides: CSSProperties[] = [
    { left: 0, top: 0, width: view.width, height: Math.max(0, hole.y) },
    {
      left: 0,
      top: bottom,
      width: view.width,
      height: Math.max(0, view.height - bottom),
    },
    { left: 0, top: hole.y, width: Math.max(0, hole.x), height: hole.height },
    {
      left: right,
      top: hole.y,
      width: Math.max(0, view.width - right),
      height: hole.height,
    },
  ];
  return sides.map((style, at) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the four sides keep their order.
    <div key={at} data-part="tour-block" style={style} />
  ));
}

/** `{start}` in the words, shown as the key the person has it on. */
function withKeys(
  text: string,
  name: (key: keyof typeof TOUR_KEYS) => string,
): ReactNode {
  return text.split(/(\{[a-zA-Z0-9]+\})/).map((piece, at) => {
    const key = /^\{([a-zA-Z0-9]+)\}$/.exec(piece)?.[1];
    return key && key in TOUR_KEYS ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one sentence keep their order.
      <kbd key={at}>{name(key as keyof typeof TOUR_KEYS)}</kbd>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one sentence keep their order.
      <Fragment key={at}>{piece}</Fragment>
    );
  });
}

type DemoAction = "plus2" | "dnf" | "delete" | "undo" | "comment";

/** A time that is not saved anywhere: it takes the swipes or the penalty keys, then comes back. */
function DemoTime({
  words,
  input,
  phone,
  bind,
}: {
  words: TourWords;
  input: TourInput;
  phone: boolean;
  bind(act: ((action: DemoAction) => void) | null): void;
}) {
  const [shown, setShown] = useState<DemoAction | null>(null);
  // A fingertip shows a swipe across the time until the person tries one.
  const [tried, setTried] = useState(false);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const back = useRef(0);
  const act = (action: DemoAction) => {
    window.clearTimeout(back.current);
    setTried(true);
    setShown(action === "undo" ? null : action);
    if (action !== "undo")
      back.current = window.setTimeout(() => setShown(null), 1600);
  };
  const actRef = useRef(act);
  actRef.current = act;
  // biome-ignore lint/correctness/useExhaustiveDependencies: bound once; the latest act is read through the ref.
  useEffect(() => {
    bind((action) => actRef.current(action));
    return () => {
      bind(null);
      window.clearTimeout(back.current);
    };
  }, []);
  const time = shown === "plus2" ? "11.41+" : shown === "dnf" ? "DNF" : "9.41";
  const word =
    shown === "delete"
      ? words.demo.deleted
      : shown === "comment"
        ? words.demo.comment
        : shown === "plus2"
          ? words.demo.plus2
          : shown === "dnf"
            ? words.demo.dnf
            : "";
  return (
    <div
      data-part="tour-demo"
      data-input={input}
      data-shown={shown ?? undefined}
      aria-hidden="true"
      onPointerDown={(down) => {
        if (input !== "touch") return;
        setTried(true);
        start.current = {
          x: down.clientX,
          y: down.clientY,
          id: down.pointerId,
        };
        down.currentTarget.setPointerCapture?.(down.pointerId);
        setDrag({ x: 0, y: 0 });
      }}
      onPointerMove={(move) => {
        const from = start.current;
        if (!from || from.id !== move.pointerId) return;
        setDrag({ x: move.clientX - from.x, y: move.clientY - from.y });
      }}
      onPointerUp={(up) => {
        const from = start.current;
        start.current = null;
        setDrag(null);
        if (!from || from.id !== up.pointerId) return;
        const dx = up.clientX - from.x;
        const dy = up.clientY - from.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 32) return;
        if (Math.abs(dx) > Math.abs(dy)) act(dx < 0 ? "delete" : "plus2");
        else if (dy > 0) act("dnf");
        else if (phone) act("comment");
      }}
      onPointerCancel={() => {
        start.current = null;
        setDrag(null);
      }}
    >
      <output
        data-part="tour-demo-time"
        style={
          drag
            ? ({
                transform: `translate(${clampDrag(drag.x)}px, ${clampDrag(drag.y)}px)`,
                transition: "none",
              } as CSSProperties)
            : undefined
        }
      >
        {time}
      </output>
      <span data-part="tour-demo-word">{word}</span>
      {input === "touch" && !tried && <span data-part="tour-demo-hint" />}
    </div>
  );
}

function clampDrag(value: number) {
  return Math.max(-56, Math.min(56, value));
}
