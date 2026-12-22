// Strip labels only at the ends. A bad token between turns invalidates the line.
export function parseLine(raw: string) {
  if (raw.length > 8192) return null;
  const line = (raw.split("//", 1)[0] ?? "")
    .replace(/[’‘′`]/g, "'")
    .replace(/'2/g, "2")
    // A count after a closing bracket repeats the group, as cubers write it:
    // `(R U R' U')x2`, `) x3`, `)×2`, `) *2`. A rotation after a bracket is a lone
    // letter (`(R U R' U') y`), so `x2` straight after `)` is a repeat.
    .replace(/\)\s*[xX×*]\s*(\d+)(?![\w'])/g, ")$1")
    .replace(/:\s*/g, ": ")
    .replace(/\)\s+(?=\d+\b)/g, ")")
    .trim()
    .replace(/^#?\d+(?:[.)\]:-]|\s+)\s*/, "");
  const token = /(?:[2-5]?[URFDLB]w?|[urfdlbMESxyz])2?'?|\(|\)(?:\*?\d+)?/gy;
  const parts = line.split(/\s+/);
  const label = (s: string) =>
    !/^(?:[2-5]?[URFDLB]w?|[urfdlbMESxyz])2?'?$/.test(s) &&
    !/[()']/.test(s) &&
    (!/^[URFDLBurfdlbMESxyz2w]+$/.test(s) || /^(FR|FL|BR|BL|F2L)$/.test(s));
  while (parts.length) {
    const first = parts[0] as string;
    const wrapped = /^\(([\p{L}]+)\):?$/u.exec(first)?.[1];
    if (!label(wrapped ?? first)) break;
    parts.shift();
  }
  while (
    parts.length &&
    label(parts.at(-1) as string) &&
    /^[\p{L}][\p{L}\d-]+$/u.test(parts.at(-1) as string)
  )
    parts.pop();
  const stack: string[][] = [[]];
  for (const part of parts) {
    token.lastIndex = 0;
    while (token.lastIndex < part.length) {
      const t = token.exec(part)?.[0];
      if (!t) return null;
      if (t === "(") stack.push([]);
      else if (t.startsWith(")")) {
        const group = stack.pop(),
          outer = stack.at(-1),
          n = Number(t.slice(1).replace("*", "") || 1);
        if (
          !outer ||
          !group?.length ||
          !n ||
          outer.length + group.length * n > 256
        )
          return null;
        for (let i = 0; i < n; i++) outer.push(...group);
      } else stack.at(-1)?.push(t.replace("2'", "2"));
      if ((stack.at(-1)?.length ?? 0) > 256) return null;
    }
  }
  return stack.length === 1 && stack[0]?.length ? stack[0].join(" ") : null;
}
