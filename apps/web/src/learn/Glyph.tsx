/** The few pictures of Practice (DESIGN.md section 5): the navigation's grid and stroke. */
const PATHS = {
  find: "M10.75 17a6.25 6.25 0 1 0 0-12.5 6.25 6.25 0 0 0 0 12.5ZM15.5 15.5 20 20",
  play: "M8 5.5v13l10.5-6.5z",
  on: "M9 6l6 6-6 6",
  keys: "M4 7.5h16v9H4zM7 10.5h.01M10.3 10.5h.01M13.7 10.5h.01M17 10.5h.01M8.5 13.7h7",
  undo: "M8.5 5 4.5 9l4 4M5 9h8.5a5.25 5.25 0 0 1 0 10.5H9",
  plan: "M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4",
  all: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z",
  book: "M12 6.5C10.3 5.3 8 4.8 4.5 4.8v13c3.5 0 5.8.5 7.5 1.7 1.7-1.2 4-1.7 7.5-1.7v-13c-3.5 0-5.8.5-7.5 1.7ZM12 6.5v13",
} as const;
export function Glyph({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      data-part="learn-glyph"
      data-glyph={name}
      width="24"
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
