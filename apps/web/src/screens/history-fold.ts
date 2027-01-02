/**
 * How the whole session looks between folded and open (feel/unfold.ts gives the number).
 * On a phone the open list is one sheet, made small enough for its first card to lie on the
 * timer's newest one, and grows from there. Its first three cards stand exactly on the three
 * of the timer: taller there and with larger figures for their size, so those are eased back
 * to the sheet's own on the way. On desktop each visible timer card moves into its own
 * place in the sheet.
 */
import { CARD_GAP } from "../list/cards";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Lead {
  card: HTMLElement;
  text: HTMLElement | null;
  from: Box;
  to: Box;
  /** The figures' size on the timer and on the open card, px. */
  size: readonly [number, number];
}

export interface HistoryFold {
  /** The way the first card goes, px. */
  way: number;
  paint(p: number): void;
}

const LEADS = 3;
/** Between two cards on the timer, px (design/solve-cards.css). */
const GAP = 4;
/** Where the three meet a sheet they start apart from. */
const MET = 0.5;
const between = (from: number, to: number, p: number) => from + (to - from) * p;
const share = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
const round = (value: number) => Math.round(value * 1000) / 1000;

/** Where something stands on its card: from the card's middle to its own, px. */
interface Spot {
  x: number;
  y: number;
}

/** A comment moves the result off the middle of its card, by as much as that card leaves. */
interface Noted {
  mark: HTMLElement;
  size: readonly [number, number];
  /** Of the mark, and of the result without the space kept under it. */
  at: readonly [Spot, Spot];
  figures: readonly [Spot, Spot];
  /** From the middle of the text's box, which it is scaled about, to the result's. */
  off: number;
}

const boxOf = (element: Element | null | undefined): Box | null => {
  const box = element?.getBoundingClientRect();
  return box && box.width > 0 && box.height > 0 ? box : null;
};
const textSize = (element: Element | null) =>
  element ? Number.parseFloat(getComputedStyle(element).fontSize) : 0;

const spot = (card: Box, first: Box, last: Box = first): Spot => ({
  x: first.x + first.width / 2 - card.x - card.width / 2,
  y: (first.y + last.y + last.height) / 2 - card.y - card.height / 2,
});

function noted(source: Element | undefined, card: Element): Noted | null {
  const mark = card.querySelector<HTMLElement>('[data-part="card-comment"]');
  const before = source?.querySelector('[data-part="solve-noted"]');
  const plates = [boxOf(source), boxOf(card)] as const;
  const marks = [boxOf(before), boxOf(mark)] as const;
  const texts = [source, card].map((on) =>
    on?.querySelector('[data-part="card-text"]'),
  );
  const [from, to] = texts.map((text) => {
    const first = boxOf(text?.firstElementChild);
    const last = boxOf(text?.lastElementChild);
    return first && last ? { first, last } : null;
  });
  const whole = boxOf(texts[1]);
  if (!mark || !before || !plates[0] || !plates[1] || !whole) return null;
  if (!marks[0] || !marks[1] || !from || !to) return null;
  const figures = [
    spot(plates[0], from.first, from.last),
    spot(plates[1], to.first, to.last),
  ] as const;
  return {
    mark,
    size: [textSize(before), textSize(mark)],
    at: [spot(plates[0], marks[0]), spot(plates[1], marks[1])],
    figures,
    off: figures[1].y - spot(plates[1], whole).y,
  };
}

