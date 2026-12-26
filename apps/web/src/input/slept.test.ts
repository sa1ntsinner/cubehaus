import { expect, test } from "vitest";
import { sleepTotal, watchSleep } from "./slept";

function page() {
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const clock = { wall: 1_700_000_000_000, mono: 5000 };
  const slept: number[] = [];
  const stop = watchSleep(
    (ms) => slept.push(ms),
    doc as unknown as Document,
    () => ({ ...clock }),
  );
  const show = (hidden: boolean) => {
    doc.hidden = hidden;
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  return { clock, slept, show, stop };
}

test("a minute asleep behind a hidden page is told as the page shows", () => {
  const { clock, slept, show, stop } = page();
  show(true);
  // Seven seconds awake under the lock, then a minute asleep.
  clock.wall += 67_000;
  clock.mono += 7000;
  show(false);
  expect(slept).toEqual([60_000]);
  show(true);
  clock.wall += 4000;
  clock.mono += 4000;
  show(false);
  expect(slept).toEqual([60_000]);
  stop();
});

test("a system clock corrected, set back, or moved in sight of the page adds nothing", () => {
  const { clock, slept, show } = page();
  show(true);
  clock.wall += 900;
  show(false);
  show(true);
  clock.wall -= 3_600_000;
  show(false);
  clock.wall += 3_600_000;
  show(true);
  show(false);
  expect(slept).toEqual([]);
});

test("sleep counts for a turn that comes before the page hears it is shown", () => {
  const doc = Object.assign(new EventTarget(), { hidden: true });
  const clock = { wall: 1_700_000_000_000, mono: 5000 };
  const total = sleepTotal(doc as unknown as Document, () => ({ ...clock }));
  clock.wall += 60_000;
  expect(total.read()).toBe(60_000);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(total.read()).toBe(60_000);
  total.stop();
});
