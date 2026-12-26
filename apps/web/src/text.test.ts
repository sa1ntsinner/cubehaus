import { describe, expect, test } from "vitest";
import { gestureList, gestureMarks, plural, textFor, texts } from "./text";

function keys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return [prefix];
  return Object.entries(value).flatMap(([key, inner]) =>
    keys(inner, prefix ? `${prefix}.${key}` : key),
  );
}

describe("text", () => {
  test("every English string exists in Russian, and no other", () => {
    expect(keys(texts.ru).sort()).toEqual(keys(texts.en).sort());
  });

  test("no Russian string is left in English by mistake", () => {
    const same = keys(texts.en).filter((key) => {
      const pick = (table: unknown) =>
        key
          .split(".")
          .reduce<unknown>(
            (value, part) => (value as Record<string, unknown>)[part],
            table,
          );
      const en = pick(texts.en);
      return typeof en === "string" && en === pick(texts.ru);
    });
    // Terms that are the same in both languages on purpose.
    expect(same.sort()).toEqual(
      [
        "advice.names.oll",
        "advice.names.pll",
        "advice.oll",
        "advice.pll",
        "ao100",
        "ao12",
        "ao5",
        "commentPrefix",
        "defaultSession",
        "drill.kind.official",
        "drill.official",
        "mark.names.f2l",
        "mark.names.oll",
        "mark.names.pll",
        "mo3",
        "penaltyDnf",
        "penaltyOkShort",
        "penaltyPlus2",
        "progress.dnf",
        "recon.methods.cfop",
        "recon.methods.roux",
        "recon.methods.zz",
        "recon.tps",
        "settings.languages.en",
        "settings.languages.ru",
        "train.memberWords.coll.cmll",
        "train.memberWords.coll.coll",
        "train.memberWords.ls.front",
        "train.memberWords.ls.right",
        "train.memberWords.oll.oll",
        "train.memberWords.oll.ollcp",
        "train.memberWords.two-cll.adj",
        "train.memberWords.two-cll.anti",
        "train.memberWords.two-cll.diag",
        "train.memberWords.two-cll.solved",
        "train.puzzles.222",
        "train.puzzles.333",
        "train.puzzles.333oh",
        "train.puzzles.444",
        "train.puzzles.555",
        "train.slots.bl",
        "train.slots.br",
        "train.slots.fl",
        "train.slots.fr",
      ].sort(),
    );
  });

  test("A2: the official Russian terms", () => {
    const ru = textFor("ru");
    expect(ru.inspection).toBe("Инспекция");
    expect(ru.penalty).toBe("Штраф");
    expect(ru.scramble).toBe("Скрамбл");
    expect(ru.attempt).toBe("Попытка");
    expect(ru.formats.ao5).toBe("Среднее из 5");
    expect(ru.formats.mo3).toBe("Среднее из 3");
    expect(ru.formats.bo5).toBe("Лучшая из 5");
  });

  test("Russian plurals", () => {
    const solves = (n: number) => plural(n, "сборка", "сборки", "сборок");
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111].map(solves)).toEqual([
      "сборка",
      "сборки",
      "сборки",
      "сборок",
      "сборок",
      "сборок",
      "сборок",
      "сборка",
      "сборки",
      "сборок",
      "сборка",
      "сборок",
    ]);
    const ru = textFor("ru").settings;
    const en = textFor("en").settings;
    const counts = (added: number, skipped = 0, created = 0) => ({
      added,
      skipped,
      created,
    });
    expect(ru.imported(counts(1, 0, 1))).toBe(
      "Добавлена 1 сборка в 1 новую сессию.",
    );
    expect(ru.imported(counts(2, 0, 2))).toBe(
      "Добавлены 2 сборки в 2 новые сессии.",
    );
    expect(ru.imported(counts(5, 21, 5))).toBe(
      "Добавлено 5 сборок в 5 новых сессий. Уже здесь: 21.",
    );
    expect(ru.imported(counts(21, 0, 21))).toBe(
      "Добавлена 21 сборка в 21 новую сессию.",
    );
    expect(ru.imported(counts(1240))).toBe("Добавлено 1\u00a0240 сборок.");
    expect(ru.imported(counts(0, 1))).toBe("Ничего нового: сборка уже здесь.");
    expect(ru.imported(counts(0, 2))).toBe("Ничего нового. Уже здесь: 2.");
    expect(ru.imported(counts(0, 21))).toBe("Ничего нового. Уже здесь: 21.");
    expect(ru.imported(counts(0, 45))).toBe("Ничего нового. Уже здесь: 45.");
    expect(en.imported(counts(45, 0, 3))).toBe(
      "Added 45 solves in 3 new sessions.",
    );
    expect(en.imported(counts(1, 44, 0))).toBe(
      "Added 1 solve. Already here: 44.",
    );
    expect(en.imported(counts(0, 45))).toBe(
      "Nothing new: all 45 solves are already here.",
    );
    // English groups thousands with a comma, as the import's table beside it does.
    expect(en.imported(counts(15639, 1240, 4))).toBe(
      "Added 15,639 solves in 4 new sessions. Already here: 1,240.",
    );
    expect(en.importConfirm(15639)).toBe("Import 15,639 solves");
    // A restore counts solves and sessions, never settings rows.
    expect(en.restored({ ...counts(45, 0, 3), updated: 0 })).toBe(
      "Restored. Added 45 solves in 3 new sessions.",
    );
    expect(ru.restored({ ...counts(0, 52), updated: 2 })).toBe(
      "Восстановлено. Ничего нового. Уже здесь: 52. Обновлено: 2.",
    );
    expect(ru.importConfirm(21)).toBe("Импортировать 21 сборку");
    expect(ru.importConfirm(5)).toBe("Импортировать 5 сборок");
    expect(ru.importAllHere(21)).toBe("Все сборки уже здесь: 21.");
    // One solve or many, what is left out is a list of its own.
    expect(ru.exported({ solves: 21, fields: ["inspection_ms"] })).toBe(
      "Сохранено. У 21 сборки в файл не попало: время инспекции. Резервная копия хранит всё.",
    );
    expect(textFor("ru").mbfHint(21)).toMatch(/^Сколько из 21 кубика собрано/);
    expect(textFor("ru").mbfHint(22)).toMatch(/^Сколько из 22 кубиков собрано/);
    expect(textFor("ru").progress.against("best", "сингл", "8.70")).toBe(
      "Лучший сингл: 8.70",
    );
    expect(ru.importUndated(2)).toBe(
      "Дат в файле нет: 2 сборки получат сегодняшнюю дату по порядку.",
    );
    expect(ru.importUndated(21)).toBe(
      "Дат в файле нет: 21 сборка получит сегодняшнюю дату по порядку.",
    );
  });
});

describe("gestureMarks", () => {
  test("gives one mark to each line of the gesture list, in every case", () => {
    for (const language of ["en", "ru"] as const)
      for (const phone of [false, true])
        for (const algorithms of [false, true])
          expect(gestureMarks(phone, algorithms)).toHaveLength(
            gestureList(texts[language], phone, algorithms).length,
          );
  });

  test("marks the phone's extra lines where the list puts them", () => {
    const words = texts.en;
    const lines = gestureList(words, true);
    const marks = gestureMarks(true);
    expect(marks[lines.indexOf(words.gestures.comment)]).toEqual({
      kind: "up",
      on: "time",
    });
    expect(marks[lines.indexOf(words.gestures.phoneSession)]).toEqual({
      kind: "hold",
      on: "session",
    });
  });
});
