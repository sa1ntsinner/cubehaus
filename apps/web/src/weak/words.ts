/** One decimal, as a time is shown: truncated, never rounded up. */
const tenths = (ms: number) => (Math.floor(ms / 100) / 10).toFixed(1);

/** Russian forms for one, a few and many: `ход`, `хода`, `ходов`. */
function ruForm(n: number, one: string, few: string, many: string): string {
  const ten = n % 10;
  const hundred = n % 100;
  if (ten === 1 && hundred !== 11) return one;
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return few;
  return many;
}

/** The words of the weak spots page (DESIGN.md section 14f), English and Russian. */
const en = {
  title: "Weak spots",
  back: "Today",
  window: "Window",
  days: (n: number) => `${n} days`,
  cross: (moves: number) => `Cross of ${moves} moves`,
  crossFigure: (misses: number, tries: number) =>
    `plan too long ${misses} of ${tries}`,
  crossTip: "Your plan was longer than the shortest + 1",
  f2l: (label: string, slot: string) => `${label} · ${slot}`,
  f2lFigure: (medianMs: number, usualMs: number) =>
    `${tenths(medianMs)} s, ${tenths(medianMs - usualMs)} over your usual`,
  f2lMissed: (misses: number, tries: number) => `missed ${misses} of ${tries}`,
  look: (shown: string, chose: string) => `${shown} taken for ${chose}`,
  lookFigure: (times: number) => (times === 1 ? "once" : `${times} times`),
  mark: (step: string) => `${step} cost time`,
  markFigure: (solves: number) =>
    solves === 1 ? "in 1 solve" : `in ${solves} solves`,
  empty:
    "Weak spots show up after some practice: in the cross, in F2L and in cases you mix up.",
  thin: "Too few tries to judge yet: a spot needs five tries of one case.",
  clear: "Nothing stands out.",
  openTip: (name: string) => `${name} · Enter`,
};

export type WeakWords = typeof en;

const ru: WeakWords = {
  title: "Слабые места",
  back: "Сегодня",
  window: "Период",
  days: (n: number) => `${n} ${ruForm(n, "день", "дня", "дней")}`,
  cross: (moves: number) =>
    `Крест в ${moves} ${ruForm(moves, "ход", "хода", "ходов")}`,
  crossFigure: (misses: number, tries: number) =>
    `план длиннее ${misses} из ${tries}`,
  crossTip: "План был длиннее кратчайшего + 1",
  f2l: (label: string, slot: string) => `${label} · ${slot}`,
  f2lFigure: (medianMs: number, usualMs: number) =>
    `${tenths(medianMs)} с, на ${tenths(medianMs - usualMs)} дольше обычного`,
  f2lMissed: (misses: number, tries: number) => `ошибок: ${misses} из ${tries}`,
  look: (shown: string, chose: string) => `${shown} принят за ${chose}`,
  lookFigure: (times: number) =>
    `${times} ${ruForm(times, "раз", "раза", "раз")}`,
  mark: (step: string) => `${step} стоил времени`,
  markFigure: (solves: number) =>
    `в ${solves} ${ruForm(solves, "сборке", "сборках", "сборках")}`,
  empty:
    "Слабые места появятся после нескольких тренировок: в кресте, в F2L и в случаях, которые вы путаете.",
  thin: "Пока мало попыток: место видно после пяти попыток одного случая.",
  clear: "Ничего не выделяется.",
  openTip: (name: string) => `${name} · Enter`,
};

export const weakWords = { en, ru } as const;
