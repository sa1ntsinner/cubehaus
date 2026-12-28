import {
  type ButtonHTMLAttributes,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  focusControl,
  handBack,
  strayControl,
  walkTo,
} from "../input/focus-intent";
import "../design/ask.css";

/**
 * A button that asks before it acts, in its own place and in the app's words. The keyboard
 * stands on the answer that loses nothing, and Escape is that answer; then it is back on
 * the button, whose Space is still the screen's (input/focus-intent.ts).
 */
export function AskFirst({
  question,
  yes,
  no,
  onYes,
  said = true,
  children,
  ...look
}: {
  question: string;
  yes: string;
  no: string;
  onYes(): void;
  /** Off: beside the name of what it is about, the answers alone are the question. */
  said?: boolean;
  children: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "type">) {
  const [asking, setAsking] = useState(false);
  const at = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  // Asked with Enter or Space on the button itself: there it stays the keyboard's.
  const walked = useRef(false);
  useLayoutEffect(() => {
    if (asking) cancel.current?.focus({ preventScroll: true });
    else if (asked.current && at.current) {
      if (walked.current) walkTo(at.current);
      else {
        handBack();
        focusControl(at.current);
      }
    }
    asked.current = asking;
  }, [asking]);
  if (!asking)
    return (
      <button
        ref={at}
        type="button"
        {...look}
        onClick={(press) => {
          walked.current =
            press.detail === 0 &&
            document.activeElement === press.currentTarget &&
            strayControl(press.currentTarget) === null;
          setAsking(true);
        }}
      >
        {children}
      </button>
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset has a form's look and place.
    <span
      data-part="ask-first"
      data-no-timer=""
      role="group"
      aria-label={question}
      onKeyDown={(event) => {
        // The answers' own keys, and nobody else's: the screen behind has shortcuts.
        if (event.key !== "Tab") event.stopPropagation();
        if (event.key !== "Escape") return;
        event.preventDefault();
        setAsking(false);
      }}
    >
      {said && <span role="alert">{question}</span>}
      <button
        type="button"
        data-action="ask-yes"
        data-look="plate"
        data-size="compact"
        data-tone="danger"
        disabled={look.disabled}
        onClick={() => {
          setAsking(false);
          onYes();
        }}
      >
        {yes}
      </button>
      <button
        ref={cancel}
        type="button"
        data-action="ask-no"
        data-look="plate"
        data-size="compact"
        onClick={() => setAsking(false)}
      >
        {no}
      </button>
    </span>
  );
}
