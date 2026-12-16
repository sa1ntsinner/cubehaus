// Renders the app icons into public/ from the house mark (DESIGN.md, Decisions): a white
// 3×3 cube under a roof of two bars, on black. One shape, no colour.
// Run from apps/web: node scripts/icons.mjs [--preview <path prefix>]
// `node scripts/icons.mjs --ico` only packs public/favicon.ico again from the two PNG cuts.
// The mark lives in scripts/mark/ as outlines in three cuts:
//   mark.svg     the full mark (window and door), for 64 px and up
//   mark-32.svg  rounded cubies with the window and door aligned to the pixel grid
//   mark-16.svg  square cubies with a two-pixel window and a one-pixel door
// The desktop source (1024 px, macOS plate on a transparent square) then feeds
// `pnpm --filter @cubehaus/desktop tauri icon src-tauri/app-icon.png --ios-color '#000000'`.
// After Tauri generates the desktop assets, use `node scripts/icons.mjs --desktop-cuts`
// from apps/web on macOS to apply the pixel cuts at 16 and 32 px.
// The iPhone app's icons are apps/mobile/icon*.png, written here too, from their own
// tuned drawing in scripts/mark/ios/ (thicker tiles, a round-capped roof, the mark larger;
// 2026-12-16, owner): `node scripts/icons.mjs --ios` writes only those three.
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
function cut(name) {
  const source = readFileSync(here(`mark/${name}.svg`), "utf8");
  const size = Number(source.match(/viewBox="0 0 (\d+) /)[1]);
  return { path: source.match(/ d="([^"]+)"/)[1].trim(), size };
}

// The dark theme's tokens (src/design/tokens.css).
const colours = { ground: "#000000", ink: "#ffffff" };
// The plate's corner on a full square, as on iOS: 22.5 % of the side.
const CORNER = 230.4;

// ground: "square" fills the square (the system rounds it), "round" is a rounded plate
// with clear corners (browser tabs), "mac" is the macOS plate (824 of 1024, radius 185),
// "clear" is the mark alone on a transparent square.
// scale shrinks the mark about the centre.
function svg(name, ground, scale = 1) {
  const plate =
    ground === "clear"
      ? ""
      : ground === "mac"
        ? `<rect x="100" y="100" width="824" height="824" rx="185" fill="${colours.ground}" stroke="#262626" stroke-width="4"/>`
        : `<rect width="1024" height="1024"${ground === "round" ? ` rx="${CORNER}"` : ""} fill="${colours.ground}"/>`;
  const at = 512 * (1 - scale);
  const { path, size } = cut(name);
  const markScale = (1024 / size) * scale;
  const place =
    markScale === 1
      ? ""
      : ` transform="translate(${at} ${at}) scale(${markScale})"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><title>cubehaus</title>${plate}<path${place} fill="${colours.ink}" fill-rule="evenodd" d="${path}"/></svg>\n`;
}

const icons = [
  ["favicon-16.png", 16, "mark-16", "round"],
  ["favicon-32.png", 32, "mark-32", "round"],
  ["apple-touch-icon.png", 180, "mark", "square"],
  ["icon-192.png", 192, "mark", "square"],
  ["icon-512.png", 512, "mark", "square"],
  // Maskable: the mark inside the safe circle (80 % of the square).
  ["icon-maskable-512.png", 512, "mark", "square", 0.8],
  // Desktop source: the mark on the macOS plate.
  ["../../desktop/src-tauri/app-icon.png", 1024, "mark", "mac", 824 / 1024],
];

// The iPhone app (apps/mobile/icon*.png feed the app icon set), from
// its own drawing, not the shared mark. Default: the mark on a full black square, which
// iOS rounds itself, no transparency. Dark: the mark alone on a transparent square, over
// the background the system draws. Tinted: a grayscale image, which the default already is.
const iosIcons = [
  ["../../mobile/icon.png", "app-icon.svg", "square"],
  ["../../mobile/icon-dark.png", "app-icon-glyph.svg", "clear"],
  ["../../mobile/icon-tinted.png", "app-icon.svg", "square"],
];

// favicon.ico, which a browser asks for by convention whatever the page declares: the 16
// and 32 px cuts as they are, PNG inside the ICO container (a 6-byte header, a 16-byte
// entry per image, then the files).
const faviconCut = (size) => here(`../public/favicon-${size}.png`);
const pixelCuts = [16, 32];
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
    pixelCuts.map((size) => ({
      size,
      png: readFileSync(faviconCut(size)),
    })),
  );
}
function desktopCuts() {
  const desktop = (name) => here(`../../desktop/src-tauri/icons/${name}`);
  copyFileSync(faviconCut(32), desktop("32x32.png"));

  // Keep Tauri's other Windows sizes and replace the two smallest cuts.
  const ico = readFileSync(desktop("icon.ico"));
  const cuts = Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
    const entry = 6 + 16 * index;
    const size = ico.readUInt8(entry);
    const offset = ico.readUInt32LE(entry + 12);
    const length = ico.readUInt32LE(entry + 8);
    const png = pixelCuts.includes(size)
      ? readFileSync(faviconCut(size))
      : ico.subarray(offset, offset + length);
    return { size, png };
  });
  packIco(desktop("icon.ico"), cuts);

  const temp = mkdtempSync(join(tmpdir(), "cubehaus-icons-"));
  const iconset = join(temp, "icon.iconset");
  try {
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
    ]) {
      copyFileSync(faviconCut(size), join(iconset, name));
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
const preview = process.argv.indexOf("--preview");
const out = (name) =>
  preview === -1
    ? here(`../public/${name}`)
    : `${process.argv[preview + 1]}-${name.split("/").pop()}`;

// The SVG favicon, for browsers that take it: the 32 px cut, since a tab shows it small.
if (!only) writeFileSync(out("favicon.svg"), svg("mark-32", "round"));
if (preview === -1 && !only)
  writeFileSync(here("../../desktop/icon.svg"), svg("mark", "round"));

const mac = process.platform === "darwin";
const browser = await chromium.launch({
  ...(mac ? { channel: "chromium" } : {}),
  args: ["--use-angle=metal", ...(mac ? ["--enable-gpu"] : [])],
});
async function render(name, size, drawing, ground) {
  const tab = await browser.newPage({
    viewport: { width: size, height: size },
  });
  await tab.setContent(
    `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${drawing}`,
  );
  writeFileSync(
    out(name),
    await tab.screenshot({ type: "png", omitBackground: ground !== "square" }),
  );
  await tab.close();
}
if (!only)
  for (const [name, size, mark, ground, scale] of icons)
    await render(name, size, svg(mark, ground, scale), ground);
for (const [name, file, ground] of iosIcons)
  await render(
    name,
    1024,
    readFileSync(here(`mark/ios/${file}`), "utf8"),
    ground,
  );
await browser.close();
if (preview === -1 && !only) webIco();
