import { randomTurns, SCRAMBLE_TURNS } from "@cubehaus/cube/plan";
import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "../feel/spring";
import { wakeLockHost } from "../phone-app";
import { keepAwake } from "../wake-lock";
import {
  createMetronome,
  DEFAULT_RATE,
  formatRate,
  isRate,
  type Metronome,
  parseRate,
  QUICK_RATES,
  stepRate,
} from "./metronome";
import { chance, TEST, type TrainerProps, useStored } from "./shared";

// Not `running`: Algorithms' drill styles that word (design/train.css).
type Phase = "ready" | "ticking" | "stopped";

const drawScramble = () => randomTurns(SCRAMBLE_TURNS, chance).join(" ");

/** Seconds as the timer writes a long time: `0:42`, `3:05`. */
const clockOf = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

/**
 * Slow turning (DESIGN.md section 14c): a scramble for the real cube and a metronome at a
 * chosen number of turns per second, one turn on each tick. Space or the main button
 * starts and stops it. The beat is seen as well as heard: the count of ticks in the
 * clock's face, and the editor's caret beside it lighting up on each tick and dimming
 * until the next. The rate is remembered.
 */
export function Slow({ app, view, t }: TrainerProps) {
  const s = t.s;
  const [stored, store] = useStored(
    app,
    view,
    "trainers.slow.rate",
    formatRate(DEFAULT_RATE),
    isRate,
  );
  const rate = stored === null ? null : Number(stored);
  const [phase, setPhase] = useState<Phase>("ready");
  const [scramble, setScramble] = useState(drawScramble);
  const [count, setCount] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const caret = useRef<HTMLSpanElement>(null);

  const metronome = useRef<Metronome | null>(null);
  useEffect(() => {
    const made = createMetronome({
      // A test build makes no sound unless asked (`?test-sound=1`): the beat is judged
      // by the ticks it places, never through the speakers.
      muted:
        TEST && new URLSearchParams(location.search).get("test-sound") !== "1",
      onStop: () => setPhase("stopped"),
    });
    metronome.current = made;
    if (TEST)
      (window as unknown as { __slowTurning?: Metronome }).__slowTurning = made;
    return () => {
      made.close();
      metronome.current = null;
    };
  }, []);

  // The beat as seen: the ticks heard so far, read each frame from the run's clock.
  useEffect(() => {
    const m = metronome.current;
    if (phase !== "ticking" || !m) return;
    let frame = 0;
    let shown = -1;
    const look = () => {
      frame = requestAnimationFrame(look);
      if (!m.begun()) return;
      const now = m.heard();
      const ticks = m.ticks();
      let heard = 0;
      while (heard < ticks.length && (ticks[heard] as number) <= now) heard++;
      if (heard !== shown) {
        shown = heard;
        setCount(heard);
      }
      // Whole seconds since the first tick: a new value only once a second.
      if (heard > 0) setElapsed(Math.floor(now - (ticks[0] as number)));
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  // The caret: lit on each tick, dimming until the next. With reduced motion it does not
  // fade: it is lit for the first half of the beat and dim for the second.
  useEffect(() => {
    if (count === 0 || phase !== "ticking" || rate === null) return;
    const beat = 1000 / rate;
    const quiet = reducedMotion();
    caret.current?.animate?.(
      [{ opacity: 1 }, { opacity: 0.25 }],
      quiet
        ? { duration: beat / 2, easing: "steps(1, end)", fill: "forwards" }
        : {
            duration: Math.min(beat * 0.9, 420),
            easing: "cubic-bezier(0.23, 1, 0.32, 1)",
            fill: "forwards",
          },
    );
  }, [count, phase, rate]);

  // The screen stays on while it runs, unless the app's own setting already keeps it on.
  const awake = view.settings.awake;
  useEffect(() => {
    if (phase !== "ticking" || awake) return;
    return keepAwake(wakeLockHost(), document);
  }, [phase, awake]);

  const choose = (next: number) => {
    store(formatRate(next));
    metronome.current?.setRate(next);
  };

  const toggle = () => {
    const m = metronome.current;
    if (!m || rate === null) return;
    if (phase === "ticking") {
      m.stop();
      setPhase("stopped");
      return;
    }
    setCount(0);
    setElapsed(0);
    m.start(rate);
    setPhase("ticking");
  };
  const latest = useRef(toggle);
  latest.current = toggle;

  useEffect(() => {
    const kind = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return "page";
      if (target.closest("input, select, textarea, [contenteditable]"))
        return "field";
      if (target.closest('[data-action="tr-primary"]')) return "ours";
      return target.closest("button, a, summary") ? "control" : "page";
    };
    function down(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      if (event.altKey || event.code !== "Space") return;
      const on = kind(event.target);
      // Another control keeps its own Space; a field takes it as a character.
      if (on === "field" || on === "control") return;
      event.preventDefault();
      if (!event.repeat) latest.current();
    }
    // A button activates on the release of Space: kept from doing it twice.
    function up(event: KeyboardEvent) {
      const on = kind(event.target);
      if (event.code === "Space" && (on === "page" || on === "ours"))
        event.preventDefault();
    }
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  if (rate === null)
    return (
      <section data-part="tr-task" data-trainer="slow" data-phase="loading" />
    );

  const quick = (QUICK_RATES as readonly number[]).includes(rate);
  const commit = () => {
    if (draft === null) return;
    const value = parseRate(draft);
    setDraft(null);
    if (value !== null && value !== rate) choose(value);
  };

  return (
    <section
      data-part="tr-task"
      data-trainer="slow"
      data-phase={phase}
      data-rate={formatRate(rate)}
    >
      <div data-part="tr-side">
        <p data-part="tr-scramble">{scramble}</p>
        {/* The tick is seen, never announced. */}
        <p data-part="tr-beat" aria-hidden="true">
          <span data-part="tr-ticks">{count}</span>
          <span data-part="tr-caret" ref={caret} />
        </p>
        {phase === "ready" ? (
          <p data-part="tr-said" role="status">
            {s.say}
          </p>
        ) : (
          <p data-part="tr-said" data-elapsed>
            {clockOf(elapsed)}
          </p>
        )}
        <div data-part="tr-actions">
          <button
            type="button"
            data-action="tr-primary"
            aria-keyshortcuts="Space"
            title={s.space}
            onClick={toggle}
          >
            {phase === "ticking" ? s.stop : s.start}
          </button>
          <button
            type="button"
            data-action="tr-next-scramble"
            onClick={() => setScramble(drawScramble())}
          >
            {s.scramble}
          </button>
        </div>
      </div>
      <div data-part="tr-options">
        <fieldset data-part="train-show" aria-label={s.rate}>
          {QUICK_RATES.map((each) => (
            <button
              key={each}
              type="button"
              data-action="tr-rate"
              data-rate={each}
              aria-pressed={each === rate}
              onClick={() => choose(each)}
            >
              {each}
            </button>
          ))}
          <input
            data-part="tr-rate"
            data-custom={!quick || undefined}
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            spellCheck={false}
            role="spinbutton"
            aria-label={s.otherLabel}
            aria-valuenow={rate}
            aria-valuemin={0.5}
            aria-valuemax={10}
            aria-valuetext={`${formatRate(rate)} ${s.unit}`}
            placeholder={s.other}
            value={draft ?? (quick ? "" : formatRate(rate))}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commit();
              } else if (event.key === "Escape" && draft !== null) {
                // The way back to the timer waits until the typing is let go.
                event.preventDefault();
                setDraft(null);
              } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                setDraft(null);
                choose(stepRate(rate, event.key === "ArrowUp" ? 1 : -1));
              }
            }}
          />
          <span data-part="tr-unit">{s.unit}</span>
        </fieldset>
      </div>
    </section>
  );
}
