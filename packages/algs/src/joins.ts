const quarters = (amount: string) =>
  amount.startsWith("2") ? 2 : amount.includes("'") ? 3 : 1;
/** `R2` is a turn of the layer `R` by 2 quarters; `turn` writes one, none as nothing. */
export const layer = (token: string) => token.replace(/2?'?$/, "");
export const power = (token: string) =>
  quarters(token.slice(layer(token).length));
export const turn = (name: string, n: number) =>
  n % 4 ? `${name}${["", "", "2", "'"][n % 4]}` : "";

const joint = (a: string | undefined, b: string | undefined, flicks = false) =>
  !!a &&
  !!b &&
  layer(a) === layer(b) &&
  (flicks || power(a) !== power(b) || power(a) === 2);

/**
 * Two turns of one layer in a row that are one turn, or none: `R R'`, `M' M2`. Two equal
 * quarter turns are a double flick, which people do write.
 */
export function joins(moves: string): boolean {
  const tokens = moves.split(" ");
  return tokens.some((t, i) => joint(tokens[i - 1], t));
}

/** The same turns with each such pair made one turn, or left out. */
export function joined(moves: string): string {
  const out: string[] = [];
  for (const t of moves.split(" ")) {
    out.push(t);
    // Turns that only meet once the pair between them is gone were no double flick.
    let met = false;
    while (joint(out.at(-2), out.at(-1), met)) {
      const [a, b] = out.splice(-2) as [string, string];
      const one = turn(layer(a), power(a) + power(b));
      if (one) out.push(one);
      met = true;
    }
  }
  return out.join(" ");
}
