/** Chapters of a single publisher count once, including across sets. */
export function publisher(source: string) {
  const n = Number(source.slice(4));
  if (n >= 1 && n <= 2) return "list1";
  if (n >= 3 && n <= 9) return "list3";
  if (n >= 10 && n <= 12) return "list10";
  if (n >= 17 && n <= 22) return "list17";
  if (n >= 24 && n <= 28) return "list24";
  return source;
}
