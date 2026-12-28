import {
  createTimerState,
  reduceTimer,
  type TimerInput,
  type TimerPhase,
} from "@cubehaus/timer";
import { afterEach, expect, test } from "vitest";
import { justStopped, noteStop } from "./attempt";
import { createCancelTap } from "./cancel-tap";
import { claimForScrub } from "./target";
import { bindTouch } from "./touch";

// The moment after a stop is the page's own, shared by whatever asks for it.
afterEach(() => noteStop(Number.NEGATIVE_INFINITY));

function setup() {
  const target = new EventTarget();
  const inputs: TimerInput[] = [];
  let phase: TimerPhase = "idle";
  const unbind = bindTouch(
    target,
    (input) => inputs.push(input),
    () => phase,
  );
  function emit(
    type: string,
    pointerId: number,
    at: number,
    fields: Record<string, unknown> = {},
  ) {
    const event = new Event(type, { cancelable: fields.cancelable !== false });
    const all: Record<string, unknown> = {
      pointerId,
      timeStamp: at,
      pointerType: "touch",
      button: 0,
      isPrimary: true,
      ...fields,
    };
    for (const [key, value] of Object.entries(all))
      Object.defineProperty(event, key, { value });
    // A finger that came down on a move of the scramble (input/use-scrub.ts marks it
    // on the window, before the timer hears the event).
    if (fields.look) claimForScrub(event);
    target.dispatchEvent(event);
    return event;
  }
  return {
    target,
    inputs,
    emit,
    unbind,
    setPhase: (value: TimerPhase) => {
      phase = value;
    },
  };
}

test("matching pointerdown and pointerup dispatch press and release", () => {
  const { inputs, emit } = setup();
  expect(emit("pointerdown", 1, 10).defaultPrevented).toBe(true);
  emit("pointerup", 1, 20);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "release", at: 20 },
  ]);
});
test("ignores a second finger and its release during a hold", () => {
  const { inputs, emit, setPhase } = setup();
  emit("pointerdown", 1, 10);
  setPhase("holding");
  emit("pointerdown", 2, 20, { isPrimary: false });
  emit("pointerup", 2, 30);
  emit("pointerup", 1, 40);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "release", at: 40 },
  ]);
});
test("a second finger stops a running timer and its release resets it", () => {
  const { inputs, emit, setPhase } = setup();
  emit("pointerdown", 1, 10);
  setPhase("running");
  emit("pointerdown", 2, 20, { isPrimary: false });
  emit("pointerup", 1, 30);
  emit("pointerup", 2, 40);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "press", at: 20 },
    { type: "release", at: 40 },
  ]);
});
test("pointercancel dispatches cancel", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10);
  emit("pointercancel", 1, 20);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "cancel", at: 20 },
  ]);
});
test("an unrelated pointercancel cannot cancel a hold", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10);
  emit("pointercancel", 2, 20);
  expect(inputs).toEqual([{ type: "press", at: 10 }]);
});
test("interactive controls remain usable while idle", () => {
  const { inputs, emit } = setup();
  expect(
    emit("pointerdown", 1, 10, { target: { tagName: "BUTTON" } })
      .defaultPrevented,
  ).toBe(false);
  expect(inputs).toEqual([]);
});
test("unbind removes pointer listeners", () => {
  const { inputs, emit, unbind } = setup();
  unbind();
  emit("pointerdown", 1, 10);
  emit("pointerup", 1, 20);
  emit("pointercancel", 1, 30);
  expect(inputs).toEqual([]);
});
test("a mouse pointer is not a timer input", () => {
  const { inputs, emit } = setup();
  const down = emit("pointerdown", 1, 10, { pointerType: "mouse" });
  emit("pointerup", 1, 20, { pointerType: "mouse" });
  expect(down.defaultPrevented).toBe(false);
  expect(inputs).toEqual([]);
});
test("the mouse times only from the element it is given, and stops anywhere", () => {
  const target = new EventTarget();
  const inputs: TimerInput[] = [];
  let phase: TimerPhase = "idle";
  bindTouch(
    target,
    (input) => inputs.push(input),
    () => phase,
    { mouseOn: "[data-part=time]" },
  );
  const element = (onTime: boolean) => ({
    closest: (selector: string) =>
      onTime && selector === "[data-part=time]" ? {} : null,
    hasAttribute: () => false,
    tagName: "DIV",
    parentElement: null,
  });
  const emit = (type: string, at: number, onTime: boolean, button = 0) => {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries({
      pointerId: 1,
      timeStamp: at,
      pointerType: "mouse",
      button,
      isPrimary: true,
      target: element(onTime),
    }))
      Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    return event;
  };
  expect(emit("pointerdown", 10, false).defaultPrevented).toBe(false);
  emit("pointerup", 20, false);
  emit("pointerdown", 30, true, 2);
  emit("pointerup", 40, true, 2);
  expect(inputs).toEqual([]);
  expect(emit("pointerdown", 50, true).defaultPrevented).toBe(true);
  emit("pointerup", 60, true);
  phase = "running";
  emit("pointerdown", 70, false);
  expect(inputs).toEqual([
    { type: "press", at: 50 },
    { type: "release", at: 60 },
    { type: "press", at: 70 },
  ]);
});
/** A stage 400 px wide with one button at x 200 to 240, and the mouse on it. */
function onStage(holdMs = 300) {
  const target = new EventTarget();
  const inputs: TimerInput[] = [];
  let state = createTimerState();
  let active: unknown = null;
  let selected = false;
  const page = {
    get activeElement() {
      return active;
    },
    getSelection: () => ({
      type: selected ? "Range" : "Caret",
      removeAllRanges: () => {
        selected = false;
      },
    }),
    elementFromPoint: (x: number) => (x >= 200 && x <= 240 ? button : ground),
    querySelectorAll: () => [button],
  };
  const piece = (tagName: string, on: string) => ({
    tagName,
    parentElement: null,
    ownerDocument: page,
    hasAttribute: () => false,
    matches: (selector: string) => selector === on,
    closest: (selector: string) => (selector === on ? {} : null),
  });
  const ground = piece("MAIN", "main");
  const button = {
    ...piece("BUTTON", "button"),
    contains: (other: unknown) => other === button,
    getBoundingClientRect: () => ({
      left: 200,
      top: 0,
      right: 240,
      bottom: 99,
    }),
  };
  const line = piece("P", "p");
  const time = piece("OUTPUT", "output");
  const config = { inspectionMs: null, holdMs, minSolveMs: 0 };
  bindTouch(
    target,
    (input) => {
      inputs.push(input);
      state = reduceTimer(state, input, config).state;
    },
    () => state.phase,
    { mouseOn: "output", mouseGround: "main", holdMs: () => holdMs },
  );
  const emit = (
    type: string,
    at: number,
    x: number,
    fields: Record<string, unknown> = {},
  ) => {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries({
      pointerId: 1,
      timeStamp: at,
      pointerType: "mouse",
      button: 0,
      isPrimary: true,
      clientX: x,
      clientY: 50,
      target: page.elementFromPoint(x),
      ...fields,
    }))
      Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    return event;
  };
  return {
    inputs,
    emit,
    line,
    time,
    phase: () => state.phase,
    tick: (at: number) => {
      state = reduceTimer(state, { type: "tick", at }, config).state;
    },
    focusField: () => {
      active = { tagName: "INPUT", type: "text" };
    },
    select: () => {
      selected = true;
    },
    selected: () => selected,
  };
}
test("the mouse holds on the empty ground as on the time", () => {
  const { emit, tick, phase } = onStage();
  expect(emit("pointerdown", 10, 60).defaultPrevented).toBe(true);
  expect(phase()).toBe("holding");
  tick(400);
  expect(phase()).toBe("ready");
  emit("pointerup", 410, 60);
  expect(phase()).toBe("running");
});
test("a mouse press on a control, just beside one or on a line of text holds nothing", () => {
  const { inputs, emit, line } = onStage();
  emit("pointerdown", 10, 220);
  emit("pointerdown", 20, 190);
  emit("pointerdown", 30, 262);
  emit("pointerdown", 40, 60, { target: line });
  expect(inputs).toEqual([]);
  emit("pointerdown", 50, 270);
  expect(inputs).toEqual([{ type: "press", at: 50 }]);
});
test("a right click on the ground, with the button or with Control, holds nothing", () => {
  const { inputs, emit } = onStage();
  emit("pointerdown", 10, 60, { button: 2 });
  emit("pointerdown", 20, 60, { button: 1 });
  emit("pointerdown", 30, 60, { ctrlKey: true });
  expect(inputs).toEqual([]);
});
test("a mouse press that is dragged before it arms lets go; an armed one goes on", () => {
  const { emit, tick, phase } = onStage();
  emit("pointerdown", 10, 60);
  emit("pointermove", 60, 65);
  expect(phase()).toBe("holding");
  emit("pointermove", 280, 70);
  expect(phase()).toBe("idle");
  emit("pointerup", 500, 90);
  expect(phase()).toBe("idle");
  emit("pointerdown", 1_000, 60);
  tick(1_400);
  emit("pointermove", 1_500, 90);
  emit("pointerup", 1_600, 90);
  expect(phase()).toBe("running");
});
test("the press that brings the window forward holds nothing, on the time neither", () => {
  const { inputs, emit, time } = onStage();
  emit("focus", 1_000, 0);
  // The press is stamped when the button went down, a moment before the focus it caused.
  emit("pointerdown", 995, 60);
  emit("pointerdown", 1_005, 60, { target: time });
  expect(inputs).toEqual([]);
  emit("pointerdown", 1_400, 60);
  expect(inputs).toEqual([{ type: "press", at: 1_400 }]);
});
test("a mouse press on the ground that leaves a field or clears a selection does only that", () => {
  const field = onStage();
  field.focusField();
  field.emit("pointerdown", 10, 60);
  expect(field.inputs).toEqual([]);
  const text = onStage();
  text.select();
  text.emit("pointerdown", 10, 60);
  expect(text.inputs).toEqual([]);
  expect(text.selected()).toBe(false);
  text.emit("pointerdown", 600, 60);
  expect(text.inputs).toEqual([{ type: "press", at: 600 }]);
});
test("a pen is a timer input", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10, { pointerType: "pen" });
  emit("pointerup", 1, 20, { pointerType: "pen" });
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "release", at: 20 },
  ]);
});
test("a button other than the primary one is not a timer input", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10, { button: 2 });
  emit("pointerup", 1, 20, { button: 2 });
  expect(inputs).toEqual([]);
});
test("a new primary pointer replaces a pointer whose release was lost", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 5, 10);
  emit("pointerdown", 6, 20);
  emit("pointerup", 6, 30);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "press", at: 20 },
    { type: "release", at: 30 },
  ]);
});
test("contextmenu is prevented and the hold goes on", () => {
  // Android Chrome sends contextmenu half a second into every hold; prevented, no menu
  // opens and the release still comes.
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10);
  expect(emit("contextmenu", 1, 20).defaultPrevented).toBe(true);
  emit("pointerup", 1, 30);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "release", at: 30 },
  ]);
});
test("a context menu that cannot be prevented cancels the hold", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10);
  emit("contextmenu", 1, 20, { cancelable: false });
  emit("pointerup", 1, 30);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "cancel", at: 20 },
  ]);
});
test("unbind removes the contextmenu listener", () => {
  const { emit, unbind } = setup();
  unbind();
  expect(emit("contextmenu", 1, 20).defaultPrevented).toBe(false);
});
test("contextmenu with no touch pointer down is not prevented", () => {
  const { inputs, emit } = setup();
  expect(
    emit("contextmenu", 1, 10, { pointerType: "mouse" }).defaultPrevented,
  ).toBe(false);
  emit("pointerdown", 1, 20);
  emit("pointerup", 1, 30);
  expect(
    emit("contextmenu", 1, 40, { pointerType: "mouse" }).defaultPrevented,
  ).toBe(false);
  expect(inputs).toEqual([
    { type: "press", at: 20 },
    { type: "release", at: 30 },
  ]);
});
test("contextmenu is prevented while a touch pointer that does not time is down", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10, { target: { tagName: "BUTTON" } });
  expect(emit("contextmenu", 1, 20).defaultPrevented).toBe(true);
  emit("pointercancel", 1, 30);
  expect(emit("contextmenu", 1, 40).defaultPrevented).toBe(false);
  expect(inputs).toEqual([]);
});
test("a pointerdown inside [data-no-timer] dispatches nothing", () => {
  const { inputs, emit } = setup();
  const region = {
    tagName: "SECTION",
    hasAttribute: (name: string) => name === "data-no-timer",
    parentElement: null,
  };
  const inner = {
    tagName: "P",
    hasAttribute: () => false,
    parentElement: region,
  };
  const down = emit("pointerdown", 1, 10, { target: inner });
  emit("pointerup", 1, 20);
  expect(down.defaultPrevented).toBe(false);
  expect(inputs).toEqual([]);
});

