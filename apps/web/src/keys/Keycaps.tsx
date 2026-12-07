import { Fragment } from "react";
import { isMacPlatform, keyParts } from "./label";
import "../design/keycaps.css";

/**
 * Keys drawn as keycaps (DESIGN.md section 18): one rounded cap per key, raised by its
 * fill alone, mono glyphs, true to the platform (⌘ ⌥ ⇧ on a Mac, Ctrl Alt Shift
 * elsewhere), Space a wide cap. One set per binding; a second binding of the same command
 * stands a step apart. The key list, Settings › Shortcuts and its "press a key" state
 * share it. `large` is the key list's first group.
 */
export function Keycaps({
  bindings,
  language,
  size,
  lit,
}: {
  bindings: readonly string[];
  language: "en" | "ru";
  size?: "large" | undefined;
  /** Caps standing for these physical keys are lit (the key list's hover). */
  lit?: boolean | undefined;
}) {
  const mac = isMacPlatform();
  return (
    <span data-part="keycaps" data-size={size} data-lit={lit || undefined}>
      {bindings.map((binding, at) => (
        <Fragment key={binding}>
          {/* A space between sets and caps: no room in the layout (a flex row), but the
              text reads "Ctrl K Esc", as the button's name says it. */}
          {at > 0 && " "}
          <span data-part="keycap-set" data-key={binding}>
            {keyParts(binding, mac, language).map((part, index) => (
              <Fragment
                // biome-ignore lint/suspicious/noArrayIndexKey: a binding's caps never reorder.
                key={index}
              >
                {index > 0 && " "}
                <kbd data-part="keycap" data-wide={part.wide}>
                  {part.label}
                </kbd>
              </Fragment>
            ))}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** A binding as its caps read aloud: "Ctrl K", "⌘ Z", "?". */
export function capsText(binding: string, language: "en" | "ru"): string {
  return keyParts(binding, isMacPlatform(), language)
    .map((part) => part.label)
    .join(" ");
}

/** Every physical key a binding presses, modifiers on either side. */
export function codesOf(binding: string): string[] {
  return keyParts(binding, isMacPlatform()).flatMap((part) => part.codes);
}
