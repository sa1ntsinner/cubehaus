/**
 * Locale formatters, built once per locale and set of options. Building one costs far more
 * than using it, and a list builds the same one for every line it draws.
 */
const dates = new Map<string, Intl.DateTimeFormat>();
const numbers = new Map<string, Intl.NumberFormat>();

const keyOf = (locale: string | undefined, options: object | undefined) =>
  `${locale ?? ""}\n${options ? JSON.stringify(options) : ""}`;

export function dateFormat(
  locale?: string,
  options?: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = keyOf(locale, options);
  let format = dates.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dates.set(key, format);
  }
  return format;
}

/** A date without the Russian "г." after its year: "1 янв. 2024", as a table sets it. */
export function plainYear(
  format: Intl.DateTimeFormat,
): Pick<Intl.DateTimeFormat, "format"> {
  return { format: (at) => bareYear(format.format(at)) };
}

/** The text of a date without that "г.". */
export const bareYear = (text: string) => text.replace(/(\d{4})\sг\.?/g, "$1");

/** Day, short month and time, the year only when it is not this one: `3 нояб. 2025, 15:04`. */
export function dayAndTime(at: number, locale: string): string {
  const date = new Date(at);
  return bareYear(
    dateFormat(locale, {
      day: "numeric",
      month: "short",
      year:
        date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date),
  );
}

export function numberFormat(
  locale?: string,
  options?: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const key = keyOf(locale, options);
  let format = numbers.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    numbers.set(key, format);
  }
  return format;
}
