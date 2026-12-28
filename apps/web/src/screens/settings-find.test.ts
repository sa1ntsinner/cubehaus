import { expect, test } from "vitest";
import { textFor } from "../text";
import { findSettings } from "./settings-find";

test("settings search handles synonyms, case and both languages", () => {
  const find = (q: string) => findSettings(textFor("ru"), q).map((x) => x.key);
  expect(find(" СКРЫТЬ   PLL ")[0]).toBe("shown");
  expect(find("backup")).toContain("backup");
  expect(find("CS timer")).toContain("import");
  expect(find("точность")).toContain("precision");
  expect(find("   ")).toEqual([]);
  expect(findSettings(textFor("en"), "bluetooth")[0]?.section).toBe("timer");
});

test("binds penalties, sizes, platform-specific controls and individual menu switches", () => {
  const keys = (q: string, phone = false) =>
    findSettings(textFor("ru"), q, { phone }).map((x) => x.key);
  for (const q of ["+2", "плюс два", "штраф", "plus two"])
    expect(keys(q)).toContain("binding-solve.plus2");
  expect(keys("шрифт скрамбл")).toContain("size-scramble");
  expect(keys("OLL")[0]).toBe("menu-oll");
  expect(keys("скрыть PLL")).toContain("menu-pll");
  expect(
    findSettings(textFor("en"), "gestures", { phone: true })[0]?.section,
  ).toBe("keys");
  expect(keys("front")).toContain("holdingFront");
  expect(keys("папка")).toContain("backup-folder");
  expect(keys("штраф", true)).not.toContain("binding-solve.plus2");
});
test("phone penalty hints point to the gesture guide, not a keyboard command", () => {
  expect(findSettings(textFor("ru"), "плюс два", { phone: true })[0]?.key).toBe(
    "gestures",
  );
  expect(findSettings(textFor("en"), "sign in")[0]?.key).toBe("account");
});

test("timer brands and smart cubes have separate connection paths", () => {
  const keys = findSettings(textFor("ru"), "GAN").map((row) => row.key);
  expect(keys).toContain("timerInput");
  if (import.meta.env.VITE_SMART_CUBE !== "0")
    expect(keys).toContain("smartCube");
  expect(findSettings(textFor("en"), "QiYi")[0]?.key).toBe("timerInput");
});

test("the cube guide is in Timer in either language", () => {
  for (const language of ["en", "ru"] as const)
    for (const query of [
      "cube",
      "lube",
      "gear",
      "setup",
      "куб",
      "смазка",
      "настройка",
    ])
      expect(
        findSettings(textFor(language), query, { phone: true }),
        query,
      ).toContainEqual(
        expect.objectContaining({
          key: "myCube",
          section: "timer",
          label: language === "en" ? "Cubes and lube" : "Кубы и смазка",
        }),
      );
});
