import type { PlanStep } from "@cubehaus/gear";

/**
 * A cube cut through its middle: the ball with its four springs, the round track the
 * pieces run on, and the pieces that meet over it. What a step is about is lit.
 */
const EDGE =
  "M9 6h22a3 3 0 0 1 3 3v22a22 22 0 0 0-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3Z";
const CENTRE = "M41 6h14a3 3 0 0 1 3 3v19.4a22 22 0 0 0-20 0V9a3 3 0 0 1 3-3Z";
const SPRING = "M48 26v1.6l-3 1.2 6 2.2-6 2.2 6 2.2-3 1.2V39";
const QUARTERS = [0, 90, 180, 270] as const;

export function Inside({ lit }: { lit: PlanStep["place"] }) {
  const on = (...places: PlanStep["place"][]) =>
    places.includes(lit) ? "" : undefined;
  return (
    <svg data-part="gear-inside" viewBox="5 5 86 86" aria-hidden="true">
      {QUARTERS.map((turn) => (
        <g key={turn} transform={`rotate(${turn} 48 48)`}>
          <path d={EDGE} />
          <path d={CENTRE} />
          <path d={SPRING} data-lit={on("core", "hardware")} />
          <path
            d="M33 31.8a22 22 0 0 1 30 0"
            data-shows=""
            data-lit={on("tracks")}
          />
          <path d="M36 8v20M60 8v20" data-shows="" data-lit={on("pieces")} />
          <path
            d="M48 10v13M45 13l3-3 3 3M45 20l3 3 3-3"
            data-shows=""
            data-lit={on("tension")}
          />
          <path
            d="M29 17h.01M43 17h.01M53 17h.01M67 17h.01"
            data-shows="dots"
            data-lit={on("magnets")}
          />
        </g>
      ))}
      <circle cx="48" cy="48" r="9" data-lit={on("core", "hardware")} />
    </svg>
  );
}
