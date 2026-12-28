/** The two profile messages used before the profile screen loads. */
export function profileLabels(language: "en" | "ru") {
  const ru = language === "ru";
  return {
    title: ru ? "Профиль" : "Profile",
    newAchievement: (name: string) => (ru ? `Новое: ${name}` : `New: ${name}`),
  };
}