test.each(["holding", "ready", "running"] as const)(
  "a primary pen never replaces the active finger in %s",
  (phase) => {
    for (const target of [
      null,
      { hasAttribute: (name: string) => name === "data-no-timer" },
    ]) {
      const { inputs, emit, setPhase } = setup();
      emit("pointerdown", 1, 0);
      setPhase(phase);
      emit("pointerdown", 2, 100, { pointerType: "pen", target });
      emit("pointercancel", 2, 200, { pointerType: "pen" });
      emit("pointerup", 1, 400);
      expect(inputs).toEqual([
        { type: "press", at: 0 },
        { type: "release", at: 400 },
      ]);
    }
  },
);

test('a finger times on [data-no-timer="mouse"], the scramble\'s text', () => {
  const { inputs, emit } = setup();
  const region = {
    tagName: "P",
    hasAttribute: (name: string) => name === "data-no-timer",
    getAttribute: (name: string) => (name === "data-no-timer" ? "mouse" : null),
    parentElement: null,
  };
  const down = emit("pointerdown", 1, 10, { target: region });
  expect(down.defaultPrevented).toBe(true);
  expect(emit("contextmenu", 1, 100).defaultPrevented).toBe(true);
  emit("pointerup", 1, 400);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "release", at: 400 },
  ]);
});

test("a contact begun inside [data-no-timer] keeps its context menu", () => {
  const { inputs, emit } = setup();
  const region = { hasAttribute: (name: string) => name === "data-no-timer" };
  emit("pointerdown", 1, 0, { target: { parentElement: region } });
  expect(emit("contextmenu", 1, 100).defaultPrevented).toBe(false);
  emit("pointerup", 1, 400);
  expect(inputs).toEqual([]);
});

