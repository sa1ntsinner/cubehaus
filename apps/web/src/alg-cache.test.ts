import { expect, it } from "vitest";
import { readAlgorithm } from "./alg-cache";

it("stores only requested successful data and serves it offline", async () => {
  const entries = new Map<string, Response>();
  const cache = {
    match: async (k: string) => entries.get(k)?.clone(),
    put: async (k: string, r: Response) => {
      entries.set(k, r);
    },
  };
  const key = "https://example.org/algs/v1/index.json";
  const offline = async () => {
    throw Error("offline");
  };
  expect(entries.size).toBe(0);
  await readAlgorithm(key, cache, async () => Response.json({ version: 1 }));
  expect(await (await readAlgorithm(key, cache, offline)).json()).toEqual({
    version: 1,
  });
  await readAlgorithm(
    `${key}x`,
    cache,
    async () => new Response("missing", { status: 404 }),
  );
  expect(entries.size).toBe(1);
});
