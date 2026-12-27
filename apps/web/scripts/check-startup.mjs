// What the page asks for before it can start: the scripts and styles index.html names. A
// screen's own code and the catalogues of cases load with the screen that needs them; one
// import in the wrong place brought all of them (2 MB) to the first load without a sign.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Bytes as the browser parses them, scripts and styles together. */
export const STARTUP_LIMIT = 1_500_000;

/** The files index.html loads at once and their bytes, the largest first. */
export function startupFiles(html, sizeOf) {
  const files = new Set(
    [
      ...html.matchAll(
        /<(?:script|link)\b[^>]*\s(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"/g,
      ),
    ].map(([, file]) => file),
  );
  return [...files]
    .map((file) => ({ file, bytes: sizeOf(file) }))
    .sort((a, b) => b.bytes - a.bytes);
}

export function checkStartup(dist, limit = STARTUP_LIMIT) {
  const files = startupFiles(
    readFileSync(join(dist, "index.html"), "utf8"),
    (file) => readFileSync(join(dist, file)).length,
  );
  const bytes = files.reduce((sum, each) => sum + each.bytes, 0);
  if (files.length === 0) throw new Error("index.html names no script");
  if (bytes > limit)
    throw new Error(
      `The first load parses ${bytes} bytes, over ${limit}. The largest: ${files
        .slice(0, 12)
        .map((each) => `${each.file} ${each.bytes}`)
        .join(", ")}`,
    );
  return { files: files.length, bytes };
}

if (import.meta.main) {
  const dist = fileURLToPath(new URL("../dist", import.meta.url));
  const { files, bytes } = checkStartup(process.argv[2] ?? dist);
  console.log(
    `Startup check passed: the first load is ${bytes} bytes in ${files} files, ${STARTUP_LIMIT - bytes} under the limit of ${STARTUP_LIMIT}.`,
  );
}
