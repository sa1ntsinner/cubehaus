/**
 * Where a sign-in started from, so a person who signed in from the timer's offer goes
 * back to the timer. Kept for the tab only and for half an hour: it outlives the
 * provider's page, which reloads this one, and not a sign-in begun another day.
 */
const KEY = "cubehaus.account.return";
const KEEP_MS = 30 * 60_000;
const routes =
  /^#\/(progress|profile(?:\/edit)?|people|u\/[a-zA-Z0-9_-]{1,32}|train(?:\/[a-zA-Z0-9_-]+){0,6}|rooms(?:\/(?:practice|[a-f0-9]{32}))?|settings\/data)?$/;

export function signInFrom(route: string) {
  try {
    if (routes.test(route))
      sessionStorage.setItem(KEY, JSON.stringify({ route, at: Date.now() }));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* Without storage the person stays on the account's screen. */
  }
}

/** The route to go back to after signing in, once; null for the account's own screen. */
export function takeReturn(): string | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as {
      route?: unknown;
      at?: unknown;
    } | null;
    sessionStorage.removeItem(KEY);
    const { route, at } = kept ?? {};
    return typeof route === "string" &&
      routes.test(route) &&
      typeof at === "number" &&
      at <= Date.now() &&
      Date.now() - at < KEEP_MS
      ? route
      : null;
  } catch {
    return null;
  }
}
