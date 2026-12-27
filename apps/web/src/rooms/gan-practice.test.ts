import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { textFor } from "../text";
import { whyFailed } from "./CubePanel";
import { Practice } from "./Practice";
import { count, Facts, Review } from "./Review";

afterEach(() => vi.unstubAllGlobals());
const practice = (ru: boolean) =>
  renderToStaticMarkup(
    createElement(Practice, {
      words: textFor(ru ? "ru" : "en"),
      holdMs: 0,
      running: "seconds",
      keymap: {},
    }),
  );

test.each([true, false])(
  "one main action connects the GAN i4, the other cube is a row, on native=%s",
  (native) => {
    vi.stubGlobal("Capacitor", { isNativePlatform: () => native });
    vi.stubGlobal("navigator", { bluetooth: {} });
    const markup = practice(native);
    expect(markup.match(/data-weight="primary"/g)).toHaveLength(1);
    expect(markup).toContain(native ? "Подключить GAN i4" : "Connect GAN i4");
    expect(markup).toContain(native ? "GiiKER" : "Another cube");
    expect(markup).not.toContain("MAC");
  },
);

test("a browser without Bluetooth offers no connection", () => {
  vi.stubGlobal("navigator", {});
  const markup = practice(false);
  expect(markup).toContain("No Bluetooth in this browser");
  expect(markup).not.toContain("Connect");
});

test("each failure has its own name", () => {
  const error = (name: string, message = "") =>
    Object.assign(new Error(message), { name });
  expect(whyFailed(error("NotFoundError"), false)).toBe("dismissed");
  expect(
    whyFailed(
      error("NotFoundError", "Bluetooth adapter not available."),
      false,
    ),
  ).toBe("off");
  expect(whyFailed(error("NotAllowedError"), false)).toBe("off");
  expect(whyFailed(error("Error", "GAN disconnected"), true)).toBe("address");
  expect(whyFailed(error("Error", "GAN disconnected"), false)).toBe("silent");
  vi.stubGlobal("Capacitor", { isNativePlatform: () => true });
  expect(whyFailed(error("NotFoundError"), false)).toBe("missing");
  expect(whyFailed(error("Error", "BLE unsupported"), false)).toBe("off");
  expect(whyFailed(error("Error", "Unsupported GiiKER packet"), false)).toBe(
    "model",
  );
  expect(whyFailed(error("Error", "3×3 required"), false)).toBe("model");
  // The app's own list of cubes closed, and Bluetooth switched off, are no fault of a cube.
  expect(whyFailed(error("Error", "requestDevice cancelled."), false)).toBe(
    "dismissed",
  );
  expect(
    whyFailed(error("InvalidStateError", "Bluetooth is turned off"), false),
  ).toBe("radio");
});

test("a number takes its form of the word", () => {
  const turns = (n: number) =>
    count(n, true, ["turn", "turns"], ["ход", "хода", "ходов"]);
  expect([1, 2, 5, 11, 12, 21, 52, 111].map(turns)).toEqual([
    "1 ход",
    "2 хода",
    "5 ходов",
    "11 ходов",
    "12 ходов",
    "21 ход",
    "52 хода",
    "111 ходов",
  ]);
});

const rhythm = (scramble: string, moves: string, offsets: number[]) =>
  renderToStaticMarkup(
    createElement(Review, {
      ru: false,
      history: [
        { scramble, moves: moves.split(" "), offsets, ms: offsets.at(-1) ?? 0 },
      ],
      tab: "rhythm",
      onTab: () => {},
      kept: { state: "unsaved", save: () => {} },
    }),
  );
const six = "R U F D B L";
const undone = "L' B' D' F' U' R'";

test("the fastest stretch is the one with the least time to a turn", () => {
  const gaps = [90, 90, 90, ...Array(11).fill(200), 30, 30, 30];
  let at = 0;
  const offsets = [0, ...gaps.map((gap) => (at += gap))];
  const markup = rhythm(
    [undone, undone, undone].join(" "),
    [six, six, six].join(" "),
    offsets,
  );
  expect(markup).toContain("0.09 s");
  expect(markup).not.toContain("0.27 s");
});

test("too short a solve says so instead of an empty view", () => {
  expect(rhythm("F' U' R'", "R U F", [0, 150, 300])).toContain("too few turns");
});

test("no rate is given where turns arrived together", () => {
  const facts = (offsets: number[]) =>
    renderToStaticMarkup(
      createElement(Facts, {
        ru: false,
        trace: {
          scramble: undone,
          moves: six.split(" "),
          offsets,
          ms: offsets.at(-1) ?? 0,
        },
      }),
    );
  expect(facts([0, 100, 200, 300, 400, 500])).toContain("12.0 a second");
  const together = facts([0, 0, 20, 40, 60, 80]);
  expect(together).toContain("6 turns");
  expect(together).not.toContain("a second");
});
