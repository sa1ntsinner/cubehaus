/**
 * Words for a case's angles, English and Russian, shared by naming a case at one look and
 * by the drill's results. An angle is said against the case's picture in Algorithms.
 */
const en = {
  angle: (angles: readonly number[]) =>
    angles.length === 4
      ? "from any side"
      : angles
          .map(
            (a) =>
              ["as drawn", "from the right", "from the back", "from the left"][
                a
              ],
          )
          .join(" or "),
  lookSaid: (angle: string, time: string | null, missed: number) =>
    [
      angle,
      time ?? "not met yet",
      ...(missed ? [`${missed} missed`] : []),
    ].join(", "),
};

const ru: typeof en = {
  angle: (angles) =>
    angles.length === 4
      ? "с любой стороны"
      : angles
          .map((a) => ["как на схеме", "справа", "сзади", "слева"][a])
          .join(" или "),
  lookSaid: (angle, time, missed) =>
    [
      angle,
      time ?? "ещё не встречался",
      ...(missed ? [`ошибок: ${missed}`] : []),
    ].join(", "),
};

export type LookWords = typeof en;
export const lookWords = { en, ru };
