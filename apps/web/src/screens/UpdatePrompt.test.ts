import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { textFor } from "../text";
import { UpdatePrompt } from "./UpdatePrompt";

test.each([
  ["en", "Update cubehaus"],
  ["ru", "Обновить cubehaus"],
] as const)(
  "the %s update prompt has one named action outside the timer",
  (language, label) => {
    const html = renderToStaticMarkup(
      createElement(UpdatePrompt, {
        label: textFor(language).updateAction,
        apply: () => {},
      }),
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("data-no-timer");
    expect(html.match(/<button /g)).toHaveLength(1);
    expect(html).toContain('aria-hidden="true"');
    expect(html.replace(/<[^>]+>/g, "")).toBe(label);
  },
);
