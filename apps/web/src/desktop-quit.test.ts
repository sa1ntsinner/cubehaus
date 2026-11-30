import { expect, test } from "vitest";
import { followDesktopQuit, type QuitHost } from "./desktop-quit";

function fakeHost() {
  const calls: string[] = [];
  let heard: (() => void) | undefined;
  const host: QuitHost = {
    async listen(_, handler) {
      heard = handler;
      return () => {
        heard = undefined;
        calls.push("unlisten");
      };
    },
    async invoke(command, args) {
      calls.push(args ? `${command} ${JSON.stringify(args)}` : command);
    },
  };
  return { host, calls, quit: () => heard?.() };
}

const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

test("answers a quit only once the solve is written, and says when it stops following", async () => {
  const { host, calls, quit } = fakeHost();
  let written: () => void = () => {};
  const stop = followDesktopQuit(
    () =>
      new Promise<void>((resolve) => {
        calls.push("stop and write");
        written = resolve;
      }),
    host,
  );
  await turn();
  expect(calls).toEqual(['quit_watch {"on":true}']);
  quit();
  await turn();
  expect(calls.at(-1)).toBe("stop and write");
  written();
  await turn();
  expect(calls.at(-1)).toBe("quit_settled");
  stop();
  expect(calls.slice(-2)).toEqual(["unlisten", 'quit_watch {"on":false}']);
});

test("still answers when the write fails", async () => {
  const { host, calls, quit } = fakeHost();
  followDesktopQuit(() => Promise.reject(new Error("disk full")), host);
  await turn();
  quit();
  await turn();
  expect(calls.at(-1)).toBe("quit_settled");
});
