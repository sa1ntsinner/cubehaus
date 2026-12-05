import { plural } from "../text";
import type { DeviceKind } from "./device-name";

/** 1 240: thousands apart by a space that does not break. */
export const grouped = (count: number) =>
  String(count).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** `25 Nov`, `12 Mar – 25 Nov`, `Mar 2025 – Nov 2026`: as short as the span allows. */
export function span(
  first: number | null,
  last: number | null,
  language: "en" | "ru",
  now = Date.now(),
) {
  if (first === null || last === null) return "";
  const locale = language === "ru" ? "ru-RU" : "en-GB";
  const a = new Date(first);
  const b = new Date(last);
  const thisYear = new Date(now).getFullYear();
  const day = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
  });
  const month = new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
  });
  const clean = (text: string) => text.replace(/ г\.$/, "");
  if (sameDay(a, b))
    return a.getFullYear() === thisYear
      ? clean(day.format(a))
      : clean(
          new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(a),
        );
  if (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    b.getFullYear() === thisYear
  )
    return `${a.getDate()}–${clean(day.format(b))}`;
  if (a.getFullYear() === thisYear && b.getFullYear() === thisYear)
    return `${clean(day.format(a))} – ${clean(day.format(b))}`;
  return `${clean(month.format(a))} – ${clean(month.format(b))}`;
}

/** 1,240: English counts as the rest of the English text writes them. */
const count = (n: number) => n.toLocaleString("en-GB");

export function sourceWords(language: "en" | "ru") {
  if (language === "ru")
    return {
      title: "Какие сборки оставить?",
      number: grouped,
      here: {
        phone: "Этот телефон",
        tablet: "Этот планшет",
        computer: "Этот компьютер",
        browser: "Этот браузер",
      } satisfies Record<DeviceKind, string>,
      iPhone: "Этот iPhone",
      iPad: "Этот iPad",
      Mac: "Этот Mac",
      "Windows PC": "Этот ПК",
      earlier: "Прежние устройства",
      merge: "Объединить",
      keep: "Оставить",
      apply: "Применить",
      done: "Готово",
      cancel: "Отмена",
      row: "Устройства и сборки",
      none: "Отметьте хотя бы одно устройство",
      failed: "Не получилось. Ничего не изменено",
      solves: (n: number) =>
        `${grouped(n)} ${plural(n, "сборка", "сборки", "сборок")}`,
      inTrash: (n: number) => `${grouped(n)} в корзине`,
      outcome: (kept: number, trash: number, back: number) =>
        [
          `${grouped(kept)} ${plural(kept, "сборка", "сборки", "сборок")}`,
          trash > 0 &&
            `${grouped(trash)} ${plural(trash, "уйдёт", "уйдут", "уйдут")} в корзину на 30 дней`,
          back > 0 &&
            `${grouped(back)} ${plural(back, "вернётся", "вернутся", "вернутся")} из корзины`,
        ]
          .filter(Boolean)
          .join(". "),
    };
  return {
    title: "Which solves to keep?",
    number: count,
    here: {
      phone: "This phone",
      tablet: "This tablet",
      computer: "This computer",
      browser: "This browser",
    } satisfies Record<DeviceKind, string>,
    iPhone: "This iPhone",
    iPad: "This iPad",
    Mac: "This Mac",
    "Windows PC": "This PC",
    earlier: "Earlier devices",
    merge: "Merge",
    keep: "Keep",
    apply: "Apply",
    done: "Done",
    cancel: "Cancel",
    row: "Devices and solves",
    none: "Tick at least one device",
    failed: "That didn’t work. Nothing was changed",
    solves: (n: number) => `${count(n)} ${n === 1 ? "solve" : "solves"}`,
    inTrash: (n: number) => `${count(n)} in the trash`,
    outcome: (kept: number, trash: number, back: number) =>
      [
        `${count(kept)} ${kept === 1 ? "solve" : "solves"}`,
        trash > 0 &&
          `${count(trash)} ${trash === 1 ? "goes" : "go"} to the trash for 30 days`,
        back > 0 &&
          `${count(back)} ${back === 1 ? "comes" : "come"} back from the trash`,
      ]
        .filter(Boolean)
        .join(". "),
  };
}