test("a touch in a no-timer region stops a running solve", () => {
  const { inputs, emit, setPhase } = setup();
  setPhase("running");
  const target = { hasAttribute: (name: string) => name === "data-no-timer" };
  emit("pointerdown", 1, 10, { target });
  emit("pointerup", 1, 20, { target });
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "release", at: 20 },
  ]);
});

test("a mouse context menu remains available while a finger is held", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10);
  expect(
    emit("contextmenu", 9, 20, { pointerType: "mouse" }).defaultPrevented,
  ).toBe(false);
  expect(inputs).toEqual([{ type: "press", at: 10 }]);
});

// iOS Safari (and Chrome on a phone) follows a tap with a click on whatever lies under the
// finger. The controls faded while the timer runs are still there: the release that starts
// a solve could open a stat slot, and the touch that stops it could press DNF or Delete.
test("the click that follows a timing touch is swallowed", () => {
  const { emit, setPhase } = setup();
  emit("pointerdown", 1, 10);
  setPhase("ready");
  emit("pointerup", 1, 400);
  const click = emit("click", 1, 410);
  expect(click.defaultPrevented).toBe(true);
});
test("the click that follows the touch that stops a solve is swallowed", () => {
  const { emit, setPhase } = setup();
  setPhase("running");
  emit("pointerdown", 1, 1000);
  setPhase("stopped");
  emit("pointerup", 1, 1100);
  expect(emit("click", 1, 1110).defaultPrevented).toBe(true);
});
test("only one click is swallowed, and only soon after the touch", () => {
  const { emit } = setup();
  emit("pointerdown", 1, 10);
  emit("pointerup", 1, 20);
  expect(emit("click", 1, 30).defaultPrevented).toBe(true);
  expect(emit("click", 1, 40).defaultPrevented).toBe(false);
  emit("pointerdown", 1, 100);
  emit("pointerup", 1, 110);
  expect(emit("click", 1, 2000).defaultPrevented).toBe(false);
});
test("a swallowed click does not reach the listeners after it", () => {
  const { target, emit } = setup();
  const reached: number[] = [];
  target.addEventListener("click", (event) => reached.push(event.timeStamp));
  emit("pointerdown", 1, 10);
  emit("pointerup", 1, 20);
  emit("click", 1, 30);
  emit("click", 1, 40);
  expect(reached).toEqual([40]);
});
test("a tap on a control while idle keeps its click", () => {
  const { inputs, emit } = setup();
  const button = { tagName: "BUTTON" };
  emit("pointerdown", 1, 10, { target: button });
  emit("pointerup", 1, 20, { target: button });
  expect(emit("click", 1, 30, { target: button }).defaultPrevented).toBe(false);
  expect(inputs).toEqual([]);
});
test("a mouse click is never swallowed", () => {
  const { emit } = setup();
  emit("pointerdown", 1, 10, { pointerType: "mouse" });
  emit("pointerup", 1, 20, { pointerType: "mouse" });
  expect(emit("click", 1, 30).defaultPrevented).toBe(false);
});
test("a mouse click just after a swallowing touch still goes through", () => {
  const { emit } = setup();
  const button = { tagName: "BUTTON" };
  emit("pointerdown", 1, 10);
  emit("pointerup", 1, 20);
  emit("pointerdown", 2, 25, { pointerType: "mouse", target: button });
  emit("pointerup", 2, 28, { pointerType: "mouse", target: button });
  expect(emit("click", 2, 30, { pointerType: "mouse" }).defaultPrevented).toBe(
    false,
  );
});
// Seen in the iPhone app (iOS 27.2 simulator, 2026-11-26): the click a finger leaves
// behind is a PointerEvent whose pointerType is "mouse". Let through, the click after the
// release that started a solve opened the session sheet under the thumb, over the running
// clock, and the next touch closed the sheet instead of stopping.
test("the click iOS sends after a timing touch says mouse and is still swallowed", () => {
  const { inputs, emit, setPhase } = setup();
  setPhase("inspecting");
  emit("pointerdown", 1, 4_506);
  setPhase("ready");
  emit("pointerup", 1, 5_717);
  setPhase("running");
  expect(
    emit("click", 0, 5_733, { pointerType: "mouse" }).defaultPrevented,
  ).toBe(true);
  expect(inputs.map(({ type }) => type)).toEqual(["press", "release"]);
  // The stop's own click, on a control that came back under the finger.
  emit("pointerdown", 2, 9_115);
  setPhase("stopped");
  emit("pointerup", 2, 9_237);
  expect(
    emit("click", 0, 9_255, { pointerType: "mouse" }).defaultPrevented,
  ).toBe(true);
});
test("unbind removes the click listener", () => {
  const { emit, unbind } = setup();
  emit("pointerdown", 1, 10);
  emit("pointerup", 1, 20);
  unbind();
  expect(emit("click", 1, 30).defaultPrevented).toBe(false);
});

// Several fingers, with the real timer behind the binding: what a phone sees when two hands
// come down on it, a palm rests on it, or the second hand lands a moment after the first.
function withTimer(
  inspectionMs: number | null = null,
  splitNames?: string[],
  whole = false,
) {
  const target = new EventTarget();
  let state = createTimerState();
  const solves: number[] = [];
  const config = {
    holdMs: 300,
    inspectionMs,
    minSolveMs: 60,
    ...(splitNames ? { splitNames } : {}),
  };
  bindTouch(
    target,
    (input) => {
      const result = reduceTimer(state, input, config);
      state = result.state;
      for (const effect of result.effects)
        if (effect.type === "solve") solves.push(effect.timeMs);
    },
    () => state.phase,
    { whole },
  );
  let primaryDown = 0;
  const emit = (
    type: string,
    pointerId: number,
    at: number,
    fields: Record<string, unknown> = {},
  ) => {
    const event = new Event(type, { cancelable: true });
    const isPrimary = type === "pointerdown" ? primaryDown === 0 : false;
    if (type === "pointerdown") primaryDown += 1;
    if (type === "pointerup" || type === "pointercancel")
      primaryDown = Math.max(0, primaryDown - 1);
    for (const [key, value] of Object.entries({
      pointerId,
      timeStamp: at,
      pointerType: "touch",
      button: 0,
      isPrimary,
      ...fields,
    }))
      Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    return event;
  };
  return {
    target,
    emit,
    solves,
    phase: () => state.phase,
    state: () => state,
  };
}

test("two hands coming down on a running timer stop it once, at the first touch", () => {
  const { emit, solves, phase } = withTimer();
  emit("pointerdown", 1, 0);
  emit("pointerup", 1, 400);
  expect(phase()).toBe("running");
  emit("pointerdown", 2, 10_400);
  emit("pointerdown", 3, 10_404);
  expect(solves).toEqual([10_000]);
  emit("pointerup", 3, 10_500);
  emit("pointerup", 2, 10_520);
  expect(phase()).toBe("idle");
  expect(solves).toEqual([10_000]);
});

test("the second hand landing just after the first has lifted starts nothing", () => {
  for (const inspection of [null, 15_000]) {
    const { emit, solves, phase, state } = withTimer(inspection);
    // With inspection a tap starts it; without, that tap is too short to arm.
    emit("pointerdown", 1, 0);
    emit("pointerup", 1, 100);
    emit("pointerdown", 1, 1_000);
    emit("pointerup", 1, 1_400);
    expect(phase()).toBe("running");
    // One hand stops and lifts at once; the other comes down 120 ms later, and stays
    // long enough to have armed a hold.
    emit("pointerdown", 2, 9_400);
    emit("pointerup", 2, 9_430);
    const late = emit("pointerdown", 3, 9_520);
    expect(late.defaultPrevented).toBe(true);
    emit("pointerup", 3, 9_900);
    expect(solves).toEqual([8_000]);
    expect(phase()).toBe("idle");
    expect(state().inspectionStartedAt).toBe(null);
    expect(state().holdStartedAt).toBe(null);
  }
});

