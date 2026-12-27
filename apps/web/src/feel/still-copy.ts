/**
 * A still copy of a screen, for the frames in which the screen itself is not drawn
 * (feel/screens.ts). It is a picture and nothing else: it lives in a closed shadow root,
 * so nothing outside finds its parts, its ids or its words, whether the app, a label, a
 * search on the page or a screen reader; it is inert and hidden, so nothing reaches it.
 */

/** The element the copy hangs in; its look is in design/motion.css. */
export const STILL = "still-copy";

/** The page's sheets as a shadow root can take them, each read once. */
const copies = new WeakMap<CSSStyleSheet, CSSStyleSheet>();
const asked = new WeakSet<CSSStyleSheet>();

/** `:root[…] x` and `html x`: the root's own marks, on the copy's root in there. */
const ROOTED = /(^|,\s*|\()((?::root)+|html)(?=[^\s>+~,]*[\s>+~])/g;

function reroot(rules: CSSRuleList): void {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      const { selectorText } = rule;
      if (!selectorText.includes(":root") && !selectorText.includes("html"))
        continue;
      const next = selectorText.replace(
        ROOTED,
        (_, before: string, root: string) =>
          before +
          (root === "html"
            ? "still-root"
            : '[data-still="root"]'.repeat(root.split(":").length - 1)),
      );
      if (next !== selectorText) rule.selectorText = next;
    } else if ("cssRules" in rule) reroot(rule.cssRules as CSSRuleList);
  }
}

function sheetOf(text: string, like: CSSStyleSheet): CSSStyleSheet {
  const copy = new CSSStyleSheet({ media: like.media.mediaText });
  copy.replaceSync(text);
  // An answer that is another file (a sign-in page of the network's) is no sheet.
  if (copy.cssRules.length !== like.cssRules.length)
    throw new Error("Not the page's sheet");
  reroot(copy.cssRules);
  return copy;
}

/**
 * Reads the page's sheets ahead of the first copy, from their own text: a sheet's rules
 * said back by the browser lose a `font` written with a variable where a longhand follows
 * it, and the copy's words would then be of another size than the screen's.
 */
export function warmStill(doc: Document): void {
  for (const sheet of doc.styleSheets) {
    if (!sheet.href || copies.has(sheet) || asked.has(sheet)) continue;
    asked.add(sheet);
    fetch(sheet.href)
      .then((answer) => (answer.ok ? answer.text() : Promise.reject()))
      .then((text) => copies.set(sheet, sheetOf(text, sheet)))
      // Offline and not kept, or not the sheet: asked for again with the next screen, and
      // until then the rules the page itself has are taken.
      .catch(() => asked.delete(sheet));
  }
}

/** The page's styles for a shadow root. Null: one cannot be read. */
function styles(doc: Document): CSSStyleSheet[] | null {
  const own: CSSStyleSheet[] = [];
  try {
    for (const sheet of doc.styleSheets) {
      if (sheet.disabled) continue;
      let copy = copies.get(sheet);
      if (!copy) {
        // Its text is still on the way: its rules as the browser says them, this once.
        let text = "";
        for (const rule of sheet.cssRules) text += `${rule.cssText}\n`;
        copy = sheetOf(text, sheet);
        if (!sheet.href) copies.set(sheet, copy);
      }
      own.push(copy);
    }
  } catch {
    return null;
  }
  return [...own, ...doc.adoptedStyleSheets];
}

export interface Still {
  element: HTMLElement;
  room: HTMLElement;
  dim: HTMLElement;
  /**
   * Gives the copy its styles: said each time it has been put on the page. Says whether it
   * has them; a copy without them is not shown.
   */
  dress: () => boolean;
  /** What was scrolled inside the screen. */
  inner: [HTMLElement, number, number][];
  parts: number;
}

/** Copies what `screen` shows. */
export function stillOf(screen: HTMLElement, doc: Document): Still | null {
  const sheets = styles(doc);
  if (!sheets) return null;
  const room = screen.cloneNode(true) as HTMLElement;
  for (const name of room.getAttributeNames()) room.removeAttribute(name);
  room.dataset.still = "room";
  const inner: Still["inner"] = [];
  const live = screen.querySelectorAll<HTMLElement>("*");
  const still = room.querySelectorAll<HTMLElement>("*");
  live.forEach((each, i) => {
    const copy = still[i];
    if (!copy) return;
    if (each.scrollTop > 0 || each.scrollLeft > 0)
      inner.push([copy, each.scrollTop, each.scrollLeft]);
    if (
      each instanceof HTMLCanvasElement &&
      copy instanceof HTMLCanvasElement &&
      each.width > 0 &&
      each.height > 0
    ) {
      // A WebGL picture is gone from its canvas once shown: it is drawn again, now.
      each.dispatchEvent(new Event(STILL));
      copy.getContext("2d")?.drawImage(each, 0, 0);
    }
    copy.removeAttribute("autofocus");
  });
  // An open window is a level of its own; it never lies under a screen. What plays or
  // loads by itself has no place in a picture.
  for (const each of room.querySelectorAll(
    "dialog, script, iframe, video, audio",
  ))
    each.remove();
  const root = doc.createElement("still-root");
  for (const { name, value } of doc.documentElement.attributes)
    if (name.startsWith("data-") || name === "lang")
      root.setAttribute(name, value);
  root.removeAttribute("data-nav");
  root.dataset.still = "root";
  // Only the copy's own styles show it (`[data-still="root"]`, design/motion.css): in a
  // frame without them there is the ground and never the bare parts.
  root.setAttribute("hidden", "");
  const dim = doc.createElement("div");
  dim.dataset.still = "dim";
  root.append(room, dim);
  const element = doc.createElement(STILL);
  element.setAttribute("aria-hidden", "true");
  element.inert = true;
  const shadow = element.attachShadow({ mode: "closed" });
  shadow.append(root);
  // WebKit draws the first frame of a shadow root that was given its sheets off the page
  // without them: a magnifier as wide as the screen, list points, underlined links. Given
  // on the page, they hold from that frame on.
  const dress = () => {
    shadow.adoptedStyleSheets = [];
    shadow.adoptedStyleSheets = sheets;
    // Asked for, they are worked out here and now, not with a later frame.
    return getComputedStyle(room).overflowY === "hidden";
  };
  return { element, room, dim, dress, inner, parts: live.length };
}
