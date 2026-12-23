import type { BigSetId } from "./big-picture";
import type { Metrics } from "./metrics";

export type LastLayerSet = "pll" | "oll" | "coll";
export type SetId =
  | LastLayerSet
  | "cmll"
  | "f2l"
  | "f2l-left"
  | "f2l-back"
  | "f2l-back-left"
  | LastSlotSetId
  | TwoSetId
  | OneHandedSetId
  | BigSetId;

/**
 * One-handed PLL and OLL: the same cases with algorithms chosen for one hand, written for
 * the left hand (`-right`: each seen in the mirror, for the right).
 */
export type OneHandedSetId =
  | "oh-pll"
  | "oh-oll"
  | "oh-pll-right"
  | "oh-oll-right";

/**
 * Last slot: insert the joined pair (R U' R' or F' U F, front right) and orient the last
 * layer's corners with it, its edges already oriented.
 */
export type LastSlotSetId = "ls-right" | "ls-front";

/**
 * The 2×2 sets: orient the top (OLL), both layers' places (PBL), the top in one (CLL), and
 * the top in one with the bottom's pieces swapped side by side (`two-adj`, EG-1) or across
 * (`two-diag`, EG-2). Anti-CLL (`two-anti`) meets EG-2's states and solves them with CLL's
 * algorithms (anti-cll.ts); a case's id ends as its EG-2 case's.
 */
export type TwoSetId =
  | "two-oll"
  | "two-pbl"
  | "two-cll"
  | "two-adj"
  | "two-diag"
  | "two-anti";

/** A case as shipped: built by build.ts from verified candidates. */
export type TrainerCaseData = {
  id: string;
  label: string;
  /** PLL: edges, corners, adjacent, diagonal, g. OLL: its edge shape. COLL: its corners' shape. */
  group: string;
  /**
   * The case's displayed member: last-layer digits (llKey), for F2L
   * the pair's corner place, twist, edge place and flip, for a 4×4 or 5×5 case its
   * picture's letters (big-picture.ts).
   */
  state: string;
  /** Best first; `auf` is the U turns before it, counted from the picture. */
  algs: readonly {
    /** Other stored spellings of these turns, local to this case. */
    aliases?: readonly string[];
    setup?: string;
    moves: string;
    auf: number;
    metrics: Metrics;
    /** Not a writing people use (written.ts): shown only with the whole list. */
    odd?: true;
  }[];
  retiredAlgs?: TrainerCaseData["algs"];
  recognise: { en: string; ru: string } | null;
  /**
   * F2L only: what the main algorithm does, in plain words read from the cube model as it
   * is played (f2l-idea.ts); null where the algorithm has no clear shape.
   */
  idea?: { en: string; ru: string } | null;
  subsets: readonly string[];
  /**
   * EG-2 and Anti-CLL, one state solved two ways: the CLL case Anti-CLL plays it as (null
   * for the swap alone) with its name, and how much longer Anti-CLL's default is than
   * EG-2's, in turns and in the model's seconds.
   */
  swap?: {
    cll: string | null;
    label: string | null;
    turns: number;
    seconds: number;
  };
  /**
   * 2×2, last slot, CMLL and the big cubes: drill scrambles made at build time, each
   * leading to the case.
   */
  scrambles?: readonly string[];
  /**
   * Last slot only: the case's pictures, `top` as the OLL pictures (21 letters), `slot` as
   * the F2L pictures (27 letters, `U` a last-layer sticker showing the top colour, `x` one
   * that says nothing).
   */
  pictures?: { top: string; slot: string };
};

/**
 * An OLLCP case (ollcp.ts): the last layer oriented and its corners placed in one
 * algorithm. `oll` is the OLL case it belongs to (1 to 57, 0 for the skip's two) and
 * `group` that case's label, for a grouped list. Not among the trainer's sets yet.
 */
export type OllcpCaseData = TrainerCaseData & {
  oll: number;
  scrambles: readonly string[];
};

/** An OLLCP case without its algorithms: enough to list it and draw its picture. */
export type OllcpEntry = Pick<
  OllcpCaseData,
  "id" | "label" | "group" | "oll" | "state"
>;
