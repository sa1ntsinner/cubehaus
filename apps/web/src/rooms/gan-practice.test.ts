import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { GanCapture } from "../hardware/gan-cube";
import { Attempt } from "./Attempt";
import { roomMemory } from "./recovery";

afterEach(() => vi.unstubAllGlobals());
test.each([true, false])(
  "practice offers GAN i4 alongside the existing cube on native=%s",
  (native) => {
    vi.stubGlobal("Capacitor", { isNativePlatform: () => native });
    vi.stubGlobal("navigator", { bluetooth: {} });
    const markup = renderToStaticMarkup(
      createElement(Attempt, {
        solo: true,
        log: new GanCapture(),
        link: { current: null },
        memory: roomMemory("practice"),
        id: "practice",
        expiresAt: 0,
        seat: 0,
        round: 0,
        ru: native,
        smart: false,
        scramble: "R U",
        submit: () => {},
        busy: false,
        holdMs: 0,
      }),
    );
    expect(markup).toContain("GAN i4");
    expect(markup).toContain(native ? "GiiKER" : "Other cubes");
    expect(markup).not.toContain("MAC");
  },
);
