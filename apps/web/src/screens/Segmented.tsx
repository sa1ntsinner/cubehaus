import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { usePlateRow } from "./plate-row";

/**
 * The segmented choice (DESIGN.md section 17c): one of a few values, as Slow turning's
 * rates. A rounded track on the `line` fill holds a plate per value; the one in use is a
 * brighter plate, which slides to the next on the snappy spring. It is a radio group:
 * one Tab stop on the value in use, ← → (and ↑ ↓) choose the neighbour, Home and End the
 * ends; a press chooses. Two to seven values; a row too long for its room (a phone)
 * scrolls sideways with faded ends and keeps the value in use in view. Words or a
 * field (`children`, placed after the values inside the track) may join it; a child
 * marked `data-on` takes the bright plate when no value is in use (Slow's typed rate).
 */
/**
 * The group the keys were in when its screen took it away for a moment (a trainer
 * reloading its task on a new level): mounted again, it takes the focus back, so the
 * arrows walk on. Only a focus the keys brought: a click gives Space back to the screen.
 */
let held: { part: string; at: number } | null = null;

export function Segmented<Id extends string>({
  options,
  value,
  label,
  name,
  onChange,
  part,
  item,
  size,
  children,
  id,
  labelledBy,
  disabled,
}: {
  options: readonly Id[];
  /** The value in use; null when none of these is (a child may hold it). */
  value: Id | null;
  label: string;
  name: (id: Id) => string;
  onChange: (id: Id) => void;
  /** The control's own hook (`data-part`), beside the shared `data-look`. */
  part: string;
  /** Each value's own hooks and tip (`data-action`, `data-level`, `title` …). */
  item?: ((id: Id) => Record<string, string | undefined>) | undefined;
  /** `compact`: a screen's header row (40 px with a fine pointer, 44 on touch). */
  size?: "compact";
  children?: ReactNode;
  /** The group's own id (a row of a list names it, as `#setting-…`). */
  id?: string;
  /** Named by the row's label instead of `label` (which then is not read). */
  labelledBy?: string;
  /** Every value unavailable (section 17a): kept in place, its words `gutter`. */
  disabled?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const words = options.map(name).join("|");
  usePlateRow(row, list, `${value}|${words}|${children ? 1 : 0}`);

  useLayoutEffect(() => {
    const plates = list.current;
    const lost = document.activeElement;
    if (plates && held?.part === part) {
      if (
        performance.now() - held.at < 2000 &&
        (!lost || lost === document.body)
      )
        plates
          .querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
          ?.focus({ preventScroll: true });
      held = null;
    }
    return () => {
      if (plates?.querySelector(":focus-visible"))
        held = { part, at: performance.now() };
    };
  }, [part]);

  const keys = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      const target = event.target as HTMLElement;
      if (!target.matches('[role="radio"]')) return;
      const at = options.indexOf(target.dataset.value as Id);
      if (at < 0) return;
      const next =
        event.key === "ArrowRight" || event.key === "ArrowDown"
          ? options[Math.min(at + 1, options.length - 1)]
          : event.key === "ArrowLeft" || event.key === "ArrowUp"
            ? options[Math.max(at - 1, 0)]
            : event.key === "Home"
              ? options[0]
              : event.key === "End"
                ? options[options.length - 1]
                : undefined;
      if (next === undefined) return;
      // The keys are this group's: the screen's own arrows (a scramble, a rate) wait.
      event.preventDefault();
      event.stopPropagation();
      if (next !== options[at]) onChange(next);
      list.current
        ?.querySelector<HTMLElement>(`[role="radio"][data-value="${next}"]`)
        ?.focus({ preventScroll: true });
    },
    [options, onChange],
  );

  const stop = value !== null && options.includes(value) ? value : options[0];
  return (
    <div ref={row} data-look="segmented" data-part={part} data-size={size}>
      <div
        ref={list}
        id={id}
        role="radiogroup"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        aria-disabled={disabled || undefined}
        data-value={value ?? undefined}
        data-part="plate-list"
        onKeyDown={keys}
      >
        <span data-part="plate-ground" aria-hidden="true" />
        {options.map((id) => {
          const text = name(id);
          const on = id === value;
          return (
            // biome-ignore lint/a11y/useSemanticElements: a plate that presses as every control does, and gives Space back after a click (input/focus-intent.ts); a native radio does neither.
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={id === stop ? 0 : -1}
              data-part="plate-option"
              data-value={id}
              data-label={text}
              data-on={on ? "" : undefined}
              disabled={disabled}
              {...item?.(id)}
              onClick={() => {
                if (!on) onChange(id);
              }}
            >
              {text}
            </button>
          );
        })}
        {children}
      </div>
    </div>
  );
}

/**
 * The segmented look round a screen's own presses (2026-12-07, Algorithms' sets and its
 * drill's foot): the same track and the same bright plate that slides, for buttons that
 * keep their own meaning and hooks (`aria-pressed`, a long press, a `data-action`) where a
 * radio group would not fit. Each child is a `button` (or a `span` holding one) marked
 * `data-part="plate-option"` with `data-label`, and `data-on` on the one in use; the
 * bright plate goes to the child marked `data-on`. Every button is its own Tab stop.
 */
export function SegmentedRow({
  part,
  label,
  size,
  children,
  attrs,
}: {
  /** The row's own hook (`data-part`), beside the shared `data-look`. */
  part: string;
  label: string;
  size?: "compact";
  children: ReactNode;
  /** The row's other hooks (`data-many` …). */
  attrs?: Record<string, string | undefined>;
}) {
  const row = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [key, setKey] = useState("");
  // The plate in use is read from the children after each render: a new choice moves it.
  useLayoutEffect(() => {
    const plates = list.current;
    if (!plates) return;
    const on = plates.querySelector(":scope > [data-on]");
    const next = `${on ? [...plates.children].indexOf(on) : -1}|${plates.textContent}`;
    if (next !== key) setKey(next);
  });
  usePlateRow(row, list, key);
  return (
    <div
      ref={row}
      data-look="segmented"
      data-part={part}
      data-size={size}
      {...attrs}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset's box and legend would break the track's one rounded shape. */}
      <div ref={list} role="group" aria-label={label} data-part="plate-list">
        <span data-part="plate-ground" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}
