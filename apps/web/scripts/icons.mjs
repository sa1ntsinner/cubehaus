// Renders every picture of the house mark (DESIGN.md, Decisions): a white 3×3 cube under a
// roof of two round-capped bars, on black. One shape, no colour, one source:
// scripts/mark/mark.svg, the drawing tuned for the iPhone icon (2026-12-16, owner), placed
// on a 1024 square as the iPhone shows it. Everything else is made from it here:
//   apps/web/public: favicon.svg, favicon-16/32.png, favicon.ico, apple-touch-icon.png,
//     icon-192/512.png, icon-maskable-512.png, social.png (the link preview)
//   apps/desktop: icon.svg (Linux, Flathub), src-tauri/app-icon.png (the source Tauri
//     makes the desktop sizes from)
//   apps/mobile: icon.png, icon-dark.png, icon-tinted.png (the iPhone and iPad app)
//   scripts/public/.github: icon.svg and social.png (the public repository's readme and
//     preview)
// Run from apps/web: node scripts/icons.mjs [--preview <path prefix>]
// `--ios` writes only the three iPhone files; `--ico` only packs public/favicon.ico again.
// The desktop sizes: `pnpm --filter @cubehaus/desktop tauri icon src-tauri/app-icon.png
// --ios-color '#000000'`, then `node scripts/icons.mjs --desktop-cuts` from apps/web on
// macOS, which puts the pixel-fitted cuts (below) into the 16 to 64 px desktop sizes.
//
// Small sizes. At 64 px and under the tuned tiles' gaps (13 units of 1024) fall under a
// pixel and close up. There the same drawing is fitted to the pixel grid: the sticker pitch
// is rounded down to whole pixels, the gaps between stickers are cut one pixel wide (the
// stickers shrink, the window and the door open by as much), and the mark moves by under a
// pixel so each gap lands on a pixel column. The roof is not changed.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// The source: the stickers' outline (grown by a stroke of `swell`), the roof as two strokes
// of `roof` width, and the placement: `size` times about the mark's centre.
const source = readFileSync(here("mark/mark.svg"), "utf8");
const [tiles, roofLines] = [...source.matchAll(/<path d="([^"]+)"/g)].map(
  (match) => match[1],
);
const number = (pattern) => Number(source.match(pattern)[1]);
const mark = {
  size: number(/scale\(([\d.]+)\)/),
  centre: [
    number(/translate\(-([\d.]+),-[\d.]+\)/),
    number(/translate\(-[\d.]+,-([\d.]+)\)/),
  ],
  swell: number(/stroke-width="([\d.]+)" stroke-linejoin/),
  roof: number(/stroke-width="([\d.]+)" stroke-linecap/),
};
// The cube's grid in the source's units (DESIGN.md: sticker 148, gap 22), and the middle
// of the first gap across and down.
const PITCH = 170;
const GAP = 22;
const FIRST_GAP = [427, 517];

// The dark theme's tokens (src/design/tokens.css).
const colours = { ground: "#000000", ink: "#ffffff" };
// The plate's corner on a full square, as on iOS: 22.5 % of the side.
const CORNER = 230.4;

// The mark's group, `scale` times its iPhone size, about the centre of a 1024 square.
// `pixels`: the icon's size when it is fitted to the pixel grid (see the head).
function drawing(scale = 1, pixels = 0) {
  let size = mark.size * scale;
  let shift = [0, 0];
  let tileLook = `stroke="${colours.ink}" stroke-width="${mark.swell}" stroke-linejoin="round"`;
  let defs = "";
  if (pixels) {
    const pitch = Math.floor((PITCH * size * pixels) / 1024);
    const perUnit = pitch / PITCH; // pixels per unit of the source
    size = (perUnit * 1024) / pixels;
    shift = FIRST_GAP.map((gap, axis) => {
      const at = (gap - mark.centre[axis]) * perUnit + pixels / 2;
      return ((Math.round(at - 0.5) + 0.5 - at) * 1024) / pixels;
    });
    // Cut each sticker back so a gap is one pixel: a stroke of the outline's own shape
    // taken out of it. Both without smoothing: the gap stands on a pixel column, and a
    // rasteriser that smooths the cut's edges (Chromium's headless shell on Linux, build
    // 80's CI) left a 1 px gap a sixth filled.
    const cut = 1 / perUnit - GAP;
    defs = `<mask id="gaps" maskUnits="userSpaceOnUse" x="-512" y="-512" width="2048" height="2048"><rect x="-512" y="-512" width="2048" height="2048" fill="#fff"/><path d="${tiles}" fill="none" stroke="#000" stroke-width="${round(cut)}" stroke-linejoin="round" shape-rendering="crispEdges"/></mask>`;
    tileLook = `mask="url(#gaps)" shape-rendering="crispEdges"`;
  }
  const place = `translate(${round(512 + shift[0])},${round(512 + shift[1])}) scale(${round(size)}) translate(-${mark.centre[0]},-${mark.centre[1]})`;
  return `<g transform="${place}">${defs}<path d="${tiles}" fill="${colours.ink}" fill-rule="evenodd" ${tileLook}/><path d="${roofLines}" fill="none" stroke="${colours.ink}" stroke-width="${mark.roof}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}
const round = (value) => Math.round(value * 1000) / 1000;

// ground: "square" fills the square (the system rounds it), "round" is a rounded plate
// with clear corners (browser tabs), "mac" is the macOS plate (824 of 1024, radius 185),
// "clear" is the mark alone on a transparent square.
function svg(ground, scale = 1, pixels = 0) {
  const plate =
    ground === "clear"
      ? ""
      : ground === "mac"
        ? `<rect x="100" y="100" width="824" height="824" rx="185" fill="${colours.ground}" stroke="#262626" stroke-width="4"/>`
        : `<rect width="1024" height="1024"${ground === "round" ? ` rx="${CORNER}"` : ""} fill="${colours.ground}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><title>cubehaus</title>${plate}${drawing(scale, pixels)}</svg>\n`;
}

