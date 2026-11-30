import type { SourceRow } from "./sources";

// Devices in the family of the status line's pictures (screens/NavIcon.tsx): a 24 grid, a
// 1.5 stroke with round caps and joins, in the ink of the line they stand on.
const paths: Record<SourceRow["kind"], readonly string[]> = {
  phone: [
    "M9 2.75h6a2.25 2.25 0 0 1 2.25 2.25v14a2.25 2.25 0 0 1-2.25 2.25H9A2.25 2.25 0 0 1 6.75 19V5A2.25 2.25 0 0 1 9 2.75Z",
    "M11 18.25h2",
  ],
  tablet: [
    "M6.5 2.75h11a2.25 2.25 0 0 1 2.25 2.25v14a2.25 2.25 0 0 1-2.25 2.25h-11A2.25 2.25 0 0 1 4.25 19V5A2.25 2.25 0 0 1 6.5 2.75Z",
    "M10.75 18.25h2.5",
  ],
  // A laptop: the screen, and the base a little wider than it.
  computer: [
    "M6.25 5.25h11.5a1.5 1.5 0 0 1 1.5 1.5v9.5H4.75v-9.5a1.5 1.5 0 0 1 1.5-1.5Z",
    "M2.75 16.25h18.5v.5a2 2 0 0 1-2 2H4.75a2 2 0 0 1-2-2v-.5Z",
  ],
  // A window with its bar.
  browser: [
    "M5 4.25h14a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6.25a2 2 0 0 1 2-2Z",
    "M3 8.75h18",
    "M6 6.5h0M8.5 6.5h0",
  ],
  // Two devices, one behind the other: the ones the account no longer lists.
  earlier: [
    "M9.75 3.25h7.5a2 2 0 0 1 2 2v10",
    "M6.5 6.75h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-10a2 2 0 0 1 2-2Z",
    "M9 17.75h2",
  ],
};

export function DeviceIcon({ kind }: { kind: SourceRow["kind"] }) {
  return (
    <svg
      aria-hidden="true"
      data-part="device-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[kind].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
