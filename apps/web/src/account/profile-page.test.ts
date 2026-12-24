import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { profilePage } from "../../server/profile-page";

it("writes every word of a profile as text, never as markup", () => {
  const html = profilePage(
    {
      handle: "max",
      name: `"><img src=x onerror=alert(1)> O'Brien & <b>`,
      photo: null,
      wcaId: `2012"X`,
      times: true,
      summary: null,
    },
    "en",
    "https://cubehaus.app",
    Date.UTC(2026, 5, 15),
  );
  expect(html).not.toContain("<img src=x");
  expect(html).not.toContain("<b>");
  expect(html).not.toMatch(/content="[^"]*"[^ />]/);
  expect(html).toContain("&quot;&gt;&lt;img src=x onerror=alert(1)&gt;");
  expect(html).toContain("O&#39;Brien &amp; &lt;b&gt;");
  expect(html).toContain("persons/2012&quot;X");
  expect(html).not.toMatch(/<script/i);
  expect(html).toContain('<meta name="robots" content="noindex" />');
});

it("shows the streak as it stands on the owner's clock, bests, achievements and the year", () => {
  const html = profilePage(
    {
      handle: "ann",
      name: "Ann",
      photo: "0123456789abcdef0123456789abcdef",
      wcaId: "2019LEEA01",
      times: true,
      summary: {
        v: 1,
        off: 0,
        streak: 12,
        last: "2026-06-14",
        longest: 40,
        solves: 4821,
        cal: "0120340",
        end: "2026-06-14",
        ach: [
          ["solves:1000", Date.UTC(2025, 0, 5)],
          ["s:333:10", 0],
          ["a5:333:12", 0],
        ],
        bests: [{ e: "333", s: 9870, a5: 11230, a12: null, a100: null }],
        pb: null,
      },
    },
    "en",
    "https://cubehaus.app",
    Date.UTC(2026, 5, 15, 9),
  );
  // Yesterday's run, today's solve still to come: an outline.
  expect(html).toContain('data-key="run" data-today="false" data-live="true"');
  expect(html).toContain("days in a row");
  expect(html).toContain("4,821");
  expect(html).toContain(">longest<");
  expect(html).toContain("9.87");
  expect(html).toContain("11.23");
  expect(html).toContain("1,000 solves");
  expect(html).toContain("5 Jan 2025");
  expect(html).toContain(
    '<th scope="row">3×3</th><td>sub-10</td><td>sub-12</td>',
  );
  expect(html).toContain(
    'src="/api/social/photo/0123456789abcdef0123456789abcdef"',
  );
  expect(html).toContain(
    'property="og:image" content="https://cubehaus.app/api/social/photo/0123456789abcdef0123456789abcdef"',
  );
  expect(html).toContain("Ann on cubehaus: 12 days in a row.");
});

it("asks for the icon by its file's hash, as the built pages do", () => {
  const icon = readFileSync(
    new URL("../../public/favicon.svg", import.meta.url),
  );
  const version = createHash("sha256").update(icon).digest("hex").slice(0, 8);
  const html = profilePage(
    {
      handle: "max",
      name: "Max",
      photo: null,
      wcaId: null,
      times: true,
      summary: null,
    },
    "en",
    "https://cubehaus.app",
    Date.UTC(2026, 5, 15),
  );
  expect(html).toContain(`href="/favicon.svg?v=${version}"`);
});
