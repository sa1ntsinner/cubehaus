import { type ReactNode, useLayoutEffect, useRef } from "react";
import { rowAfter, rowStart } from "./top-row";
import "./top-row.css";

/** What a hand does before a page moves by it. */
const HAND = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * The top row of a long page: the way back and its tools. It leaves on the way down, is
 * back on the first way up, and always stands at the page's top. It keeps its room in the
 * page, so nothing under it ever moves. A page that is put back where it was left has not
 * been scrolled by anybody: the row stands there until a hand moves the page, and the hand
 * that opened a case or came back from one has moved nothing. The keyboard
 * always reaches it (top-row.css), and it never stays over the control that has the focus.
 */
export function TopRow({
  children,
  ...rest
}: { children: ReactNode } & Record<`data-${string}`, string | undefined>) {
  const row = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const at = row.current;
    if (!at) return;
    const page = document.documentElement;
    let now = rowStart(window.scrollY);
    let moved = false;
    const show = () => at.toggleAttribute("data-off", now.away);
    const hand = () => {
      moved = true;
    };
    const scrolled = () => {
      now = moved
        ? rowAfter(now, window.scrollY, page.scrollHeight - window.innerHeight)
        : rowStart(window.scrollY);
      show();
    };
    const elsewhere = () => {
      moved = false;
      now = rowStart(window.scrollY);
      show();
    };
    const focused = ({ target }: FocusEvent) => {
      if (!(target instanceof Element) || at.contains(target)) return;
      if (!at.parentElement?.closest("main")?.contains(target)) return;
      // The browser brings the control into sight first.
      requestAnimationFrame(() => {
        const box = target.getBoundingClientRect();
        const mine = at.getBoundingClientRect();
        if (
          window.scrollY <= 0 ||
          !target.matches(":focus-visible") ||
          box.bottom <= mine.top ||
          box.top >= mine.bottom
        )
          return;
        now = { ...rowStart(window.scrollY), away: true };
        show();
      });
    };
    for (const kind of HAND)
      window.addEventListener(kind, hand, { capture: true, passive: true });
    window.addEventListener("scroll", scrolled, { passive: true });
    window.addEventListener("popstate", elsewhere);
    window.addEventListener("hashchange", elsewhere);
    document.addEventListener("focusin", focused);
    return () => {
      for (const kind of HAND)
        window.removeEventListener(kind, hand, { capture: true });
      window.removeEventListener("scroll", scrolled);
      window.removeEventListener("popstate", elsewhere);
      window.removeEventListener("hashchange", elsewhere);
      document.removeEventListener("focusin", focused);
    };
  }, []);
  return (
    <header ref={row} {...rest} data-look="top-row">
      {children}
    </header>
  );
}
