import { expect, it } from "vitest";
import { stampOf } from "../scripts/stamp";
import { BASE_STAMP } from "./version";

it("marks stored records with the algorithm base and engine they came from", {
  timeout: 120_000,
}, async () => {
  expect(
    await stampOf(),
    "The base or the engine changed, so stored advice is stale. Run: pnpm --filter @cubehaus/coach stamp",
  ).toBe(BASE_STAMP);
});