test("a touch well after the stop starts the next attempt as usual", () => {
  const { emit, phase } = withTimer();
  emit("pointerdown", 1, 0);
  emit("pointerup", 1, 400);
  emit("pointerdown", 1, 5_400);
  emit("pointerup", 1, 5_450);
  emit("pointerdown", 2, 6_000);
  expect(phase()).toBe("holding");
  emit("pointerup", 2, 6_400);
  expect(phase()).toBe("running");
});

test("the click of a hand that landed just after the stop is swallowed", () => {
  const { emit } = withTimer();
  emit("pointerdown", 1, 0);
  emit("pointerup", 1, 400);
  emit("pointerdown", 2, 5_400);
  emit("pointerup", 2, 5_430);
  // The timing touch's own click.
  expect(emit("click", 2, 5_440).defaultPrevented).toBe(true);
  emit("pointerdown", 3, 5_600);
  emit("pointerup", 3, 5_650);
  expect(emit("click", 3, 5_660).defaultPrevented).toBe(true);
});

test("a palm resting on the screen does not stop or restart the solve", () => {
  const { emit, solves, phase } = withTimer();
  emit("pointerdown", 1, 0);
  // A palm comes down beside the finger while it holds, and stays.
  emit("pointerdown", 9, 100);
  emit("pointerup", 1, 400);
  expect(phase()).toBe("running");
  // The palm lifts during the solve: nothing.
  emit("pointerup", 9, 3_000);
  expect(phase()).toBe("running");
  emit("pointerdown", 2, 7_400);
  expect(solves).toEqual([7_000]);
  emit("pointerup", 2, 7_450);
  expect(phase()).toBe("idle");
});

test("a third finger during the stop changes nothing", () => {
  const { emit, solves, phase } = withTimer();
  emit("pointerdown", 1, 0);
  emit("pointerup", 1, 400);
  emit("pointerdown", 2, 2_400);
  emit("pointerdown", 3, 2_410);
  emit("pointerdown", 4, 2_420);
  emit("pointerup", 2, 2_500);
  emit("pointerup", 4, 2_510);
  emit("pointerup", 3, 2_520);
  expect(solves).toEqual([2_000]);
  expect(phase()).toBe("idle");
});

test("the stop is the touch's own timestamp, not when it was handled", () => {
  const { emit, solves } = withTimer();
  emit("pointerdown", 1, 1_000.25);
  emit("pointerup", 1, 1_400.5);
  emit("pointerdown", 1, 13_734.75);
  expect(solves).toEqual([12_334]);
});

// A swipe on the time (input/swipe.ts) takes its touch from the timer: the element
// sends `swipeclaim` once the finger has moved far enough, early in a hold.
function claim(target: EventTarget, pointerId: number, at: number) {
  target.dispatchEvent(
    new CustomEvent("swipeclaim", { detail: { pointerId, at } }),
  );
}

test("a swipe that claims the touch ends the hold: the release starts nothing", () => {
  const { target, emit, phase, state } = withTimer();
  emit("pointerdown", 1, 0);
  expect(phase()).toBe("holding");
  claim(target, 1, 80);
  expect(phase()).toBe("idle");
  expect(emit("pointerup", 1, 500).defaultPrevented).toBe(true);
  expect(phase()).toBe("idle");
  expect(state().startedAt).toBe(null);
});

test("with inspection on, a claimed touch does not start inspection", () => {
  const { target, emit, phase } = withTimer(15000);
  emit("pointerdown", 1, 0);
  claim(target, 1, 60);
  emit("pointerup", 1, 200);
  expect(phase()).toBe("idle");
});

test("after a solve, a claimed touch keeps the result and swallows its click", () => {
  const { target, emit, phase, solves, state } = withTimer();
  emit("pointerdown", 1, 0);
  emit("pointerup", 1, 400);
  emit("pointerdown", 1, 3000);
  emit("pointerup", 1, 3050);
  expect(solves).toEqual([2600]);
  emit("pointerdown", 2, 5000);
  claim(target, 2, 5060);
  emit("pointerup", 2, 5300);
  expect(phase()).toBe("idle");
  expect(state().resultMs).toBe(2600);
  const click = new Event("click", { cancelable: true });
  Object.defineProperty(click, "timeStamp", { value: 5320 });
  target.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
});

test("a claim for another touch than the timing one changes nothing", () => {
  const { target, emit, phase } = withTimer();
  emit("pointerdown", 1, 0);
  claim(target, 9, 60);
  expect(phase()).toBe("holding");
  emit("pointerup", 1, 400);
  expect(phase()).toBe("running");
});

test("a control tapped just after a stop is still pressed: only timing touches go quiet", () => {
  const { inputs, emit, setPhase } = setup();
  emit("pointerdown", 1, 0);
  setPhase("running");
  emit("pointerup", 1, 400);
  emit("pointerdown", 1, 3000);
  setPhase("stopped");
  emit("pointerup", 1, 3050);
  setPhase("idle");
  // The stop's own click goes nowhere.
  emit("click", 0, 3060);
  // DNF tapped 300 ms after the stop: its touch and its click are the button's.
  const down = emit("pointerdown", 2, 3300, { target: { tagName: "BUTTON" } });
  expect(down.defaultPrevented).toBe(false);
  emit("pointerup", 2, 3360, { target: { tagName: "BUTTON" } });
  const click = emit("click", 0, 3370);
  expect(click.defaultPrevented).toBe(false);
  expect(inputs.filter((input) => input.type === "press")).toHaveLength(2);
});

test("a swipe-shaped touch from rest starts nothing, a hold that moves later still times", () => {
  const { inputs, emit, setPhase } = setup();
  setPhase("stopped");
  emit("pointerdown", 1, 1000, { clientX: 100, clientY: 100 });
  emit("pointermove", 1, 1080, { clientX: 100, clientY: 140 });
  emit("pointerup", 1, 1200, { clientX: 100, clientY: 220 });
  expect(inputs).toEqual([
    { type: "press", at: 1000 },
    { type: "cancel", at: 1080 },
  ]);
  inputs.length = 0;
  setPhase("idle");
  emit("pointerdown", 2, 3000, { clientX: 100, clientY: 100 });
  emit("pointermove", 2, 3400, { clientX: 160, clientY: 100 });
  emit("pointerup", 2, 3500, { clientX: 160, clientY: 100 });
  expect(inputs).toEqual([
    { type: "press", at: 3000 },
    { type: "release", at: 3500 },
  ]);
});

// iOS can lose a touch's end (its pointerup never reaches the window). Nothing it left
// behind may keep the next touch from the timer.
test("a swipe whose end was lost does not keep the next touch from the timer", () => {
  const { target, emit, phase } = withTimer();
  emit("pointerdown", 1, 0);
  claim(target, 1, 80);
  // No pointerup for 1. The next finger down is the only one on the glass.
  emit("pointerdown", 2, 2_000, { isPrimary: true });
  expect(phase()).toBe("holding");
  emit("pointerup", 2, 2_400);
  expect(phase()).toBe("running");
});

