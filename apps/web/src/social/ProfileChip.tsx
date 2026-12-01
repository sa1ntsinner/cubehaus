import { useSyncExternalStore } from "react";
import "../design/profile.css";
import type { SocialClient } from "./client";
import { Flame, Photo } from "./parts";
import type { LocalStats } from "./stats";
import { socialWords } from "./words";

/**
 * The way into the profile: the photo (or the first letter), and beside it the streak,
 * the flame filled once today has a solve. With `named`, the name stands in the streak's
 * place (Settings › Account, where the profile is a row of the account).
 */
export function ProfileChip({
  social,
  stats,
  language,
  named = false,
}: {
  social: SocialClient;
  stats?: LocalStats;
  language: "en" | "ru";
  named?: boolean;
}) {
  const t = socialWords(language);
  const { me, photo, account } = useSyncExternalStore(
    social.subscribe,
    social.snapshot,
  );
  const none = { subscribe: () => () => {}, snapshot: () => null };
  const local = useSyncExternalStore(
    stats?.subscribe ?? none.subscribe,
    stats?.snapshot ?? none.snapshot,
  );
  const streak = local?.streak;
  return (
    <a
      href="#/profile"
      data-part="profile-chip"
      data-action="profile"
      aria-label={
        named
          ? me?.name || me?.handle
            ? undefined
            : t.title
          : streak
            ? `${t.title}, ${streak.days}`
            : t.title
      }
      title={t.title}
    >
      {(account || !streak) && (
        <Photo src={photo} name={me?.name ?? ""} handle={me?.handle ?? null} />
      )}
      {named
        ? (me?.name || me?.handle) && (
            <span data-part="profile-chip-name">
              {me.name || `@${me.handle}`}
            </span>
          )
        : streak && (
            <span
              data-part="people-streak"
              data-today={streak.today}
              data-live={streak.days > 0}
            >
              <Flame />
              {streak.days}
            </span>
          )}
    </a>
  );
}
