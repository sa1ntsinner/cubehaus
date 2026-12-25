import { Component, type ReactNode } from "react";
import { forgetRefused, NotLoaded } from "../ready-lazy";
import type { Text } from "../text";
import { useEscapeBack, WayBack } from "./WayBack";
import "../design/unloaded.css";

/** Its file did not come, or it came and broke. */
type Why = "load" | "crash";

type Props = {
  children: ReactNode;
  /** What is being opened. Another one gets its own chance. */
  at: string;
  /** What stands in its place, `again` opening it once more; nothing by default. */
  instead?: (why: Why, again: () => void) => ReactNode;
  /** Told once, when it could not be opened. */
  onFail?: (why: Why) => void;
};
type State = { at: string; failed: Why | null; tries: number };

const whyOf = (error: unknown): Why =>
  error instanceof NotLoaded ? "load" : "crash";
/** A page asked for again as a whole would lose solves not saved. */
const mayReload = () =>
  !document.documentElement.hasAttribute("data-protect-reload");

/**
 * Every screen and window but the timer comes in a file of its own, and on a poor network
 * a file may not come. Without this the whole page went white, the timer with it.
 */
export class Loaded extends Component<Props, State> {
  override state: State = { at: this.props.at, failed: null, tries: 0 };
  static getDerivedStateFromError(error: unknown) {
    return { failed: whyOf(error) };
  }
  static getDerivedStateFromProps({ at }: Props, state: State) {
    return at === state.at ? null : { at, failed: null, tries: 0 };
  }
  override componentDidCatch(error: unknown) {
    forgetRefused();
    this.props.onFail?.(whyOf(error));
  }
  /** Once more in place; if that does not help, the page as a whole (a newer build). */
  again = () => {
    if (this.state.tries > 0 && mayReload()) location.reload();
    else this.setState(({ tries }) => ({ failed: null, tries: tries + 1 }));
  };
  override render() {
    const { failed } = this.state;
    return failed
      ? (this.props.instead?.(failed, this.again) ?? null)
      : this.props.children;
  }
}

/** In place of a screen that could not be opened: what happened, one more try, the way back. */
export function Unloaded({
  words,
  why,
  again,
}: {
  words: Text;
  why: Why;
  again: () => void;
}) {
  useEscapeBack();
  return (
    <main data-look="page" data-part="unloaded" data-no-timer>
      <WayBack data-action="unloaded-close" />
      <p role="alert">{why === "load" ? words.unloaded : words.notOpened}</p>
      <button
        type="button"
        data-look="plate"
        data-action="unloaded-again"
        onClick={again}
      >
        {words.unloadedAgain}
      </button>
    </main>
  );
}