test("a touch on a running timer stops it whatever was left behind", () => {
  const { target, inputs, emit, setPhase } = setup();
  // A swipe that took its touch and never saw it end.
  emit("pointerdown", 1, 0);
  claim(target, 1, 80);
  inputs.length = 0;
  setPhase("running");
  emit("pointerdown", 2, 10_400, { isPrimary: false });
  expect(inputs).toEqual([{ type: "press", at: 10_400 }]);
});

test("a touch where Cancel stood stops a running timer", () => {
  const { inputs, emit, setPhase } = setup();
  const cancel = {
    tagName: "BUTTON",
    closest: (selector: string) =>
      selector === '[data-action="inspection-cancel"]' ? cancel : null,
  };
  setPhase("running");
  emit("pointerdown", 1, 5_000, { target: cancel });
  expect(inputs).toEqual([{ type: "press", at: 5_000 }]);
});

// Inspection's Cancel over the real timer: a finger on it holds the timer as anywhere else,
// and the button (screens/InspectionCancel.tsx, through input/cancel-tap.ts) takes it as a
// tap when it lets go there before the hold has armed (DESIGN.md section 7, 2026-11-27).
// React answers the button's events at the root, before the window's binding sees them;
// `windowFirst` runs them the other way round, which must end the same.
function withCancel({ windowFirst = false, holdMs = 300 } = {}) {
  const target = new EventTarget();
  let state = createTimerState();
  const effects: string[] = [];
  const solves: number[] = [];
  const config = { holdMs, inspectionMs: 15_000, minSolveMs: 60 };
  const dispatch = (input: TimerInput) => {
    const result = reduceTimer(state, input, config);
    state = result.state;
    for (const effect of result.effects)
      if (effect.type === "solve") solves.push(effect.timeMs);
      else effects.push(effect.type);
  };
  // 148 x 48 at the foot of a 390 pt wide phone.
  const box = { left: 121, right: 269, top: 740, bottom: 788 };
  const button = {
    tagName: "BUTTON",
    hasAttribute: (name: string) => name === "data-no-timer",
    getAttribute: () => "",
    closest: (selector: string) =>
      selector === '[data-action="inspection-cancel"]' ? button : null,
  };
  const stage = { tagName: "MAIN", closest: () => null };
  const tap = createCancelTap();
  const answer = (event: Event) => {
    const pointer = event as PointerEvent;
    if (pointer.target !== (button as unknown as EventTarget)) return;
    const inside = () =>
      pointer.clientX >= box.left &&
      pointer.clientX <= box.right &&
      pointer.clientY >= box.top &&
      pointer.clientY <= box.bottom;
    if (event.type === "pointerdown") tap.down(pointer);
    else if (event.type === "pointermove") tap.move(pointer, inside);
    else if (event.type === "pointercancel") tap.end(pointer);
    else if (tap.up(pointer, holdMs, inside))
      dispatch({ type: "cancel", at: pointer.timeStamp });
  };
  const types = ["pointerdown", "pointermove", "pointerup", "pointercancel"];
  const listen = () => {
    for (const type of types) target.addEventListener(type, answer);
  };
  if (!windowFirst) listen();
  bindTouch(target, dispatch, () => state.phase, { holdMs: () => holdMs });
  if (windowFirst) listen();
  const down = new Set<number>();
  // `on`: the button (captured from here on, as the button captures its finger) or the
  // stage. Inside the button's box unless `x` says otherwise.
  const emit = (
    type: string,
    pointerId: number,
    at: number,
    on: "button" | "stage",
    fields: Record<string, unknown> = {},
  ) => {
    const event = new Event(type, { cancelable: true });
    const isPrimary = type === "pointerdown" ? down.size === 0 : false;
    if (type === "pointerdown") down.add(pointerId);
    if (type === "pointerup" || type === "pointercancel")
      down.delete(pointerId);
    for (const [key, value] of Object.entries({
      pointerId,
      timeStamp: at,
      pointerType: "touch",
      button: 0,
      isPrimary,
      target: on === "button" ? button : stage,
      clientX: 195,
      clientY: on === "button" ? 764 : 420,
      ...fields,
    }))
      Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    return event;
  };
  const click = (at: number) => {
    const event = new Event("click", { cancelable: true });
    for (const [key, value] of Object.entries({
      timeStamp: at,
      pointerType: "mouse",
    }))
      Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    return event;
  };
  // Inspection from a tap on the stage, begun at 100.
  emit("pointerdown", 9, 0, "stage");
  emit("pointerup", 9, 100, "stage");
  return {
    emit,
    click,
    tick: (at: number) => dispatch({ type: "tick", at }),
    effects,
    solves,
    state: () => state,
  };
}

test("a tap on Cancel ends inspection, and its click goes nowhere", () => {
  for (const windowFirst of [false, true]) {
    const { emit, click, effects, state } = withCancel({ windowFirst });
    expect(state().phase).toBe("inspecting");
    expect(emit("pointerdown", 1, 2_000, "button").defaultPrevented).toBe(
      false,
    );
    expect(state().phase).toBe("holding");
    emit("pointerup", 1, 2_120, "button");
    expect(state().phase).toBe("idle");
    expect(state().inspectionStartedAt).toBe(null);
    expect(effects).toEqual(["inspectionStarted", "inspectionCancelled"]);
    // The click iOS leaves where the button stood, now gone.
    expect(click(2_130).defaultPrevented).toBe(true);
  }
});

test("a hold on Cancel arms the timer as anywhere else, and its release starts the solve", () => {
  for (const windowFirst of [false, true]) {
    const { emit, click, tick, effects, solves, state } = withCancel({
      windowFirst,
    });
    emit("pointerdown", 1, 2_000, "button");
    tick(2_150);
    expect(state().phase).toBe("holding");
    tick(2_300);
    expect(state().phase).toBe("ready");
    // The count runs on through the hold.
    expect(state().inspectionStartedAt).toBe(100);
    emit("pointerup", 1, 2_400, "button");
    expect(state().phase).toBe("running");
    expect(state().startedAt).toBe(2_400);
    expect(state().inspectionMs).toBe(2_300);
    expect(effects).toEqual(["inspectionStarted"]);
    // The release brings no click to what lay under the button.
    expect(click(2_410).defaultPrevented).toBe(true);
    emit("pointerdown", 2, 9_400, "stage");
    expect(solves).toEqual([7_000]);
  }
});

test("on Cancel, a release just before the hold time cancels and one at it starts", () => {
  const early = withCancel();
  early.emit("pointerdown", 1, 2_000, "button");
  early.emit("pointerup", 1, 2_299.9, "button");
  expect(early.state().phase).toBe("idle");
  expect(early.effects.at(-1)).toBe("inspectionCancelled");
  const armed = withCancel();
  armed.emit("pointerdown", 1, 2_000, "button");
  armed.emit("pointerup", 1, 2_300, "button");
  expect(armed.state().phase).toBe("running");
  expect(armed.effects).not.toContain("inspectionCancelled");
  // The person's own hold time, not a fixed one.
  const long = withCancel({ holdMs: 700 });
  long.emit("pointerdown", 1, 2_000, "button");
  long.emit("pointerup", 1, 2_550, "button");
  expect(long.state().phase).toBe("idle");
  expect(long.effects.at(-1)).toBe("inspectionCancelled");
});

