/**
 * The chevron of the past solves: up on a phone's card and to the left beside the file, the
 * way each opens; turned round on the open list, the way it goes back (design/history.css).
 */
export function HistoryMark({ part }: { part?: string }) {
  return (
    <svg
      data-part={part}
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
    >
      <path
        d="M2 8 6 4 10 8"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
