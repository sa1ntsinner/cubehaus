import { createElement, Suspense } from "react";
import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { forgetRefused, NotLoaded, readyLazy } from "./ready-lazy";

const Screen = () => createElement("h1", null, "Settings");
const inSuspense = (component: () => ReturnType<typeof createElement>) =>
  renderToString(
    createElement(Suspense, { fallback: "waiting" }, createElement(component)),
  );

test("a screen whose code is loaded renders on the first try, not after a suspense", async () => {
  const { Component, preload } = readyLazy(async () => Screen);
  await preload();
  const html = inSuspense(Component as never);
  expect(html).toContain("<h1>Settings</h1>");
  expect(html).not.toContain("waiting");
});

test("a screen whose code is not loaded yet waits for it", () => {
  const { Component } = readyLazy(() => new Promise<typeof Screen>(() => {}));
  expect(inSuspense(Component as never)).toContain("waiting");
});

test("a failed load can be tried again", async () => {
  let tries = 0;
  const { preload } = readyLazy(async () => {
    tries++;
    if (tries === 1) throw new Error("offline");
    return Screen;
  });
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(preload()).rejects.toThrow("offline");
  // One that came and broke as it started ends here too: its reason is not lost.
  expect(said).toHaveBeenCalledWith(new Error("offline"));
  said.mockRestore();
  await expect(preload()).resolves.toBe(Screen);
});

test("focus and pointer intent share a single load", async () => {
  let calls = 0;
  const { warm, preload } = readyLazy(async () => {
    calls++;
    return Screen;
  });
  warm();
  warm();
  await preload();
  expect(calls).toBe(1);
});

test("a screen whose file did not come opens the next time, and says it was the network", async () => {
  let there = false;
  const { Component, preload } = readyLazy(async () => {
    if (!there) throw new TypeError("Failed to fetch");
    return Screen;
  });
  // React took the refusal with the component.
  inSuspense(Component as never);
  await expect(preload()).rejects.toBeInstanceOf(NotLoaded);
  there = true;
  forgetRefused();
  await preload();
  expect(inSuspense(Component as never)).toContain("<h1>Settings</h1>");
});

test("a screen opened while its file is asked for again waits for it, and does not show the old failure", async () => {
  let give = (_: typeof Screen) => {};
  let tries = 0;
  const { Component, preload } = readyLazy(() => {
    tries++;
    return tries === 1
      ? Promise.reject(new TypeError("Failed to fetch"))
      : new Promise<typeof Screen>((done) => {
          give = done;
        });
  });
  // Asked for, and left before the answer: nobody was told and nobody forgot it.
  inSuspense(Component as never);
  await expect(preload()).rejects.toThrow();
  await new Promise((done) => setTimeout(done));
  expect(inSuspense(Component as never)).toContain("Failed to fetch");
  const again = preload();
  expect(inSuspense(Component as never)).not.toContain("Failed to fetch");
  give(Screen);
  await again;
  // React hears of it a moment later; its server renderer asks without end until then.
  await new Promise((done) => setTimeout(done));
  expect(inSuspense(Component as never)).toContain("<h1>Settings</h1>");
});

test("a screen opened after its file was refused ahead of it asks once and says so, not without end", async () => {
  let tries = 0;
  const { Component, preload } = readyLazy<object>(() => {
    tries++;
    return Promise.reject(new TypeError("Failed to fetch"));
  });
  // Read ahead, in vain.
  await expect(preload()).rejects.toBeInstanceOf(NotLoaded);
  for (let draw = 0; draw < 5; draw++) {
    inSuspense(Component as never);
    await new Promise((done) => setTimeout(done));
  }
  expect(tries).toBe(2);
  expect(inSuspense(Component as never)).toContain("Failed to fetch");
});

test("a file that does not come is no fault to write in the console, one that breaks is", async () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    // As the engines and the loader say it, also when the page is left meanwhile.
    for (const error of [
      new TypeError("Importing a module script failed."),
      new TypeError("Failed to fetch dynamically imported module: a.js"),
      new TypeError("error loading dynamically imported module: a.js"),
      new Error("Unable to preload CSS for /assets/a.css"),
    ])
      await readyLazy(() => Promise.reject(error))
        .preload()
        .catch(() => {});
    expect(said).not.toHaveBeenCalled();
    const broke = new TypeError("undefined is not a function");
    await readyLazy(() => Promise.reject(broke))
      .preload()
      .catch(() => {});
    expect(said).toHaveBeenCalledExactlyOnceWith(broke);
  } finally {
    said.mockRestore();
  }
});
