import {
  createElement,
  Fragment,
  type ReactNode,
  Suspense,
  useLayoutEffect,
  useState,
} from "react";

/** Counts the pieces of code that came in. */
let arrivals = 0;
const waiting = new Set<() => void>();

/** Says that code somebody may be waiting for is here (ready-lazy.ts). */
export function codeArrived(): void {
  arrivals++;
  for (const again of [...waiting]) again();
}

/** Draws whoever asks again with each piece of code that comes in, while `on`. */
export function useArrivals(on: boolean): void {
  const [, draw] = useState(0);
  useLayoutEffect(() => {
    if (!on) return;
    const again = () => draw((n) => n + 1);
    waiting.add(again);
    return () => {
      waiting.delete(again);
    };
  }, [on]);
}

function Waiting({ again }: { again: () => void }) {
  const before = arrivals;
  // biome-ignore lint/correctness/useExhaustiveDependencies: it listens from the moment it is on show; what came in between its draw and then is not missed.
  useLayoutEffect(() => {
    waiting.add(again);
    if (arrivals !== before) again();
    return () => {
      waiting.delete(again);
    };
  }, []);
  return null;
}

/**
 * A `Suspense` that shows its content the moment its code is here. React alone keeps what
 * comes in after a placeholder back until the placeholder has stood for 300 ms, also when
 * the code took ten: every screen opened for the first time took a third of a second. That
 * wait is for React's own second try only. Drawn again from here, there is none. What does
 * not come at all is for `Loaded` around it (screens/Unloaded.tsx).
 */
export function Waits({
  fallback = null,
  children,
}: {
  fallback?: ReactNode;
  children?: ReactNode;
}) {
  const [, draw] = useState(0);
  const [again] = useState(() => () => draw((n) => n + 1));
  return createElement(
    Suspense,
    {
      fallback: createElement(
        Fragment,
        null,
        createElement(Waiting, { again }),
        fallback,
      ),
    },
    children,
  );
}
