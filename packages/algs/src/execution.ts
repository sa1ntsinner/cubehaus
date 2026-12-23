import type { SetId } from "./types";

/**
 * An execution model: what two hands (or one) do to turn an algorithm, and how long the
 * best way of doing it takes. docs/algorithm-scoring.md describes it in plain words.
 *
 * Each hand has a grip: where its thumb is after the wrist turns it made (`0` home, thumb
 * in front; `1` thumb on top, after R for the right hand; `-1` thumb underneath, after
 * R'). A turn can be made by several finger tricks, each possible from some grips only
 * and with its own time. The scorer searches every choice (which hand, which trick, when
 * to regrip, which grip to start from) with dynamic programming and keeps the cheapest.
 *
 * Times are milliseconds here and seconds in the result. They are tuned to a fast,
 * right-handed solver; the scale matters less than the order it gives the algorithms of
 * one case (execution-fixtures.ts holds the calibration).
 */
/** A set of the algorithm library. */
/** Anti-CLL has no cases or algorithms of its own to keep: both come from CLL and EG-2. */
export type LibrarySet = Exclude<SetId, "two-anti"> | "ollcp";
/** Or `cross`: a cross (or an xcross) before the first pair, made with the cube as held. */
export type ScoreSet = LibrarySet | "cross";

export type ExecutionOptions = {
  set?: ScoreSet;
  /** One-handed: whether the table may hold the cube for L, F and slice turns. */
  table?: boolean;
  /**
   * The U turns before and after. Left out, the cost is the mean over every U turn before
   * (and after, for a set that ends the solve): a case comes at a random angle, so each
   * algorithm of it meets every one equally often.
   */
  before?: number;
  after?: number;
};

export type Execution = {
  /** raw + risk + strain + flow, the number algorithms are ranked by. */
  seconds: number;
  /** Turning time alone, regrips and rotations included. */
  raw: number;
  /** Stability: an allowance for lockups and turns that must be precise. */
  risk: number;
  /** Comfort: an allowance for strained grips, pushes and overworked fingers. */
  strain: number;
  /** What it costs the next step: lost view, a grip to recover, a cube left turned. */
  flow: number;
  stm: number;
  htm: number;
  qtm: number;
  regrips: number;
  rotations: number;
  /** The best execution without U turns before or after, one step per turn. */
  fingering: string;
};

type Grip = -1 | 0 | 1;
const GRIPS: readonly Grip[] = [-1, 0, 1];
/** A hand that has just let go (the start, or a rotation) takes any grip. */
const FREE = 9;
const GRIP_NAME = ["thumb under", "home", "thumb on top"];
type Hand = "left" | "right";
type Kind = "wrist" | "index" | "ring" | "thumb" | "palm" | "cube";

type Trick = {
  from: Grip;
  to: Grip;
  ms: number;
  name: string;
  kind: Kind;
  risk?: number;
  strain?: number;
};

/** The model's weights, in milliseconds. One place, so the calibration has one thing to tune. */
export const WEIGHTS = {
  // Between pairs a front/back reach hides the next slot. A y at the
  // boundary can overlap lookahead, and a wide R keeps the wrist grip.
  pair: {
    front: 46,
    back: 48,
    left: 10,
    wideRight: -8,
    regrip: 14,
    rotation: [140, 62, 62],
    view: 36,
  },
  wrist: 68,
  wristDouble: 124,
  wide: 10,
  flick: 60,
  flickThumbUp: 6,
  push: 84,
  doubleFlick: 98,
  ringFlick: 74,
  ringPush: 98,
  ringDouble: 128,
  frontPull: 96,
  frontReach: 28,
  frontPush: 104,
  frontDouble: 140,
  fWide: 24,
  back: 140,
  backReach: 30,
  backDouble: 215,
  sliceFlick: 78,
  slicePush: 106,
  sliceDouble: 118,
  /** A slice after a wrist turn waits for the outer layers to line up. */
  sliceAfterWrist: 24,
  sliceS: 120,
  sliceE: 124,
  /** The left hand of a right-handed solver. */
  leftWrist: 20,
  leftFinger: 3,
  /** The left hand on the front, the back or a slice across: not what it practises. */
  leftFront: 16,
  /** The hand that held the cube now turns it: the other has to take the hold over. */
  transfer: 68,
  /** A wide u is the bottom layer's turn and the whole cube's: the hands take a new hold. */
  reseat: 34,
  /** Turns by different hands start before the last one ends. */
  overlap: 14,
  /** Opposite faces turn together. */
  together: 38,
  /** A flick that starts while the same hand's wrist is finishing. */
  wristThenFinger: 10,
  /** The same finger twice in a row has to come back first. */
  overwork: 30,
  regrip: 105,
  regripFar: 30,
  /** A regrip made while the other hand turns. */
  hiddenBehindWrist: 38,
  hiddenBehindFinger: 50,
  startAwayFromHome: 8,
  rotation: {
    x: [125, 35, 75],
    y: [200, 100, 125],
    z: [185, 85, 110],
  } as Record<string, readonly [number, number, number]>,
  rotationDouble: 55,
  /** What a rotation costs the next step, by kind of set. */
  rotationView: { slots: 100, last: 30, small: 45, big: 40 },
  endAwayFromHome: 28,
  endTurned: { slots: 120, last: 60, small: 0, big: 60 },
  endTilted: 150,
} as const;
const W = WEIGHTS;