test("with a hold time of 0, Cancel is a plain button: a tap cancels, a hold never times", () => {
  for (const windowFirst of [false, true]) {
    const tap = withCancel({ windowFirst, holdMs: 0 });
    tap.emit("pointerdown", 1, 2_000, "button");
    expect(tap.state().phase).toBe("inspecting");
    tap.emit("pointerup", 1, 2_080, "button");
    expect(tap.state().phase).toBe("idle");
    expect(tap.effects.at(-1)).toBe("inspectionCancelled");
    expect(tap.solves).toEqual([]);
    const hold = withCancel({ windowFirst, holdMs: 0 });
    hold.emit("pointerdown", 1, 2_000, "button");
    hold.tick(3_000);
    hold.emit("pointerup", 1, 3_000, "button");
    expect(hold.state().phase).toBe("idle");
    expect(hold.state().startedAt).toBe(null);
    expect(hold.effects.at(-1)).toBe("inspectionCancelled");
    // Elsewhere on the stage a touch still arms at once.
    const stage = withCancel({ windowFirst, holdMs: 0 });
    stage.emit("pointerdown", 1, 2_000, "stage");
    expect(stage.state().phase).toBe("ready");
  }
});

test("a finger that slides off Cancel before arming is a hold like any other", () => {
  // Let go off the button: a hold let go early, inspection goes on.
  const off = withCancel();
  off.emit("pointerdown", 1, 2_000, "button");
  off.emit("pointermove", 1, 2_080, "button", { clientY: 700 });
  off.emit("pointerup", 1, 2_150, "button", { clientY: 700 });
  expect(off.state().phase).toBe("inspecting");
  expect(off.effects).not.toContain("inspectionCancelled");
  // Back on the button before letting go: still not a tap.
  const back = withCancel();
  back.emit("pointerdown", 1, 2_000, "button");
  back.emit("pointermove", 1, 2_060, "button", { clientX: 300 });
  back.emit("pointermove", 1, 2_120, "button");
  back.emit("pointerup", 1, 2_200, "button");
  expect(back.state().phase).toBe("inspecting");
  expect(back.effects).not.toContain("inspectionCancelled");
  // Held on until armed: its release starts the solve.
  const held = withCancel();
  held.emit("pointerdown", 1, 2_000, "button");
  held.emit("pointermove", 1, 2_100, "button", { clientY: 600 });
  held.emit("pointerup", 1, 2_500, "button", { clientY: 600 });
  expect(held.state().phase).toBe("running");
});

test("a second finger on Cancel neither cancels nor times: the first one's hold goes on", () => {
  for (const windowFirst of [false, true]) {
    const { emit, tick, effects, state } = withCancel({ windowFirst });
    emit("pointerdown", 1, 2_000, "stage");
    // A tap with the other hand while the hold has not armed.
    emit("pointerdown", 2, 2_100, "button");
    emit("pointerup", 2, 2_160, "button");
    expect(state().phase).toBe("holding");
    tick(2_300);
    // And once it has, on the faded button.
    emit("pointerdown", 3, 2_350, "button");
    emit("pointerup", 3, 2_380, "button");
    expect(state().phase).toBe("ready");
    emit("pointerup", 1, 2_400, "stage");
    expect(state().phase).toBe("running");
    expect(effects).not.toContain("inspectionCancelled");
  }
  // Two hands down to start, the one on Cancel last and up first: the start still comes.
  const { emit, state } = withCancel();
  emit("pointerdown", 1, 2_000, "stage");
  emit("pointerdown", 2, 2_250, "button");
  emit("pointerup", 2, 2_390, "button");
  emit("pointerup", 1, 2_400, "stage");
  expect(state().phase).toBe("running");
});

test("a finger that lands on Cancel first is the timer's; a second one beside it changes nothing", () => {
  const early = withCancel();
  early.emit("pointerdown", 1, 2_000, "button");
  early.emit("pointerdown", 2, 2_050, "stage");
  early.emit("pointerup", 1, 2_150, "button");
  expect(early.state().phase).toBe("idle");
  expect(early.effects.at(-1)).toBe("inspectionCancelled");
  early.emit("pointerup", 2, 2_500, "stage");
  expect(early.state().phase).toBe("idle");
  const armed = withCancel();
  armed.emit("pointerdown", 1, 2_000, "button");
  armed.emit("pointerdown", 2, 2_050, "stage");
  armed.emit("pointerup", 2, 2_200, "stage");
  expect(armed.state().phase).toBe("holding");
  armed.emit("pointerup", 1, 2_400, "button");
  expect(armed.state().phase).toBe("running");
});

test("a hold on Cancel keeps the long press's menu away", () => {
  const { emit, state } = withCancel();
  emit("pointerdown", 1, 2_000, "button");
  expect(emit("contextmenu", 1, 2_500, "button").defaultPrevented).toBe(true);
  emit("pointerup", 1, 2_600, "button");
  expect(state().phase).toBe("running");
});

function lift(target: EventTarget, type: string, at: number, touches = 0) {
  const event = new Event(type);
  Object.defineProperty(event, "timeStamp", { value: at });
  Object.defineProperty(event, "touches", { value: { length: touches } });
  target.dispatchEvent(event);
}

test("the last finger leaving the glass lets go of a hold whose pointerup was lost", () => {
  const { target, emit, phase, state } = withTimer(15_000);
  emit("pointerdown", 1, 0);
  emit("pointerup", 1, 100);
  expect(phase()).toBe("inspecting");
  emit("pointerdown", 2, 1_000);
  // Another finger is still down: nothing ends.
  lift(target, "touchend", 1_200, 1);
  expect(phase()).toBe("holding");
  lift(target, "touchend", 1_500);
  expect(phase()).toBe("running");
  expect(state().startedAt).toBe(1_500);
  // The click that follows goes nowhere, and a late pointerup changes nothing.
  expect(emit("click", 0, 1_510).defaultPrevented).toBe(true);
  emit("pointerup", 2, 1_500);
  expect(phase()).toBe("running");
});

test("a pointerup followed by its touchend is one release", () => {
  const { target, inputs, emit } = setup();
  emit("pointerdown", 1, 10);
  emit("pointerup", 1, 20);
  lift(target, "touchend", 20);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "release", at: 20 },
  ]);
});

test("a cancelled touch with no pointercancel cancels the hold", () => {
  const { target, inputs, emit } = setup();
  emit("pointerdown", 1, 10);
  lift(target, "touchcancel", 300);
  expect(inputs).toEqual([
    { type: "press", at: 10 },
    { type: "cancel", at: 300 },
  ]);
});

test("the last finger leaving frees a swipe and a quiet touch that lost their end", () => {
  const { target, emit, phase } = withTimer();
  emit("pointerdown", 1, 0);
  claim(target, 1, 80);
  lift(target, "touchend", 300);
  // A second finger would be kept quiet while the swipe owned the first.
  emit("pointerdown", 2, 2_000, { isPrimary: false });
  expect(phase()).toBe("holding");
});

test("a mouse's hold is not ended by a finger leaving", () => {
  const { target, inputs } = setup();
  const unbind = bindTouch(
    target,
    (input) => inputs.push(input),
    () => "idle",
    { mouseOn: "output" },
  );
  const time = {
    closest: (selector: string) => (selector === "output" ? time : null),
  };
  const down = new Event("pointerdown", { cancelable: true });
  for (const [key, value] of Object.entries({
    pointerId: 9,
    timeStamp: 10,
    pointerType: "mouse",
    button: 0,
    isPrimary: true,
    target: time,
  }))
    Object.defineProperty(down, key, { value });
  target.dispatchEvent(down);
  inputs.length = 0;
  lift(target, "touchend", 50);
  expect(inputs).toEqual([]);
  unbind();
});

