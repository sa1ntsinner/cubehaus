import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { projection, SPRINGS, springAt, springCurve } from "./spring";

// The stylesheet as one line, however the formatter wraps it.
const css = readFileSync(
  new URL("../design/motion.css", import.meta.url),
  "utf8",
)
  .replace(/\s+/g, " ")
  .replace(/\( /g, "(")
  .replace(/,? \)/g, ")");

describe("springs", () => {
  it("motion.css carries the module's presets", () => {
    for (const [name, spring] of Object.entries(SPRINGS)) {
      const { easing, duration } = springCurve(spring);
      expect(css).toContain(`--spring-${name}: ${easing};`);
      expect(css).toContain(`--spring-${name}-ms: ${duration}ms;`);
    }
  });

  it("settles on the target without passing it", () => {
    for (const spring of Object.values(SPRINGS)) {
      const { duration } = springCurve(spring);
      let previous = 0;
      for (let ms = 0; ms <= duration; ms += 4) {
        const value = springAt(spring, ms / 1000);
        expect(value).toBeLessThanOrEqual(1);
        expect(value).toBeGreaterThanOrEqual(previous);
        previous = value;
      }
      expect(1 - springAt(spring, duration / 1000)).toBeLessThan(0.0011);
    }
  });

  it("starts at the finger's speed when one is handed over", () => {
    const thrown = springAt({ response: 0.4, velocity: 4 }, 0.008);
    expect(thrown / 0.008).toBeCloseTo(4, 0);
    expect(springAt({ response: 0.4 }, 0.008)).toBeLessThan(0.01);
  });

  it("projects a flick as a scroll view decelerates", () => {
    expect(projection(1)).toBeCloseTo(499, 0);
    expect(projection(-0.5, 0.99)).toBeCloseTo(-49.5, 1);
  });
});
