import { useEffect, useState } from "react";

/** The plate has drawn itself: after a solve it stands there again without a word. */
let drawn = false;

/**
 * The tour's way in on the timer (DESIGN.md section 18d, 2026-12-07). Someone who skipped
 * the tour at the start finds it here: a compact plate with a drawn mark, three steps on
 * a path, that draws itself once as the plate first shows (no motion under reduced
 * motion), and a small × beside it that puts the offer away. Opening the tour only hides
 * it: the tour finished or closed by its own controls, the offer put away or the first few
 * solves end it on this device (tour.ts, TOUR_ENTRY_KEY).
 */
export function TourEntry({
  label,
  hide,
  onOpen,
  onHide,
}: {
  label: string;
  hide: string;
  onOpen(): void;
  onHide(): void;
}) {
  const [still] = useState(drawn);
  useEffect(() => {
    drawn = true;
  }, []);
  return (
    <p data-part="tour-entry" data-still={still || undefined} data-no-timer>
      <button
        type="button"
        data-action="tour-entry"
        data-look="plate"
        data-size="compact"
        onClick={onOpen}
      >
        <svg
          data-part="tour-entry-mark"
          width="24"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path data-part="tour-entry-path" d="M5 18c4 0 3-6 7-6s3-6 7-6" />
          <circle cx="5" cy="18" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="6" r="2" />
        </svg>
        <span>{label}</span>
      </button>
      <button
        type="button"
        data-action="tour-entry-hide"
        aria-label={hide}
        title={hide}
        onClick={onHide}
      >
        <svg
          width="24"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M8 8l8 8M16 8l-8 8" />
        </svg>
      </button>
    </p>
  );
}
