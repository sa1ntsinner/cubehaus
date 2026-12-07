import type { ButtonHTMLAttributes } from "react";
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
  step,
  format,
  label,
  less,
  more,
  disabled,
  onChange,
  ...rest
}: {
  id?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  /** The row's name, for the group and its two buttons. */
  label: string;
  less: string;
  more: string;
  disabled?: boolean;
  onChange: (value: number) => void;
} & Record<`data-${string}`, string | undefined>) {
  const set = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next));
    if (clamped !== value) onChange(clamped);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of two buttons and a value; a fieldset would bring a legend and a border of its own.
    <span
      id={id}
      role="group"
      aria-label={label}
      data-look="stepper"
      data-value={String(value)}
      {...rest}
    >
      <button
        type="button"
        data-step="down"
        aria-label={`${less} · ${label}`}
        disabled={disabled || value <= min}
        onClick={() => set(value - step)}
      >
        −
      </button>
      <output aria-live="polite">{format(value)}</output>
      <button
        type="button"
        data-step="up"
        aria-label={`${more} · ${label}`}
        disabled={disabled || value >= max}
        onClick={() => set(value + step)}
      >
        +
      </button>
    </span>
  );
}
