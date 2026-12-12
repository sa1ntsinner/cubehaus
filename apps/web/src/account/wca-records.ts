import {
  formatAverage,
  formatMoves,
  formatMultiValue,
  formatTime,
} from "@cubehaus/core";
import { useEffect, useState } from "react";
import { apiFetch } from "./transport";

/** Official records as the WCA keeps them: centiseconds, moves (averages × 100), MBLD codes. */
export type OfficialRecords = Record<
  string,
  { single?: number; average?: number }
>;
type Cached = { wcaId: string; at: number; records: OfficialRecords };

const accountKey = "cubehaus.account.v1";
const cacheKey = "cubehaus.wca.v1";
const day = 86_400_000;

export function formatOfficial(
  event: string,
  kind: "single" | "average",
  value: number,
) {
  if (event === "333fm")
    return kind === "single"
      ? formatMoves(value)
      : formatMoves(value / 100, { mean: true });
  if (event === "333mbf") return formatMultiValue(value);
  return kind === "single" ? formatTime(value * 10) : formatAverage(value * 10);
}

/**
 * A person's page on the WCA site, on one event's results when one is named. The same
 * address the profile's WCA ID links to (social/ProfileView.tsx).
 */
export function wcaPersonUrl(wcaId: string, event?: string) {
  const base = `https://www.worldcubeassociation.org/persons/${encodeURIComponent(wcaId)}`;
  return event ? `${base}?event=${encodeURIComponent(event)}` : base;
}

/** The signed-in account's WCA ID, from the account this browser remembers. */
export function linkedWcaId(storage: Pick<Storage, "getItem">) {
  try {
    const account = JSON.parse(storage.getItem(accountKey) ?? "null") as {
      methods?: { provider?: string; wcaId?: unknown }[];
    } | null;
    const id = account?.methods?.find(
      (method) => method.provider === "wca",
    )?.wcaId;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

/** Records kept for a day, for the same WCA ID; otherwise asked again. */
export function freshRecords(
  storage: Pick<Storage, "getItem">,
  wcaId: string,
  now: number,
) {
  try {
    const cached = JSON.parse(storage.getItem(cacheKey) ?? "null") as Cached;
    if (cached?.wcaId === wcaId && now - cached.at < day && now >= cached.at)
      return cached.records;
  } catch {}
  return null;
}

/** The linked WCA ID's records, with the ID, for a link to the person's page. */
export function useOfficialRecords(): {
  wcaId: string;
  records: OfficialRecords;
} | null {
  const [records, setRecords] = useState<{
    wcaId: string;
    records: OfficialRecords;
  } | null>(() => {
    try {
      const wcaId = linkedWcaId(localStorage);
      const records = wcaId && freshRecords(localStorage, wcaId, Date.now());
      return wcaId && records ? { wcaId, records } : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    let wcaId: string | null = null;
    try {
      wcaId = linkedWcaId(localStorage);
      if (!wcaId || freshRecords(localStorage, wcaId, Date.now())) return;
    } catch {
      return;
    }
    const controller = new AbortController();
    apiFetch("/api/wca/records", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then(
        (body: { wcaId: string | null; records: OfficialRecords } | null) => {
          if (!body?.wcaId) return;
          setRecords({ wcaId: body.wcaId, records: body.records });
          try {
            localStorage.setItem(
              cacheKey,
              JSON.stringify({
                wcaId: body.wcaId,
                at: Date.now(),
                records: body.records,
              }),
            );
          } catch {}
        },
      )
      // Offline or signed out: the home records stand alone.
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return records;
}
