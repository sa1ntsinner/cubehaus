import { Component, type ReactNode } from "react";
import { browserLanguage } from "../browser-language";
import { forgetRefused, NotLoaded } from "../ready-lazy";
import { type Text, textFor } from "../text";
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
    // Slow, not lost: come after all, it opens by itself if it is still what is asked for.
    const { at } = this.state;
    if (error instanceof NotLoaded)
      error.coming?.then(
        () => {
          if (this.state.at === at && this.state.failed)
            this.setState({ failed: null });
        },
        () => {},
      );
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

/** The language the app was last in, read without the app. */
function lastLanguage(): "en" | "ru" {
  try {
    const last = localStorage.getItem("cubehaus.language");
    if (last === "ru" || last === "en") return last;
  } catch {}
  return browserLanguage();
}

/**
 * In place of the whole page, when what it opens with did not come (main.tsx): nothing
 * stands under it to go back to. The sheet that is missing may be the one with every
 * style, so its few are its own.
 */
export function PageUnloaded({ again }: { again: () => void }) {
  const words = textFor(lastLanguage());
  // The theme the first paint chose, a person's own colours too (index.html).
  const dark = document.documentElement.dataset.theme === "dark";
  return (
    <main
      data-part="unloaded"
      style={{
        position: "fixed",
        inset: 0,
        boxSizing: "border-box",
        margin: 0,
        padding: "35vh 24px 0",
        font: "17px/1.45 system-ui, sans-serif",
        textAlign: "center",
        colorScheme: dark ? "dark" : "light",
        background: `var(--ground, ${dark ? "#000000" : "#ffffff"})`,
        color: `var(--ink, ${dark ? "#ffffff" : "#000000"})`,
      }}
    >
      <p role="alert">{words.unloaded}</p>
      <button
        type="button"
        data-action="unloaded-again"
        onClick={again}
        style={{
          minHeight: 44,
          padding: "0 20px",
          border: "1px solid currentColor",
          borderRadius: 10,
          background: "none",
          color: "inherit",
          font: "inherit",
          textDecoration: "none",
        }}
      >
        {words.unloadedAgain}
      </button>
    </main>
  );
}
