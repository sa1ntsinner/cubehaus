import {
  Component,
  Fragment,
  type ReactNode,
  startTransition,
  useLayoutEffect,
} from "react";
import { browserLanguage } from "../browser-language";
import { goBack } from "../navigation";
import { samePlace } from "../places";
import { forgetRefused, loadMs, NotLoaded } from "../ready-lazy";
import { type Text, textFor } from "../text";
import { WayBack } from "./WayBack";
import "../design/unloaded.css";

/** Its file did not come, or it came and broke. */
type Why = "load" | "crash";

type Props = {
  children: ReactNode;
  /** What is being opened. Another one gets its own chance. */
  at: string;
  /**
   * What stands in its place, `again` opening it once more and `asked` while that is under
   * way; nothing by default.
   */
  instead?: (why: Why, again: () => void, asked: boolean) => ReactNode;
  /**
   * Whether what stands unseen behind the message has something to show. With it, what
   * comes after all takes the message's place only then (feel/screens.ts).
   */
  whole?: () => boolean;
  /** Told once, when it could not be opened; `coming` where it is still on its way. */
  onFail?: (why: Why, coming?: Promise<unknown>) => void;
};
type State = {
  at: string;
  failed: Why | null;
  tries: number;
  /** It is drawn behind the message, unseen, until it is whole. */
  behind: boolean;
  asked: boolean;
};
const FRESH = { failed: null, tries: 0, behind: false, asked: false };

const whyOf = (error: unknown): Why =>
  error instanceof NotLoaded ? "load" : "crash";
/** A page asked for again as a whole would lose solves not saved, or a time being typed. */
const mayReload = () =>
  !document.documentElement.hasAttribute("data-protect-reload") &&
  !document.querySelector("[data-entry-dirty]");

/**
 * Every screen and window but the timer comes in a file of its own, and on a poor network
 * a file may not come. Without this the whole page went white, the timer with it.
 */
export class Loaded extends Component<Props, State> {
  override state: State = { at: this.props.at, ...FRESH };
  private watching = 0;
  /** The return of the network that has had its one more try. */
  private triedFor: number | undefined;
  static getDerivedStateFromError(error: unknown) {
    return { failed: whyOf(error), behind: false, asked: false };
  }
  static getDerivedStateFromProps({ at, whole }: Props, state: State) {
    if (at === state.at) return null;
    // A recovering screen can refine its own address as settings arrive.
    // Keep its message until the task or its preparation line is visible.
    if (whole && state.behind && samePlace(at, state.at)) return { at };
    return { at, ...FRESH };
  }
  override componentDidCatch(error: unknown) {
    forgetRefused();
    const coming = error instanceof NotLoaded ? error.coming : undefined;
    this.props.onFail?.(whyOf(error), coming);
    // Slow, not lost: come after all, it opens by itself if it is still what is asked for.
    const { at } = this.state;
    // It failed for want of a network that is back by now: once more, for each return.
    const onceMore = (error: unknown) => {
      const { failed, behind } = this.state;
      const back = error instanceof NotLoaded ? error.back : undefined;
      if (back === undefined || back === this.triedFor) return;
      if (this.props.whole && this.state.at === at && failed && !behind) {
        this.triedFor = back;
        this.open();
      }
    };
    if (coming)
      coming.then(() => {
        if (this.state.at === at && this.state.failed) this.open();
      }, onceMore);
    else onceMore(error);
  }
  override componentDidUpdate() {
    if (this.watching || !this.state.behind) return;
    const look = () => {
      const { failed, behind } = this.state;
      this.watching = failed && behind ? requestAnimationFrame(look) : 0;
      if (this.watching && this.props.whole?.())
        this.setState({ failed: null, behind: false, asked: false });
    };
    look();
  }
  private open() {
    if (this.props.whole)
      // Until its code is here the message is the page's.
      startTransition(() => this.setState({ behind: true }));
    else this.setState({ failed: null });
  }
  /**
   * It is here and has nothing to show for too long (feel/screens.ts). It goes on behind
   * the message, and takes its place once it has.
   */
  giveUp = () => {
    if (!this.state.failed) this.setState({ failed: "crash", behind: true });
  };
  /** Once more in place; if that does not help, the page as a whole (a newer build). */
  again = () => {
    const { tries, asked } = this.state;
    if (asked) return;
    if (tries > 0 && navigator.onLine && mayReload()) {
      location.reload();
      return;
    }
    const { whole } = this.props;
    this.setState({ tries: tries + 1, asked: whole !== undefined });
    this.open();
    if (whole)
      setTimeout(() => {
        if (this.state.tries === tries + 1) this.setState({ asked: false });
      }, loadMs());
  };
  /** The network is back: what did not come for want of it opens by itself. */
  private readonly online = () => {
    const { failed, behind } = this.state;
    if (failed === "load" && !behind) this.open();
  };
  override componentDidMount() {
    window.addEventListener("online", this.online);
  }
  override componentWillUnmount() {
    window.removeEventListener("online", this.online);
    cancelAnimationFrame(this.watching);
  }
  override render() {
    const { failed, behind, tries, asked } = this.state;
    return (
      <>
        {failed && this.props.instead?.(failed, this.again, asked)}
        {(!failed || behind) && (
          <Fragment key={tries}>{this.props.children}</Fragment>
        )}
      </>
    );
  }
}

