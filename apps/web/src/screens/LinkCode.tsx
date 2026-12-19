import { useState } from "react";
import { encode } from "uqr";
export function LinkCode({ link, label }: { link: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{label}</summary>
      {open && <Code link={link} />}
    </details>
  );
}
function Code({ link }: { link: string }) {
  const { data } = encode(link, { border: 4 });
  return (
    <svg
      aria-hidden="true"
      width="220"
      style={{ maxWidth: "100%", display: "block" }}
      shapeRendering="crispEdges"
      viewBox={`0 0 ${data.length} ${data.length}`}
    >
      <rect width="100%" height="100%" fill="white" />
      <path
        fill="black"
        d={data
          .flatMap((line, y) =>
            line.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")),
          )
          .join("")}
      />
    </svg>
  );
}
