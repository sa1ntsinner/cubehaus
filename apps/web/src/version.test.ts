import { expect, test } from "vitest";
import { versionLine } from "./version";

test("the version line is the version and the build's commit", () => {
  expect(versionLine("1.0.0", "d196a2d")).toBe("1.0.0 · d196a2d");
});

test("a build without a commit shows the version alone", () => {
  expect(versionLine("1.0.0", "")).toBe("1.0.0");
});
