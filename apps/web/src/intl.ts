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
  return {
    format: (at) => format.format(at).replace(/(\d{4})\sг\.?/g, "$1"),
  };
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
