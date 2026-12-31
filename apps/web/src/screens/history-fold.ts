/**
 * How the whole session looks between folded and open (feel/unfold.ts gives the number).
 * On a phone the open list is one sheet, made small enough for its first card to lie on the
 * timer's newest one, and grows from there. Its first three cards stand exactly on the three
 * of the timer: taller there and with larger figures for their size, so those are eased back
 * to the sheet's own on the way. On desktop each visible timer card moves into its own
 * place in the sheet.
 */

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
      // The sheet's card keeps a result with a comment, and the comment's mark, at its foot,
      // and its foot is lower while it is as tall as the timer's.
      if (!text || !note || !(size[1] > 0) || !(note.size[1] > 0)) continue;
      const sunk = (height - to.height) / 2;
      const onto = ([from, to]: readonly [Spot, Spot], still: number) =>
        `${round(toward(from.x, to.x, to.x * scale) / scale - to.x)}px ${round(toward(from.y, to.y, to.y * scale) / scale - still - sunk)}px`;
      text.style.translate = onto(
        note.figures,
        note.figures[1].y + note.off * (grow(size) - 1),
      );
      note.mark.style.translate = onto(note.at, note.at[1].y);
      note.mark.style.scale = String(grow(note.size));
    }
  }

  return { way: lead ? lead.from.y - lead.to.y : 400, paint };
}

/** A date can split a row of three. Give each part of a split row its
 * own vertical space while the cards pass sideways into the new columns. */
function splitRows(dialog: HTMLElement, leads: Lead[]) {
  const panel = boxOf(dialog.querySelector('[data-part="history-panel"]'));
  if (
    !panel ||
    !leads.some(({ from, to }, i) => {
      const previous = leads[i - 1];
      return (
        previous && (previous.from.y === from.y) !== (previous.to.y === to.y)
      );
    })
  )
    return null;
  let row = 0;
  const rows = leads.map(({ from, to }, i) => {
    const previous = leads[i - 1];
    if (previous && (previous.from.y !== from.y || previous.to.y !== to.y))
      row++;
    return row;
  });
  const pitch = Math.min(56, (panel.height - 8) / (row + 1));
  const height = Math.min(52, pitch - 3);
  const first = leads[0];
  const last = leads.at(-1);
  if (!first || !last) return null;
  const middle = (first.from.y + first.to.y + last.from.y + last.to.y) / 4;
  const start = Math.max(
    panel.y + 4,
    Math.min(
      middle - (row * pitch) / 2,
      panel.y + panel.height - row * pitch - height - 4,
    ),
  );
  return rows.map((at) => ({ y: start + at * pitch, height }));
}

/** Use the sheet's real cards all the way from the timer. Match by solve,
 * not ordinal: the two lists page independently, and
 * day headings in the sheet can break a row anywhere. */
