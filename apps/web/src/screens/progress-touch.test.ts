import { formatAverage } from "@cubehaus/core";
import {
  createElement,
  type ReactElement,
  type ReactNode,
  useState,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { textFor } from "../text";
import { Bars, Line } from "./ProgressFigure";
import { ProgressPractice } from "./ProgressPractice";
import { ProgressTrend } from "./ProgressTrend";

// A phone's plot: without a page there is nothing to measure.
vi.mock("./useProgressSize", () => ({
  useProgressSize: () => ({ ref: { current: null }, width: 344, height: 240 }),
}));

// Effects do not run here: what each part asks to be told of a press beside it.
const beside = vi.hoisted(() => ({
  asked: [] as { picked: boolean; clear: () => void }[],
}));
vi.mock("../input/press-outside", () => ({
  usePressOutside: (_: unknown, picked: boolean, clear: () => void) => {
    beside.asked.push({ picked, clear });
  },
}));

type Handlers = Record<string, (event: object) => void>;

/** The handlers of the chart's own drawing in what a component made. */
function drawingOf(node: ReactNode): Handlers {
  if (Array.isArray(node)) {
    for (const each of node) {
      const found = drawingOf(each);
      if (found.onPointerDown) return found;
    }
    return {};
  }
  const element = node as ReactElement<{ children?: ReactNode }> | null;
  if (!element || typeof element !== "object" || !("props" in element))
    return {};
  if (element.type === "svg") {
    const handlers = element.props as Handlers;
    if (handlers.onPointerDown) return handlers;
  }
  return drawingOf(element.props.children);
}

type Step = (handlers: Handlers) => void;

/** Draws a part, plays the next event on it and draws it again, until none is left. */
function Played({
  draw,
  events,
}: {
  draw: () => ReactNode;
  events: readonly Step[];
}) {
  const [done, setDone] = useState(0);
  const made = draw();
  const next = events[done];
  if (next) {
    next(drawingOf(made));
    setDone(done + 1);
  }
  return made;
}

/**
 * What a component shows after these events. A state set while it is drawn draws it again,
 * so no page is needed; its effects do not run.
 */
const after = <P extends object>(
  part: (props: P) => ReactNode,
  props: P,
  events: readonly Step[],
) =>
  renderToStaticMarkup(
    createElement(Played, { draw: () => part(props), events }),
  );

/** A finger's event at a place on the plot (344 px wide, its scale one to one). */
const finger = (type: string, x: number, target?: object) => ({
  type,
  pointerType: "touch",
  buttons: 1,
  clientX: x,
  clientY: 10,
  target,
  currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 344 }) },
});

const labels = textFor("en").progress;
const numbers = new Intl.NumberFormat("en");
const dates = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC" });

test("a scroll that began on a chart's bar leaves none picked", () => {
  const picks: (number | null)[] = [];
  after(
    Bars,
    {
      bars: [{ count: 1 }, { count: 2 }],
      ticks: [],
      height: 100,
      summary: "",
      active: null,
      onActive: (index: number | null) => picks.push(index),
      keymap: {} as never,
    },
    [
      (on) => {
        on.onPointerDown?.(finger("pointerdown", 10));
        on.onPointerCancel?.(finger("pointercancel", 10));
      },
    ],
  );
  expect(picks).toEqual([0, null]);
});

test("a tap beside a chart of bars or a line puts its mark away", () => {
  for (const active of [null, 1]) {
    const picks: (number | null)[] = [];
    const scrub = {
      ticks: [],
      height: 100,
      summary: "",
      active,
      onActive: (index: number | null) => picks.push(index),
      keymap: {} as never,
    };
    beside.asked.length = 0;
    after(Bars, { ...scrub, bars: [{ count: 1 }, { count: 2 }] }, []);
    const points = [
      { x: 1, y: 12_000 },
      { x: 2, y: 11_000 },
    ];
    after(Line, { ...scrub, points, flat: 1000 }, []);
    expect(beside.asked.map(({ picked }) => picked)).toEqual(
      active === null ? [false, false] : [true, true],
    );
    for (const { clear } of beside.asked) clear();
    expect(picks).toEqual([null, null]);
  }
});

test("a day of the calendar goes with a scroll, and with a second tap on it", () => {
  const day = "2026-12-20";
  const at = { getAttribute: () => day };
  vi.stubGlobal("document", { elementFromPoint: () => at });
  const props = {
    days: new Map([[day, 3]]),
    totals: [{ day, count: 3, dnf: 0, mean: 12_000, best: 11_000 }],
    today: "2026-12-26",
    locale: "en-GB",
    numbers,
    dates,
    labels,
    mean: formatAverage,
    best: formatAverage,
  };
  const tap = [
    (on: Handlers) => on.onPointerDown?.(finger("pointerdown", 10, at)),
    (on: Handlers) => on.onClick?.(finger("click", 10, at)),
  ];
  const picked = 'data-picked="true"';
  expect(after(ProgressPractice, props, tap)).toContain(picked);
  expect(
    after(ProgressPractice, props, [
      ...tap.slice(0, 1),
      (on) => on.onPointerCancel?.(finger("pointercancel", 10, at)),
    ]),
  ).not.toContain(picked);
  expect(after(ProgressPractice, props, [...tap, ...tap])).not.toContain(
    picked,
  );
  vi.unstubAllGlobals();
});

test("the trend's readout stays while the finger moves between the solves drawn, and a tap on it puts it away", () => {
  // A long history: the line holds one solve in ten, the others are asked for.
  const point = (index: number) => ({
    index,
    no: index + 1,
    startedAt: Date.UTC(2026, 11, 1) + index * 60_000,
    value: 12_000 + index,
  });
  const series = Array.from({ length: 31 }, (_, i) => point(i * 10));
  const props = {
    name: "ao5",
    keymap: {} as never,
    series,
    trend: {
      name: "ao5" as const,
      value: 12_300,
      first: 0,
      averages: 301,
      range: "all" as const,
      from: 0,
      ranges: { last100: 200, days30: 0, all: 0 },
      record: null,
      best: true,
      start: point(0),
      end: point(300),
      comparisons: [],
      median: 12_150,
      heat: null,
      scatter: false,
    },
    count: 301,
    moves: false,
    getPoint: () => new Promise<null>(() => {}),
    dates,
    shortDate: (at: number) => dates.format(at),
    numbers,
    labels,
  };
  // One solve a pixel.
  const down = (x: number) => (on: Handlers) =>
    on.onPointerDown?.(finger("pointerdown", x));
  const move = (x: number) => (on: Handlers) =>
    on.onPointerMove?.(finger("pointermove", x));
  const up = (x: number) => (on: Handlers) =>
    on.onPointerUp?.(finger("pointerup", x));
  const said = (events: readonly ((on: Handlers) => void)[]) =>
    /data-part="progress-readout-solve">Solve (\d+)/.exec(
      after(ProgressTrend, props, events),
    )?.[1];
  expect(said([down(100)])).toBe("101");
  // 104 is not on the line and has not been answered: the last solve stays.
  expect(said([down(100), move(104)])).toBe("101");
  expect(said([down(100), move(104), move(110), up(110)])).toBe("111");
  // A tap where the picked solve stands, a pixel off, and it goes; elsewhere it moves on.
  expect(said([down(100), up(100), down(101), move(102), up(102)])).toBe(
    undefined,
  );
  expect(said([down(100), up(100), down(200), up(200)])).toBe("201");
});
