import {
  COMPETE_SECTIONS,
  isCompete,
  sectionRoute,
} from "../competition/sections";
import { competitionWords } from "../competition/words";
import { todayWords } from "../goals/words";
import { everythingIn } from "../learn/exercise-list";
import { learnWords } from "../learn/words";
import type { MenuId } from "../menu-visibility";
import { socialWords } from "../social/words";
import type { Text } from "../text";
import { trainerWords } from "../trainers/words";

/** One thing the commands find by its name: a screen's address, or a session to open. */
export type Found = { id: string; title: string; hints: string } & (
  | { route: string }
  | { session: string }
);

/** Other words people look for a section of Compete by. */
const also: Record<(typeof COMPETE_SECTIONS)[number], string> = {
  round: "rounds раунды",
  room: "rooms online friends комнаты онлайн друзья",
  results: "rounds history раунды история",
  people: "friends following profiles друзья подписки профили",
};

/**
 * What the app has besides its commands and its settings: the sections of its places,
 * every exercise and set of Practice, the sessions (DESIGN.md section 17h).
 */
export function everythingToFind(
  words: Text,
  hidden: readonly MenuId[],
  sessions: readonly { id: string; name: string; archived: boolean }[],
): Found[] {
  const language = words.language === "ru" ? "ru" : "en";
  const compete = competitionWords[language];
  const found: Found[] = [
    {
      id: "place.days",
      title: `${words.progress.title} · ${words.progress.sections.days}`,
      hints: "calendar streak календарь серия",
      route: "#/progress/days",
    },
    {
      id: "place.plan",
      title: todayWords[language].title,
      hints: "plan goals today план цели сегодня",
      route: "#/today",
    },
    {
      id: "place.profile",
      title: socialWords(language).title,
      hints: "profile bests streak профиль рекорды серия",
      route: "#/profile",
    },
    ...COMPETE_SECTIONS.map((section) => ({
      id: `place.${section}`,
      title: `${compete.title} · ${compete.sections[section]}`,
      hints: `competition соревнование ${also[section]}`,
      route: sectionRoute[section],
    })),
  ];
  for (const { name, entries } of everythingIn(
    learnWords[language],
    trainerWords[language],
    words,
    hidden,
  ))
    for (const entry of entries)
      if (!found.some((each) => "route" in each && each.route === entry.route))
        found.push({
          id: `practice.${entry.id}`,
          title: entry.name.includes(name)
            ? entry.name
            : `${name} · ${entry.name}`,
          hints: entry.also ?? "",
          route: entry.route,
        });
  for (const session of sessions)
    if (!session.archived)
      found.push({
        id: `session.${session.id}`,
        title: `${words.sessions} · ${session.name}`,
        hints: "",
        session: session.id,
      });
  return found.filter(
    (each) =>
      !("route" in each) ||
      each.route !== sectionRoute.room ||
      !isCompete(each.route) ||
      import.meta.env.VITE_ROOMS !== "0",
  );
}
