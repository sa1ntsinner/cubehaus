/**
 * Which sign-ins this server is set up for (GET /api/auth/providers): a provider whose
 * client is not configured has no button, so nothing on the screen leads nowhere. The
 * last answer is kept, so the buttons are there at once on the next visit.
 */
import { useEffect, useSyncExternalStore } from "react";
import { accountRequest, type Provider } from "./client";

export type Availability = { providers: Provider[]; email: boolean };

const order: Provider[] = ["google", "apple", "github", "wca"];
const KEY = "cubehaus.account.providers";

/**
 * The buttons in their order. Apple's first on every screen: its rules make it the one
 * white button on a dark ground, and the brightest thing in a column is read first.
 */
export function offeredProviders(
  available: readonly Provider[] | null,
): Provider[] {
  if (!available) return [];
  const first: Provider[] = ["apple", "google"];
  return [...first, ...order.filter((p) => !first.includes(p))].filter((p) =>
    available.includes(p),
  );
}

export function readAvailability(value: unknown): Availability | null {
  if (!value || typeof value !== "object") return null;
  const { providers, email } = value as Record<string, unknown>;
  if (!Array.isArray(providers)) return null;
  return {
    providers: order.filter((provider) => providers.includes(provider)),
    email: email === true,
  };
}

function stored(): Availability | null {
  try {
    return readAvailability(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return null;
  }
}

let current: Availability | null | undefined;
let asking: Promise<void> | undefined;
const listeners = new Set<() => void>();

function ask() {
  if (asking) return;
  asking = accountRequest<unknown>("providers")
    .then((answer) => {
      const known = readAvailability(answer);
      if (!known) return;
      current = known;
      try {
        localStorage.setItem(KEY, JSON.stringify(known));
      } catch {
        /* Asked again next visit. */
      }
      for (const listener of listeners) listener();
    })
    .catch(() => {
      // Offline or an older server: the kept answer stands; the next screen asks again.
    })
    .finally(() => {
      asking = undefined;
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function snapshot() {
  if (current === undefined) current = stored();
  return current;
}

/** What the server offers, asked again each time a sign-in screen opens. */
export function useAvailability(): Availability | null {
  useEffect(ask, []);
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
