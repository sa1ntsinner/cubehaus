import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

// A folder of its own: a browser run on this machine keeps its notes in the usual one.
const own = mkdtempSync(join(tmpdir(), "cubehaus-servers-test-"));
const port = 4173;
const started = [];
let servers;

beforeAll(async () => {
  vi.stubEnv("TMPDIR", own);
  servers = await import("../e2e/servers.ts");
});
afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
  servers.dropNote(port);
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(own, { recursive: true, force: true });
});

const node = (code) => {
  const child = spawn(process.execPath, ["-e", code], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  started.push(child);
  return child;
};
const idle = "setInterval(() => {}, 1000)";
const alive = (pid) => {
  const { stdout } = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], {
    encoding: "utf8",
  });
  return stdout.trim() !== "" && !stdout.trim().startsWith("Z");
};
const killed = async (child) => {
  const gone = new Promise((done) => child.once("exit", done));
  child.kill("SIGKILL");
  await gone;
};

it("stops the server of a run that was killed, and what the server started", async () => {
  const run = node(idle);
  const server = node(
    `const c = require("node:child_process").spawn(process.execPath, ["-e", "${idle}"]); console.log(c.pid); ${idle}`,
  );
  const under = await new Promise((done) =>
    server.stdout.once("data", (data) => done(Number(String(data)))),
  );
  expect(servers.noteServer(port, server.pid, run.pid)).toBe(true);
  await killed(run);
  servers.stopLeft([port]);
  await vi.waitFor(() => expect(alive(server.pid)).toBe(false));
  expect(alive(under)).toBe(false);
});

it("leaves the server of a run that is still going", () => {
  const run = node(idle);
  const server = node(idle);
  servers.noteServer(port, server.pid, run.pid);
  servers.stopLeft([port]);
  expect(alive(server.pid)).toBe(true);
});

it("leaves a process that only has the number the server had", async () => {
  const run = node(idle);
  const server = node(idle);
  servers.noteServer(port, server.pid, run.pid);
  await killed(run);
  const { readFileSync, writeFileSync } = await import("node:fs");
  const file = join(own, "cubehaus-e2e-servers", `${port}.json`);
  const note = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...note, command: "another program" }));
  servers.stopLeft([port]);
  expect(alive(server.pid)).toBe(true);
});

it("notes no server for a run that has gone", async () => {
  const run = node(idle);
  await killed(run);
  expect(servers.noteServer(port, process.pid, run.pid)).toBe(false);
});

const listening = async (at) => {
  const server = createServer();
  await new Promise((done) => server.listen(at, done));
  return () => new Promise((done) => server.close(done));
};
/** The first port a run finds from `value` on. */
const found = async (value) => {
  vi.resetModules();
  vi.stubEnv("PW_PORT", value);
  vi.stubEnv("PW_PORT_FOUND", undefined);
  return import("../e2e/ports.ts");
};

it("moves past every port a browser refuses, and past AirPlay's", async () => {
  // As the first, as a worker's, as the port of a worker's /api; then 5000 and 7000.
  for (const value of ["4190", "4090", "4188", "4400", "6400", "7000"]) {
    const { base, portsFrom } = await found(value);
    expect(base, value).toBeGreaterThan(Number(value));
    for (const port of [4190, 5000, 7000])
      expect(portsFrom(base), value).not.toContain(port);
  }
  await expect(found("sixty")).rejects.toThrow(/not a port/);
});

it("moves past a port something on this machine holds, on one address or on all", async () => {
  const free = (await found("20173")).base;
  for (const at of [
    { port: free + 302, host: "127.0.0.1" },
    { port: free + 302 },
  ]) {
    const close = await listening(at);
    try {
      const { base, portsFrom } = await found(String(free));
      expect(base).toBeGreaterThan(free);
      expect(portsFrom(base)).not.toContain(free + 302);
    } finally {
      await close();
    }
  }
});

it("looks once: a worker of the run takes the ports the run found", async () => {
  const { base } = await found("20273");
  const close = await listening({ port: base, host: "127.0.0.1" });
  try {
    vi.resetModules();
    expect((await import("../e2e/ports.ts")).base).toBe(base);
  } finally {
    await close();
  }
});
