import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { base, origin } from "./ports.ts";
import { noteServer } from "./servers.ts";

// The deployed site's Worker with the phone's pad, once the preview says the app is built.
const port = base + 1;
const run = Number(process.env.PW_RUN);
const noted = () => {
  if (run && !noteServer(port, process.pid, run)) process.exit(1);
};
noted();
while (
  !(await fetch(origin).then(
    ({ ok }) => ok,
    () => false,
  ))
) {
  await delay(500);
  noted();
}
const script = fileURLToPath(
  new URL("../../../scripts/deploy-web.sh", import.meta.url),
);
const worker = spawn("sh", [script, "--local-dev"], {
  stdio: "inherit",
  env: { ...process.env, PW_PORT: String(port) },
});
worker.once("exit", (code) => process.exit(code ?? 1));
