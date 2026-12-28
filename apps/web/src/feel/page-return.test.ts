import { expect, test, vi } from "vitest";
import { RENAMED, renameAddress } from "../navigation";
import { installPageReturn } from "./page-return";

/** A window with an address, a scroll and frames that run when told. */
function page(hash: string) {
  const heard = new EventTarget();
  const frames: FrameRequestCallback[] = [];
  const win = Object.assign(heard, {
    location: { hash },
    scrollY: 0,
    document: {
      scrollingElement: { scrollHeight: 5000, clientHeight: 800 },
      querySelector: () => null,
    },
    performance: { now: () => 0 },
    requestAnimationFrame: (run: FrameRequestCallback) => frames.push(run),
    cancelAnimationFrame: vi.fn(() => frames.splice(0)),
    scrollTo: ({ top }: { top: number }) => {
      win.scrollY = top;
    },
  });
  installPageReturn(win as unknown as Window);
  return {
    win,
    scroll(to: number) {
      win.scrollY = to;
      win.dispatchEvent(new Event("scroll"));
    },
    pop: (state: unknown) =>
      win.dispatchEvent(Object.assign(new Event("popstate"), { state })),
    frame: () => frames.shift()?.(1000),
  };
}

test("a scroll told between the change of address and its event is no place on the new one", () => {
  const { win, scroll, pop, frame } = page("#/list");
  // The last scroll is told of when the link has changed the address already.
  win.location.hash = "#/case";
  scroll(600);
  pop(null);
  scroll(0);
  // Going back, the browser scrolls before it says so.
  win.location.hash = "#/list";
  scroll(386);
  pop({});
  frame();
  expect(win.scrollY).toBe(600);
});

test("a level the app opens itself leaves the place under it as it stood", () => {
  const { win, scroll, pop, frame } = page("#/list");
  win.scrollY = 600;
  win.location.hash = "#/list/group";
  win.dispatchEvent(new Event("hashchange"));
  scroll(0);
  win.location.hash = "#/list";
  pop({});
  frame();
  expect(win.scrollY).toBe(600);
});

test("a place under an address that was renamed in silence is found again", () => {
  const { win, scroll, pop, frame } = page("#/settings/account/google");
  win.location.hash = "#/settings/account";
  win.dispatchEvent(new Event(RENAMED));
  scroll(600);
  win.location.hash = "#/profile";
  pop(null);
  scroll(0);
  win.location.hash = "#/settings/account";
  pop({});
  frame();
  expect(win.scrollY).toBe(600);
});

test("renaming an address adds no step to the history and is told to no screen", () => {
  const heard: string[] = [];
  const state = { step: 1 };
  const win = Object.assign(new EventTarget(), {
    history: {
      state,
      replaceState: vi.fn(),
      pushState: vi.fn(),
    },
  });
  for (const kind of ["hashchange", "popstate", RENAMED])
    win.addEventListener(kind, () => heard.push(kind));
  renameAddress("#/settings/account", win as unknown as Window);
  expect(win.history.replaceState).toHaveBeenCalledExactlyOnceWith(
    state,
    "",
    "#/settings/account",
  );
  expect(win.history.pushState).not.toHaveBeenCalled();
  expect(heard).toEqual([RENAMED]);
});
