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
