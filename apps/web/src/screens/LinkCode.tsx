import { useState } from "react";
import { encode } from "uqr";
export function LinkCode({ link, label }: { link: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-part="link-code">
      <button
        type="button"
        data-look="plate"
        data-size="compact"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      {open && <Code link={link} />}
    </div>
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
