import { type RefObject, useLayoutEffect, useSyncExternalStore } from "react";
import { type Box, freeGround } from "../free-ground";

/** Where the foot has no free room beside or over its row: a narrow window and a tablet. */
const APART =
  "(max-width: 699px), (hover: none) and (min-width: 700px) and (min-height: 500px)";

const watch = (changed: () => void) => {
  const media = matchMedia(APART);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

/** Whether the foot's messages stand apart from its row here. A phone has places of its own. */
export const useFootApart = (phone: boolean) =>
  useSyncExternalStore(watch, () => matchMedia(APART).matches) && !phone;

/** The clear ground a line keeps to its neighbours, and what it keeps to the time. */
const GAP = 8;
const REST = 16;
/** Where the ground is short: the figures begin a little under the top of their box. */
const NEAR = 4;
/** How far under it, of the box's height; a smaller line keeps its gap to the figures. */
const FIGURE_AIR = 0.08;
/** How tall a step of the scramble is drawn, "‹". */
const STEP = 24;
/** The widths a line is tried at, em: whole, its words over its plates, in three lines. */
const WIDTHS = [40, 23, 17, 15, 13];
/** One more for a smaller line, between the picture and the scramble's steps. */
const NARROW = 8;

/** How wide what a line holds is drawn: its box is as wide as it may be once it wraps. */
function drawnWidth(line: HTMLElement): number {
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  const range = document.createRange();
  for (const part of line.childNodes) {
    if (part instanceof HTMLElement && part.dataset.look)
      range.selectNode(part);
    else range.selectNodeContents(part);
    for (const box of range.getClientRects()) {
      if (box.width === 0) continue;
      left = Math.min(left, box.left);
      right = Math.max(right, box.right);
    }
  }
  return right > left ? Math.ceil(right - left) + 1 : line.offsetWidth;
}
/** What the person must read whatever stands there. The others wait for room out of sight. */
const MUST =
  '[data-part="notice"]:not([data-kind="hint"]), :is([data-kind="unsaved"], [data-kind="memory"], [data-kind="earlier"], [data-kind="failed"], [data-kind="busy"], [data-kind="wiped"], [data-kind="opening"]:not(:empty))';
/** What just happened, for a few seconds: it keeps its size, and the file steps back. */
const PASSING =
  '[data-part="notice"]:not([data-kind="hardware"], [data-kind="hint"])';

const LINES =
  ':scope > :is([data-part="notice"], [data-part="update"], [data-part="db-state"]:not([data-kind="failed"]))';

/** A part's box in the timer's own pixels, whatever moves it by a transform. Its offsets are
 * rounded, half a pixel off at the most: where it stands unmoved its true edges count. */
function boxOf(part: HTMLElement, main: HTMLElement): Box {
  let left = 0;
  let top = 0;
  for (
    let at: HTMLElement | null = part;
    at && at !== main;
    at = at.offsetParent as HTMLElement | null
  ) {
    left += at.offsetLeft;
    top += at.offsetTop;
  }
  const real = part.getBoundingClientRect();
  const from = main.getBoundingClientRect().top;
  const still = Math.abs(real.top - from - top) < 1;
  return {
    left,
    top: still ? Math.floor(real.top - from) : top,
    right: left + part.offsetWidth,
    bottom: still ? Math.ceil(real.bottom - from) : top + part.offsetHeight,
  };
}

type Part = Box & { file: boolean; stats: boolean };

/** What a line keeps clear of. The file counts by what it shows: its column is wider. */
function partsOf(main: HTMLElement, figure: HTMLElement): Part[] {
  return [
    ...main.querySelectorAll<HTMLElement>(
      ':scope > :is([data-part]:not([data-heard], footer, [data-part="file"], [data-part="message-place"]), [data-visible]), :scope > [data-part="scramble"] > button, :scope > [data-part="file"] > *, :scope > [data-part="message-place"] > [data-stands], :scope > footer > :is(nav, [data-part="tour-entry"])',
    ),
  ]
    .filter(
      (part) =>
        part !== figure && part.offsetWidth > 1 && part.offsetHeight > 1,
    )
    .map((part) => {
      const file = part.parentElement?.dataset.part === "file";
      const stats = part.dataset.part === "stats";
      const box = { ...boxOf(part, main), file, stats };
      if (!part.dataset.action?.startsWith("scramble-")) return box;
      // The scramble's steps are drawn well inside their targets.
      const air = Math.max(0, (part.offsetHeight - STEP) / 2);
      return { ...box, top: box.top + air, bottom: box.bottom - air };
    });
}

/** What is not seen takes no press and no key: some lines stay until they are dealt with. */
function stepBack(main: HTMLElement, parts: number) {
  main.toggleAttribute("data-message-over-file", parts > 0);
  for (const [i, name] of ["file", "stats"].entries())
    main
      .querySelector(`:scope > [data-part="${name}"]`)
      ?.toggleAttribute("inert", parts > i);
}

/**
 * The foot's messages in a narrow window and on a tablet (DESIGN.md section 5): out of the
 * flow, on the ground that is free over the time, or under the averages, so neither the
 * time nor a card moves as one comes, goes or takes another line. Where the ground is short
 * the words of a line that stays are a size smaller. What happened is always said: with no
 * free ground it stands where the file is, which steps back for it, and the averages too
 * where the file alone leaves it no room. A line that offers something waits out of
 * sight instead, and `onStand` says which one is seen.
 */
export function useFootMessages(
  timer: RefObject<HTMLElement | null>,
  apart: boolean,
  onStand: (kind: string | null) => void,
) {
  useLayoutEffect(() => {
    const main = timer.current;
    const foot = main?.querySelector<HTMLElement>(":scope > footer");
    if (!apart || !main || !foot) return;
    const clean = (line: HTMLElement) => {
      line.removeAttribute("data-apart");
      line.removeAttribute("data-small");
      for (const name of ["top", "left", "max-width"])
        line.style.removeProperty(name);
    };
    const place = () => {
      const lines = [...foot.querySelectorAll<HTMLElement>(LINES)].sort(
        (a, b) =>
          Number(b.dataset.part === "notice") -
          Number(a.dataset.part === "notice"),
      );
      const figure = main.querySelector<HTMLElement>(
        ':scope > output[data-part="time"], :scope > [data-part="entry"]',
      );
      let stands: HTMLElement | undefined;
      /** What steps back for the line: nothing, the file, the averages over it too. */
      let covers = 0;
      // Out of the flow first: what is read next has its place without them.
      for (const line of lines) line.dataset.apart = "";
      if (lines.length > 0 && figure) {
        const parts = partsOf(main, figure);
        const time = boxOf(figure, main);
        const middle = main.clientWidth / 2;
        const top = figure.offsetTop;
        const bounds = {
          left: GAP,
          top: GAP,
          right: main.clientWidth - GAP,
          bottom: main.clientHeight - GAP,
        };
        const stats = main.querySelector<HTMLElement>(
          ':scope > [data-part="stats"]',
        );
        const under = stats?.offsetHeight
          ? stats.offsetTop + stats.offsetHeight
          : top + figure.offsetHeight;
        const put = (
          line: HTMLElement,
          parts: readonly Box[],
          sizes: readonly boolean[],
        ) => {
          for (const small of sizes) {
            line.toggleAttribute("data-small", small);
            const floor =
              small && figure.tagName === "OUTPUT"
                ? top + Math.floor(figure.offsetHeight * FIGURE_AIR) - GAP
                : top - NEAR;
            // Over the time at any width before anywhere else.
            for (const over of [true, false])
              for (const em of small ? [...WIDTHS, NARROW] : WIDTHS) {
                line.style.maxWidth = `min(${em}em, ${bounds.right - GAP}px)`;
                line.style.maxWidth = `${drawnWidth(line)}px`;
                const size = {
                  width: line.offsetWidth + 1,
                  height: line.offsetHeight,
                };
                const at = freeGround(
                  size,
                  over ? parts : [...parts, time],
                  over
                    ? { ...bounds, bottom: Math.max(floor, top - NEAR) }
                    : bounds,
                  {
                    x: middle,
                    y: over ? top - REST - size.height : under + REST,
                  },
                  GAP,
                );
                if (!at) continue;
                line.style.left = `${at.left}px`;
                line.style.top = `${at.top}px`;
                return true;
              }
          }
          return false;
        };
        for (const line of lines) {
          const passes = line.matches(PASSING);
          stands = put(line, parts, passes ? [false] : [false, true])
            ? line
            : undefined;
          if (stands) break;
        }
        const must = lines.find((line) => line.matches(MUST));
        if (must && (!stands || stands !== lines[0])) {
          stands = must;
          const ground = [
            parts.filter((part) => !part.file),
            parts.filter((part) => !part.file && !part.stats),
          ];
          covers =
            1 + ground.findIndex((rest) => put(must, rest, [false, true]));
          if (covers === 0) {
            covers = 2;
            must.style.maxWidth = `${bounds.right - GAP}px`;
            must.style.left = `${middle - must.offsetWidth / 2}px`;
            const actions = main.querySelector<HTMLElement>(
              ':scope > [data-part="last-actions"]',
            );
            const foremost = actions?.offsetHeight
              ? actions.offsetTop
              : foot.offsetTop;
            must.style.top = `${Math.min(under + GAP, foremost - must.offsetHeight)}px`;
          }
        }
      }
      for (const line of lines) {
        line.toggleAttribute("data-stands", line === stands);
        // Below the foot, where the flow left it, it made the timer longer than its window.
        if (line !== stands) line.style.top = line.style.left = "0px";
      }
      stepBack(main, covers);
      onStand(stands?.dataset.kind ?? null);
    };
    const resize = new ResizeObserver(place);
    const watched = new Set<Element>();
    const look = () => {
      const now = new Set<Element>([
        main,
        ...main.children,
        ...foot.children,
        // The list takes whole rows of its column a moment after the column has its size.
        ...main.querySelectorAll(':scope > [data-part="file"] > *'),
      ]);
      for (const part of watched)
        if (!now.has(part)) {
          resize.unobserve(part);
          watched.delete(part);
        }
      for (const part of now)
        if (!watched.has(part)) {
          resize.observe(part);
          watched.add(part);
        }
      place();
    };
    look();
    // A line that has just come has its place before the frame it is first painted in.
    const come = new MutationObserver(look);
    come.observe(main, { childList: true });
    come.observe(foot, { childList: true, characterData: true, subtree: true });
    return () => {
      resize.disconnect();
      come.disconnect();
      stepBack(main, 0);
      for (const line of foot.querySelectorAll<HTMLElement>(LINES)) {
        clean(line);
        line.removeAttribute("data-stands");
      }
      onStand(null);
    };
  }, [timer, apart, onStand]);
}
