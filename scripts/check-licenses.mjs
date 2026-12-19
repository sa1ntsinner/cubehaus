import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const fontFamilies = [
  ["Roboto", "OFL-roboto.txt", ["roboto.woff2", "roboto-solid.woff2"]],
  ["Geist Mono", "OFL-geistmono.txt", ["geistmono.woff2"]],
  ["Inter", "OFL-inter.txt", ["figures.woff2", "figures-solid.woff2"]],
];
const fonts = new Map(
  fontFamilies.flatMap(([, licence, files]) =>
    files.map((file) => [file, licence]),
  ),
);

export function fontLicenseErrors(directory) {
  const root = resolve(directory);
  const licenses = resolve(root, "LICENSES");
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory() && entry.parentPath !== licenses)
    .flatMap((entry) => {
      const license = entry.parentPath === root && fonts.get(entry.name);
      try {
        if (
          license &&
          readFileSync(resolve(licenses, license), "utf8").includes(
            "SIL OPEN FONT LICENSE Version 1.1",
          )
        )
          return [];
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      return [`${entry.name}: missing SIL OFL-1.1 licence text`];
    });
}

/**
 * Every recorded sound the app ships (apps/web/src/voice) is named in the notice beside
 * it, and the notice says which permissive licence the tool that made it is under.
 */
export function voiceNoticeErrors(directory) {
  const root = resolve(directory);
  let notice = "";
  try {
    notice = readFileSync(resolve(root, "NOTICE.md"), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return ["NOTICE.md: missing beside the voice clips"];
  }
  const licence = notice.match(
    /\*\*Licence:\*\*[^\n]*?\b(Apache-2\.0|MIT|BSD-[23]-Clause|ISC|MPL-2\.0|CC0-1\.0|Unlicense|0BSD)\b/,
  );
  return readdirSync(root)
    .filter((name) => name !== "NOTICE.md")
    .flatMap((name) => [
      ...(notice.includes(`\`${name}\``)
        ? []
        : [`${name}: not named in the voice NOTICE.md`]),
      ...(licence
        ? []
        : [`${name}: the voice NOTICE.md names no allowed licence`]),
    ]);
}

const allowed = new Set([
  "MIT",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSD-4-Clause",
  "ISC",
  "Apache-2.0",
  "MPL-2.0",
  "Unlicense",
  "0BSD",
  "CC0-1.0",
]);

// Evaluate SPDX-style AND/OR expressions, with AND binding more tightly.
// Unknown licences and WITH exceptions fail closed; no terms are discarded.
// `extra` widens the list for one check (the Rust crates of the desktop app).
export function isAllowed(expression, extra = new Set()) {
  if (typeof expression !== "string") return false;
  const tokens = expression.match(/[()]|[A-Za-z0-9.+-]+/g) ?? [];
  if (tokens.join("") !== expression.replace(/\s/g, "")) return false;
  let position = 0;

  function term() {
    const token = tokens[position++];
    if (token === "(") {
      const result = either();
      if (tokens[position++] !== ")")
        throw new SyntaxError("Unclosed licence expression");
      return result;
    }
    if (!token || token === ")" || /^(AND|OR|WITH)$/i.test(token)) {
      throw new SyntaxError("Expected licence identifier");
    }
    if (tokens[position]?.toUpperCase() === "WITH") {
      position += 1;
      const exception = tokens[position++];
      if (
        !exception ||
        !/^[A-Za-z0-9.+-]+$/.test(exception) ||
        /^(AND|OR|WITH)$/i.test(exception)
      ) {
        throw new SyntaxError("Expected licence exception");
      }
      return false;
    }
    return allowed.has(token) || extra.has(token);
  }

  function both() {
    let result = term();
    while (tokens[position]?.toUpperCase() === "AND") {
      position += 1;
      const right = term();
      result = result && right;
    }
    return result;
  }

  function either() {
    let result = both();
    while (tokens[position]?.toUpperCase() === "OR") {
      position += 1;
      const right = both();
      result = result || right;
    }
    return result;
  }

  try {
    const result = either();
    return position === tokens.length && result;
  } catch {
    return false;
  }
}

/**
 * pnpm's licence report of the production dependencies, by licence: of every workspace
 * package, or of those `filter` names (apps/web's notices page takes the web app's).
 */
export function licenseReport(filter) {
  // pnpm 12 lists only the root's dependencies unless recursive is explicit.
  const scope = filter ? ["--filter", filter] : ["--recursive"];
  return JSON.parse(
    execFileSync("pnpm", [...scope, "licenses", "list", "--json", "--prod"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      // On Windows pnpm is a .cmd file, which only a shell can start. The arguments are
      // fixed words, none from outside.
      shell: process.platform === "win32",
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
}

if (import.meta.main) {
  const report = licenseReport();
  let count = 0;
  for (const [license, packages] of Object.entries(report)) {
    for (const pkg of packages) {
      count += 1;
      if (!isAllowed(license)) {
        console.error(`${pkg.name}@${pkg.versions.join(",")}: ${license}`);
        process.exitCode = 1;
      }
    }
  }
  const fontErrors = fontLicenseErrors(
    fileURLToPath(new URL("../apps/web/public/fonts", import.meta.url)).replace(
      /\/$/,
      "",
    ),
  );
  for (const error of fontErrors) console.error(error);
  if (fontErrors.length) process.exitCode = 1;
  const voiceErrors = voiceNoticeErrors(
    fileURLToPath(new URL("../apps/web/src/voice", import.meta.url)),
  );
  for (const error of voiceErrors) console.error(error);
  if (voiceErrors.length) process.exitCode = 1;
  if (!process.exitCode)
    console.log(
      `License check passed (${count} production dependencies, font licences and the voice notice).`,
    );
}
