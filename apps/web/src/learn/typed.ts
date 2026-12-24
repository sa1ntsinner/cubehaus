/** The steps as a Russian keyboard types them. */
const STEPS: Record<string, string> = {
  ф2л: "f2l",
  олл: "oll",
  плл: "pll",
  колл: "coll",
};

/** «Ф2Л 12» asks for F2L 12: a step's name typed in Russian letters is the step's. */
export const stepLetters = (text: string): string =>
  text
    .toLowerCase()
    .replace(
      /(^|[^\p{L}])(ф2л|олл|плл|колл)(?!\p{L})/gu,
      (_, before: string, word: string) => before + STEPS[word],
    );
