/**
 * The app's chevron (24 grid, 2 stroke, round ends): a row that leads somewhere points
 * right; a folder that opens in place points down and turns over as it opens (the turn is
 * its CSS's, `rotate`). Never a text triangle (owner, 2026-12-16).
 */
export function Chevron({ down = false }: { down?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-part="chevron"
    >
      <path d={down ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}
