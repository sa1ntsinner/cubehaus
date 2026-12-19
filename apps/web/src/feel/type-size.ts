/**
 * The iPhone's text size (Settings › Accessibility › Display & Text Size › Larger Text,
 * Dynamic Type), phase 1 (DESIGN.md section 3, *The system's text size*). WebKit on iOS
 * gives the size the person chose to `font: -apple-system-body`: 17 px at the default
 * `Large`. Read once at start and again each time the page comes back into view, it is
 * written as one factor, `--type` on the root, which the reading parts multiply their
 * sizes by through `--ts` (design/tokens.css). Anywhere else, `--type` stays 1.
 */

/** The body size Dynamic Type gives at its default, `Large`: the factor 1. */
export const TYPE_BASE_PX = 17;
/** How far phase 1 follows: from `xSmall`'s 0.9 to 1.35 (between `xxxLarge` and `AX1`). */
export const TYPE_MIN = 0.9;
export const TYPE_MAX = 1.35;

/**
 * The factor for a body size in px, clamped to what phase 1 follows and rounded to a
 * hundredth so a size that does not change writes nothing new. Anything not a size is 1.
 */
export function typeFactor(bodyPx: number): number {
  if (!Number.isFinite(bodyPx) || bodyPx <= 0) return 1;
  const factor = Math.min(TYPE_MAX, Math.max(TYPE_MIN, bodyPx / TYPE_BASE_PX));
  return Math.round(factor * 100) / 100;
}

/** A test build's `?type=1.35`: the factor itself, clamped the same way; else null. */
export function forcedType(search: string): number | null {
  const raw = new URLSearchParams(search).get("type");
  if (raw === null) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(Math.min(TYPE_MAX, Math.max(TYPE_MIN, value)) * 100) / 100;
}

/**
 * True on an iPhone or iPad, in the app or in Safari: the only places where
 * `-apple-system-body` follows Dynamic Type. On a Mac the keyword is the Mac's fixed body
 * size and means nothing about the person's choice.
 */
export function followsDynamicType(
  nav: Pick<Navigator, "userAgent" | "maxTouchPoints">,
  native: boolean,
): boolean {
  if (native) return true;
  // iPadOS asks for desktop pages as a Mac; only its touch screen tells it apart.
  return (
    /\b(iPhone|iPad|iPod)\b/.test(nav.userAgent) ||
    (/\bMacintosh\b/.test(nav.userAgent) &&
      nav.maxTouchPoints > 1 &&
      !/\bChrome\b|\bFirefox\b/.test(nav.userAgent))
  );
}

/** The body size the system gives `-apple-system-body` here, in px; NaN without it. */
function systemBodyPx(doc: Document): number {
  const probe = doc.createElement("span");
  probe.style.font = "-apple-system-body";
  // A browser that does not know the keyword drops the declaration.
  if (!probe.style.font) return Number.NaN;
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  doc.body.append(probe);
  const px = Number.parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return px;
}

/** Writes `--type` now and each time the page is back in view (main.tsx, once). */
export function followTextSize(
  doc: Document,
  options: { native: boolean; forced: number | null },
): void {
  const root = doc.documentElement;
  const write = (factor: number) => {
    if (factor === currentTextScale()) return;
    if (factor === 1) root.style.removeProperty("--type");
    else root.style.setProperty("--type", String(factor));
    doc.dispatchEvent(new Event("cubehaus-text-scale"));
  };
  if (options.forced !== null) {
    write(options.forced);
    return;
  }
  const view = doc.defaultView;
  if (!view || !followsDynamicType(view.navigator, options.native)) return;
  const read = () => write(typeFactor(systemBodyPx(doc)));
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "visible") read();
  });
  read();
}

export function currentTextScale() {
  return (
    Number(
      globalThis.document?.documentElement.style.getPropertyValue("--type"),
    ) || 1
  );
}

export function followScale(listener: () => void) {
  document.addEventListener("cubehaus-text-scale", listener);
  return () => document.removeEventListener("cubehaus-text-scale", listener);
}

export function historyRowHeight(scale: number) {
  return Math.ceil(44 * Math.max(1, scale));
}
