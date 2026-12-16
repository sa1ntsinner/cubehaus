type Files = {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
};
export async function readAlgorithm(
  key: string,
  cache: Files,
  load: () => Promise<Response>,
) {
  const cached = await cache.match(key);
  if (cached && key.includes("/sha256/")) return cached;
  let response: Response;
  try {
    response = await load();
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
  if (
    response.status === 200 &&
    !response.redirected &&
    !response.headers.get("content-type")?.includes("text/html")
  ) {
    // Quota pressure should not prevent an online read.
    await cache.put(key, response.clone()).catch(() => undefined);
  }
  return response;
}
