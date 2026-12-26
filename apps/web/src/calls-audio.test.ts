import { afterEach, expect, test, vi } from "vitest";
import { browserCallOutputs } from "./calls";

afterEach(() => vi.unstubAllGlobals());

test("the calls wake again after a phone call, which leaves the sound interrupted", () => {
  const resume = vi.fn(async () => {});
  let state = "running";
  vi.stubGlobal(
    "AudioContext",
    class {
      sampleRate = 48_000;
      resume = resume;
      get state() {
        return state;
      }
      createBuffer = (_: number, length: number) => ({
        getChannelData: () => new Float32Array(length),
      });
    },
  );
  vi.stubGlobal("navigator", {});
  const outputs = browserCallOutputs();
  outputs.unlock();
  expect(resume).not.toHaveBeenCalled();
  state = "interrupted";
  outputs.unlock();
  expect(resume).toHaveBeenCalledOnce();
});