// Maskable: the whole mark inside the safe circle (80 % of the square). The tuned mark's
// farthest point (the foot's outer corners) is 432 units from its centre at size 1.
const MASKABLE = 0.78;
// The macOS plate is 824 of the 1024 square.
const MAC = 824 / 1024;

const icons = [
  ["favicon-16.png", 16, "round", 1, 16],
  ["favicon-32.png", 32, "round", 1, 32],
  ["apple-touch-icon.png", 180, "square"],
  ["icon-192.png", 192, "square"],
  ["icon-512.png", 512, "square"],
  ["icon-maskable-512.png", 512, "square", MASKABLE],
  ["../../desktop/src-tauri/app-icon.png", 1024, "mac", MAC],
];
// The iPhone app (apps/mobile/icon*.png feed the app icon set).
// Default: the mark on a full black square, which iOS rounds itself, no transparency.
// Dark: the mark alone on a transparent square, over the background the system draws.
// Tinted: a grayscale image, which the default already is.
const iosIcons = [
  ["../../mobile/icon.png", 1024, "square"],
  ["../../mobile/icon-dark.png", 1024, "clear"],
  ["../../mobile/icon-tinted.png", 1024, "square"],
];

// The link previews: the mark on black, at the size the earlier mark had in them. The
// site's has the name under the mark, in the app's face.
function preview(width, height, perUnit, centreY, name) {
  const box = (1024 * perUnit) / mark.size; // the drawing's square, in pixels
  const word = name
    ? `<p style="position:absolute;left:0;right:0;top:${name.top}px;margin:0;text-align:center;font:600 ${name.size}px/1 Roboto;color:${colours.ink}">cubehaus</p>`
    : "";
  return `<style>@font-face{font-family:Roboto;src:url(data:font/woff2;base64,${readFileSync(here("../public/fonts/roboto.woff2")).toString("base64")}) format("woff2");font-weight:100 900}</style><div style="position:relative;width:${width}px;height:${height}px;background:${colours.ground}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" style="position:absolute;left:${(width - box) / 2}px;top:${centreY - box / 2}px;width:${box}px;height:${box}px">${drawing()}</svg>${word}</div>`;
}
const previews = [
  // 1200 × 630, the mark 285 px high over the name (index.html og:image).
  ["social.png", 1200, 630, 0.4266, 272, { top: 466, size: 66 }],
  // 1280 × 640, the mark alone (the public repository's social preview).
  ["../../../scripts/public/.github/social.png", 1280, 640, 0.5015, 320],
];

// favicon.ico, which a browser asks for by convention whatever the page declares: the 16
// and 32 px cuts as they are, PNG inside the ICO container (a 6-byte header, a 16-byte
// entry per image, then the files).
const faviconCut = (size) => here(`../public/favicon-${size}.png`);
function packIco(file, cuts) {
  const head = Buffer.alloc(6 + 16 * cuts.length);
  head.writeUInt16LE(1, 2); // an icon
  head.writeUInt16LE(cuts.length, 4);
  let at = head.length;
  cuts.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    head.writeUInt8(size, entry);
    head.writeUInt8(size, entry + 1);
    head.writeUInt16LE(1, entry + 4); // colour planes
    head.writeUInt16LE(32, entry + 6); // bits per pixel
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += png.length;
  });
  writeFileSync(file, Buffer.concat([head, ...cuts.map(({ png }) => png)]));
}
function webIco() {
  packIco(
    here("../public/favicon.ico"),
    [16, 32].map((size) => ({ size, png: readFileSync(faviconCut(size)) })),
  );
}

