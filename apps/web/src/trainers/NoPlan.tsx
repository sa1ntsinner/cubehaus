import { useLayoutEffect, useRef } from "react";
import { strayControl } from "../input/focus-intent";
import { NoScramble } from "../scramble/NoScramble";
import type { Settings } from "../settings";
import { textFor } from "../text";

/**
 * An exercise whose scramble could not be made: it says so and asks again by a press, by
 * Space or Enter, and by itself once the network is back.
 */
export function NoPlan({
  language,
  again,
}: {
  language: Settings["language"];
  again(): void;
}) {
  const ask = useRef(again);
  ask.current = again;
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.code !== "Space" && event.key !== "Enter") return;
      const stray = strayControl(event.target);
      if (
        (event.target as Element | null)?.closest?.("button, a, input") &&
        !stray
      )
        return;
      stray?.blur();
      event.preventDefault();
      // Heard before the exercise's own keys, which have nothing to act on.
      event.stopImmediatePropagation();
      ask.current();
    }
    const online = () => ask.current();
    window.addEventListener("keydown", key, true);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("online", online);
    };
  }, []);
  return (
    <section data-part="tr-task" data-phase="failed">
      <p data-part="tr-note" role="alert">
        <NoScramble words={textFor(language)} again={again} />
      </p>
    </section>
  );
}
