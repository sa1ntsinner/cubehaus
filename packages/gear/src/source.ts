import type { Confidence, Scale, Source, Text } from "./types";

const SEEN = "2026-12-24";

export const t = (en: string, ru: string): Text => ({ en, ru });

const scale =
  (confidence: Confidence) =>
  (value: number): Scale => ({ value, confidence });

export const maker = scale("maker");
export const several = scale("several");
export const inferred = scale("inferred");

/** A page that was read itself. */
export const page = (url: string, title: string): Source => ({
  url,
  title,
  seen: SEEN,
  read: "page",
});

/** A page that was read as a search engine's digest. */
export const found = (url: string, title: string): Source => ({
  url,
  title,
  seen: SEEN,
  read: "search",
});

const shop = (base: string, name: string) => (path: string, title: string) =>
  found(`${base}${path}`, `${name}: ${title}`);

export const cubicle = shop(
  "https://www.thecubicle.com/products/",
  "TheCubicle",
);
export const scs = shop("https://speedcubeshop.com/products/", "SpeedCubeShop");
export const cuboss = shop("https://cuboss.com/shop/", "Cuboss");
export const gan = shop("https://www.gancube.com/products/", "GANCUBE");
export const kewbz = shop("https://kewbz.co.uk/products/", "KewbzUK");

/** Pages many entries lean on. */
export const LUBE_GUIDE_PL = page(
  "https://strefa-kostek.pl/en/blog/post/139-how-to-lube-a-speed-cube-lube-guide.html",
  "Strefa Kostek: guide to cube lubes",
);
export const LUBE_GUIDE_CUBICLE = page(
  "https://www.thecubicle.com/blogs/thecubicle-blogs/2020-lube-guide",
  "TheCubicle: 2020 lube guide",
);
export const LUBE_GUIDE_SCS = page(
  "https://speedcubeshop.com/a/blog/what-is-speed-cube-lube",
  "SpeedCubeShop: which lube to use",
);
export const LUBE_GUIDE_GAN = page(
  "https://www.gancube.com/blogs/gan_news/how-to-lube-a-speedcube",
  "GANCUBE: how to lube a speed cube",
);
export const LUBE_CHART_CUBOSS = page(
  "https://cuboss.com/?p=7601",
  "Cuboss: lube comparison",
);
export const GAN_WHO_USES = page(
  "https://www.gancube.com/blogs/gan_news/what-cube-do-speedcubers-use",
  "GANCUBE: main cubes of championship finalists",
);
export const GAN_EVOLUTION = page(
  "https://www.gancube.com/blogs/gan_news/gancube-flagship-evolution",
  "GANCUBE: flagships from GAN 11 to GAN 16",
);
