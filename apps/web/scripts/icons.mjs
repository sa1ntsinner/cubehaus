// Renders every picture of the house mark (DESIGN.md, Decisions): a white house of cube
// stickers on black. The window's sticker has popped out and sits on the roof as the
// chimney. One drawing (2026-12-24, owner) in three cuts, in scripts/mark on a 1024 square:
//   mark.svg      the full drawing, for 60 px and up
//   mark-32.svg   drawn on a 32 px grid, for about 24 to 59 px: every seam is one pixel
//   mark-16.svg   drawn on a 16 px grid, below that: the wall over the foot is one piece
//   name.svg      the name under the mark in the link preview
// Everything else is made from them here:
//   apps/web/public: favicon.svg, favicon-16/32.png, favicon.ico, apple-touch-icon.png,
//     icon-192/512.png, icon-maskable-512.png, social.png (the link preview)
//   apps/desktop: icon.svg (Linux, Flathub), src-tauri/app-icon.png (the source Tauri
//     makes the desktop sizes from)
//   apps/mobile: icon.png, icon-dark.png, icon-tinted.png (the iPhone and iPad app)
//   scripts/public/.github: icon.svg and social.png (the public repository's readme and
//     preview)
// Run from apps/web: node scripts/icons.mjs [--preview <path prefix>]
// It draws with `rsvg-convert` (librsvg; `brew install librsvg`), no browser.
// `--ios` writes only the three iPhone files; `--ico` only packs public/favicon.ico again.
// The desktop sizes: `pnpm --filter @cubehaus/desktop tauri icon src-tauri/app-icon.png
// --ios-color '#000000'`, then `node scripts/icons.mjs --desktop-cuts` from apps/web on
// macOS, which puts the small cuts into the desktop sizes under 60 px.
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
import { PNG } from "pngjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// The dark theme's tokens (src/design/tokens.css).
const colours = { ground: "#000000", ink: "#ffffff" };
// The plate's corner on a full square, as on iOS: 22.5 % of the side.
const CORNER = 230.4;

// The shapes of a source file, in the icon's ink.
const shapes = (file) =>
  readFileSync(here(`mark/${file}.svg`), "utf8")
    .replace(/<!--.*?-->|<title>.*?<\/title>|<\/?svg[^>]*>/gs, "")
    .replaceAll("currentColor", colours.ink)
    .replace(/\n\s*/g, "");
const cuts = {
  full: shapes("mark"),
  32: shapes("mark-32"),
  16: shapes("mark-16"),
};

const round = (value) => Math.round(value * 1000) / 1000;
// A drawing `scale` times its size about the centre of the 1024 square.
const about = (scale, inner) =>
  scale === 1
    ? inner
    : `<g transform="translate(512,512) scale(${round(scale)}) translate(-512,-512)">${inner}</g>`;

// ground: "square" fills the square (the system rounds it), "round" is a rounded plate
// with clear corners (browser tabs), "mac" is the macOS plate (824 of 1024, radius 185),
// "macSquare" is that plate on a full black square, "clear" is the mark alone on a
// transparent square. `plate` is the macOS plate's own size, for Android's launchers.
function svg(ground, scale = 1, cut = "full", plate = 1) {
  const square = (corner = "") =>
    `<rect width="1024" height="1024"${corner} fill="${colours.ground}"/>`;
  const macPlate = about(
    plate,
    `<rect x="100" y="100" width="824" height="824" rx="185" fill="${colours.ground}" stroke="#262626" stroke-width="4"/>`,
  );
  const grounds = {
    clear: "",
    square: square(),
    round: square(` rx="${CORNER}"`),
    mac: macPlate,
    macSquare: square() + macPlate,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><title>cubehaus</title>${grounds[ground]}${about(scale, cuts[cut])}</svg>\n`;
}

// Maskable: the whole mark inside the safe circle (80 % of the square). The mark's
// farthest point (the foot's outer corners) is 440 units from the centre at size 1.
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

// The link previews: the mark on black, `high` pixels high. The site's has the name under
// the mark, in the app's face.
const MARK_HEIGHT = 772; // the drawing's own, of 1024
const nameShape = shapes("name");
const NAME_WIDTH = 8904; // the word, in the font's units (2048 to the em)
function preview(width, height, high, centreY, name) {
  const perUnit = high / MARK_HEIGHT;
  const word = name
    ? `<g transform="translate(${round((width - (NAME_WIDTH * name.size) / 2048) / 2)},${name.baseline}) scale(${name.size / 2048})">${nameShape}</g>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${colours.ground}"/><g transform="translate(${width / 2},${centreY}) scale(${round(perUnit)}) translate(-512,-512)">${cuts.full}</g>${word}</svg>`;
}
const previews = [
  // 1200 × 630, the mark over the name (index.html og:image).
  ["social.png", 1200, 630, 285, 272, { baseline: 521.5, size: 66 }],
  // 1280 × 640, the mark alone (the public repository's social preview).
  ["../../../scripts/public/.github/social.png", 1280, 640, 335, 320],
];

// favicon.ico, which a browser asks for by convention whatever the page declares: the 16
// and 32 px cuts as they are, PNG inside the ICO container (a 6-byte header, a 16-byte
// entry per image, then the files).
const faviconCut = (size) => here(`../public/favicon-${size}.png`);
function packIco(file, images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); // an icon
  head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    head.writeUInt8(size, entry);
    head.writeUInt8(size, entry + 1);
    head.writeUInt16LE(1, entry + 4); // colour planes
    head.writeUInt16LE(32, entry + 6); // bits per pixel
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += png.length;
  });
  writeFileSync(file, Buffer.concat([head, ...images.map(({ png }) => png)]));
}
function webIco() {
  packIco(
    here("../public/favicon.ico"),
    [16, 32].map((size) => ({ size, png: readFileSync(faviconCut(size)) })),
  );
}

