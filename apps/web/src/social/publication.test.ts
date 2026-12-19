import type { Summary } from "@cubehaus/social";
import { expect, test, vi } from "vitest";
import type { AccountClient } from "../account/client";
import { createSocialClient } from "./client";

test("never publishes another owner's pending summary while switching accounts", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      Response.json({ profile: { handle: "a", public: true, times: false } }),
    );
  try {
    const source = { account: { id: "a" }, status: "waiting" };
    const social = createSocialClient({
      subscribe: () => () => {},
      snapshot: () => source,
    } as unknown as AccountClient);
    await social.load();
    const draft = { bests: [], ach: [], pb: null } as unknown as Summary;
    social.offer(draft, "b");
    expect(fetch).toHaveBeenCalledTimes(1);
    source.status = "synced";
    social.offer(draft, "a");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toMatchObject({
      account: "a",
    });
    await social.change({ name: "Test" });
    expect(JSON.parse(String(fetch.mock.calls[2]?.[1]?.body))).toMatchObject({
      account: "a",
      name: "Test",
    });
  } finally {
    fetch.mockRestore();
  }
});
