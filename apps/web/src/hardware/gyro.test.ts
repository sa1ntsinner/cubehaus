import { expect, test } from "vitest";
import { createGrip } from "./grip";

test("snaps a quarter regrip, ignores sign flips, slow drift and recentring", () => {
  const gyro = createGrip();
  function sample(degrees: number, sign = 1) {
    const angle = (degrees * Math.PI) / 360;
    return gyro.sample({
      w: sign * Math.cos(angle),
      x: sign * Math.sin(angle),
      y: 0,
      z: 0,
    });
  }
  for (let a = 0; a < 90; a++) expect(sample(a)).toBeUndefined();
  expect(sample(180)).toBe("x");
  expect(sample(180, -1)).toBeUndefined();
  expect(sample(90)).toBe("x'");
  gyro.recentre();
  expect(sample(270)).toBeUndefined();
  expect(sample(90)).toBe("x2");
});