// A picture without a clear pixel is written without an alpha channel: the App Store
// refuses one in an app's icon.
function render(file, width, height, picture, clear) {
  const png = execFileSync(
    "rsvg-convert",
    ["-w", String(width), "-h", String(height)],
    { input: picture, maxBuffer: 1 << 26 },
  );
  writeFileSync(
    file,
    clear ? png : PNG.sync.write(PNG.sync.read(png), { colorType: 2 }),
  );
}

// The desktop set's sizes under 60 px, over the ones Tauri scales down from the full
// drawing. 16 and 32 are the tab's cuts (the plate fills the square, as the system's small
// icons do); the rest keep Tauri's plate. Where a cut fits the plate at its own 16 or 32 px
// it is drawn at exactly that size (`own`), so its seams stay one whole pixel wide. At 24 px
// the plate itself is 19 px, hence the 16 px cut.
const own = (cut, size) => cut / size;
const macCuts = {
  20: ["macSquare", own(16, 20), 16],
  24: ["mac", own(16, 24), 16],
  29: ["macSquare", MAC, 32],
  30: ["mac", MAC, 32],
  40: ["macSquare", own(32, 40), 32],
  44: ["mac", own(32, 44), 32],
  48: ["mac", own(32, 48), 32],
  50: ["mac", own(32, 50), 32],
  58: ["macSquare", MAC, 32],
  64: ["mac", MAC, "full"],
};
// Android's 48 px launchers hold a smaller plate; the two sizes are Tauri's.
const launchers = { ic_launcher: 0.8375, ic_launcher_round: 0.9147 };

function desktopCuts() {
  const desktop = (name) => here(`../../desktop/src-tauri/icons/${name}`);
  const temp = mkdtempSync(join(tmpdir(), "cubehaus-icons-"));
  try {
    const cutFile = (size) =>
      size === 16 || size === 32
        ? faviconCut(size)
        : join(temp, `mac-${size}.png`);
    for (const [size, look] of Object.entries(macCuts))
      render(cutFile(Number(size)), size, size, svg(...look), true);
    for (const [size, name] of [
      [32, "32x32.png"],
      [64, "64x64.png"],
      [30, "Square30x30Logo.png"],
      [44, "Square44x44Logo.png"],
      [50, "StoreLogo.png"],
      [20, "ios/AppIcon-20x20@1x.png"],
      [29, "ios/AppIcon-29x29@1x.png"],
      [40, "ios/AppIcon-20x20@2x.png"],
      [40, "ios/AppIcon-20x20@2x-1.png"],
      [40, "ios/AppIcon-40x40@1x.png"],
      [58, "ios/AppIcon-29x29@2x.png"],
      [58, "ios/AppIcon-29x29@2x-1.png"],
    ])
      copyFileSync(cutFile(size), desktop(name));
    for (const [name, plate] of Object.entries(launchers))
      render(
        desktop(`android/mipmap-mdpi/${name}.png`),
        48,
        48,
        svg("mac", own(32, 48), 32, plate),
        true,
      );

    // Keep Tauri's 256 px Windows size and replace the small ones.
    const ico = readFileSync(desktop("icon.ico"));
    const images = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
      const entry = 6 + 16 * index;
      const size = ico.readUInt8(entry);
      const offset = ico.readUInt32LE(entry + 12);
      const length = ico.readUInt32LE(entry + 8);
      const png = [16, 24, 32, 48, 64].includes(size)
        ? readFileSync(cutFile(size))
        : ico.subarray(offset, offset + length);
      return { size, png };
    });
    packIco(desktop("icon.ico"), images);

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
  desktopCuts();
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

if (!only) {
  for (const [name, size, ground, scale, cut] of icons)
    render(out(name), size, size, svg(ground, scale, cut), ground !== "square");
  for (const [name, width, height, high, centreY, word] of previews)
    render(
      out(name),
      width,
      height,
      preview(width, height, high, centreY, word),
      false,
    );
}
for (const [name, size, ground] of iosIcons)
  render(out(name), size, size, svg(ground), ground !== "square");
if (previewAt === -1 && !only) webIco();
