import { closeFrame, fixedFrame, pairFrame } from "./family";
import { inverse, turns } from "./pair-state";

type Writing = { moves: string; auf: number };

/** Use a single change of grip for the front/back work. Leave the R/L
 * turns before and after it alone. Restore the centres for inverse lookups
 * and for the next pair. The scorer sees every turn, including the return. */
export function f2lWritings(moves: string, auf: number): Writing[] {
  const tokens = pairFrame(moves);
  const result: Writing[] = [];
  const add = (word: string[], setup = auf) => {
    const text = closeFrame(word.join(" "));
    if (text !== moves) result.push({ moves: text, auf: setup });
  };
  if (/[xyzd]/.test(moves)) add(tokens);
  const side = (t: string) => /^[FBfb]/.test(t);
  const start = tokens.findIndex(side);
  if (start < 0) return result;
  const end = tokens.findLastIndex(side) + 1;
  const before = tokens.slice(0, start);
  const after = tokens.slice(end);
  for (const [y, u, d] of [
    ["y'", "U", "d"],
    ["y", "U'", "d'"],
  ] as const) {
    const back = inverse(y);
    // Read the same faces in the new grip using the model's centre map.
    const body = fixedFrame([back, ...tokens.slice(start, end)].join(" "));
    // U commutes with y. The adjacent U can be the picture adjustment
    // itself. If absorbed into d it must not be applied a second time.
    const heads = [{ tokens: [...before, y], setup: auf }];
    if ((before.at(-1) ?? turns[auf]) === u)
      heads.push({
        tokens: [...before.slice(0, -1), d],
        setup: start ? auf : 0,
      });
    const tails = [[back, ...after]];
    if (after[0] === inverse(u)) tails.push([inverse(d), ...after.slice(1)]);
    for (const head of heads)
      for (const tail of tails)
        add([...head.tokens, ...body, ...tail], head.setup);
  }
  return result;
}
