import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

/** Every rule of the app's own sheets: its selector and what it sets. */
const src = join(import.meta.dirname, "..");
const rules = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".css"))
  .flatMap((file) =>
    [
      ...readFileSync(join(src, file), "utf8")
        .replaceAll(/\/\*[\s\S]*?\*\//g, "")
        .matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ].map(([, selector = "", body = ""]) => ({
      file,
      selector: selector.trim(),
      body,
    })),
  );

test("what is pressed lies on the one pressed ground, never on the hover's own (DESIGN.md 17c)", () => {
  const other = rules.filter(
    ({ selector, body }) =>
      /:active(?!\))/.test(selector) &&
      /background(-color)?:\s*var\(--(line|plate-fill-hover)\)/.test(body),
  );
  expect(other).toEqual([]);
});

test("no text is set under the floor of 11 px but inside a picture", () => {
  const small = rules.filter(({ body }) =>
    [...body.matchAll(/font-size:\s*([\d.]+)px/g)].some(
      ([, size]) => Number(size) > 0 && Number(size) < 11,
    ),
  );
  expect(small.map(({ file, selector }) => `${file} ${selector}`)).toEqual([
    'design/welcome.css [data-g="moves"]',
  ]);
});
