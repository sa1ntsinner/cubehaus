import { readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { licensesPage } from "./licenses-page.mjs";

test("the public notices link every shipped font licence", () => {
  const html = licensesPage([]);
  for (const file of readdirSync(
    new URL("../public/fonts/LICENSES/", import.meta.url),
  )) {
    expect(html).toContain(`href="fonts/LICENSES/${file}"`);
  }
});

test("the built notices include both MIT grants for the bundled GAN driver", () => {
  const html = licensesPage([]);
  expect(html).toContain("gan-web-bluetooth");
  expect(html).toContain("smartcube-web-bluetooth");
  expect(html).toContain("Copyright (c) Andy Fedotov");
  expect(html).toContain("Copyright (c) Pau Oliva");
  expect(html).toContain("Permission is hereby granted");
});
