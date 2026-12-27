/**
 * The touch feel for the whole document, started once (main.tsx): sheets that a finger
 * can pull away (sheet.ts), a tap that follows a flick (still-ground.ts) and the haptics
 * that belong to plain controls, a toggle and a destructive word, read from the markup so
 * no control needs wiring of its own. The timer's own moments (start, stop, a best) and
 * the gestures' play from their code.
 */
import { isTyping } from "../input/target";
import { haptic } from "./haptics";
import { installSheets } from "./sheet";
import { installStillGround } from "./still-ground";

/** A control that switches something on or off, or picks one of a row. */
const TOGGLES =
  '[aria-pressed], [role="tab"], [role="radio"], [data-part="toggle"]';
/** A word that deletes or throws away. */
const DESTROYS =
  '[data-action$="-delete"], [data-action="switch-delete-picked"]';

export function installFeel(doc: Document): void {
  // WebKit draws `:active` (the press, design/motion.css) only for a page that listens
  // to touches.
  doc.addEventListener("touchstart", () => {}, { passive: true });
  // Which hand moved last: a finger's focus moves (a sheet giving focus back to the word
  // that opened it) draw no ring, keys do (design/type.css).
  const root = doc.documentElement;
  doc.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType === "mouse") delete root.dataset.input;
      else root.dataset.input = "touch";
    },
    { capture: true, passive: true },
  );
  doc.addEventListener(
    "keydown",
    (event) => {
      // Tab leaves the field it is pressed in: what it goes to shows its ring.
      if (event.key === "Tab" || !isTyping(event.target))
        delete root.dataset.input;
    },
    { capture: true, passive: true },
  );
  installSheets(doc);
  installStillGround(doc);
  doc.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const control = target?.closest<HTMLElement>(`${TOGGLES}, ${DESTROYS}`);
      if (
        !control ||
        control.matches(":disabled, [aria-disabled='true']") ||
        control.getAttribute("aria-selected") === "true"
      )
        return;
      haptic(control.matches(DESTROYS) ? "destroy" : "toggle");
    },
    { passive: true },
  );
  doc.addEventListener(
    "change",
    (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.type === "checkbox")
        haptic("toggle");
    },
    { passive: true },
  );
}
