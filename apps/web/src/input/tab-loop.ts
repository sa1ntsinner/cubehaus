import type { FocusEvent } from "react";

const STOPS =
  'a[href], button:enabled, input:enabled, select:enabled, textarea:enabled, [tabindex]:not([tabindex="-1"])';

const stopsOf = (sheet: HTMLElement) =>
  [...sheet.querySelectorAll<HTMLElement>(STOPS)].filter(
    (stop) => stop.getClientRects().length > 0,
  );

/**
 * The same for a cover that stands last on the page, where Tab would leave for the browser
 * and come back behind it. Every step is taken here: Safari's own Tab passes buttons by, and
 * a cover of buttons alone would lose the keyboard at once.
 */
export function loopTab(sheet: HTMLElement, event: KeyboardEvent) {
  if (event.type !== "keydown" || event.key !== "Tab") return;
  event.preventDefault();
  const stops = stopsOf(sheet);
  const at = document.activeElement;
  const side = event.shiftKey
    ? Node.DOCUMENT_POSITION_PRECEDING
    : Node.DOCUMENT_POSITION_FOLLOWING;
  const ahead =
    at !== null && sheet.contains(at)
      ? stops.filter((stop) => at.compareDocumentPosition(stop) & side)
      : stops;
  const next = event.shiftKey
    ? (ahead.at(-1) ?? stops.at(-1))
    : (ahead[0] ?? stops[0]);
  (next ?? sheet).focus();
}

/**
 * A sheet that covers the page keeps Tab inside it: past its last control the keyboard
 * comes round to its first, and back, never onto the page it covers. Escape leaves the
 * sheet. Goes on the sheet's `onBlur`.
 */
export function keepFocusInside(event: FocusEvent<HTMLElement>) {
  const sheet = event.currentTarget;
  const next = event.relatedTarget;
  if (!(next instanceof Node) || sheet.contains(next)) return;
  const stops = stopsOf(sheet);
  const after =
    sheet.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING;
  ((after ? stops[0] : stops[stops.length - 1]) ?? sheet).focus();
}
