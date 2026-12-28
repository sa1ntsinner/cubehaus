/**
 * How the whole session looks between folded and open (feel/unfold.ts gives the number).
 * On a phone the open list is one sheet, made small enough for its first card to lie on the
 * timer's newest one, and grows from there. Its first three cards stand exactly on the three
 * of the timer: taller there and with larger figures for their size, so those are eased back
 * to the sheet's own on the way. With a pointer the list lies over the column of times and
 * comes out of it whole.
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
const round = (value: number) => Math.round(value * 1000) / 1000;

const boxOf = (element: Element | null | undefined): Box | null => {
  const box = element?.getBoundingClientRect();
  return box && box.width > 0 && box.height > 0 ? box : null;
};
const textSize = (element: Element | null) =>
  element ? Number.parseFloat(getComputedStyle(element).fontSize) : 0;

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
  const leads: Lead[] = [];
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
      for (const { card, text } of leads) {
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
    for (const { card, text, from, to, size } of leads) {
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
      if (text && size[1] > 0)
        text.style.scale = String(
          round(toward(size[0], size[1], size[1] * scale) / scale / size[1]),
        );
    }
  }

  return { way: lead ? lead.from.y - lead.to.y : 400, paint };
}

/** The list beside the time, out of the column of times under it. */
export function deskFold(dialog: HTMLElement): HistoryFold {
  const panel = dialog.querySelector<HTMLElement>(
    '[data-part="history-panel"]',
  );
  return {
    way: 400,
    paint(p) {
      if (!panel) return;
      // Its ground covers the column of times before any card is drawn on it.
      dialog.style.setProperty("--rest", String(round(share((p - 0.12) * 4))));
      panel.style.opacity = p === 1 ? "" : String(round(share(p * 7)));
      panel.style.transform =
        p === 1 ? "" : `scale(${round(between(0.94, 1, p))})`;
    },
  };
}
