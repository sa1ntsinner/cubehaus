import { type RefObject, useLayoutEffect } from "react";
import { onceInView } from "../feel/screens";
import { byKeyboard, focusControl } from "../input/focus-intent";
import { onLeave, trailHere } from "../navigation";
import { keepWordHere, wordHere } from "./entry-keep";

/** The way back and the tabs lead nowhere one comes back from. */
const ROW = 'a[href]:not([data-back], [role="tab"])';
const OPENED = "cubehausRow";

const rowFor = (room: HTMLElement, route: string) =>
  [...room.querySelectorAll<HTMLElement>(ROW)].find(
    (each) => each.getAttribute("href") === route,
  );

/** Says which row the next screen is opened from, where no press on it does (a digit). */
export const leaveByRow = (route: string) => keepWordHere(OPENED, route);

/**
 * Back by the keyboard finds it on the row that opened the screen left. `ready`: the rows
 * are on the page.
 */
export function useRowBack(room: RefObject<HTMLElement | null>, ready = true) {
  useLayoutEffect(() => {
    const element = room.current;
    if (!element) return;
    const press = (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const row =
        event.target instanceof Element ? event.target.closest(ROW) : null;
      const route = row?.getAttribute("href");
      if (route) leaveByRow(route);
    };
    // Before the browser follows the link: the word is this entry's, not the next one's.
    element.addEventListener("click", press, true);
    // Back during a wait can replace the rows without ever showing the
    // list. Remember the opener, or the focused row for an address change.
    const off = onLeave((from) => {
      if (!/^#\/train\/[^/]+\/learn$/.test(location.hash)) return;
      const row =
        rowFor(element, location.hash) ?? element.querySelector(`${ROW}:focus`);
      const href = row?.getAttribute("href");
      if (!href) return;
      const part = element.dataset.part;
      onceInView(() => {
        if (
          trailHere().here.at !== from.at ||
          document.activeElement !== document.body
        )
          return;
        const back = document.querySelector<HTMLElement>(
          `main[data-part="${part}"]`,
        );
        const opener = back && rowFor(back, href);
        if (opener) focusControl(opener);
      });
    });
    return () => {
      off();
      element.removeEventListener("click", press, true);
    };
  }, [room]);
  useLayoutEffect(() => {
    const route = ready ? wordHere(OPENED) : null;
    if (!route) return;
    // Once: the page read again later starts as any other.
    keepWordHere(OPENED, "");
    const held = document.activeElement;
    if (!byKeyboard() || (held && held !== document.body)) return;
    const row = room.current && rowFor(room.current, route);
    if (row) focusControl(row);
  }, [room, ready]);
}
