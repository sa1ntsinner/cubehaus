import { type ReactNode, useId } from "react";
import { Chevron } from "../screens/Chevron";

/**
 * A group of Practice under its name. With `onFold` the name is a button that folds the
 * group away and opens it again. It does so at once: rows cut in half on the way would be
 * seen, and what stands below is wanted now. Only the chevron turns.
 */
export function Group({
  id,
  name,
  folded = false,
  onFold,
  children,
}: {
  id: string;
  name: string;
  folded?: boolean;
  onFold?: ((to: boolean) => void) | undefined;
  children: ReactNode;
}) {
  const body = useId();
  return (
    <section
      data-part="practice-group"
      data-section={id}
      data-folded={folded ? "" : undefined}
    >
      <h2>
        {onFold ? (
          <button
            type="button"
            data-action="practice-fold"
            aria-expanded={!folded}
            aria-controls={folded ? undefined : body}
            onClick={() => onFold(!folded)}
          >
            <span>
              {name}
              <Chevron down />
            </span>
          </button>
        ) : (
          name
        )}
      </h2>
      {!folded && <div id={body}>{children}</div>}
    </section>
  );
}
