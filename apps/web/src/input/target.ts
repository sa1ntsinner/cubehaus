type Region = EventTarget & {
  parentElement?: EventTarget | null;
  hasAttribute?: (name: string) => boolean;
  getAttribute?: (name: string) => string | null;
};

/**
 * `data-no-timer` keeps a region from the timer; `data-no-timer="mouse"` only from the
 * mouse (text it may select, such as the scramble), so a finger still holds there.
 */
function keptFromTimer(element: Region, finger: boolean): boolean {
  return (
    element.hasAttribute?.("data-no-timer") === true &&
    !(finger && element.getAttribute?.("data-no-timer") === "mouse")
  );
}

export function isInteractive(
  target: EventTarget | null,
  finger = false,
): boolean {
  let current = target;
  while (current) {
    const element = current as Region & {
      tagName?: string;
      isContentEditable?: boolean;
    };
    if (
      element.isContentEditable ||
      keptFromTimer(element, finger) ||
      /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(
        element.tagName?.toUpperCase() ?? "",
      )
    )
      return true;
    current = element.parentElement ?? null;
  }
  return false;
}

export function isNoTimer(target: EventTarget | null, finger = false): boolean {
  let current = target;
  while (current) {
    const element = current as Region;
    if (keptFromTimer(element, finger)) return true;
    current = element.parentElement ?? null;
  }
  return false;
}

export function isTyping(target: EventTarget | null): boolean {
  const element = target as
    | (EventTarget & {
        tagName?: string;
        type?: string;
        isContentEditable?: boolean;
      })
    | null;
  return (
    !!element &&
    (element.isContentEditable === true ||
      element.tagName === "TEXTAREA" ||
      element.tagName === "SELECT" ||
      (element.tagName === "INPUT" &&
        !/^(button|checkbox|file|radio|range|reset|submit)$/.test(
          element.type ?? "",
        )))
  );
}

/**
 * A finger that came down on a move of the scramble looks at that move
 * (input/use-scrub.ts) and holds nothing: the timer leaves that one contact alone, as it
 * does a press on a control. Marked on the event itself, before the timer hears it.
 */
const looks = new WeakSet<Event>();

export function claimForScrub(event: Event): void {
  looks.add(event);
}

export function isScrubTouch(event: Event): boolean {
  return looks.has(event);
}
