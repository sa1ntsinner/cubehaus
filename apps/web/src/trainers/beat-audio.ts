/**
 * The audio the metronome plays through: one for the page, so that a press anywhere in the
 * app readies it. WebKit lets audio start only inside a press the first time, and a run
 * that a smart cube starts has none: the press that led to the exercise serves. It sleeps
 * until a run wakes it, as awake it costs a phone power.
 */
let shared: AudioContext | null = null;
/**
 * `busy`: a run, or a press that may become one, needs it awake. `cube`: a smart cube was
 * connected in a room, which may take it along to an exercise.
 */
export const beat = { busy: false, cube: false };

export function beatAudio(): AudioContext | null {
  try {
    shared ??= new AudioContext({ latencyHint: "interactive" });
  } catch {
    // None to be had: the beat is seen and not heard.
  }
  return shared;
}

/** Until it was awake once, every press asks; `wanted` says whether anything may need it. */
export function readyByPress(
  wanted: () => boolean,
  target: Pick<Window, "addEventListener" | "removeEventListener"> = window,
  audio: () => AudioContext | null = beatAudio,
): () => void {
  const kinds = ["pointerup", "touchend", "keydown"] as const;
  const off = () => {
    for (const kind of kinds) target.removeEventListener(kind, press, true);
  };
  function press() {
    if (!wanted()) return;
    const context = audio();
    if (!context) return off();
    // Awake already: a run or a count-in has it.
    if (context.state === "running") return off();
    void context.resume().then(
      () => {
        off();
        if (!beat.busy) void context.suspend().catch(() => {});
      },
      () => {},
    );
  }
  for (const kind of kinds) target.addEventListener(kind, press, true);
  return off;
}
