import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cp,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deriveClientKey } from "../../../packages/sync/src/credential";
import { dropNote, noteServer, stopLeft } from "../e2e/servers";

const config = fileURLToPath(new URL("./wrangler.json", import.meta.url));
// biome-ignore lint/suspicious/noControlCharactersInRegex: strips terminal colour codes.
const ansi = /\x1b\[[0-9;]*m/g;
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A request to the local Worker on a connection of its own, the way a slow machine needs:
 * a kept-alive socket left idle while a test reads the database (a `wrangler d1` run takes
 * seconds there) can be closed by the Worker just as the next request goes out on it
 * ("other side closed", the public runner, build 81). A connect the Worker refused never
 * reached it, so it is tried again, for up to 30 s.
 */
export async function fetchLocal(url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Connection", "close");
  for (let i = 0; ; i++) {
    try {
      return await fetch(url, { ...init, headers });
    } catch (error) {
      const code = (error as { cause?: { code?: string } }).cause?.code;
      if (code !== "ECONNREFUSED" || i >= 300) throw error;
      await delay(100);
    }
  }
}

// Its own packages include one under the LGPL (sharp's libvips), so it is not a dependency
// of the repository: its licence rule allows no LGPL code.
const wranglerPackage = "wrangler@4.167.0";
const migrations = new URL("./migrations/", import.meta.url);

/**
 * What every local Worker starts from, made by the first one and kept for the others: the
 * place of wrangler's own command (asking pnpm for it each time costs seconds), and an
 * empty database with every migration applied. Another set of migrations, or half a day,
 * makes it anew.
 */
let ready: Promise<{ wrangler: string; database: string }> | undefined;
async function prepare() {
  const hash = createHash("sha256").update(wranglerPackage);
  for (const name of (await readdir(migrations)).sort())
    hash.update(name).update(await readFile(new URL(name, migrations)));
  const key = hash.digest("hex").slice(0, 16);
  const kept = join(
    tmpdir(),
    `cubehaus-local-worker-${key}-${Math.floor(Date.now() / 43_200_000)}`,
  );
  const read = async () => ({
    wrangler: await readFile(join(kept, "wrangler"), "utf8"),
    database: join(kept, "database"),
  });
  try {
    return await read();
  } catch {
    // Not made yet.
  }
  const making = await mkdtemp(`${kept}-`);
  const found = spawnSync(
    "pnpm",
    [
      `--package=${wranglerPackage}`,
      "dlx",
      "node",
      "-p",
      'process.env.PATH.split(":").map((path) => path + "/wrangler").find(fs.existsSync)',
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  if (found.error) throw found.error;
  const wrangler = found.stdout.trim().split("\n").at(-1) ?? "";
  if (found.status !== 0 || !wrangler.startsWith("/"))
    throw new Error(found.stderr || "No wrangler to run");
  const migration = spawnSync(
    wrangler,
    [
      "d1",
      "migrations",
      "apply",
      "cubehaus-db",
      "--local",
      "--config",
      config,
      "--persist-to",
      join(making, "database"),
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  if (migration.error) throw migration.error;
  if (migration.status !== 0)
    throw new Error(migration.stderr || "Local D1 migration failed");
  await writeFile(join(making, "wrangler"), wrangler);
  // In one step, so that nobody reads half of it. Another worker may have been first.
  await rename(making, kept).catch(() =>
    rm(making, { recursive: true, force: true }),
  );
  return read();
}

const keys = new Map<string, Promise<string>>();
/** The client key a client sends for this password and email (kept: each costs 600 000 rounds). */
export function clientKeyOf(password: string, email: string) {
  const id = JSON.stringify([password, email]);
  const key = keys.get(id) ?? deriveClientKey(password, email);
  keys.set(id, key);
  return key;
}

/**
 * A preview sends /api to one fixed port, so one local Worker at a time may hold it. Each
 * Playwright worker has a preview of its own (e2e/ports.ts); two runs on one machine still
 * wait their turn here instead of failing on "Address already in use". A lock left by a
 * process that is gone is taken over.
 */
async function takePort(port: number) {
  const path = join(tmpdir(), `cubehaus-local-worker-${port}.lock`);
  for (let i = 0; i < 3600; i++) {
    try {
      const file = await open(path, "wx");
      await file.writeFile(String(process.pid));
      await file.close();
      stopLeft([port]);
      return async () => {
        dropNote(port);
        await rm(path, { force: true });
      };
    } catch {
      const holder = Number(await readFile(path, "utf8").catch(() => ""));
      let alive = holder > 0;
      try {
        if (alive) process.kill(holder, 0);
      } catch {
        alive = false;
      }
      if (!alive) await rm(path, { force: true });
      else await delay(100);
    }
  }
  throw new Error(`Port ${port} stayed taken by another local Worker`);
}

export async function localWorker(
  port = 0,
  devEmail = true,
  vars: Record<string, string> = {},
) {
  ready ??= prepare();
  const { wrangler, database } = await ready;
  const release = port ? await takePort(port) : async () => {};
  const dir = await mkdtemp(join(tmpdir(), "cubehaus-d1-"));
  let child: ChildProcess | undefined;
  const stopOnExit = () => {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null)
      return;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // The worker has already stopped.
    }
  };
  let log = "";
  const taken = new Set<string>();
  async function close() {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const stopped = new Promise<void>((resolve) =>
        child?.once("exit", () => resolve()),
      );
      const pid = child.pid;
      const signal = (name: NodeJS.Signals) => {
        try {
          process.kill(-pid, name);
        } catch {
          /* Already shut down. */
        }
      };
      signal("SIGTERM");
      // workerd can outlive a polite request; never leave it holding the port.
      const timer = setTimeout(() => signal("SIGKILL"), 5000);
      await stopped;
      clearTimeout(timer);
      signal("SIGKILL");
    }
    process.off("exit", stopOnExit);
    await rm(dir, { recursive: true, force: true });
    await release();
  }
  async function until(pattern: RegExp, tries = 200) {
    for (let i = 0; i < tries; i++) {
      const result = pattern.exec(log);
      if (result?.[1]) return result[1];
      if (child?.exitCode !== null || child.signalCode !== null) break;
      await delay(50);
    }
    throw new Error(
      `Local Worker did not return the expected response\n${log.slice(-2000)}`,
    );
  }
  try {
    await cp(database, dir, { recursive: true });
    child = spawn(
      wrangler,
      [
        "dev",
        "--config",
        config,
        "--port",
        String(port),
        "--ip",
        "127.0.0.1",
        "--inspector-port",
        "0",
        "--persist-to",
        dir,
        "--var",
        `DEV_EMAIL:${devEmail ? 1 : 0}`,
        ...Object.entries(vars).flatMap(([name, value]) => [
          "--var",
          `${name}:${value}`,
        ]),
      ],
      {
        stdio: ["ignore", "pipe", "pipe"],
        detached: true,
        // Test runners force colour; the log is matched as plain text.
        env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
      },
    );
    // Noted at once, and again below: its first command line is not its last.
    const note = () =>
      port && child?.pid && noteServer(port, child.pid, process.pid);
    note();
    const append = (data: Buffer) => {
      log += String(data).replace(ansi, "");
    };
    // A runner that stops on a timeout skips close(); never leave workerd on the port.
    process.once("exit", stopOnExit);
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);
    const origin = await until(/Ready on (http:\/\/127\.0\.0\.1:\d+)/, 1200);
    note();
    // "Ready" is said before the port answers on a slow machine: wait for an answer.
    await (
      await fetchLocal(`${origin}/api/health-check-of-the-fixture`)
    ).text();
    return {
      origin,
      close,
      async request(path: string, payload?: object, cookie?: string) {
        const headers = new Headers();
        if (cookie) headers.set("Cookie", cookie);
        if (payload) headers.set("Content-Type", "application/json");
        return fetchLocal(
          `${origin}/api/${path}`,
          payload
            ? { method: "POST", headers, body: JSON.stringify(payload) }
            : { headers },
        );
      },
      /** Rows of one read from the local database, for checks the API cannot show. */
      query(sql: string) {
        const result = spawnSync(
          wrangler,
          [
            "d1",
            "execute",
            "cubehaus-db",
            "--local",
            "--config",
            config,
            "--persist-to",
            dir,
            "--json",
            "--command",
            sql,
          ],
          { encoding: "utf8", timeout: 30000 },
        );
        if (result.status !== 0)
          throw new Error(result.stderr || "Local D1 query failed");
        const [first] = JSON.parse(result.stdout) as {
          results: Record<string, unknown>[];
        }[];
        return first?.results ?? [];
      },
      /** The next link of this kind the Worker logged that no caller has taken yet. */
      async token(purpose: "verify" | "reset") {
        const pattern = new RegExp(
          `[?]account=${purpose}#token=([a-f0-9]{64})`,
          "g",
        );
        for (let i = 0; i < 200; i++) {
          for (const [, token] of log.matchAll(pattern))
            if (token && !taken.has(token)) {
              taken.add(token);
              return token;
            }
          await delay(50);
        }
        throw new Error(`No ${purpose} link in the local Worker log`);
      },
      /** The whole text of the letter that carried this link, to the name that ends it. */
      letter(token: string) {
        return until(
          new RegExp(
            `([^\\n]+\\n\\n\\S+#token=${token}(?:\\n\\n[^\\n]+)*?\\n\\ncubehaus)\\s`,
          ),
        );
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
