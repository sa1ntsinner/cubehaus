import type { Destination } from "./destinations";

export const navWords: Record<
  "en" | "ru",
  { places: string; name: Record<Destination, string> }
> = {
  en: {
    places: "Places",
    name: {
      timer: "Timer",
      practice: "Practice",
      progress: "Progress",
      compete: "Compete",
      settings: "Settings",
    },
  },
  ru: {
    places: "Разделы",
    name: {
      timer: "Таймер",
      practice: "Тренировка",
      progress: "Прогресс",
      compete: "Турнир",
      settings: "Настройки",
    },
  },
};