/** Read with the list open and nothing written to it since. */
export function phoneFold(dialog: HTMLElement): HistoryFold {
  const part = (name: string) =>
    dialog.querySelector<HTMLElement>(`[data-part="${name}"]`);
  const panel = part("history-panel");
  const veil = part("history-veil");
  const lines = part("history-lines");
  const scrolled = part("history-scroll")?.scrollTop ?? 0;
  const last = document.querySelectorAll<HTMLElement>(
    'main > [data-part="file"] li[data-solve-id]',
  );
  const leads: (Lead & { note: Noted | null })[] = [];
  for (let index = 0; index < LEADS; index++) {
    const card = dialog.querySelector<HTMLElement>(`li[data-index="${index}"]`);
    const from = boxOf(last[index]);
    const to = boxOf(card);
    if (!card || !from || !to) break;
    leads.push({
      card,
      text: card.querySelector<HTMLElement>('[data-part="card-text"]'),
      from,
      to: { x: to.x, y: to.y + scrolled, width: to.width, height: to.height },
      size: [
        textSize(
          last[index]?.querySelector('[data-part="solve-time"]') ?? null,
        ),
        textSize(card.querySelector('[data-part="history-time"]')),
      ],
      note: noted(last[index], card),
    });
  }
  const [lead] = leads;
  const radius = lead
    ? Number.parseFloat(getComputedStyle(last[0] as Element).borderRadius) || 0
    : 0;
  const open = lead
    ? Number.parseFloat(getComputedStyle(lead.card).borderRadius) || 0
    : 0;
  const whole = boxOf(lines);
  const edge = whole ? whole.x + whole.width : innerWidth;
  // Set small over the timer's cards a sheet of more than three columns would run off the
  // screen's right edge. It then stands against that edge, and its other cards wait until
  // the first three have come to it.
  const small = lead ? lead.from.width / lead.to.width : 1;
  const apart =
    !!lead &&
    leads.length === LEADS &&
    lead.from.x + (edge - lead.to.x) * small > edge + 8;
  // Small and high on the screen it would end above the screen's foot, in the middle of a
  // row: while it moves it is made as much longer as its smallest size needs.
  const room = dialog.clientHeight;
  const longer = lead
    ? Math.max(
        0,
        Math.ceil((room - lead.from.y + lead.to.y * small) / small - room),
      )
    : 0;

  function paint(p: number) {
    if (!panel || !veil || !lines) return;
    // The timer is quiet before anything lies on it, and the rest of the list comes after.
    veil.style.opacity = String(round(share(p * 5)));
    dialog.style.setProperty(
      "--rest",
      String(round(share(apart ? (p - MET) * 3.5 : (p - 0.15) * 5))),
    );
    if (p === 1) {
      panel.style.transform = "";
      panel.style.bottom = "";
      lines.style.removeProperty("--under");
      for (const { card, text, note } of leads) {
        if (text) text.style.translate = "";
        if (note) {
          note.mark.style.translate = "";
          note.mark.style.scale = "";
        }
        card.style.translate = "";
        card.style.height = "";
        card.style.borderRadius = "";
        card.style.zIndex = "";
        if (text) text.style.scale = "";
      }
      return;
    }
    if (!lead) {
      // Nothing on the timer to come out of: it rises a little into its place.
      panel.style.transform = `translate3d(0, ${round((1 - p) * 48)}px, 0)`;
      return;
    }
    if (longer > 0) panel.style.bottom = `${-longer}px`;
    // Pulled past open the sheet goes on a little, no larger.
    const grown = Math.min(1, p);
    const scale = between(lead.from.width / lead.to.width, 1, grown);
    const x = Math.min(
      between(lead.from.x, lead.to.x, grown) - lead.to.x * scale,
      edge * (1 - scale),
    );
    const y = between(lead.from.y, lead.to.y, p) - lead.to.y * scale;
    panel.style.transform = `translate3d(${round(x)}px, ${round(y)}px, 0) scale(${Math.round(scale * 1e5) / 1e5})`;
    // Standing apart from the sheet, the three are in their places by the time it shows.
    const near = apart ? Math.min(1, p / MET) : grown;
    /** From the timer's card to the sheet's, which is itself on its way when apart. */
    const toward = (from: number, to: number, on: number) =>
      apart ? between(from, on, near) : between(from, to, near);
    const height =
      toward(lead.from.height, lead.to.height, lead.to.height * scale) / scale;
    lines.style.setProperty(
      "--under",
      `${apart ? 0 : round(height - lead.to.height)}px`,
    );
    for (const { card, text, from, to, size, note } of leads) {
      // Beside each other as on the sheet, from the first one on.
      const beside = to.x - lead.to.x;
      const left = apart
        ? between(lead.from.x, x + lead.to.x * scale, near) +
          beside * scale +
          (from.x - lead.from.x - beside * small) * (1 - near)
        : between(from.x, to.x, grown);
      const top = apart
        ? between(from.y, y + to.y * scale, near)
        : between(from.y, to.y, p);
      card.style.translate = `${round((left - x) / scale - to.x)}px ${round((top - y) / scale - to.y)}px`;
      card.style.height = `${round(height)}px`;
      card.style.zIndex = "1";
      card.style.borderRadius = `${round(toward(radius, open, open * scale) / scale)}px`;
      const grow = (size: readonly [number, number]) =>
        round(toward(size[0], size[1], size[1] * scale) / scale / size[1]);
      if (text && size[1] > 0) text.style.scale = String(grow(size));
      // The comment's mark stands at the foot of the sheet's card, which is lower while the
      // card is as tall as the timer's.
      if (!text || !note || !(size[1] > 0) || !(note.size[1] > 0)) continue;
      const sunk = (height - to.height) / 2;
      const onto = (
        [from, to]: readonly [Spot, Spot],
        still: number,
        sunk = 0,
      ) =>
        `${round(toward(from.x, to.x, to.x * scale) / scale - to.x)}px ${round(toward(from.y, to.y, to.y * scale) / scale - still - sunk)}px`;
      text.style.translate = onto(
        note.figures,
        note.figures[1].y + note.off * (grow(size) - 1),
      );
      note.mark.style.translate = onto(note.at, note.at[1].y, sunk);
      note.mark.style.scale = String(grow(note.size));
    }
  }

  return { way: lead ? lead.from.y - lead.to.y : 400, paint };
}

