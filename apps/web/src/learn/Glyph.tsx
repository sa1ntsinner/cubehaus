/** The few pictures of Practice (DESIGN.md section 5): the navigation's grid and stroke. */
const PATHS = {
  find: "M10.75 17a6.25 6.25 0 1 0 0-12.5 6.25 6.25 0 0 0 0 12.5ZM15.5 15.5 20 20",
  play: "M8 5.5v13l10.5-6.5z",
  on: "M9 6l6 6-6 6",
  keys: "M4 7.5h16v9H4zM7 10.5h.01M10.3 10.5h.01M13.7 10.5h.01M17 10.5h.01M8.5 13.7h7",
  undo: "M8.5 5 4.5 9l4 4M5 9h8.5a5.25 5.25 0 0 1 0 10.5H9",
  all: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z",
} as const;
export function Glyph({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      data-part="learn-glyph"
      data-glyph={name}
      viewBox="0 0 24 24"
      fill={name === "play" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
