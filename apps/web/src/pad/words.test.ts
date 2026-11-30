import { expect, it } from "vitest";
import { padWords } from "./words";

it("has every pad word in Russian", () => {
  const en = padWords("en");
  const ru = padWords("ru");
  expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
  for (const [key, value] of Object.entries(ru))
    expect(value, key).not.toBe(en[key as keyof typeof en]);
});