const mac = process.platform === "darwin";
async function renderer() {
  const browser = await chromium.launch({
    ...(mac ? { channel: "chromium" } : {}),
    args: ["--use-angle=metal", ...(mac ? ["--enable-gpu"] : [])],
  });
  async function render(file, width, height, page, clear) {
    const tab = await browser.newPage({ viewport: { width, height } });
    await tab.setContent(
      `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}body>svg{width:${width}px;height:${height}px}</style>${page}`,
    );
    await tab.evaluate(() => document.fonts.ready);
    writeFileSync(
      file,
      await tab.screenshot({ type: "png", omitBackground: clear }),
    );
    await tab.close();
  }
  return { render, close: () => browser.close() };
}

// The desktop's small sizes: 16 and 32 are the tab's cuts (the plate fills the square, as
// the system's small icons do), 48 and 64 the macOS plate fitted to the pixel grid.
async function desktopCuts() {
  const desktop = (name) => here(`../../desktop/src-tauri/icons/${name}`);
  const temp = mkdtempSync(join(tmpdir(), "cubehaus-icons-"));
  try {
    const { render, close } = await renderer();
    const cutFile = (size) =>
      size <= 32 ? faviconCut(size) : join(temp, `mac-${size}.png`);
    for (const size of [48, 64])
      await render(cutFile(size), size, size, svg("mac", MAC, size), true);
    await close();

    copyFileSync(cutFile(32), desktop("32x32.png"));
    copyFileSync(cutFile(64), desktop("64x64.png"));
    // Keep Tauri's other Windows sizes and replace the small ones.
    const ico = readFileSync(desktop("icon.ico"));
    const cuts = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
      const entry = 6 + 16 * index;
      const size = ico.readUInt8(entry);
      const offset = ico.readUInt32LE(entry + 12);
      const length = ico.readUInt32LE(entry + 8);
      const png = [16, 32, 48, 64].includes(size)
        ? readFileSync(cutFile(size))
        : ico.subarray(offset, offset + length);
      return { size, png };
    });
    packIco(desktop("icon.ico"), cuts);

    const iconset = join(temp, "icon.iconset");
    execFileSync("iconutil", [
      "-c",
      "iconset",
      "-o",
      iconset,
      desktop("icon.icns"),
    ]);
    for (const [size, name] of [
      [16, "icon_16x16.png"],
      [32, "icon_16x16@2x.png"],
      [32, "icon_32x32.png"],
      [64, "icon_32x32@2x.png"],
    ]) {
      copyFileSync(cutFile(size), join(iconset, name));
    }
    execFileSync("iconutil", [
      "-c",
      "icns",
      "-o",
      desktop("icon.icns"),
      iconset,
    ]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv.includes("--ico")) {
  webIco();
  process.exit(0);
}
if (process.argv.includes("--desktop-cuts")) {
  await desktopCuts();
  process.exit(0);
}

const only = process.argv.includes("--ios");
const previewAt = process.argv.indexOf("--preview");
const out = (name) =>
  previewAt === -1
    ? here(`../public/${name}`)
    : `${process.argv[previewAt + 1]}-${name.split("/").pop()}`;

if (!only) {
  // The SVG favicon, for browsers that take it: the 32 px cut, since a tab shows it small.
  writeFileSync(out("favicon.svg"), svg("round", 1, 32));
  // The scalable icon for Linux and the public readme: the mark on the rounded plate.
  const plate = svg("round");
  writeFileSync(out("../../desktop/icon.svg"), plate);
  writeFileSync(out("../../../scripts/public/.github/icon.svg"), plate);
}

const { render, close } = await renderer();
if (!only) {
  for (const [name, size, ground, scale, pixels] of icons)
    await render(
      out(name),
      size,
      size,
      svg(ground, scale, pixels),
      ground !== "square",
    );
  for (const [name, width, height, perUnit, centreY, word] of previews)
    await render(
      out(name),
      width,
      height,
      preview(width, height, perUnit, centreY, word),
      false,
    );
}
for (const [name, size, ground] of iosIcons)
  await render(out(name), size, size, svg(ground), ground !== "square");
await close();
if (previewAt === -1 && !only) webIco();
