import type { EventInfo } from "@cubehaus/core";
import { localDayKey } from "../day";
import { dateFormat } from "../intl";
import type { Text } from "../text";

/**
 * When an event is not official yet on this day, or will stop being (FTO, Clock). The day
 * is the person's own (`timeZone` only for tests), as the dates are read where they live.
 */
export function officialNote(
  info: EventInfo,
  text: Text,
  today = new Date(),
  timeZone?: string,
): string | null {
  // The day stays with its month, so a narrow tile breaks only before the year;
  // Russian drops the `г.`, which the year does not need.
  const day = (iso: string) =>
    dateFormat(text.language === "en" ? "en-GB" : "ru", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    })
      .format(new Date(`${iso}T00:00:00Z`))
      .replace(/\s*г\.$/, "")
      .replace(/^(\d+)\s+/, "$1\u00a0");
  const now = localDayKey(today.getTime(), timeZone);
  if (info.officialFrom && now < info.officialFrom)
    return text.officialFrom(day(info.officialFrom));
  if (info.officialUntil && now <= info.officialUntil)
    return text.officialUntil(day(info.officialUntil));
  return null;
}
