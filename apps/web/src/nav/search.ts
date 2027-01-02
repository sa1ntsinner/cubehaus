import { useLayoutEffect } from "react";
import { isTyping } from "../input/target";
import { actionKey, type Keymap } from "../keys/keymap";
import { COMMANDS, onceNoted, openRoute } from "../navigation";
import { isBusy } from "./Places";

/**
 * The key of the commands works on every screen, as on the timer, and so does `/` where the
 * screen has no search of its own (Practice has one). Escape there leads back to the
 * screen it was opened from.
 */
export function useSearchKey(
  keymap: Keymap,
  /** Whether an address shows a screen over the timer, whose own keys rest then. */
  over: (route: string) => boolean,
): void {
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      // By the address, which is there before its screen is drawn: a key pressed right
      // after a place opened belongs to the place.
      if (!over(location.hash)) return;
      if (event.defaultPrevented || event.repeat || isBusy()) return;
      // What is typed would go with the screen.
      const field = event.target;
      if (
        (field instanceof HTMLInputElement ||
          field instanceof HTMLTextAreaElement) &&
        isTyping(field) &&
        field.value !== ""
      )
        return;
      const slash =
        event.code === "Slash" &&
        event.key !== "?" &&
        !event.shiftKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isTyping(event.target) &&
        document.querySelector('[data-action="practice-find"]') === null;
      if (!slash && !actionKey(keymap, "palette", event)) return;
      event.preventDefault();
      onceNoted(() => openRoute(COMMANDS));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [keymap, over]);
}
