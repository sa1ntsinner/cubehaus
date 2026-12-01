/**
 * Cases where cubers agree which algorithm is the better one (docs/algorithm-scoring.md
 * names the sources). The model must rank `preferred` ahead of `alternative`; its weights
 * were tuned until it did, and execution.test.ts keeps it so.
 */
export const calibration = [
  {
    label: "PLL H",
    set: "pll",
    preferred: "M2 U M2 U2 M2 U M2",
    alternative: "R2 U2 R U2 R2 U2 R2 U2 R U2 R2",
  },
  {
    label: "PLL T",
    set: "pll",
    preferred: "R U R' U' R' F R2 U' R' U' R U R' F'",
    alternative: "R2 u R2 u' R2 F2 u' F2 u F2",
  },
  {
    label: "PLL Ua",
    set: "pll",
    preferred: "M2 U M U2 M' U M2",
    alternative: "R U R' U R' U' R2 U' R' U R' U R",
  },
  {
    label: "PLL Z",
    set: "pll",
    preferred: "M' U' M2 U' M2 U' M' U2 M2",
    alternative: "R' U' R U' R U R U' R' U R U R2 U' R'",
  },
  {
    label: "PLL Jb",
    set: "pll",
    preferred: "R U R' F' R U R' U' R' F R2 U' R'",
    alternative: "R U2 R' U' R U2 L' U R' U' L",
  },
  {
    label: "PLL Ja",
    set: "pll",
    preferred: "R' U L' U2 R U' R' U2 R L",
    alternative: "R' U2 R U R' U2 L U' R U L'",
  },
  {
    label: "PLL Aa",
    set: "pll",
    preferred: "x R' U R' D2 R U' R' D2 R2 x'",
    alternative: "R' F R' B2 R F' R' B2 R2",
  },
  {
    label: "PLL E",
    set: "pll",
    preferred: "x' R U' R' D R U R' D' R U R' D R U' R' D' x",
    alternative: "R2 U R' U' y R U R' U' R U R' U' R U R' y' R U' R2",
  },
  {
    label: "PLL Y",
    set: "pll",
    preferred: "F R U' R' U' R U R' F' R U R' U' R' F R F'",
    alternative: "R2 U' R2 U' R2 U y' R U R' B2 R U' R'",
  },
  {
    label: "PLL F",
    set: "pll",
    preferred: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
    alternative: "R' U2 R' U' y R' F' R2 U' R' U R' F R U' F",
  },
  {
    label: "PLL Ga",
    set: "pll",
    preferred: "R2 U R' U R' U' R U' R2 D U' R' U R D'",
    alternative: "L2 F2 L' U2 L' U2 L F' L' U' L U L F' L2",
  },
  {
    label: "PLL Ga, no rotation",
    set: "pll",
    preferred: "R2 U R' U R' U' R U' R2 D U' R' U R D'",
    alternative: "R2 u R' U R' U' R u' R2 y' R' U R",
  },
  {
    label: "PLL Ra",
    set: "pll",
    preferred: "R U' R' U' R U R D R' U' R D' R' U2 R'",
    alternative: "R U' R F2 U R U R U' R' U' F2 R2",
  },
  {
    label: "PLL Na",
    set: "pll",
    preferred: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'",
    alternative: "z D R' U R2 D' R D U' R' U R2 D' R U' R z'",
  },
  {
    label: "OLL 21",
    set: "oll",
    preferred: "R U R' U R U' R' U R U2 R'",
    alternative: "F R U R' U' R U R' U' R U R' U' F'",
  },
  {
    label: "OLL 22",
    set: "oll",
    preferred: "R U2 R2 U' R2 U' R2 U2 R",
    alternative: "f R U R' U' f' F R U R' U' F'",
  },
  {
    label: "OLL 26",
    set: "oll",
    preferred: "R U2 R' U' R U' R'",
    alternative: "L' U R U' L U R'",
  },
  {
    label: "OLL 27, the right hand",
    set: "oll",
    preferred: "R U R' U R U2 R'",
    alternative: "L' U2 L U L' U L",
  },
  {
    label: "OLL 33",
    set: "oll",
    preferred: "R U R' U' R' F R F'",
    alternative: "L' U' L U L F' L' F",
  },
  {
    label: "OLL 37",
    set: "oll",
    preferred: "F R' F' R U R U' R'",
    alternative: "F R U' R' U' R U R' F'",
  },
  {
    label: "OLL 45",
    set: "oll",
    preferred: "F R U R' U' F'",
    alternative: "F' L' U' L U F",
  },
  {
    label: "OLL 57",
    set: "oll",
    preferred: "R U R' U' M' U R U' r'",
    alternative: "R U R' U' r R' U R U' r'",
  },
  {
    label: "F2L, the pair split on top",
    set: "f2l",
    preferred: "R U' R' U R U' R'",
    alternative: "F' U2 F R U2 R'",
  },
  {
    label: "F2L, the pair joined",
    set: "f2l",
    preferred: "R U R'",
    alternative: "F' U2 F U R U' R'",
  },
  {
    label: "F2L, both pieces in the slot",
    set: "f2l",
    preferred: "R U' R' U' R U' R' U R U' R'",
    alternative: "R U R U2 R' U' R U' R2",
  },
  {
    label: "2×2 CLL, the Sune",
    set: "two-cll",
    preferred: "R U R' U R U2 R'",
    alternative: "R' F2 R U R' F R",
  },
  {
    label: "2×2 CLL, the bars",
    set: "two-cll",
    preferred: "R2 U2 R' U2 R2",
    alternative: "F2 U2 F U2 F2",
  },
  {
    label: "CMLL, O adjacent",
    set: "cmll",
    preferred: "R U R' F' R U R' U' R' F R2 U' R'",
    alternative: "R U2 R' U' R U2 L' U R' U' L",
  },
  {
    label: "One-handed PLL H",
    set: "oh-pll",
    preferred: "R2 U2 R U2 R2 U2 R2 U2 R U2 R2",
    alternative: "M2 U M2 U2 M2 U M2",
  },
  {
    label: "One-handed PLL Ua",
    set: "oh-pll",
    preferred: "R U' R U R U R U' R' U' R2",
    alternative: "M2 U M U2 M' U M2",
  },
  {
    label: "One-handed PLL T",
    set: "oh-pll",
    preferred: "R U R' U' R' F R2 U' R' U' R U R' F'",
    alternative: "R2 u R2 u' R2 F2 u' F2 u F2",
  },
  {
    label: "4×4 PLL parity",
    set: "four-parity",
    preferred: "2R2 U2 2R2 Uw2 2R2 Uw2",
    alternative: "Rw2 F2 U2 Rw2 R2 U2 F2 Rw2",
  },
] as const;

/**
 * The scale the weights are held to: about fifteen turns a second through a T
 * permutation, which is a fast solver and not a record (docs/algorithm-scoring.md). These
 * are targets we chose, not measurements; they keep a later change of weights from
 * drifting, and say nothing about which algorithm is better.
 */
export const timed = [
  {
    label: "PLL T",
    set: "pll",
    moves: "R U R' U' R' F R2 U' R' U' R U R' F'",
    seconds: 0.95,
    within: 0.15,
  },
  {
    label: "PLL H",
    set: "pll",
    moves: "M2 U M2 U2 M2 U M2",
    seconds: 0.7,
    within: 0.15,
  },
  {
    label: "PLL Ua",
    set: "pll",
    moves: "M2 U M U2 M' U M2",
    seconds: 0.65,
    within: 0.15,
  },
  {
    label: "OLL 27",
    set: "oll",
    moves: "R U R' U R U2 R'",
    seconds: 0.5,
    within: 0.12,
  },
  {
    label: "six sexy moves",
    set: "oll",
    moves: "R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'",
    seconds: 1.6,
    within: 0.3,
  },
] as const;
