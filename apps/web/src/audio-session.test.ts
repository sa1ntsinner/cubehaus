import { afterEach, beforeEach, expect, test, vi } from "vitest";

const session = { type: "auto" };
beforeEach(() => {
  vi.resetModules();
  session.type = "auto";
  vi.stubGlobal("navigator", { audioSession: session });
});
afterEach(() => vi.unstubAllGlobals());

test("a Stackmat can listen after the metronome, and its sound comes back after it", async () => {
  const { listenAsWell, soundAs } = await import("./audio-session");
  soundAs("playback");
  soundAs("ambient");
  const stop = listenAsWell();
  expect(session.type).toBe("play-and-record");
  stop();
  stop();
  expect(session.type).toBe("ambient");
});

test("the inspection calls and the metronome never end a Stackmat's signal", async () => {
  const { listenAsWell, soundAs, soundQuietly } = await import(
    "./audio-session"
  );
  const stop = listenAsWell();
  soundQuietly();
  expect(session.type).toBe("play-and-record");
  soundAs("playback");
  expect(session.type).toBe("play-and-record");
  stop();
  expect(session.type).toBe("playback");
});

test("a page with nothing said about its sound is left as it was", async () => {
  const { listenAsWell } = await import("./audio-session");
  listenAsWell()();
  expect(session.type).toBe("auto");
});
