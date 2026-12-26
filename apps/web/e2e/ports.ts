import { spawnSync } from "node:child_process";
import { stopLeft } from "./servers.ts";

/**
 * Where a run's servers stand, counted from its first port:
 *
 *   +0          the preview, for a spec that takes no page from `fixtures.ts`
 *   +1          the deployed site's Worker, with the phone's pad under /pad
 *   +100, +200… the same preview once more for each Playwright worker
 *
 * and the preview at each address sends /api to the port two above its own, where a spec
 * about accounts starts its local Worker. An origin is a host and a port, and WebKit keeps
 * an origin's files outside the profile, for every WebKit on the machine: with an address
 * of its own, a worker's checks open and clear no database but theirs.
 *
 * The first port is `PW_PORT` (4173 unless it names another) or, when one of them all is
 * taken or no good, the next three, and so on. The run looks once and hands what it found
 * to its workers and servers in `PW_PORT`.
 */
/** The most workers a run can have. */
export const places = 8;
export const apiOf = (port: number) => port + 2;
const placeOf = (first: number, index: number) => first + 100 * (index + 1);

/** Every port a run may open that starts at `first`. */
export const portsFrom = (first: number) => [
  first,
  first + 1,
  apiOf(first),
  ...Array.from({ length: places }, (_, index) =>
    placeOf(first, index),
  ).flatMap((port) => [port, apiOf(port)]),
];

// The "bad ports" of the Fetch standard (https://fetch.spec.whatwg.org/#port-blocking): no
// browser asks anything of them, and WebKit says nothing about it, so a check hangs there.
const refused = new Set([
  0, 1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77,
  79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135,
  137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531,
  532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720,
  1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);
// AirPlay's on a Mac. It comes and goes with a setting, so they are never used.
for (const port of [5000, 7000]) refused.add(port);

// Asked both ways: on a Mac a server on every address does not keep another off 127.0.0.1.
const probe = `
const { connect, createServer } = require("node:net");
const host = "127.0.0.1";
const answers = (port) => new Promise((done) => {
  const socket = connect({ host, port, timeout: 1000 });
  const end = (is) => { socket.destroy(); done(is); };
  socket.once("connect", () => end(true));
  socket.once("error", () => end(false));
  socket.once("timeout", () => end(true));
});
const refuses = (port) => new Promise((done) => {
  const server = createServer();
  server.once("error", () => done(true));
  server.listen(port, host, () => server.close(() => done(false)));
});
Promise.all(process.argv.slice(1).map(Number).map(async (port) =>
  (await answers(port)) || (await refuses(port)) ? port : 0,
)).then((all) => console.log(JSON.stringify(all.filter(Boolean))));
`;
/** Those of the ports something on this machine already holds. */
function taken(ports: readonly number[]): number[] {
  const { stdout, stderr } = spawnSync(
    process.execPath,
    ["-e", probe, ...ports.map(String)],
    { encoding: "utf8" },
  );
  if (!stdout) throw new Error(stderr || "The ports could not be looked at");
  return JSON.parse(stdout) as number[];
}

/** The first port at or after `wanted` whose whole set is free and good for a browser. */
export function firstFree(wanted: number): number {
  if (!Number.isInteger(wanted) || wanted < 1)
    throw new Error(`PW_PORT=${wanted} is not a port (e2e/ports.ts)`);
  const why: string[] = [];
  for (let first = wanted; first < wanted + 99; first += 3) {
    const ports = portsFrom(first);
    if (Math.max(...ports) > 65_535) break;
    const no = ports.filter((port) => refused.has(port));
    const held = no.length > 0 ? [] : taken(ports);
    if (no.length + held.length === 0) {
      if (why.length > 0)
        console.log(`Ports from ${first} on: ${why.join(", ")}`);
      return first;
    }
    why.push(
      no.length > 0 ? `${no[0]} is no port to use` : `${held[0]} is taken`,
    );
  }
  throw new Error(
    `No free ports from PW_PORT=${wanted} on: ${why.join(", ")} (e2e/ports.ts)`,
  );
}

const run = process.env as { PW_PORT?: string; PW_PORT_FOUND?: string };
// Only the run itself looks: in its workers and servers the ports are its own by then.
if (run.PW_PORT_FOUND === undefined || run.PW_PORT_FOUND !== run.PW_PORT) {
  stopLeft();
  run.PW_PORT = String(firstFree(Number(run.PW_PORT ?? 4173)));
  run.PW_PORT_FOUND = run.PW_PORT;
}

export const base = Number(run.PW_PORT);
export const origin = `http://127.0.0.1:${base}`;
export const portOf = (parallelIndex: number) => {
  if (parallelIndex >= places)
    throw new Error(`A run has at most ${places} workers (e2e/ports.ts)`);
  return placeOf(base, parallelIndex);
};