/** In place of a screen that could not be opened: what happened, one more try, the way back. */
export function Unloaded({
  words,
  why,
  again,
  asked,
}: {
  words: Text;
  why: Why;
  again: () => void;
  asked: boolean;
}) {
  // Ahead of the keys of what stands behind it, which are for nobody yet.
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open], [data-menu="levels"]')) return;
      const leaves = event.key === "Escape" && !event.defaultPrevented;
      if (leaves || document.querySelector('[data-part="unloaded"] ~ main'))
        event.stopImmediatePropagation();
      if (leaves && !event.repeat) goBack();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
  return (
    <main data-look="page" data-part="unloaded" data-no-timer>
      <WayBack always data-action="unloaded-close" />
      <p role="alert">{why === "load" ? words.unloaded : words.notOpened}</p>
      <button
        type="button"
        data-look="plate"
        data-action="unloaded-again"
        data-held={asked ? "" : undefined}
        data-held-long={asked ? "" : undefined}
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
export function PageUnloaded({
  again,
  asked = false,
}: {
  again: () => void;
  asked?: boolean;
}) {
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
          opacity: asked ? 0.5 : 1,
        }}
      >
        {words.unloadedAgain}
      </button>
    </main>
  );
}

/**
 * Around the whole app: something that cannot be drawn, a stored row for one, left a white
 * page on every visit, and the history behind it out of reach.
 */
export class Standing extends Component<
  { children: ReactNode },
  { broken: boolean; failed: boolean }
> {
  override state = { broken: false, failed: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    const words = textFor(document.documentElement.lang === "ru" ? "ru" : "en");
    return (
      <main data-look="page" data-part="unloaded" data-no-timer>
        <p role="alert">
          {this.state.failed ? words.dbRecoveryFeedback.save : words.broken}
        </p>
        <div data-part="unloaded-ways">
          <button
            type="button"
            data-look="plate"
            data-action="broken-reload"
            onClick={() => location.reload()}
          >
            {words.brokenReload}
          </button>
          <button
            type="button"
            data-look="plate"
            data-action="broken-copy"
            onClick={() =>
              // Needed only here, so not a part of the first load.
              void import("../db/save-copy")
                .then(({ saveCopy }) => saveCopy())
                .then(
                  () => this.setState({ failed: false }),
                  () => this.setState({ failed: true }),
                )
            }
          >
            {words.brokenCopy}
          </button>
        </div>
      </main>
    );
  }
}
