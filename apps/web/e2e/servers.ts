import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The servers a run started, each noted by its port in a folder of the suite's own. A run
 * that is killed outright takes none of them along, and the next one finds its ports taken:
 * it reads the notes and stops what the dead run left. A process is only ever stopped by
 * the number noted, when the run it served is gone and it still has the command line it was
 * noted with, and what it started goes with it.
 */
const folder = join(tmpdir(), "cubehaus-e2e-servers");
const note = (port: number) => join(folder, `${port}.json`);

interface Note {
  pid: number;
  command: string;
  /** The process the server is for. */
  run: number;
  runCommand: string;
}

function processes() {
  const { stdout } = spawnSync(
    "ps",
    ["-A", "-ww", "-o", "pid=", "-o", "ppid=", "-o", "command="],
    { encoding: "utf8", maxBuffer: 1 << 26 },
  );
  const all = new Map<number, { parent: number; command: string }>();
  for (const line of (stdout ?? "").split("\n")) {
    const [, pid, parent, command] =
      /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
    if (pid && parent && command)
      all.set(Number(pid), { parent: Number(parent), command });
  }
  return all;
}

/** Notes the server on this port; false when the run it is for has already gone. */
export function noteServer(port: number, pid: number, run: number): boolean {
  const all = processes();
  const command = all.get(pid)?.command;
  const runCommand = all.get(run)?.command;
  if (!command || !runCommand) return false;
  mkdirSync(folder, { recursive: true });
  const text: Note = { pid, command, run, runCommand };
  writeFileSync(note(port), JSON.stringify(text));
  return true;
}

export function dropNote(port: number) {
  rmSync(note(port), { force: true });
}

const signal = (pid: number, name: NodeJS.Signals) => {
  try {
    process.kill(pid, name);
  } catch {
    // Already gone.
  }
};

/** The ports there is a note for. */
function noted(): number[] {
  try {
    return readdirSync(folder).map((name) => Number.parseInt(name, 10));
  } catch {
    return [];
  }
}

/** Stops the servers dead runs left, on these ports or on any. */
export function stopLeft(ports: readonly number[] = noted()) {
  for (const port of ports) {
    let left: Note;
    try {
      left = JSON.parse(readFileSync(note(port), "utf8")) as Note;
    } catch {
      continue;
    }
    const all = processes();
    // The run is still going: its servers are its own.
    if (all.get(left.run)?.command === left.runCommand) continue;
    if (all.get(left.pid)?.command === left.command) {
      // The server and all under it, each with the command line it has now.
      const tree = new Map([[left.pid, left.command]]);
      for (const pid of tree.keys())
        for (const [child, { parent, command }] of all)
          if (parent === pid) tree.set(child, command);
      const standing = () => {
        const now = processes();
        return [...tree].filter(
          ([pid, command]) => now.get(pid)?.command === command,
        );
      };
      for (const [pid] of tree) signal(pid, "SIGTERM");
      const until = Date.now() + 5000;
      while (standing().length > 0 && Date.now() < until)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      for (const [pid] of standing()) signal(pid, "SIGKILL");
    }
    dropNote(port);
  }
}
