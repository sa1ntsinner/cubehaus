import { useEffect, useState } from "react";
import type { ProgressDistribution as Distribution } from "../progress-worker";
import type { Text } from "../text";

/**
 * How the scope's results spread, folded away until asked for: at most 40 bars from the
 * fastest to the slowest, the DNFs counted apart. The worker counts them only on opening.
 */
export function ProgressDistribution({
  load,
  format,
  numbers,
  labels,
  opened = false,
}: {
  load: () => Promise<Distribution | null>;
  format: (value: number) => string;
  numbers: Intl.NumberFormat;
  labels: Text["progress"];
  /** Open from the start: a phone's own view of it. */
  opened?: boolean;
}) {
  const [open, setOpen] = useState(opened);
  const [data, setData] = useState<Distribution | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    load().then(
      (next) => live && setData(next),
      () => live && setData(null),
    );
    return () => {
      live = false;
    };
  }, [open, load]);

  const bins = data?.bins ?? [];
  const most = Math.max(1, ...bins.map(({ count }) => count));
  const step =
    bins.length > 1 ? (bins[1]?.start ?? 0) - (bins[0]?.start ?? 0) : 0;
  const first = bins[0];
  const last = bins.at(-1);
  // A bar's range and how many solves it holds: `9.00–10.00: 11 solves`, never a bare
  // `9.00 · 11`, which read as a time.
  const bar = (start: number, count: number) =>
    `${step > 0 && format(start + step) !== format(start) ? `${format(start)}–${format(start + step)}` : format(start)}: ${labels.solveCount(count)}`;

  return (
    <details
      data-part="progress-more"
      open={opened || undefined}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{labels.distribution}</summary>
      {open && data && (
        <div data-part="progress-distribution">
          {first && last && (
            <>
              {/* The bars' counts as text: a screen reader reads them without a pointer. */}
              <ul data-heard aria-label={labels.distribution}>
                {bins.map(({ start, count }) => (
                  <li key={start}>{bar(start, count)}</li>
                ))}
              </ul>
              <svg
                aria-hidden="true"
                viewBox={`0 0 ${bins.length * 10} 100`}
                preserveAspectRatio="none"
                width="100%"
                height="96"
              >
                {bins.map(({ start, count }, index) => (
                  <rect
                    key={start}
                    data-count={count}
                    x={index * 10 + 1}
                    width={8}
                    y={100 - (count / most) * 100}
                    height={(count / most) * 100}
                  >
                    <title>{bar(start, count)}</title>
                  </rect>
                ))}
              </svg>
              <p data-part="progress-distribution-axis">
                <span>{format(first.start)}</span>
                {step > 0 && <span>{format(last.start + step)}</span>}
              </p>
            </>
          )}
          {data.dnf > 0 && (
            <p data-part="progress-distribution-dnf">
              {numbers.format(data.dnf)} {labels.dnf}
            </p>
          )}
        </div>
      )}
    </details>
  );
}
