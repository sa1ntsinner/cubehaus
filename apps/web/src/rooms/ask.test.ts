import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  focusControl,
  installFocusIntent,
  resetFocusIntent,
  strayControl,
} from "../input/focus-intent";
import { backTo } from "./Ask";

/** As much of a page as whose Space it is asks for: buttons, and the focus between them. */
class Button extends EventTarget {
  isConnected = true;
  constructor(readonly ownerDocument: Page) {
    super();
  }
  closest(selector: string) {
    return selector.startsWith("button") ? this : null;
  }
  contains(other: unknown) {
    return other === this;
  }
  toggleAttribute() {}
  removeAttribute() {}
  focus() {
    const from = this.ownerDocument.activeElement;
    if (from === this) return;
    this.ownerDocument.activeElement = this;
    this.ownerDocument.say("focusin", this, { relatedTarget: from });
  }
}
class Page extends EventTarget {
  readonly documentElement = {
    toggleAttribute: vi.fn(),
    removeAttribute: vi.fn(),
  };
  activeElement: Button | null = null;
  say(type: string, target: Button, more: object = {}) {
    const event = new Event(type);
    Object.defineProperty(event, "target", { value: target });
    this.dispatchEvent(Object.assign(event, more));
  }
  /** A click as Chromium has it: the press, then the focus. */
  click(button: Button) {
    this.say("pointerdown", button);
    button.focus();
  }
}

let remove = () => {};
beforeEach(() => {
  vi.stubGlobal("Element", Button);
  vi.stubGlobal("HTMLElement", Button);
});
afterEach(() => {
  remove();
  resetFocusIntent();
  vi.unstubAllGlobals();
});

it("Cancel clicked, Space is the timer's and not the button's that asked", () => {
  const page = new Page();
  remove = installFocusIntent(page as unknown as Document);
  const dnf = new Button(page);
  const cancel = new Button(page);
  page.click(dnf);
  expect(strayControl(dnf)).toBe(dnf);
  // The question opens with the hand on Cancel, whose keys are its own.
  focusControl(cancel as unknown as HTMLElement);
  expect(strayControl(cancel)).toBeNull();
  page.click(cancel);
  backTo(dnf as unknown as Element);
  expect(page.activeElement).toBe(dnf);
  expect(strayControl(dnf)).toBe(dnf);
});

it("Cancelled, a button the keyboard had walked to is still the keyboard's", () => {
  const page = new Page();
  remove = installFocusIntent(page as unknown as Document);
  const dnf = new Button(page);
  const cancel = new Button(page);
  dnf.focus();
  expect(strayControl(dnf)).toBeNull();
  focusControl(cancel as unknown as HTMLElement);
  backTo(dnf as unknown as Element, true);
  expect(page.activeElement).toBe(dnf);
  expect(strayControl(dnf)).toBeNull();
});
it("the ring follows a key and goes away on a pointer press", () => {
  const page = new Page();
  remove = installFocusIntent(page as unknown as Document);
  const button = new Button(page);
  page.say("keydown", button, { key: "Tab" });
  expect(page.documentElement.toggleAttribute).toHaveBeenCalledWith(
    "data-focus-keys",
    true,
  );
  page.click(button);
  expect(page.documentElement.removeAttribute).toHaveBeenCalledWith(
    "data-focus-keys",
  );
});
