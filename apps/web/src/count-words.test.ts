import { expect, test } from "vitest";
import { todayWords } from "./goals/words";
import { learnWords } from "./learn/words";
import { texts } from "./text";
import { trainerWords } from "./trainers/words";

test("a streak names the days actually kept", () => {
  const { ru, en } = todayWords;
  for (const n of [1, 21, 101]) expect(ru.inARow(n)).toBe("день подряд");
  for (const n of [2, 3, 4, 22]) expect(ru.inARow(n)).toBe("дня подряд");
  for (const n of [0, 5, 11, 12, 14, 20, 111])
    expect(ru.inARow(n)).toBe("дней подряд");
  expect(en.historyLabel(1, 0, 1)).toBe(
    "Last weeks: 1 day all done, 0 partly, 1 rest day.",
  );
});

test("the target gives the spoken goal its unit", () => {
  expect(todayWords.en.advice.ceiling(1)).toBe("1 solve today, your limit");
  expect(todayWords.en.units.cases(1)).toBe("case");
  expect(todayWords.ru.units.competition(1)).toBe("раунд");
  expect(todayWords.ru.units.solves(23)).toBe("сборки");
  expect(todayWords.ru.units.slow(11)).toBe("прогонов");
});

test("a single attempt or move takes the singular", () => {
  expect(texts.en.repeat.count(1)).toBe("1 attempt");
  expect(texts.en.guide.made(1)).toBe("you made 1 move");
});

test("one case can be marked on its own", () => {
  expect(learnWords.en.mark(1)).toBe("Mark 1 case");
  expect(learnWords.en.marked(1, "Known")).toBe("1 case is now Known");
  expect(learnWords.ru.mark(21)).toBe("Отметить 21 случай");
});

test("a run can last one second at one turn per second", () => {
  expect(trainerWords.en.s.heard(1, "1", "1")).toBe(
    "1 tick at 1 turn per second, 1 second",
  );
  expect(trainerWords.en.attack.heard("1", false)).toBe("1 second");
  expect(trainerWords.en.s.faster(1)).toContain("1 tick");
  expect(trainerWords.en.s.slower(1)).toMatch(/1 tick$/);
});