export function deskFold(dialog: HTMLElement): HistoryFold {
  const list = document.querySelector<HTMLElement>(
    'main > [data-desk] > [data-part="solves"]',
  );
  const edge = boxOf(list);
  const leads: (Lead & { opacity: number; dropped: boolean })[] = [];
  if (list && edge) {
    const targets = new Map(
      [...dialog.querySelectorAll<HTMLElement>("li[data-solve-id]")].map(
        (card) => [card.dataset.solveId, card],
      ),
    );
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
      leads.push({
        from,
        to,
        card,
        text: card.querySelector('[data-part="card-text"]'),
        size: [
          textSize(source.querySelector('[data-part="solve-time"]')),
          textSize(card.querySelector('[data-part="history-time"]')),
        ],
        opacity: Number(getComputedStyle(source).opacity),
        dropped: source.hasAttribute("data-dropped"),
      });
    }
  }

  // On a very wide display the stage ends before the left edge of the
  // sheet. Extend only the moving scroller, leaving its contents in place.
  const panel = boxOf(dialog.querySelector('[data-part="history-panel"]'));
  // A card that ends under the search field leaves on the way there.
  const head = boxOf(dialog.querySelector('[data-part="history-head"]'));
  const roof = head ? head.y + head.height : -Infinity;
  const high = dialog.hasAttribute("data-above");
  const shift =
    Number.parseFloat(dialog.style.getPropertyValue("--dock-shift")) || 0;
  const foot = panel ? panel.y + panel.height : Infinity;
  const shared = high ? leads.filter(({ to }) => to.y < foot) : leads;
  const split = splitRows(dialog, shared);
  const liftFirst =
    high && shared.some(({ from }) => from.y + from.height > foot);
  const extra = panel && edge ? Math.max(0, panel.x - edge.x) : 0;
  const under =
    panel && edge
      ? Math.max(0, edge.y + edge.height - panel.y - panel.height)
      : 0;
  dialog.style.setProperty("--travel-left", `${Math.ceil(extra)}px`);
  return {
    way: Math.max(400, edge?.height ?? 0),
    paint(progress) {
      // Give the moving rows the whole path. The remaining rows and
      // headings fade in during the spring's tail, once the path is clear.
      const meet = 0.9;
      // When the sheet is above the clock, rows without a visible
      // destination leave in place. Lift the other rows before widening.
      const start = high ? 0.13 : 0;
      const p = share((progress - start) / (meet - start));
      const rest = (progress - meet) / (1 - meet);
      dialog.style.setProperty(
        "--travel-under",
        `${p === 1 ? 0 : Math.ceil(under)}px`,
      );
      dialog.style.setProperty("--rest", String(round(share(rest))));
      // A date break changes neighbours. Separate the rows before changing
      // columns, then let the sheet appear in the space they have left.
      const across = split || liftFirst ? smooth(share((p - 0.2) / 0.6)) : p;
      const lift = share(1 - p / 0.2) ** 2;
      // The time steps aside linearly with progress. A change of columns
      // can run ahead of it. Widen from the right only as room opens up.
      let compress = 1;
      const right = panel ? panel.x + panel.width : 0;
      if (panel && edge && shift && progress < meet) {
        const left = Math.min(
          ...leads.map(({ from, to }) => between(from.x, to.x, across)),
        );
        const clear = panel.x + shift * (1 - progress) - 12;
        if (left < clear) {
          const correction = (clear - left) * share(progress / 0.2);
          compress = 1 - correction / (right - left);
        }
      }
      const settle = smooth(share((p - 0.76) / 0.18));
      for (const [
        index,
        { card, text, from, to, size, opacity, dropped },
      ] of leads.entries()) {
        if (progress === 1) {
          card.removeAttribute("data-unfold");
          card.style.translate = "";
          card.style.scale = "";
          card.style.borderRadius = "";
          card.style.zIndex = "";
          card.style.opacity = "";
          if (text) text.style.scale = "";
          continue;
        }
        card.dataset.unfold = dropped ? "dropped" : "";
        card.style.zIndex = String(leads.length - index);
        const beyond = to.y >= foot || to.y + to.height / 2 <= roof;
        const stays = high && beyond;
        const horizontal = stays ? 0 : across;
        const crossing = split?.[index];
        const along = (axis: "y" | "height") => {
          if (stays) return from[axis];
          if (!crossing)
            return between(from[axis], to[axis], liftFirst ? 1 - lift : p);
          const mid = crossing[axis];
          return mid + (from[axis] - mid) * lift + (to[axis] - mid) * settle;
        };
        const left = between(from.x, to.x, horizontal);
        card.style.translate = `${round(right - (right - left) * compress - to.x)}px ${round(along("y") - to.y)}px`;
        // Scale the plate, then take that stretch out of the figures.
        // Changing the dimensions themselves would lay out every row again.
        const x = between(from.width / to.width, 1, horizontal) * compress;
        const y = along("height") / to.height;
        const radius = between(10, 14, p);
        card.style.scale = `${x} ${y}`;
        card.style.borderRadius = `${round(radius / x)}px / ${round(radius / y)}px`;
        // Some timer rows can end beyond a short sheet's last whole
        // row. Let those leave before clipping resumes at the edge.
        const strength = beyond
          ? opacity * (1 - smooth(stays ? share(progress / start) : p))
          : between(opacity, 1, p);
        card.style.opacity = String(round(strength));
        if (text && size[1]) {
          const ink = between(size[0] / size[1], 1, horizontal) * compress;
          text.style.scale = `${ink / x} ${ink / y}`;
        }
      }
    },
  };
}