// ---- a finger on a move of the scramble looks at it (DESIGN.md section 18a) ----

test("a finger on a move holds nothing: no press, no release, and its click is its own", () => {
  const { inputs, emit } = setup();
  expect(emit("pointerdown", 1, 10, { look: true }).defaultPrevented).toBe(
    false,
  );
  emit("pointermove", 1, 400, { clientX: 80, clientY: 0 });
  emit("pointerup", 1, 900);
  expect(emit("click", 1, 910).defaultPrevented).toBe(false);
  expect(inputs).toEqual([]);
});

test("after a look the next touch on the ground times as ever", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10, { look: true });
  emit("pointerup", 1, 300);
  emit("pointerdown", 2, 400);
  emit("pointerup", 2, 800);
  expect(inputs).toEqual([
    { type: "press", at: 400 },
    { type: "release", at: 800 },
  ]);
});

test("two hands down, the first on a move: the second times, and the first's lift changes nothing", () => {
  const { inputs, emit, setPhase } = setup();
  emit("pointerdown", 1, 10, { look: true });
  emit("pointerdown", 2, 60, { isPrimary: false });
  setPhase("holding");
  emit("pointerup", 1, 500);
  expect(inputs).toEqual([{ type: "press", at: 60 }]);
  emit("pointerup", 2, 600);
  expect(inputs).toEqual([
    { type: "press", at: 60 },
    { type: "release", at: 600 },
  ]);
});

test("while the clock runs a touch on a move stops it like any other", () => {
  const { inputs, emit, setPhase } = setup();
  setPhase("running");
  emit("pointerdown", 1, 10, { look: true });
  expect(inputs).toEqual([{ type: "press", at: 10 }]);
});

test("a look's long press opens no menu, and a lost end leaves nothing behind", () => {
  const { inputs, emit } = setup();
  emit("pointerdown", 1, 10, { look: true });
  expect(emit("contextmenu", 1, 520).defaultPrevented).toBe(true);
  // Its end never came; the next touch starts clean and times.
  emit("pointerdown", 2, 2000);
  emit("pointerup", 2, 2400);
  expect(inputs).toEqual([
    { type: "press", at: 2000 },
    { type: "release", at: 2400 },
  ]);
});

test.each(["pointercancel", "touchcancel", "contextmenu"])(
  "%s after a split preserves both parts and one result",
  (type) => {
    const { emit, solves, state } = withTimer(null, ["A", "B"]);
    emit("pointerdown", 1, 0);
    emit("pointerup", 1, 400);
    emit("pointerdown", 2, 1400);
    emit(type, 2, 1410, { touches: [], cancelable: false });
    emit("pointerdown", 3, 3400);
    expect(solves).toEqual([3000]);
    expect(state().splits).toEqual([
      { name: "A", durationMs: 1000 },
      { name: "B", durationMs: 2000 },
    ]);
  },
);

test("a confirmed control tap does not need the previous timing click to arrive", () => {
  const { emit } = setup();
  emit("pointerdown", 1, 100);
  emit("pointerup", 1, 500);
  const target = { tagName: "BUTTON" };
  emit("pointerdown", 2, 950, { target });
  emit("pointerup", 2, 970, { target });
  expect(emit("click", 2, 971, { target }).defaultPrevented).toBe(false);
});
test("assistive clicks are never the trailing touch click", () => {
  const { emit } = setup();
  emit("pointerdown", 1, 100);
  emit("pointerup", 1, 500);
  expect(emit("click", 0, 510, { detail: 0 }).defaultPrevented).toBe(false);
});

test("a finger that lands sliding during inspection still arms, and a quick slide starts nothing", () => {
  const { emit, phase } = withTimer(15000);
  emit("pointerdown", 1, 100);
  emit("pointerup", 1, 200);
  emit("pointerdown", 2, 500, { clientX: 40, clientY: 20 });
  emit("pointermove", 2, 550, { clientX: 120, clientY: 20 });
  emit("pointerup", 2, 700);
  expect(phase()).toBe("inspecting");
  emit("pointerdown", 3, 1000, { clientX: 40, clientY: 80 });
  emit("pointermove", 3, 1060, { clientX: 40, clientY: 40 });
  emit("pointerup", 3, 1400);
  expect(phase()).toBe("running");
});
test("a lost capture before release cannot start a solve", () => {
  const { emit, phase } = withTimer();
  emit("pointerdown", 1, 100);
  emit("lostpointercapture", 1, 120);
  emit("pointerup", 1, 600);
  expect(phase()).toBe("idle");
});

test("the other palm cannot hit a button 90ms after stopping", () => {
  const { emit } = withTimer();
  emit("pointerdown", 1, 100);
  emit("pointerup", 1, 500);
  emit("pointerdown", 2, 3500);
  emit("pointerup", 2, 3510);
  emit("click", 2, 3520);
  const target = { tagName: "BUTTON" };
  emit("pointerdown", 3, 3590, { target });
  emit("pointerup", 3, 3610, { target });
  expect(emit("click", 3, 3611, { target }).defaultPrevented).toBe(true);
});

test("during inspection a finger where a control stands at rest holds the timer, and its click goes nowhere", () => {
  const { emit, phase } = withTimer(15000, undefined, true);
  emit("pointerdown", 1, 100);
  emit("pointerup", 1, 200);
  const target = { tagName: "BUTTON", closest: () => null };
  emit("pointerdown", 2, 1000, { target });
  emit("pointerup", 2, 1100, { target });
  expect(phase()).toBe("inspecting");
  expect(emit("click", 2, 1101, { target }).defaultPrevented).toBe(true);
  emit("pointerdown", 3, 2000, { target });
  emit("pointerup", 3, 2400, { target });
  expect(phase()).toBe("running");
  expect(emit("click", 3, 2401, { target }).defaultPrevented).toBe(true);
});
test("a control of the attempt itself keeps its press during inspection", () => {
  const { emit, phase } = withTimer(15000, undefined, true);
  emit("pointerdown", 1, 100);
  emit("pointerup", 1, 200);
  const target = {
    tagName: "BUTTON",
    closest: (selector: string) =>
      selector === "[data-attempt-control]" ? {} : null,
  };
  emit("pointerdown", 2, 1000, { target });
  emit("pointerup", 2, 1400, { target });
  expect(phase()).toBe("inspecting");
  expect(emit("click", 2, 1401, { target }).defaultPrevented).toBe(false);
});
test("a press on a control that the other hand's attempt overtook does nothing", () => {
  const { emit, phase } = withTimer(15000, undefined, true);
  const target = { tagName: "BUTTON", closest: () => null };
  emit("pointerdown", 1, 100, { target });
  emit("pointerdown", 2, 150, { isPrimary: false });
  emit("pointerup", 2, 250, { isPrimary: false });
  expect(phase()).toBe("inspecting");
  emit("pointerup", 1, 900, { target });
  expect(emit("click", 1, 901, { target }).defaultPrevented).toBe(true);
});
test("the other hand, late after a stop, opens nothing; a penalty meant then is set", () => {
  for (const [opens, taken] of [
    // A menu over the timer, or another of the app's places in the rail.
    ["[aria-haspopup]", true],
    ["[data-place]", true],
    [null, false],
  ] as const) {
    const { emit } = withTimer();
    emit("pointerdown", 1, 100);
    emit("pointerup", 1, 500);
    emit("pointerdown", 2, 3500);
    emit("pointerup", 2, 3510);
    emit("click", 2, 3520);
    const target = {
      tagName: "BUTTON",
      closest: (selector: string) =>
        opens && selector.split(", ").includes(opens) ? {} : null,
    };
    emit("pointerdown", 3, 3800, { target });
    emit("pointerup", 3, 3850, { target });
    expect(emit("click", 3, 3851, { target }).defaultPrevented).toBe(taken);
  }
});
test("a trainer keeps its own buttons during inspection", () => {
  const { emit, phase } = withTimer(15000);
  emit("pointerdown", 1, 100);
  emit("pointerup", 1, 200);
  const target = { tagName: "BUTTON", closest: () => null };
  emit("pointerdown", 2, 1000, { target });
  emit("pointerup", 2, 1400, { target });
  expect(phase()).toBe("inspecting");
  expect(emit("click", 2, 1401, { target }).defaultPrevented).toBe(false);
});