/** The right hand's tricks for one turn. The left hand's are these, mirrored. */
function twoHandTricks(face: string, q: number): Trick[] {
  const out: Trick[] = [];
  const add = (
    from: Grip,
    ms: number,
    name: string,
    kind: Kind,
    more: { to?: Grip; risk?: number; strain?: number } = {},
  ) => out.push({ from, to: more.to ?? from, ms, name, kind, ...more });
  const half = q === 2;
  switch (face) {
    case "R":
    case "r": {
      const extra = face === "r" ? W.wide : 0;
      const more = face === "r" ? { risk: 5, strain: 2 } : {};
      if (half) {
        add(-1, W.wristDouble + extra, "wrist", "wrist", {
          to: 1,
          risk: 3 + (more.risk ?? 0),
          strain: 3,
        });
        add(1, W.wristDouble + extra, "wrist", "wrist", {
          to: -1,
          risk: 3 + (more.risk ?? 0),
          strain: 4,
        });
      } else
        for (const from of GRIPS) {
          const to = from + (q === 1 ? 1 : -1);
          if (to < -1 || to > 1) continue;
          add(from, W.wrist + extra, "wrist", "wrist", {
            to: to as Grip,
            ...more,
            ...(to === -1 ? { strain: 1 + (more.strain ?? 0) } : {}),
          });
        }
      break;
    }
    // A wide d is the top layer turned, and the cube with it: the same trick, and the
    // hands settle on the turned cube after it.
    case "U":
    case "d": {
      const extra = face === "d" ? W.reseat : 0;
      const more = face === "d" ? { risk: 6, strain: 2 } : {};
      if (half) {
        add(0, W.doubleFlick + extra, "index and middle", "index", more);
        add(1, W.doubleFlick + 12 + extra, "index and middle", "index", {
          ...more,
          strain: 2 + (more.strain ?? 0),
        });
      } else if (q === 1) {
        add(0, W.flick + extra, "index flick", "index", more);
        add(1, W.flick + W.flickThumbUp + extra, "index flick", "index", more);
      } else {
        add(0, W.push + extra, "index push", "index", {
          risk: 2 + (more.risk ?? 0),
          strain: 3,
        });
        add(1, W.push - 8 + extra, "index push", "index", {
          risk: 2 + (more.risk ?? 0),
          strain: 2,
        });
      }
      break;
    }
    case "D":
    case "u": {
      const extra = face === "u" ? W.reseat : 0;
      const more = face === "u" ? { risk: 6, strain: 2 } : {};
      if (half)
        add(0, W.ringDouble + extra, "ring and pinky", "ring", {
          risk: 3 + (more.risk ?? 0),
          strain: 5,
        });
      else if (q === 3)
        add(0, W.ringFlick + extra, "ring flick", "ring", {
          ...more,
          strain: 2 + (more.strain ?? 0),
        });
      else
        add(0, W.ringPush + extra, "ring push", "ring", {
          risk: 3 + (more.risk ?? 0),
          strain: 5,
        });
      break;
    }
    case "F":
    case "f": {
      const extra = face === "f" ? W.fWide : 0;
      const wide = face === "f" ? 6 : 0;
      if (half) {
        add(-1, W.frontDouble + extra, "index and middle pull", "index", {
          risk: 4 + wide,
          strain: 5,
        });
        add(
          0,
          W.frontDouble + 2 * W.frontReach + extra,
          "index twice",
          "index",
          {
            risk: 6 + wide,
            strain: 8,
          },
        );
      } else if (q === 1) {
        add(-1, W.frontPull + extra, "index pull", "index", {
          risk: 2 + wide,
          strain: 2,
        });
        add(0, W.frontPull + W.frontReach + extra, "index pull", "index", {
          risk: 3 + wide,
          strain: 4,
        });
      } else {
        add(0, W.frontPush + extra, "index push", "index", {
          risk: 3 + wide,
          strain: 3,
        });
        add(-1, W.frontPush + extra, "index push", "index", {
          risk: 3 + wide,
          strain: 3,
        });
        add(1, W.frontPush + W.frontReach + extra, "thumb push", "thumb", {
          risk: 4 + wide,
          strain: 5,
        });
      }
      break;
    }
    case "B":
    case "b": {
      const extra = face === "b" ? 30 : 0;
      const wide = face === "b" ? 8 : 0;
      const ms = half ? W.backDouble : W.back;
      add(1, ms + extra, half ? "ring twice" : "ring pull", "ring", {
        risk: 8 + wide,
        strain: half ? 12 : 8,
      });
      add(
        0,
        ms + W.backReach + extra,
        half ? "index twice" : "index reach",
        "index",
        {
          risk: 10 + wide,
          strain: half ? 14 : 10,
        },
      );
      break;
    }
    case "M": {
      // M' goes up at the front: a finger under the cube pulls it. M is the push back.
      if (half) {
        add(0, W.sliceDouble, "ring and middle", "ring", {
          risk: 8,
          strain: 3,
        });
        add(1, W.sliceDouble + 18, "ring and middle", "ring", {
          risk: 10,
          strain: 5,
        });
      } else if (q === 3) {
        add(0, W.sliceFlick, "ring flick", "ring", { risk: 6, strain: 1 });
        add(1, W.sliceFlick + 12, "ring flick", "ring", { risk: 7, strain: 3 });
      } else {
        add(0, W.slicePush, "ring push", "ring", { risk: 7, strain: 4 });
        add(-1, W.slicePush - 4, "index pull", "index", { risk: 7, strain: 3 });
      }
      break;
    }
    case "S":
      add(0, W.sliceS + (half ? 70 : 0), "index on the slice", "index", {
        risk: 11,
        strain: 7,
      });
      add(1, W.sliceS - 6 + (half ? 70 : 0), "index on the slice", "index", {
        risk: 10,
        strain: 6,
      });
      break;
    case "E":
      add(0, W.sliceE + (half ? 75 : 0), "ring on the slice", "ring", {
        risk: 12,
        strain: 8,
      });
      break;
  }
  return out;
}

