import { eventInfo } from "@cubehaus/core";
import { expect, test } from "vitest";
import { texts } from "../text";
import { officialNote } from "./SessionSwitch";

const fto = eventInfo("fto");

test("the official-from note goes by the person's own date, not the UTC one", () => {
  // 1 January 2027, 23:30 UTC: already 2 January in Moscow and Tokyo, still 1 January in New York.
  const evening = new Date("2027-01-01T23:30:00Z");
  expect(officialNote(fto, texts.en, evening, "Europe/Moscow")).toBeNull();
  expect(officialNote(fto, texts.en, evening, "Asia/Tokyo")).toBeNull();
  expect(officialNote(fto, texts.en, evening, "America/New_York")).toBe(
    texts.en.officialFrom("2 January 2027"),
  );
  // 2 January, 03:00 UTC: still 1 January in Los Angeles.
  const night = new Date("2027-01-02T03:00:00Z");
  expect(officialNote(fto, texts.ru, night, "America/Los_Angeles")).toBe(
    texts.ru.officialFrom("2 января 2027"),
  );
  expect(officialNote(fto, texts.ru, night, "UTC")).toBeNull();
});

test("the official-until note ends after the person's last day", () => {
  const clock = eventInfo("clock");
  const until = clock.officialUntil ?? "";
  expect(until).not.toBe("");
  const lastEvening = new Date(`${until}T22:30:00Z`);
  expect(
    officialNote(clock, texts.en, lastEvening, "Europe/London"),
  ).not.toBeNull();
  expect(
    officialNote(clock, texts.en, lastEvening, "Europe/Moscow"),
  ).toBeNull();
});
