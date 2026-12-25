import { createElement, Suspense } from "react";
import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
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
  await expect(preload()).rejects.toThrow("offline");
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