/** A button of the timer's screen, as `closest` finds it. */
const plate = (own: string) => ({
  tagName: "BUTTON",
  closest: (selector: string) => (selector.includes(own) ? {} : null),
});

/** A solve of 2 s that a finger stops at `at`, and lifts `stay` ms later. */
function stopAt(
  { emit, phase }: ReturnType<typeof withTimer>,
  at: number,
  stay: number,
) {
  emit("pointerdown", 1, at - 3000);
  emit("pointerup", 1, at - 2000);
  expect(phase()).toBe("running");
  emit("pointerdown", 1, at);
  emit("pointerup", 1, at + stay);
  expect(phase()).toBe("idle");
}

test.each([60, 250, 600, 1500])(
  "for a second after the finger that stopped has lifted (%i ms) a touch where it lay begins the next attempt",
  (stay) => {
    for (const own of [
      '[data-action="solve-show"]',
      '[data-part="stats"]',
      '[data-action="session-switch"]',
      "[data-phone-nav] a",
      '[data-part="rail"] a',
      '[data-action="picture-enlarge"]',
    ]) {
      const timer = withTimer(null, undefined, true);
      const { emit, phase } = timer;
      const target = plate(own);
      stopAt(timer, 10_000, stay);
      const back = 10_000 + stay + 950;
      emit("pointerdown", 1, back, { target });
      expect(phase(), own).toBe("holding");
      emit("pointerup", 1, back + 60, { target });
      expect(
        emit("click", 1, back + 70, { target }).defaultPrevented,
        own,
      ).toBe(true);
      // Later than that it is a control again.
      const late = 20_000;
      stopAt(timer, late, stay);
      emit("pointerdown", 1, late + stay + 1050, { target });
      emit("pointerup", 1, late + stay + 1110, { target });
      expect(phase(), own).toBe("idle");
      expect(
        emit("click", 1, late + stay + 1120, { target }).defaultPrevented,
        own,
      ).toBe(false);
    }
  },
);

test("half a second after a stop the times are the timer's while Undo and the penalties stay live", () => {
  const timer = withTimer(null, undefined, true);
  const { emit, phase } = timer;
  stopAt(timer, 10_000, 250);
  for (const [own, at, live] of [
    ['[data-action="undo-delete"]', 10_300, true],
    ['[data-action="plus2"]', 10_500, true],
    ['[data-action="solve-show"]', 10_750, false],
    ['[data-action="undo-delete"]', 10_900, true],
  ] as const) {
    const target = plate(own);
    emit("pointerdown", 1, at, { target });
    expect(phase(), `${own} at ${at}`).toBe(live ? "idle" : "holding");
    emit("pointerup", 1, at + 60, { target });
    expect(
      emit("click", 1, at + 70, { target }).defaultPrevented,
      `${own} at ${at}`,
    ).toBe(!live);
  }
});

test("a stop no finger made, or one a split goes on after, leaves the times as they are", () => {
  const target = plate('[data-action="solve-show"]');
  const { inputs, emit, setPhase } = setup();
  // A key, a cube or a timer stopped it: nothing came through here.
  setPhase("running");
  setPhase("stopped");
  emit("pointerdown", 1, 500, { target });
  emit("pointerup", 1, 560, { target });
  expect(inputs).toEqual([]);
  const split = withTimer(null, ["Cross", "F2L"], true);
  split.emit("pointerdown", 1, 7000);
  split.emit("pointerup", 1, 8000);
  split.emit("pointerdown", 1, 9000);
  split.emit("pointerup", 1, 9100);
  expect(split.phase()).toBe("running");
  expect(justStopped(9200)).toBe(false);
});

test("a hold whose end never came lets go as the next finger lands on a control", () => {
  const { emit, state, phase } = withTimer(null, undefined, true);
  emit("pointerdown", 1, 1000);
  expect(phase()).toBe("holding");
  const target = plate('[data-action="session-switch"]');
  emit("pointerdown", 2, 5000, { target, isPrimary: true });
  expect(phase()).toBe("idle");
  expect(state().holdStartedAt).toBeNull();
  emit("pointerup", 2, 5060, { target });
  expect(phase()).toBe("idle");
  expect(emit("click", 2, 5070, { target }).defaultPrevented).toBe(false);
});

test("two thumbs stop together and the second lifts later: its place is the timer's a second from there", () => {
  const { emit, phase } = withTimer(null, undefined, true);
  emit("pointerdown", 1, 0);
  emit("pointerup", 1, 400);
  emit("pointerdown", 1, 10_000);
  emit("pointerdown", 2, 10_030);
  emit("pointerup", 1, 10_100);
  emit("pointerup", 2, 10_900);
  const target = plate('[data-action="solve-show"]');
  emit("pointerdown", 1, 11_700, { target });
  expect(phase()).toBe("holding");
  emit("pointerup", 1, 11_760, { target });
  expect(emit("click", 1, 11_770, { target }).defaultPrevented).toBe(true);
});

test("a mouse has no other hand: right after its stop a control takes its press", () => {
  const target = new EventTarget();
  let phase: TimerPhase = "running";
  bindTouch(
    target,
    (input) => {
      if (input.type === "press") phase = "stopped";
    },
    () => phase,
    { mouseOn: "main", whole: true },
  );
  const emit = (type: string, at: number, control = false) => {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries({
      pointerId: 1,
      timeStamp: at,
      pointerType: "mouse",
      button: 0,
      detail: 1,
      isPrimary: true,
      ...(control ? { target: plate('[data-action="solve-delete"]') } : {}),
    }))
      Object.defineProperty(event, key, { value });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  emit("pointerdown", 1000);
  expect(phase).toBe("stopped");
  emit("pointerup", 1040);
  expect(emit("pointerdown", 1100, true)).toBe(false);
  emit("pointerup", 1140, true);
  expect(emit("click", 1141, true)).toBe(false);
});

test("a stop whose finger lifted unheard does not cost the next press", () => {
  const { inputs, emit, setPhase } = setup();
  setPhase("running");
  emit("pointerdown", 1, 1000);
  setPhase("stopped");
  // Neither a pointerup nor a touchend came for it.
  emit("pointerdown", 2, 5000);
  expect(inputs).toEqual([
    { type: "press", at: 1000 },
    { type: "release", at: 5000 },
    { type: "press", at: 5000 },
  ]);
});
