import { beforeEach, expect, test, vi } from "vitest";
import { closeOnBack } from "./back-field";

/**
 * A page of one field and one link, over a history whose steps back arrive later, as the
 * browser's do. A link pressed changes the address at once.
 */
class Node extends EventTarget {
  parentElement: Node | null = null;
  isConnected = true;
  constructor(
    readonly tagName: string,
    readonly href: string | null = null,
  ) {
    super();
  }
  closest(selector: string) {
    return selector.startsWith("a[") && this.href !== null ? this : null;
  }
  getAttribute(name: string) {
    return name === "href" ? this.href : null;
  }
  hasAttribute() {
    return false;
  }
}

function page() {
  const entries: { hash: string; state: unknown }[] = [
    { hash: "#/trainers", state: null },
    { hash: "#/trainers/all", state: { at: 2 } },
  ];
  let index = 1;
  const backs: (() => void)[] = [];
  const win = new EventTarget() as unknown as Window;
  const document = new EventTarget() as unknown as Document & {
    activeElement: unknown;
  };
  Object.assign(document, { activeElement: null, hasFocus: () => true });
  Object.assign(win, {
    document,
    setTimeout,
    location: {
      get hash() {
        return entries[index]?.hash ?? "";
      },
      set hash(to: string) {
        entries.splice(index + 1);
        entries.push({ hash: to, state: null });
        index = entries.length - 1;
      },
    },
    history: {
      get state() {
        return entries[index]?.state;
      },
      pushState(state: unknown) {
        entries.splice(index + 1);
        entries.push({ hash: entries[index]?.hash ?? "", state });
        index = entries.length - 1;
      },
      back() {
        backs.push(() => {
          index = Math.max(0, index - 1);
          win.dispatchEvent(new Event("popstate"));
        });
      },
    },
  });
  const field = new Node("INPUT");
  const link = new Node("A", "#/train/zbll/learn");
  /** An event as the browser sends it down: through the window, then to its element. */
  const send = (target: Node, event: Event) => {
    Object.defineProperty(event, "target", { value: target });
    win.dispatchEvent(event);
    if (event.type.startsWith("focus")) document.dispatchEvent(event);
    if (event.type === "click" && !event.defaultPrevented && target.href)
      win.location.hash = target.href;
  };
  link.dispatchEvent = (event) => {
    send(link, event);
    return true;
  };
  const of = (type: string, relatedTarget: unknown = null) =>
    Object.assign(new Event(type, { cancelable: true }), {
      relatedTarget,
      button: 0,
    });
  return {
    win,
    focus() {
      Object.assign(document, { activeElement: field });
      send(field, of("focusin"));
    },
    blur() {
      Object.assign(document, { activeElement: null });
      send(field, of("focusout"));
    },
    click: () => send(link, of("click")),
    backs,
    /** Every step back asked for so far arrives. */
    arrive() {
      for (const go of backs.splice(0)) go();
    },
    entries: () => entries.map((entry) => entry.hash),
    here: () => win.location.hash,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "MouseEvent",
    class extends Event {
      button = 0;
    },
  );
});

test("a link pressed as the field lets go is followed, and nothing of the field stays behind", () => {
  // The field lets go on the way down and the click comes with the step back still on its way.
  const slow = page();
  closeOnBack(slow.win);
  slow.focus();
  expect(slow.entries()).toHaveLength(3);
  slow.blur();
  vi.runAllTimers();
  slow.click();
  slow.arrive();
  vi.runAllTimers();
  expect(slow.here()).toBe("#/train/zbll/learn");
  expect(slow.entries()).toEqual([
    "#/trainers",
    "#/trainers/all",
    "#/train/zbll/learn",
  ]);

  // The two in one touch, and a key pressed in the field that presses the link for it.
  for (const lets of [true, false]) {
    const fast = page();
    closeOnBack(fast.win);
    fast.focus();
    if (lets) fast.blur();
    fast.click();
    vi.runAllTimers();
    fast.arrive();
    vi.runAllTimers();
    fast.arrive();
    expect(fast.here()).toBe("#/train/zbll/learn");
    expect(fast.entries()).toEqual([
      "#/trainers",
      "#/trainers/all",
      "#/train/zbll/learn",
    ]);
  }
});

test("a field left for the page takes its entry off, and Back takes it with the field", () => {
  const left = page();
  closeOnBack(left.win);
  left.focus();
  left.blur();
  vi.runAllTimers();
  left.arrive();
  expect(left.here()).toBe("#/trainers/all");
  // No entry of it: a link is the browser's own again.
  left.click();
  expect(left.backs).toHaveLength(0);
  expect(left.here()).toBe("#/train/zbll/learn");
});
