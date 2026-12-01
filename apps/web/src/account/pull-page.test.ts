import { expect, it } from "vitest";
import { pageBatches, pageBytes, pageEnd } from "../../server/page";

const batches = (sizes: number[]) =>
  sizes.map((size, index) => ({ cursor: index + 1, size }));

it("ends a pulled page at its budget, and never before its first batch", () => {
  expect(pageEnd([])).toBe(0);
  expect(pageEnd(batches([10, 20, 30]))).toBe(3);
  // The batch that would pass the budget starts the next page.
  expect(pageEnd(batches([400, 400, 400]), 1000, 1000)).toBe(2);
  expect(pageEnd(batches([400, 600, 1]), 1000, 1000)).toBe(2);
  // A batch larger than the budget still goes, alone.
  expect(pageEnd(batches([5000, 10]), 1000, 1000)).toBe(1);
  // The count is bounded too: the row past it only says that more follow.
  expect(pageEnd(batches([1, 1, 1, 1]), 3, 1000)).toBe(3);
});

it("pulls 20 000 solves made one at a time in a few dozen requests", () => {
  // About 490 bytes a batch: the batch count is what ends the page.
  let requests = 0;
  for (let left = 20_000; left > 0; requests++) {
    const sizes = Array.from(
      { length: Math.min(left, pageBatches + 1) },
      (_, index) => ({ cursor: index + 1, size: 490 }),
    );
    left -= pageEnd(sizes);
  }
  expect(requests).toBeLessThanOrEqual(20);
  expect(pageBytes).toBeGreaterThanOrEqual(490 * pageBatches);
});