/**
 * The one hand's tricks (written for the left hand, which the one-handed sets use; the
 * right-hand sets are scored as their mirror). The fingers hold the R side and turn it:
 * R' the pinky's pull, R the ring finger's push, with the wrist helping. U' is the index
 * flick, U the index push. L, F, D and the slices need the table or the palm and are
 * slow. The hand does not change grip between them, so there is one grip.
 */
function oneHandTricks(face: string, q: number, table: boolean): Trick[] {
  const half = q === 2;
  const wide = face !== face.toUpperCase();
  const support = table ? 0 : 80;
  const trick = (
    ms: number,
    name: string,
    kind: Kind,
    risk = 0,
    strain = 0,
  ): Trick[] => [{ from: 0, to: 0, ms, name, kind, risk, strain }];
  switch (face.toUpperCase()) {
    case "R":
      return half
        ? trick(158 + (wide ? 30 : 0), "pinky and ring", "wrist", 3, 3)
        : trick(
            (q === 3 ? 98 : 104) + (wide ? 24 : 0),
            q === 3 ? "pinky pull" : "ring push",
            "wrist",
            wide ? 4 : 0,
            wide ? 2 : 0,
          );
    case "U":
      return half
        ? trick(138 + (wide ? 45 : 0), "index and middle", "index", 0, 2)
        : q === 3
          ? trick(90 + (wide ? 45 : 0), "index flick", "index")
          : trick(112 + (wide ? 45 : 0), "index push", "thumb", 2, 3);
    case "L":
      return trick(
        150 + support + (half ? 70 : 0) + (wide ? 20 : 0),
        table ? "wrist, the table holds the cube" : "palm roll",
        "palm",
        table ? 6 : 10,
        table ? 5 : 9,
      );
    case "F":
      return trick(
        185 + support + (half ? 80 : 0) + (wide ? 35 : 0),
        "index pull",
        "palm",
        9,
        8,
      );
    case "D":
      return trick(
        170 + (half ? 70 : 0) + (wide ? 40 : 0),
        "pinky under the cube",
        "ring",
        6,
        7,
      );
    case "B":
      return trick(
        255 + support + (half ? 90 : 0),
        "ring reach",
        "palm",
        12,
        14,
      );
    case "M":
      return trick(
        250 + support + (half ? 80 : 0),
        "ring on the slice",
        "palm",
        14,
        10,
      );
    default:
      return trick(
        290 + support + (half ? 80 : 0),
        "slice, the cube set down",
        "palm",
        16,
        12,
      );
  }
}

