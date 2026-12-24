/**
 * When the app invites a person to an account as it opens (AccountInvite.tsx): a quiet
 * line by the time, seldom and easy to lose.
 *
 * - Only to someone signed out, where accounts can work.
 * - At most once a day, five visits in all; closing it ends it for good. The timer's own
 *   line (offer.ts) still speaks later, once there are solves worth missing.
 */

export const INVITE_REST = 86_400_000;
export const INVITE_MOST = 5;
const KEY = "cubehaus.account.invite";

export type InviteMarks = {
  /** Each visit the plate was shown in. */
  shown: number[];
  /** Whether the person closed it. */
  closed: boolean;
};

export function inviteNow(marks: InviteMarks, now: number): boolean {
  if (marks.closed || marks.shown.length >= INVITE_MOST) return false;
  return now - Math.max(-Infinity, ...marks.shown) >= INVITE_REST;
}

type Store = Pick<Storage, "getItem" | "setItem">;

export function readInviteMarks(store: Store | null): InviteMarks {
  try {
    const value = JSON.parse(store?.getItem(KEY) ?? "null") as {
      shown?: unknown;
      closed?: unknown;
    } | null;
    const shown =
      Array.isArray(value?.shown) && value.shown.length <= 10
        ? value.shown.filter(
            (item): item is number =>
              typeof item === "number" && Number.isFinite(item),
          )
        : [];
    return { shown, closed: value?.closed === true };
  } catch {
    return { shown: [], closed: false };
  }
}

export function writeInviteMarks(store: Store | null, marks: InviteMarks) {
  try {
    store?.setItem(KEY, JSON.stringify(marks));
  } catch {
    /* A full or closed store: the plate is only shown less precisely. */
  }
}