/** A card of the timer and the same solve's in the sheet, by rows and columns. */
interface Traveller extends Omit<Lead, "to"> {
  to: Box;
  opacity: number;
  dropped: boolean;
  /** In one row and one column all the way; the others leave and come back. */
  stays: boolean;
  /** It has a place in view in the sheet. */
  lands: boolean;
  /** Where its row would be on the timer, were the days not apart there. */
  rowFrom: number;
  /** Its column there, and its column here. */
  columns: readonly [number, number];
  /** What a comment adds: the text and the mark, each on the timer's card and the sheet's. */
  text0?: readonly [Spot, Spot];
  mark?: {
    element: HTMLElement;
    at: readonly [Spot, Spot];
    grow: number;
  };
}

/** The cards that do not keep their place are gone by here... */
const GONE = 0.3;
/** ...come back from here... */
const BACK = 0.45;
/** ...and all stand by here. The headings and the field fade in after that. */
const MEET = 0.9;

/**
 * Use the sheet's real cards all the way from the timer. Match by solve, not ordinal: the
 * two lists page independently. In every frame they stand in one grid, whose columns widen
 * and whose rows then spread. A day begins a row in the sheet, so the cards after it change
 * their columns: they fade where they are and come back in their new places, never across.
 */
export function deskFold(dialog: HTMLElement): HistoryFold {
  const list = document.querySelector<HTMLElement>(
    'main > [data-desk] > [data-part="solves"]',
  );
  const edge = boxOf(list);
  const panel = boxOf(dialog.querySelector('[data-part="history-panel"]'));
  const foot = panel ? panel.y + panel.height : Infinity;
  // A card that ends under the search field leaves on the way there.
  const head = boxOf(dialog.querySelector('[data-part="history-head"]'));
  const roof = head ? head.y + head.height : -Infinity;
  const count = (element: HTMLElement | null, name: string) =>
    Number(element?.style.getPropertyValue(name)) || 0;
  const across = [
    count(list, "--file-columns") || 1,
    count(dialog.querySelector('[data-part="history-lines"]'), "--columns"),
  ] as const;
  const leads: Traveller[] = [];
  if (list && edge) {
    const targets = new Map(
      [...dialog.querySelectorAll<HTMLElement>("li[data-solve-id]")].map(
        (card) => [card.dataset.solveId, card],
      ),
    );
    let row = 0;
    let aligned = true;
    for (const source of list.querySelectorAll<HTMLElement>("li[data-card]")) {
      const card = targets.get(source.dataset.solveId);
      const from = boxOf(source);
      const to = boxOf(card);
      if (
        !card ||
        !from ||
        !to ||
        from.y + from.height <= edge.y ||
        from.y >= edge.y + edge.height
      )
        continue;
      const before = leads.at(-1);
      if (before && before.to.y !== to.y) row++;
      const first = leads[0]?.from ?? from;
      const columns = [
        (Number(source.getAttribute("aria-posinset")) - 1) % across[0],
        count(card, "--column"),
      ] as const;
      const rowFrom = first.y + row * (from.height + GAP);
      aligned &&= columns[0] === columns[1] && Math.abs(rowFrom - from.y) < 1;
      const lands = to.y < foot && to.y + to.height / 2 > roof;
      const text = card.querySelector<HTMLElement>('[data-part="card-text"]');
      const lead: Traveller = {
        from,
        to,
        card,
        text,
        size: [
          textSize(source.querySelector('[data-part="solve-time"]')),
          textSize(card.querySelector('[data-part="history-time"]')),
        ],
        opacity: Number(getComputedStyle(source).opacity),
        dropped: source.hasAttribute("data-dropped"),
        stays: aligned && lands,
        lands,
        rowFrom,
        columns,
      };
      const element = card.querySelector<HTMLElement>(
        '[data-part="card-comment"]',
      );
      if (element) {
        const noted = source.querySelector('[data-part="solve-noted"]');
        const mark = boxOf(element);
        const was = boxOf(noted);
        const words = boxOf(text);
        const figures = boxOf(
          source.querySelector('[data-part="file-figures"]'),
        );
        if (words && figures)
          lead.text0 = [spot(from, figures), spot(to, words)];
        if (mark)
          lead.mark = {
            element,
            at: [spot(from, was ?? mark), spot(to, mark)],
            grow: noted ? textSize(noted) / textSize(element) : 1,
          };
        if (mark && lead.mark && !was)
          lead.mark.at = [
            {
              x: (lead.mark.at[1].x * from.width) / to.width,
              y: (lead.mark.at[1].y * from.height) / to.height,
            },
            lead.mark.at[1],
          ];
      }
      leads.push(lead);
    }
  }

  // On a very wide display the stage ends before the left edge of the
  // sheet. Extend only the moving scroller, leaving its contents in place.
  const shift =
    Number.parseFloat(dialog.style.getPropertyValue("--dock-shift")) || 0;
  const high = dialog.hasAttribute("data-above");
  const same = across[0] === across[1];
  // Above the clock nothing may widen before the rows beside it are gone.
  const wait = high || !same;
  const liftFirst =
    high &&
    leads.some(({ stays, from }) => stays && from.y + from.height > foot);
  const extra = panel && edge ? Math.max(0, panel.x - edge.x) : 0;
  const under =
    panel && edge
      ? Math.max(0, edge.y + edge.height - panel.y - panel.height)
      : 0;
  dialog.style.setProperty("--travel-left", `${Math.ceil(extra)}px`);
  /** Where each column begins on the timer and in the sheet. */
  const starts = [0, 1].map((side) => {
    const [lead] = leads;
    if (!lead) return () => 0;
    const box = side ? lead.to : lead.from;
    const gap = side ? CARD_GAP : GAP;
    return (column: number) =>
      box.x + (column - (lead.columns[side] ?? 0)) * (box.width + gap);
  }) as [(column: number) => number, (column: number) => number];
  const leftmost = [
    Math.min(...leads.map(({ from }) => from.x)),
    Math.min(...leads.map(({ to }) => to.x)),
  ] as const;
  return {
    way: Math.max(400, edge?.height ?? 0),
    paint(progress) {
      dialog.style.setProperty(
        "--travel-under",
        `${progress >= MEET ? 0 : Math.ceil(under)}px`,
      );
      const rest = smooth(share((progress - MEET) / (1 - MEET)));
      dialog.style.setProperty("--rest", String(round(rest)));
      const later = share((progress - GONE) / (MEET - GONE));
      const widen = liftFirst
        ? smooth(share((later - 0.2) / 0.6))
        : wait
          ? later
          : share(progress / MEET);
      const spread = liftFirst
        ? 1 - share(1 - later / 0.2) ** 2
        : smooth(later);
      // The time steps aside linearly with progress. A change of columns
      // can run ahead of it. Widen from the right only as room opens up.
      let compress = 1;
      const right = panel ? panel.x + panel.width : 0;
      if (panel && edge && shift && progress < MEET) {
        const left = between(leftmost[0], leftmost[1], widen);
        const clear = panel.x + shift * (1 - progress) - 12;
        if (left < clear) {
          const correction = (clear - left) * share(progress / 0.2);
          compress = 1 - correction / (right - left);
        }
      }
      const coming = progress > (GONE + BACK) / 2;
      for (const [index, lead] of leads.entries()) {
        const { card, text, from, to, size, opacity, dropped, mark } = lead;
        if (progress === 1) {
          card.removeAttribute("data-unfold");
          card.style.translate = "";
          card.style.scale = "";
          card.style.borderRadius = "";
          card.style.zIndex = "";
          card.style.opacity = "";
          for (const part of [text, mark?.element])
            if (part) {
              part.style.scale = "";
              part.style.translate = "";
            }
          continue;
        }
        card.dataset.unfold = dropped ? "dropped" : "";
        card.style.zIndex = String(leads.length - index);
        // Back in its new place, in the grid as it is by now; or there at once, where the
        // sheet has other columns than the timer.
        const back = !lead.stays && coming;
        const there = back && (!same || liftFirst);
        const wide = there ? 1 : widen;
        const tall = there ? 1 : lead.stays || back ? spread : 0;
        const column = lead.columns[back ? 1 : 0];
        const left = there
          ? to.x
          : between(starts[0](column), starts[1](column), wide);
        const top = between(back ? lead.rowFrom : from.y, to.y, tall);
        const narrow = there ? 1 : compress;
        card.style.translate = `${round(right - (right - left) * narrow - to.x)}px ${round(top - to.y)}px`;
        // Scale the plate, then take that stretch out of the figures.
        // Changing the dimensions themselves would lay out every row again.
        const x = between(from.width / to.width, 1, wide) * narrow;
        const y = between(from.height / to.height, 1, tall);
        const radius = between(10, 14, tall);
        card.style.scale = `${x} ${y}`;
        card.style.borderRadius = `${round(radius / x)}px / ${round(radius / y)}px`;
        const strength = lead.stays
          ? between(opacity, 1, progress)
          : !back
            ? opacity * (1 - smooth(share(progress / GONE)))
            : !lead.lands
              ? 0
              : there
                ? rest
                : smooth(share((progress - BACK) / (MEET - BACK)));
        card.style.opacity = String(round(strength));
        const ink = size[1]
          ? between(size[0] / size[1], 1, wide) * narrow
          : narrow;
        const onto = ([at, goal]: readonly [Spot, Spot]) =>
          `${round((between(at.x, goal.x, wide) * narrow) / x - goal.x)}px ${round(between(at.y, goal.y, tall) / y - goal.y)}px`;
        if (text) {
          text.style.scale = `${ink / x} ${ink / y}`;
          if (lead.text0) text.style.translate = onto(lead.text0);
        }
        if (mark) {
          const grown = between(mark.grow, 1, wide) * narrow;
          mark.element.style.scale = `${grown / x} ${grown / y}`;
          mark.element.style.translate = onto(mark.at);
        }
      }
    },
  };
}
