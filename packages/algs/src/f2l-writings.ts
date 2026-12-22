import { closeFrame, fixedFrame, pairFrame } from "./family";
import { inverse, turns } from "./pair-state";

type Writing = { moves: string; auf: number };

// On the lower face D y = u and u y' = D, in either order.
const joinedOffset = new Map<string, string>();
for (const power of ["", "'", "2"]) {
  const y = `y${power}`;
  const D = `D${power}`;
  const u = `u${power}`;
  joinedOffset.set(`${D} ${y}`, u);
  joinedOffset.set(`${y} ${D}`, u);
  joinedOffset.set(`${u} ${inverse(y)}`, D);
  joinedOffset.set(`${inverse(y)} ${u}`, D);
}

// U commutes with both grips. Keep d and y as distinct fingerings, even
// when they differ only by a picture turn. For a mixed stack use d = U y'.
export function pairOpening(moves: string, auf: number): Writing {
  const head = moves.match(/^(?:[Udy][2']? ){2,}|^U[2']? (?=[xzuD])/)?.[0];
  if (!head) {
    const short = moves.replace(
      /^[Duy][2']? [Duy][2']?(?= )/,
      (pair) => joinedOffset.get(pair) ?? pair,
    );
    return { moves: short, auf };
  }
  let d = 0;
  let y = 0;
  for (const token of head.trim().split(" ")) {
    const n = token.endsWith("'") ? 3 : token.endsWith("2") ? 2 : 1;
    if (token[0] === "y") y += n;
    else if (token[0] === "d") d += n;
    else auf += n;
  }
  if (y && d) {
    auf += d;
    y = (((y - d) % 4) + 4) % 4;
    d = 0;
  }
  const grip = turns[(d || y) % 4]?.replace("U", d ? "d" : "y");
  return pairOpening(
    [grip, moves.slice(head.length)].filter(Boolean).join(" "),
    auf % 4,
  );
}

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
