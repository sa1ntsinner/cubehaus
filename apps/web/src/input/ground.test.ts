import { expect, test } from "vitest";
import { onGround, onTimeRow } from "./ground";

/** A page with one stage and what stands on it, each a box; the last one is on top. */
function page(
  ...boxes: {
    tag: string;
    box: [number, number, number, number];
    on?: boolean;
  }[]
) {
  const body = { tagName: "BODY", matches: () => false };
  const stage = { tagName: "MAIN", parentElement: body, matches: () => true };
  const all = boxes.map(
    ({ tag, box: [left, top, right, bottom], on = true }) => ({
      tagName: tag,
      parentElement: stage,
      on,
      contains(other: unknown) {
        return other === this;
      },
      getBoundingClientRect: () => ({
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top,
      }),
    }),
  );
  const document = {
    activeElement: body,
    getSelection: () => null,
    querySelectorAll: () => all,
    elementFromPoint: (x: number, y: number) =>
      all.findLast((each) => {
        const { left, top, right, bottom } = each.getBoundingClientRect();
        return each.on && x >= left && x < right && y >= top && y < bottom;
      }) ?? stage,
  };
  Object.assign(stage, { ownerDocument: document });
  return (clientX: number, clientY: number) =>
    onGround(
      { target: stage, clientX, clientY } as unknown as PointerEvent,
      "main",
    );
}

test("a press 24 px or less from a control's nearest point is not on the ground", () => {
  const at = page({ tag: "BUTTON", box: [120, 110, 164, 154] });
  // 22.4 px from its corner, between the points the page used to be asked at.
  expect(at(100, 100)).toBe(false);
  expect(at(100, 130)).toBe(false);
  expect(at(142, 88)).toBe(false);
  // 25.6 px from the corner, 25 from an edge.
  expect(at(100, 94)).toBe(true);
  expect(at(95, 130)).toBe(true);
});

test("a control that cannot be pressed there keeps nothing from the ground", () => {
  const hidden = page({ tag: "BUTTON", box: [120, 110, 164, 154], on: false });
  expect(hidden(110, 120)).toBe(true);
  const text = page({ tag: "P", box: [120, 110, 164, 154] });
  expect(text(110, 120)).toBe(true);
});

test("a finger where the time belongs is on its row while the time still springs back", () => {
  const stage = { getBoundingClientRect: () => ({ top: 10 }) as DOMRect };
  const time = {
    offsetTop: 370,
    offsetHeight: 84,
    // Let go 80 px lower, as after a DNF.
    getBoundingClientRect: () => ({ top: 460, bottom: 544 }),
  };
  expect(onTimeRow(stage, time, 400)).toBe(true);
  expect(onTimeRow(stage, time, 364)).toBe(true);
  expect(onTimeRow(stage, time, 480)).toBe(true);
  expect(onTimeRow(stage, time, 363)).toBe(false);
  expect(onTimeRow(stage, time, 481)).toBe(false);
});
