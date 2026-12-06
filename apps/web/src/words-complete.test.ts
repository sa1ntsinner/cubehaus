import { describe, expect, test } from "vitest";
import { sourceWords } from "./account/source-words";
import { accountWords } from "./account/words";
import { askWords } from "./ai/words";
import { coachWords } from "./coach-text";
import { hardwareWords } from "./hardware/words";
import { padWords } from "./pad/words";
import { resultsWords } from "./screens/drill-results-words";
import { socialWords } from "./social/words";
import { texts } from "./text";
import { tourWords } from "./tour-words";
import { GUIDES } from "./trainers/guides";
import { trainerWords } from "./trainers/words";

/** Every catalogue of words the app shows, in both languages. */
const catalogues: Record<string, { en: unknown; ru: unknown }> = {
  text: texts,
  pad: { en: padWords("en"), ru: padWords("ru") },
  social: { en: socialWords("en"), ru: socialWords("ru") },
  account: { en: accountWords("en"), ru: accountWords("ru") },
  sources: { en: sourceWords("en"), ru: sourceWords("ru") },
  hardware: { en: hardwareWords("en"), ru: hardwareWords("ru") },
  ask: askWords,
  coach: coachWords,
  trainers: trainerWords,
  guides: GUIDES,
  results: resultsWords,
  tour: tourWords,
};

/** Each key path and its value's kind; arrays count their items. */
function shape(value: unknown, path = ""): string[] {
  if (Array.isArray(value))
    return [
      `${path}[${value.length}]`,
      ...value.flatMap((item, i) => shape(item, `${path}[${i}]`)),
    ];
  if (typeof value === "object" && value !== null)
    return Object.entries(value).flatMap(([key, inner]) =>
      shape(inner, path ? `${path}.${key}` : key),
    );
  return [`${path}:${typeof value}`];
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (typeof value === "object" && value !== null)
    return Object.values(value).flatMap(strings);
  return [];
}

describe("every catalogue of words", () => {
  for (const [name, { en, ru }] of Object.entries(catalogues)) {
    test(`${name}: Russian has every English key, and no other`, () => {
      // Guides hold prose blocks of different kinds per language only by mistake.
      expect(shape(ru).sort()).toEqual(shape(en).sort());
    });

    test(`${name}: no exclamation mark and no emoji`, () => {
      for (const line of [...strings(en), ...strings(ru)]) {
        expect(line, line).not.toMatch(/!/);
        expect(line, line).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    });
  }
});
