import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PHONE_APP_URL } from "./support-config";

// The static pages cannot import the constant, so the address is written into them.
// When the beta link becomes the App Store link, this says which pages still have the old.
describe("the link to the iPhone app", () => {
  const folder = new URL("../public/", import.meta.url);
  const pages = readdirSync(folder).filter((name) => name.endsWith(".html"));

  it("is the one address on every static page that offers the app", () => {
    const offered = pages.flatMap((name) => {
      const html = readFileSync(new URL(name, folder), "utf8");
      return [...html.matchAll(/<a href="([^"]*)" data-phone-app>/g)].map(
        ([, href]) => [name, href],
      );
    });
    expect(offered.length).toBeGreaterThan(0);
    for (const [, href] of offered) expect(href).toBe(PHONE_APP_URL);
  });

  it("is not written anywhere on those pages without the mark that hides it in the app", () => {
    for (const name of pages) {
      const html = readFileSync(new URL(name, folder), "utf8");
      const bare = html.match(
        /<a href="https:\/\/(testflight|apps)\.apple\.com[^"]*">/g,
      );
      expect(bare, name).toBeNull();
      if (html.includes("data-phone-app"))
        expect(html, name).toContain('<script src="page.js" defer></script>');
    }
  });
});
