import { expect, test } from "vitest";
import { shareWith } from "./share";

const ways = (over: Partial<Parameters<typeof shareWith>[1]> = {}) => ({
  phoneApp: false,
  native: async () => true,
  web: undefined as ((data: ShareData) => Promise<void>) | undefined,
  touch: true,
  ...over,
});

test("the phone app hands the text to its own share sheet", async () => {
  const sent: string[] = [];
  const way = ways({
    phoneApp: true,
    native: async (text) => {
      sent.push(text);
      return true;
    },
  });
  expect(shareWith("11.04", way).can).toBe(true);
  expect(await shareWith("11.04", way).share()).toBe("shared");
  expect(sent).toEqual(["11.04"]);
});

test("an app from before the native sheet falls back to the page's own", async () => {
  const sent: ShareData[] = [];
  const way = ways({
    phoneApp: true,
    native: async () => {
      throw new Error('"shareText" is not implemented on ios');
    },
    web: async (data) => void sent.push(data),
  });
  expect(await shareWith("11.04", way).share()).toBe("shared");
  expect(sent).toEqual([{ text: "11.04" }]);
});

test("a touch browser with the Web Share API shares; a desktop one, or none, has no button", async () => {
  const web = async () => {};
  expect(shareWith("x", ways({ web })).can).toBe(true);
  expect(shareWith("x", ways({ web, touch: false })).can).toBe(false);
  expect(shareWith("x", ways()).can).toBe(false);
});

test("a sheet closed without a choice is not a failure", async () => {
  const closed = shareWith(
    "x",
    ways({
      web: async () => {
        throw new DOMException("cancelled", "AbortError");
      },
    }),
  );
  expect(await closed.share()).toBe("closed");
  const broken = shareWith(
    "x",
    ways({
      web: async () => {
        throw new DOMException("no", "NotAllowedError");
      },
    }),
  );
  expect(await broken.share()).toBe("failed");
  const nativeClosed = shareWith(
    "x",
    ways({ phoneApp: true, native: async () => false }),
  );
  expect(await nativeClosed.share()).toBe("closed");
});
