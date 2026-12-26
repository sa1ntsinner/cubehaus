import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { apiOf, base, places, portOf } from "./ports.ts";
import { noteServer } from "./servers.ts";

// The built app at every address of a run (ports.ts), from one process. The first address
// is the one Playwright waits for, so it opens last.
// It says the same thing about the config each time.
process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING = "true";
const run = Number(process.env.PW_RUN);
for (const port of [
  ...Array.from({ length: places }, (_, index) => portOf(index)),
  base,
]) {
  // The run was killed while the app was still being built: nobody would stop this.
  if (run && !noteServer(port, process.pid, run)) process.exit(1);
  // Read by vite.config.ts, which is loaded again for each.
  process.env.PW_SYNC_API = `http://127.0.0.1:${apiOf(port)}`;
  await preview({
    root: fileURLToPath(new URL("..", import.meta.url)),
    preview: { host: "127.0.0.1", port, strictPort: true },
  });
}
