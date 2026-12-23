import type { SetId, TrainerCaseData } from "./types";

const loaders: Record<SetId, () => Promise<readonly TrainerCaseData[]>> = {
  pll: () => import("./data/pll").then(({ PLL }) => PLL),
  oll: () => import("./data/oll").then(({ OLL }) => OLL),
  coll: () => import("./data/coll").then(({ COLL }) => COLL),
  cmll: () => import("./data/cmll").then(({ CMLL }) => CMLL),
  f2l: () => import("./data/f2l").then(({ F2L }) => F2L),
  "f2l-left": () => import("./data/f2l-left").then(({ F2L_LEFT }) => F2L_LEFT),
  "f2l-back": () => import("./data/f2l-back").then(({ F2L_BACK }) => F2L_BACK),
  "f2l-back-left": () =>
    import("./data/f2l-back-left").then(({ F2L_BACK_LEFT }) => F2L_BACK_LEFT),
  "ls-front": () => import("./data/ls-front").then(({ LS_FRONT }) => LS_FRONT),
  "ls-right": () => import("./data/ls-right").then(({ LS_RIGHT }) => LS_RIGHT),
  "four-parity": () =>
    import("./data/four-parity").then(({ FOUR_PARITY }) => FOUR_PARITY),
  "four-l2c": () => import("./data/four-l2c").then(({ FOUR_L2C }) => FOUR_L2C),
  "four-l2e": () => import("./data/four-l2e").then(({ FOUR_L2E }) => FOUR_L2E),
  "five-l2c": () => import("./data/five-l2c").then(({ FIVE_L2C }) => FIVE_L2C),
  "five-l2e": () => import("./data/five-l2e").then(({ FIVE_L2E }) => FIVE_L2E),
  "oh-pll": () => import("./data/oh-pll").then(({ OH_PLL }) => OH_PLL),
  "oh-oll": () => import("./data/oh-oll").then(({ OH_OLL }) => OH_OLL),
  "oh-pll-right": () =>
    import("./data/oh-pll-right").then(({ OH_PLL_RIGHT }) => OH_PLL_RIGHT),
  "oh-oll-right": () =>
    import("./data/oh-oll-right").then(({ OH_OLL_RIGHT }) => OH_OLL_RIGHT),
  "two-oll": () => import("./data/two-oll").then(({ TWO_OLL }) => TWO_OLL),
  "two-pbl": () => import("./data/two-pbl").then(({ TWO_PBL }) => TWO_PBL),
  "two-cll": () => import("./data/two-cll").then(({ TWO_CLL }) => TWO_CLL),
  "two-adj": () => import("./data/two-adj").then(({ TWO_ADJ }) => TWO_ADJ),
  "two-diag": () => import("./data/two-diag").then(({ TWO_DIAG }) => TWO_DIAG),
  "two-anti": () => import("./data/two-anti").then(({ TWO_ANTI }) => TWO_ANTI),
};

export const loadTrainerSet = (id: SetId) => loaders[id]();

/** The sets with cases of their own (Anti-CLL's are EG-2's). */
export const trainerSetIds = (Object.keys(loaders) as SetId[]).filter(
  (set) => set !== "two-anti",
) as Exclude<SetId, "two-anti">[];
