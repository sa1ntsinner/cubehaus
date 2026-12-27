import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import {
  focusControl,
  handBack,
  strayControl,
  walkTo,
} from "../input/focus-intent";

/**
 * The answer that loses nothing: the button that asked has the focus again, and Space and
 * Enter are the timer's, as after a sheet (input/focus-intent.ts). A button the keyboard
 * had walked to stays the keyboard's: Enter there asks again and sends nothing.
 */
export function backTo(asked: Element | null, walked = false) {
  if (!(asked instanceof HTMLElement) || !asked.isConnected) return;
  if (walked) {
    walkTo(asked);
    return;
  }
  handBack();
  focusControl(asked);
}

/**
 * What cannot be taken back asks first, in a line where it was pressed, as leaving a
 * competition does (`comp-ask`). The hand is on the answer that loses nothing; Escape is
 * that answer, and gives the keys back to the button that asked.
 */
export function Ask({
  question,
  yes,
  ru,
  disabled,
  onYes,
  onNo,
}: {
  question: string;
  yes: string;
  ru: boolean;
  disabled: boolean;
  onYes(): void;
  onNo(): void;
}) {
  const id = useId();
  const asked = useRef(document.activeElement);
  const [walked] = useState(
    () => strayControl(document.activeElement) === null,
  );
  const cancel = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    focusControl(button);
    // Under a long list of names it would open out of sight.
    button.parentElement?.scrollIntoView({ block: "nearest" });
  }, []);
  const no = useRef(() => {});
  no.current = () => {
    onNo();
    backTo(asked.current, walked);
  };
  useLayoutEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      no.current();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  return (
    <p data-part="room-ask">
      <span id={id}>{question}</span>
      <button
        type="button"
        data-action="room-ask-yes"
        data-look="plate"
        data-size="compact"
        data-tone="danger"
        disabled={disabled}
        onClick={onYes}
      >
        {yes}
      </button>
      <button
        type="button"
        data-action="room-ask-no"
        data-look="plate"
        data-size="compact"
        aria-describedby={id}
        ref={cancel}
        onClick={() => no.current()}
      >
        {ru ? "Отмена" : "Cancel"}
      </button>
    </p>
  );
}
