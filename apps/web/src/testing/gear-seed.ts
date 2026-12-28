import type { OwnCube } from "@cubehaus/gear";

/**
 * Test hooks only: the person's main cube as `gear-...` states have it. One whose steps
 * are counted, one set in words, and one the list does not have under a long name.
 */
export const gearSeeds: Readonly<Record<string, OwnCube>> = {
  "gear-gan16": {
    cube: "gan-16",
    name: "GAN 16 MagLev",
    travel: 3,
    force: 8,
    magnets: "medium",
    pieces: "adheron",
  },
  "gear-weilong": {
    cube: "weilong-v11",
    name: "WeiLong V11",
    feel: "loose",
    core: "lubest-pro",
  },
  "gear-own-name": {
    name: "Очень старый куб с длинным названием, 2016 год",
    feel: "tight",
  },
};
