/**
 * The keys can never stay dead: past this the timer has them again, whatever became of
 * the screen. Its code coming, failing or being left ends the wait long before.
 */
const LAST_MS = 30_000;

/** The parts of Practice, as its first screen numbers them. */
const NAMES = /^Digit[1-4]$/;
const FIELD = "input, textarea, select, [contenteditable]";

let held: string | null = null;
let stop: (() => void) | null = null;

/**
 * From the key that opens Practice (`route`) until its screen can hear: a digit pressed
 * meanwhile names a part there, however long its code takes. The timer, until it is
 * covered, would take it for a penalty or a mark; one that names no part is dropped.
 */
export function holdDigits(route: string, win: Window = window): void {
  dropDigits();
  const down = (event: KeyboardEvent) => {
    if (event.key === "Escape") return forget();
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    if (!/^Digit\d$/.test(event.code)) return;
    if ((event.target as Element | null)?.closest?.(FIELD)) return;
    if (!event.repeat && NAMES.test(event.code)) held = event.code;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // A press anywhere is something else the person does: the digit before it is let go.
  const forget = () => {
    held = null;
  };
  const moved = () => {
    if (win.location.hash !== route) dropDigits();
  };
  const timer = win.setTimeout(dropDigits, LAST_MS);
  win.addEventListener("keydown", down, true);
  win.addEventListener("pointerdown", forget, true);
  win.addEventListener("hashchange", moved);
  stop = () => {
    win.removeEventListener("keydown", down, true);
    win.removeEventListener("pointerdown", forget, true);
    win.removeEventListener("hashchange", moved);
    win.clearTimeout(timer);
    stop = null;
  };
}

/** The screen did not come, or another one did: the keys are the timer's again. */
export function dropDigits(): void {
  heldDigit();
}

/** The digit pressed meanwhile, if any; from here on the screen hears its own keys. */
export function heldDigit(): string | null {
  stop?.();
  const code = held;
  held = null;
  return code;
}
