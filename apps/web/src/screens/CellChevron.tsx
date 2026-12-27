/** What a cell opens: a list over it, or what is behind it. */
export function CellChevron({ up = false }: { up?: boolean }) {
  return (
    <svg
      data-part="cell-chevron"
      aria-hidden="true"
      width="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={up ? "M6 15l6-6 6 6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}
