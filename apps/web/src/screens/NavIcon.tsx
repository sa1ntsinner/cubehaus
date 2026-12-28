// The status line's pictures (DESIGN.md section 5): one family on a 24 grid, a 1.5 stroke
// with round caps and joins, in the ink of the word around it. Drawn for cubehaus.

export type NavIconName =
  | "timer"
  | "compete"
  | "train"
  | "trainers"
  | "progress"
  | "keys"
  | "settings"
  | "help"
  | "undo"
  | "archive"
  | "cube"
  | "delete";

const paths: Record<NavIconName, readonly string[]> = {
  // A stopwatch: the case, its button, the hand.
  timer: [
    "M19.25 13.5a7.25 7.25 0 1 1-14.5 0 7.25 7.25 0 0 1 14.5 0Z",
    "M12 13.5V9.75M10 3.25h4M12 3.25v3M17.75 7.5l1.25-1.25",
  ],
  // The three steps of a podium, the highest in the middle.
  compete: [
    "M3.75 19.25v-6h5.5M20.25 19.25v-4h-5.5",
    "M9.25 19.25V7.75h5.5v11.5",
    "M3 19.25h18",
  ],
  // An open book: what is learned from, case by case.
  train: [
    "M12 6.75C10.4 5.5 8.1 5 4.75 5v12.75c3.35 0 5.65.5 7.25 1.75 1.6-1.25 3.9-1.75 7.25-1.75V5C15.9 5 13.6 5.5 12 6.75Z",
    "M12 6.75V19.5",
  ],
  // A dumbbell: practice, drill by drill.
  trainers: [
    "M5.25 7.25h2.5v9.5h-2.5zM16.25 7.25h2.5v9.5h-2.5z",
    "M7.75 12h8.5",
    "M3.25 10v4M20.75 10v4",
  ],
  // A calm trend over the corner of two axes.
  progress: ["M4.5 4.5v15h15", "M8 15c1.5-2.5 2.75-3.5 4-2.75S14.5 13 19 8"],
  keys: [
    "M5.5 5.75h13a2.75 2.75 0 0 1 2.75 2.75v7a2.75 2.75 0 0 1-2.75 2.75h-13a2.75 2.75 0 0 1-2.75-2.75v-7A2.75 2.75 0 0 1 5.5 5.75Z",
    "M7 10h0M10.33 10h0M13.67 10h0M17 10h0M8.5 14.25h7",
  ],
  // Eight teeth and a hub.
  settings: [
    "M10.54 5.41L10.63 3.36A8.75 8.75 0 0 1 13.37 3.36L13.46 5.41A6.75 6.75 0 0 1 15.63 6.31L17.14 4.92A8.75 8.75 0 0 1 19.08 6.86L17.69 8.37A6.75 6.75 0 0 1 18.59 10.54L20.64 10.63A8.75 8.75 0 0 1 20.64 13.37L18.59 13.46A6.75 6.75 0 0 1 17.69 15.63L19.08 17.14A8.75 8.75 0 0 1 17.14 19.08L15.63 17.69A6.75 6.75 0 0 1 13.46 18.59L13.37 20.64A8.75 8.75 0 0 1 10.63 20.64L10.54 18.59A6.75 6.75 0 0 1 8.37 17.69L6.86 19.08A8.75 8.75 0 0 1 4.92 17.14L6.31 15.63A6.75 6.75 0 0 1 5.41 13.46L3.36 13.37A8.75 8.75 0 0 1 3.36 10.63L5.41 10.54A6.75 6.75 0 0 1 6.31 8.37L4.92 6.86A8.75 8.75 0 0 1 6.86 4.92L8.37 6.31A6.75 6.75 0 0 1 10.54 5.41Z",
    "M14.75 12a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0Z",
  ],
  // Back along the line it came: a head at the left, the stroke turning round to it.
  undo: ["m8.75 5.25-4 4 4 4", "M4.75 9.25h9.5a5 5 0 0 1 0 10H9.5"],
  // A bin: its lid and handle, the body narrowing to its foot, two ribs.
  delete: [
    "M4.75 7h14.5",
    "M9.5 7V5.5a.75.75 0 0 1 .75-.75h3.5a.75.75 0 0 1 .75.75V7",
    "M6.5 7l.8 11.15a1.75 1.75 0 0 0 1.75 1.6h5.9a1.75 1.75 0 0 0 1.75-1.6L17.5 7",
    "M10.25 10.75v5.5M13.75 10.75v5.5",
  ],
  // A box with its lid on, a slot for a hand.
  archive: [
    "M4.25 5.25h15.5v3.5H4.25z",
    "M5.75 8.75v8.5a1.75 1.75 0 0 0 1.75 1.75h9a1.75 1.75 0 0 0 1.75-1.75v-8.5",
    "M10 12.5h4",
  ],
  // A cube seen on its corner.
  cube: [
    "M12 3.75l7.25 4.1v8.3L12 20.25l-7.25-4.1v-8.3Z",
    "M4.75 7.85L12 12l7.25-4.15M12 12v8.25",
  ],
  help: [
    "M8.75 9a3.25 3.25 0 1 1 4.55 3c-.8.35-1.3 1-1.3 1.85v.65",
    "M12 18h0",
  ],
};

export function NavIcon({ name }: { name: NavIconName }) {
  return (
    <svg
      aria-hidden="true"
      data-part="nav-icon"
      width="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
