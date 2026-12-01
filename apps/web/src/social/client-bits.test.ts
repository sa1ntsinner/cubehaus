import { describe, expect, it } from "vitest";
import { originAfter } from "./origin";
import { clampFrame, cropRect } from "./PhotoCrop";

describe("the crop frame", () => {
  const picture = { width: 900, height: 1200 };
  const stage = 300;

  it("never shows less than the whole short side, nor more than five times it", () => {
    expect(clampFrame({ scale: 0.01, x: 0, y: 0 }, picture, stage).scale).toBe(
      stage / 900,
    );
    expect(clampFrame({ scale: 99, x: 0, y: 0 }, picture, stage).scale).toBe(
      (stage / 900) * 5,
    );
  });

  it("keeps the picture over the whole square when dragged too far", () => {
    const frame = clampFrame(
      { scale: stage / 900, x: 500, y: -500 },
      picture,
      stage,
    );
    expect(frame.x).toBe(0);
    expect(frame.y).toBe(-50);
    const rect = cropRect(frame, picture, stage);
    expect(rect.side).toBeCloseTo(900);
    expect(rect.x).toBeCloseTo(0);
    expect(rect.y + rect.side).toBeCloseTo(1200);
  });

  it("cuts the middle of the picture when nothing was moved", () => {
    const frame = clampFrame({ scale: 1, x: 0, y: 0 }, picture, stage);
    expect(cropRect(frame, picture, stage)).toEqual({
      x: 300,
      y: 450,
      side: 300,
    });
  });
});

describe("the way back from the profile", () => {
  it("names the place the profile was opened from", () => {
    expect(originAfter("#/", "#/progress", "#/profile")).toBe("#/progress");
    expect(originAfter("#/", "#/settings/account", "#/profile")).toBe(
      "#/settings/account",
    );
    expect(originAfter("#/progress", "#/train", "#/profile")).toBe("#/");
  });

  it("keeps that place through the profile's own screens", () => {
    expect(originAfter("#/progress", "#/profile/edit", "#/profile")).toBe(
      "#/progress",
    );
    expect(originAfter("#/progress", "#/people", "#/profile")).toBe(
      "#/progress",
    );
    expect(originAfter("#/progress", "#/u/ann", "#/profile")).toBe(
      "#/progress",
    );
    expect(originAfter("#/progress", "#/profile", "#/people")).toBe(
      "#/progress",
    );
  });
});