const MIRROR_FACE: Record<string, string> = { R: "L", L: "R", r: "l", l: "r" };
/** A turn seen in a mirror, left for right: the turn the other hand makes the same way. */
function mirrored(face: string, q: number): [string, number] {
  // The M slice follows L, and L in the mirror is R': the same way round.
  return [MIRROR_FACE[face] ?? face, face === "M" || face === "x" ? q : 4 - q];
}

type Token = {
  text: string;
  /** Face letter, lower case for a wide turn of a 3×3. */
  face: string;
  q: number;
  rotation: boolean;
  /** Layers deep from the face (a 5×5's 3Rw is 3), or 0 for an inner layer alone. */
  depth: number;
  inner: boolean;
  /** The U turn before or after, not the algorithm's own. */
  auf?: true;
  place?: "first" | "last";
};

const TOKEN = /^([2-9]?)([URFDLBurfdlbMESxyz])(w?)([23]?)('?)$/;
function tokensOf(moves: string): Token[] {
  return moves
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((text) => {
      const m = TOKEN.exec(text);
      if (!m) throw new Error(`Not a turn: ${text}`);
      const [, layer = "", letter = "", w = "", amount = "", prime = ""] = m;
      const n = amount ? Number(amount) : 1;
      const q = (((prime ? -n : n) % 4) + 4) % 4;
      const lower = /[urfdlb]/.test(letter);
      const inner = Boolean(layer) && !w;
      return {
        text,
        face: w ? letter.toLowerCase() : letter,
        q,
        rotation: "xyz".includes(letter),
        depth: inner ? 0 : w || lower ? Number(layer || 2) : 1,
        inner,
      };
    });
}

/** Where each face's centre is: `at[p]` is the original face now at place p. */
type Frame = Record<string, string>;
const HOME: Frame = { U: "U", D: "D", F: "F", B: "B", R: "R", L: "L" };
const RING: Record<string, string> = { x: "FUBD", y: "FLBR", z: "URDL" };
function turnFrame(frame: Frame, axis: string, q: number): Frame {
  let now = frame;
  const ring = RING[axis] as string;
  for (let k = 0; k < q; k++) {
    const next = { ...now };
    for (let i = 0; i < 4; i++)
      next[ring[(i + 1) % 4] as string] = now[ring[i] as string] as string;
    now = next;
  }
  return now;
}
/** The whole-cube turn a turn carries with it: `r` is L and x, M' is R' L and x. */
function carried(t: Token, cube: number): [string, number] | null {
  if (t.rotation) return [t.face, t.q];
  const back = (4 - t.q) % 4;
  if (cube === 3) {
    const by: Record<string, [string, number]> = {
      r: ["x", t.q],
      l: ["x", back],
      M: ["x", back],
      u: ["y", t.q],
      d: ["y", back],
      E: ["y", back],
      f: ["z", t.q],
      b: ["z", back],
      S: ["z", t.q],
    };
    return by[t.face] ?? null;
  }
  // A big cube is held by its left, bottom and back: Rw, Uw and Fw turn nothing with
  // them, Lw is Rw and x'. A turn deeper than the middle takes the centres with it.
  const upper = t.face.toUpperCase();
  const axis = "RL".includes(upper) ? "x" : "UD".includes(upper) ? "y" : "z";
  const positive = "RUF".includes(upper);
  const middle = (cube + 1) / 2;
  if (t.inner) {
    if (cube % 2 === 0 || Number(t.text[0]) !== middle) return null;
    return [axis, positive ? t.q : back];
  }
  if (t.depth >= middle || (!positive && t.depth === cube / 2))
    return [axis, positive ? t.q : back];
  return null;
}

type Path = {
  left: number;
  right: number;
  hand: Hand | "both" | null;
  kind: Kind | null;
  /** The hand whose wrist turned last; the other one holds the cube. */
  turning: Hand | null;
  /** The last turn, for what may overlap with the next. */
  face: string;
  raw: number;
  risk: number;
  strain: number;
  flow: number;
  regrips: number;
  /** The way here, last step first: kept as a chain, written out only for the best. */
  steps: Step | null;
};
type Step = { text: string; note: string; how: string; prev: Step | null };
function stepsOf(last: Step | null): string[] {
  const out: string[] = [];
  for (let at = last; at; at = at.prev)
    out.push(at.how ? `${at.text} (${at.note}${at.how})` : at.text);
  return out.reverse();
}
const total = (p: Path) => p.raw + p.risk + p.strain + p.flow;
const GRIP_KEY = (grip: number) => (grip === FREE ? 3 : grip + 1);
const HAND_KEY = (hand: Path["hand"]) =>
  hand === null ? 0 : hand === "left" ? 1 : hand === "right" ? 2 : 3;
const KIND_KEY: Record<Kind, number> = {
  wrist: 1,
  index: 2,
  ring: 3,
  thumb: 4,
  palm: 5,
  cube: 6,
};
/** One number for what the next turn depends on: the grips, the last hand and finger, the hold. */
const stateKey = (p: Path) =>
  GRIP_KEY(p.left) +
  4 * GRIP_KEY(p.right) +
  16 * HAND_KEY(p.hand) +
  64 * (p.kind === null ? 0 : KIND_KEY[p.kind]) +
  448 * HAND_KEY(p.turning);
const AXIS: Record<string, string> = {
  R: "x",
  L: "x",
  M: "x",
  U: "y",
  D: "y",
  E: "y",
  F: "z",
  B: "z",
  S: "z",
};

type Profile = {
  pair: boolean;
  cube: number;
  oneHand: Hand | null;
  table: boolean;
  view: "slots" | "last" | "small" | "big";
  /** The solve ends here: no next step to see, and a U turn after. */
  final: boolean;
  speed: number;
  riskScale: number;
};
function profileOf(set: ScoreSet, table: boolean): Profile {
  const oneHand = set.startsWith("oh-")
    ? set.endsWith("-right")
      ? "right"
      : "left"
    : null;
  const cube = set.startsWith("five")
    ? 5
    : set.startsWith("four")
      ? 4
      : set.startsWith("two-")
        ? 2
        : 3;
  return {
    cube,
    pair: set.startsWith("f2l"),
    oneHand,
    table,
    view:
      set.startsWith("f2l") || set === "cross"
        ? "slots"
        : cube === 2
          ? "small"
          : cube > 3
            ? "big"
            : "last",
    final:
      set === "pll" ||
      set.startsWith("oh-pll") ||
      (cube === 2 && set !== "two-oll"),
    speed: cube === 2 ? 0.92 : cube === 4 ? 1.18 : cube === 5 ? 1.3 : 1,
    riskScale: cube === 2 ? 0.5 : cube === 4 ? 1.5 : cube === 5 ? 1.8 : 1,
  };
}

/** Every way to make one turn: the hand, the trick, the grip it needs and leaves. */
function choices(t: Token, p: Profile): (Trick & { hand: Hand })[] {
  if (p.oneHand) {
    // The right-hand set is the left-hand model in a mirror.
    const [face, q] =
      p.oneHand === "right" ? mirrored(t.face, t.q) : [t.face, t.q];
    return oneHandTricks(face, q, p.table).map((trick) => ({
      ...trick,
      hand: p.oneHand as Hand,
    }));
  }
  const out: (Trick & { hand: Hand })[] = [];
  const big = p.cube > 3;
  const upper = t.face.toUpperCase();
  // A big cube's wide turn is the 3×3's, heavier; its inner layer alone is a slice.
  let face = t.face;
  let extra = 0;
  if (p.pair) {
    if (upper === "F") extra = W.pair.front;
    if (upper === "B") extra = W.pair.back;
    if (upper === "L") extra = W.pair.left;
    if (face === "r") extra = W.pair.wideRight;
  }
  let risk = 0;
  if (big) {
    if (t.inner) {
      face = "RL".includes(upper) ? "M" : "UD".includes(upper) ? "E" : "S";
      extra = 26;
      risk = 8;
    } else if (t.depth > 1) {
      face = upper.toLowerCase();
      extra = 12 + (t.depth - 2) * 22;
      risk = 3 + (t.depth - 2) * 5;
    } else face = upper;
  } else if (p.cube === 2) face = upper;
  for (const hand of ["right", "left"] as const) {
    const left = hand === "left";
    // An inner layer on the R side flicks up as M' does; on the L side as M does.
    let q = t.q;
    let seen = face;
    if (big && t.inner && face === "M" && upper === "R") q = 4 - t.q;
    if (left) [seen, q] = mirrored(seen, q);
    if (seen === "L" || seen === "l") continue;
    for (const trick of twoHandTricks(seen, q))
      out.push({
        ...trick,
        ms:
          trick.ms +
          extra +
          (left
            ? trick.kind === "wrist"
              ? W.leftWrist
              : "FfBbSE".includes(seen)
                ? W.leftFront
                : W.leftFinger
            : 0),
        risk:
          (trick.risk ?? 0) + risk + (left && trick.kind === "wrist" ? 1 : 0),
        hand,
      });
  }
  return out;
}

function run(tokens: readonly Token[], p: Profile): Path {
  let paths: Path[] = [
    {
      left: FREE,
      right: FREE,
      hand: null,
      kind: null,
      turning: null,
      face: "",
      raw: 0,
      risk: 0,
      strain: 0,
      flow: 0,
      regrips: 0,
      steps: null,
    },
  ];
  for (const t of tokens) {
    const next = new Map<number, Path>();
    const keep = (path: Path) => {
      const key = stateKey(path);
      const prior = next.get(key);
      if (!prior || total(path) < total(prior)) next.set(key, path);
    };
    if (t.rotation) {
      const price =
        p.pair && t.face === "y"
          ? W.pair.rotation
          : (W.rotation[t.face] as readonly [number, number, number]);
      const ms =
        (price[t.place === "first" ? 1 : t.place === "last" ? 2 : 0] +
          (t.q === 2 ? W.rotationDouble : 0)) *
        (p.oneHand ? 1.35 : 1) *
        p.speed;
      // A final set's last rotation shows nothing new; elsewhere the view is lost.
      const view =
        p.final && t.place === "last"
          ? 0
          : (p.pair ? W.pair.view : W.rotationView[p.view]) *
            (t.face === "x" && p.view !== "slots" ? 0.4 : 1);
      for (const path of paths)
        keep({
          ...path,
          left: FREE,
          right: FREE,
          hand: "both",
          kind: "cube",
          turning: null,
          face: "",
          raw: path.raw + ms,
          risk: path.risk + (t.place ? 2 : 7) * p.riskScale,
          strain: path.strain + (t.place ? 1 : 4),
          flow: path.flow + view,
          steps: {
            text: t.text,
            note: "",
            how: "turn the cube",
            prev: path.steps,
          },
        });
      paths = [...next.values()];
      continue;
    }
    const options = choices(t, p);
    const axis = AXIS[t.face.toUpperCase()] as string;
    for (const path of paths)
      for (const o of options) {
        const held = path[o.hand];
        let ms = o.ms * p.speed;
        let risk = (o.risk ?? 0) * p.riskScale;
        let strain = o.strain ?? 0;
        let regrips = path.regrips;
        let note = "";
        if (held === FREE) {
          if (o.from !== 0) ms += W.startAwayFromHome;
          if (o.from !== 0 && path.hand === null)
            note = `start ${GRIP_NAME[o.from + 1]}, `;
        } else if (held !== o.from) {
          const far = Math.abs(held - o.from) > 1 ? W.regripFar : 0;
          const hidden =
            !p.oneHand && path.hand !== o.hand && path.hand !== "both";
          regrips++;
          if (p.pair) ms += W.pair.regrip;
          if (hidden) {
            ms +=
              (path.kind === "wrist"
                ? W.hiddenBehindWrist
                : W.hiddenBehindFinger) + far;
            risk += 2 * p.riskScale;
            strain += 2;
            note = `regrip to ${GRIP_NAME[o.from + 1]} meanwhile, `;
          } else {
            ms += (W.regrip + far) * (p.oneHand ? 1.4 : 1);
            risk += 6 * p.riskScale;
            strain += 4;
            note = `regrip to ${GRIP_NAME[o.from + 1]}, `;
          }
        }
        const together =
          path.hand !== o.hand && AXIS[path.face.toUpperCase()] === axis;
        if (
          o.kind === "wrist" &&
          !p.oneHand &&
          path.turning &&
          path.turning !== o.hand &&
          !together
        ) {
          ms += W.transfer;
          risk += 3 * p.riskScale;
          note += "take the hold over, ";
        }
        if (
          path.kind === "wrist" &&
          !p.oneHand &&
          ("MES".includes(t.face) || t.inner)
        ) {
          ms += W.sliceAfterWrist;
          risk += 3 * p.riskScale;
        }
        if (path.hand && path.hand !== "both") {
          if (path.hand !== o.hand) {
            ms -= together ? W.together : W.overlap;
            if (!together) risk += 1 * p.riskScale;
          } else if (path.kind === o.kind && o.kind !== "wrist") {
            ms += W.overwork;
            strain += 5;
          } else if (path.kind === "wrist" && o.kind !== "wrist")
            ms -= W.wristThenFinger;
        }
        // A view of the other slots: turns of the back and wide turns cover them.
        const flow =
          p.view === "slots" &&
          (axis === "z" ||
            (t.depth > 1 && !(p.pair && t.face === "r")) ||
            "MES".includes(t.face))
            ? t.face.toUpperCase() === "F"
              ? 4
              : 12
            : 0;
        keep({
          left: o.hand === "left" ? o.to : path.left,
          right: o.hand === "right" ? o.to : path.right,
          hand: o.hand,
          kind: o.kind,
          turning: o.kind === "wrist" ? o.hand : path.turning,
          face: t.face,
          raw: path.raw + Math.max(ms, o.ms * p.speed * 0.4),
          risk: path.risk + risk,
          strain: path.strain + strain,
          flow: path.flow + flow,
          regrips,
          steps: {
            text: t.text,
            note,
            how: p.oneHand ? o.name : `${o.hand} ${o.name}`,
            prev: path.steps,
          },
        });
      }
    paths = [...next.values()];
    if (!paths.length) throw new Error(`No way to turn ${t.text}`);
  }
  // What the next step finds: hands away from home have to come back first.
  if (!p.final)
    for (const path of paths)
      path.flow +=
        (Number(path.left === 1 || path.left === -1) +
          Number(path.right === 1 || path.right === -1)) *
        W.endAwayFromHome;
  return paths.reduce((a, b) => (total(a) <= total(b) ? a : b));
}

const AUF = ["", "U", "U2", "U'"];

/** The algorithm with its U turns before and after, as the turns a person makes. */
function prepared(
  moves: string,
  p: Profile,
  before: number,
  after: number,
): { tokens: Token[]; frame: Frame } {
  let own = tokensOf(moves);
  let frame = HOME;
  for (const t of own) {
    const c = carried(t, p.cube);
    if (c) frame = turnFrame(frame, c[0], c[1]);
  }
  // A solved cube needs no turning back: a final set's last rotations are not made
  // unless a U turn follows them.
  if (p.final && !after) while (own.at(-1)?.rotation) own = own.slice(0, -1);
  const first = own.findIndex((t) => !t.rotation);
  own.forEach((t, i) => {
    if (!t.rotation) return;
    if (i < first) t.place = "first";
    else if (own.slice(i).every((later) => later.rotation)) t.place = "last";
  });
  const tokens = [...own];
  const merge = (at: number, q: number, face: string): boolean => {
    const t = tokens[at];
    if (!t || t.rotation || t.face !== face || t.inner || t.depth !== 1)
      return false;
    const sum = (t.q + q) % 4;
    if (sum === 0) tokens.splice(at, 1);
    else
      tokens[at] = {
        ...t,
        q: sum,
        text: `${face}${["", "", "2", "'"][sum]}`,
      };
    return true;
  };
  if (before && !merge(0, before, "U"))
    tokens.unshift({
      ...(tokensOf(AUF[before] as string)[0] as Token),
      auf: true,
    });
  if (after) {
    // The last layer is wherever the algorithm left it.
    const face = Object.keys(frame).find((k) => frame[k] === "U") as string;
    const text = (AUF[after] as string).replace("U", face);
    if (!merge(tokens.length - 1, after, face))
      tokens.push({ ...(tokensOf(text)[0] as Token), auf: true });
  }
  return { tokens, frame };
}

function once(moves: string, p: Profile, before: number, after: number) {
  const { tokens, frame } = prepared(moves, p, before, after);
  const best = run(tokens, p);
  let flow = best.flow;
  // The cube left turned: the next step starts by turning it back or reading it anew.
  if (!p.final) {
    if (frame.U !== "U") flow += W.endTilted;
    else if (frame.F !== "F") flow += W.endTurned[p.view];
  }
  return { ...best, flow };
}

function counts(moves: string) {
  let stm = 0;
  let htm = 0;
  let qtm = 0;
  let rotations = 0;
  for (const t of tokensOf(moves)) {
    if (t.rotation) {
      rotations++;
      continue;
    }
    const slice = "MES".includes(t.face) || t.inner;
    stm++;
    htm += slice ? 2 : 1;
    qtm += (slice ? 2 : 1) * (t.q === 2 ? 2 : 1);
  }
  return { stm, htm, qtm, rotations };
}

export function scoreExecution(
  moves: string,
  options: ExecutionOptions = {},
): Execution {
  const p = profileOf(options.set ?? "pll", options.table !== false);
  const befores =
    options.before === undefined
      ? [0, 1, 2, 3]
      : [((options.before % 4) + 4) % 4];
  const afters =
    options.after === undefined
      ? p.final
        ? [0, 1, 2, 3]
        : [0]
      : [((options.after % 4) + 4) % 4];
  let raw = 0;
  let risk = 0;
  let strain = 0;
  let flow = 0;
  let plain: ReturnType<typeof once> | null = null;
  for (const before of befores)
    for (const after of afters) {
      const best = once(moves, p, before, after);
      if (!before && !after) plain = best;
      raw += best.raw;
      risk += best.risk;
      strain += best.strain;
      flow += best.flow;
    }
  const n = befores.length * afters.length * 1000;
  plain ??= once(moves, p, 0, 0);
  return {
    seconds: (raw + risk + strain + flow) / n,
    raw: raw / n,
    risk: risk / n,
    strain: strain / n,
    flow: flow / n,
    ...counts(moves),
    regrips: plain.regrips,
    fingering: stepsOf(plain.steps).join(" · "),
  };
}

const floors = new Map<string, readonly [number, number, number]>();
/**
 * A floor under `scoreExecution(moves, { set, before: 0, after: 0 }).seconds`. Rotations
 * are left out, as they only add: each turn at its cheapest trick, with the most a turn can
 * overlap the one before it (the opposite face's together, else another hand's overlap),
 * and no regrip, change of hold or grip left away from home. A search weighs many
 * answers by it and plays out only those that may still beat the ones it has.
 */
export function executionFloor(
  moves: readonly string[],
  set: ScoreSet = "pll",
): number {
  const p = profileOf(set, true);
  let ms = 0;
  let axis = "";
  for (const text of moves) {
    if (/^[xyz]/.test(text)) {
      axis = "";
      continue;
    }
    const key = `${set}/${text}`;
    let floor = floors.get(key);
    if (!floor) {
      const t = tokensOf(text)[0] as Token;
      const options = choices(t, p);
      const upper = t.face.toUpperCase();
      const flow =
        p.view === "slots" && AXIS[upper] === "z"
          ? upper === "F"
            ? 4
            : 12
          : 0;
      const best = (cut: number) =>
        flow +
        Math.min(
          ...options.map(
            (o) =>
              Math.max(o.ms * p.speed - cut, o.ms * p.speed * 0.4) +
              (o.risk ?? 0) * p.riskScale +
              (o.strain ?? 0),
          ),
        );
      floor = [best(0), best(W.overlap), best(W.together)];
      floors.set(key, floor);
    }
    const now = AXIS[(text[0] as string).toUpperCase()] as string;
    ms += !axis ? floor[0] : now === axis ? floor[2] : floor[1];
    axis = now;
  }
  return ms / 1000;
}
