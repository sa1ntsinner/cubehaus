import { type ButtonHTMLAttributes, useLayoutEffect, useRef } from "react";
import { haptic } from "../feel/haptics";

/**
 * The switch (DESIGN.md section 17c): one thing on or off, at the right end of a row of a
 * list. A button with `role="switch"`, so Space and Enter turn it and a screen reader
 * hears its state; its name comes from the row's label (`id` + the label's `htmlFor`, or
 * `aria-labelledby`). `data-value` carries the setting's own word for the state (`on` /
 * `off`, `official` / `off`), so a test or a script reads what is stored.
 */
export function Switch({
  checked,
  onChange,
  value,
  ...rest
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The stored words for on and off, when they are not `on` and `off`. */
  value?: readonly [on: string, off: string] | undefined;
} & Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "onChange" | "value" | "type" | "role"
>) {
  const [on, off] = value ?? ["on", "off"];
  return (
    <button
      type="button"
      role="switch"
      data-look="switch"
      aria-checked={checked}
      data-value={checked ? on : off}
      {...rest}
      onClick={() => {
        haptic("toggle");
        onChange(!checked);
      }}
    />
  );
}

/**
 * The stepper (DESIGN.md section 17c): a number set in steps, `− value +` on one plate.
 * `data-value` is the number; each step is a button of its own with its own name.
 */
export function Stepper({
  id,
  value,
  min,
  max,
  format,
  label,
  less,
  more,
  disabled,
  title,
  onStep,
  ...rest
}: {
  id?: string;
  /** A tip for the whole plate, as a key that sets the number. */
  title?: string;
  value: number;
  min: number;
  max: number;
  format: (value: number) => string;
  /** The row's name, for the group and its two buttons. */
  label: string;
  less: string;
  more: string;
  disabled?: boolean;
  onStep: (direction: -1 | 1) => void;
} & Record<`data-${string}`, string | undefined>) {
  const down = useRef<HTMLButtonElement>(null);
  const up = useRef<HTMLButtonElement>(null);
  // The step that held the focus when pressed: once it reaches the end and turns off,
  // the focus goes to the other step instead of being dropped on the page.
  const pressed = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const step = pressed.current;
    if (!step?.disabled) return;
    pressed.current = null;
    const other = step === up.current ? down.current : up.current;
    if (other && !other.disabled) other.focus({ preventScroll: true });
  });
  const press = (step: HTMLButtonElement, direction: -1 | 1) => {
    pressed.current = document.activeElement === step ? step : null;
    onStep(direction);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of two buttons and a value; a fieldset would bring a legend and a border of its own.
    <span
      id={id}
      role="group"
      aria-label={label}
      data-look="stepper"
      data-value={String(value)}
      title={title}
      {...rest}
    >
      <button
        type="button"
        ref={down}
        data-step="down"
        aria-label={`${less} · ${label}`}
        disabled={disabled || value <= min}
        onClick={(click) => press(click.currentTarget, -1)}
      >
        −
      </button>
      <output aria-live="polite">{format(value)}</output>
      <button
        type="button"
        ref={up}
        data-step="up"
        aria-label={`${more} · ${label}`}
        disabled={disabled || value >= max}
        onClick={(click) => press(click.currentTarget, 1)}
      >
        +
      </button>
    </span>
  );
}
