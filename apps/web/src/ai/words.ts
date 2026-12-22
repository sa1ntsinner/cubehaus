import type { CoachInsight } from "@cubehaus/coach/history";
import type { AiFailure, AiProvider } from "./provider";

/** Ask AI's words, English and Russian (DESIGN.md section 14, Ask AI). */
export type AskWords = {
  /** The one word that opens the set-up while nothing is set up. */
  open: string;
  field: string;
  ask: string;
  stop: string;
  waiting: string;
  /** The line under the field that names what answers, and opens the set-up. */
  using: (provider: string, model: string) => string;
  providers: Record<AiProvider, string>;
  provider: string;
  key: string;
  /** A key is already kept: the field may stay empty. */
  keyKept: string;
  model: string;
  address: string;
  /** Where the key is kept, said plainly. */
  kept: { web: string; desktop: string; cli: string };
  /** What is sent and where, over the summary itself. */
  sent: (host: string) => string;
  sentCli: string;
  summary: string;
  save: string;
  cancel: string;
  remove: string;
  /** The same for the CLI, which has no key to remove. */
  off: string;
  failures: Record<AiFailure, string>;
  /** Questions drawn from the person's own findings; the last two fit anyone's data. */
  questions: (kinds: readonly CoachInsight["kind"][]) => string[];
};

const pick = (
  kinds: readonly CoachInsight["kind"][],
  by: Partial<Record<CoachInsight["kind"], string>>,
  rest: readonly string[],
) => {
  const out: string[] = [];
  for (const kind of kinds) {
    const question = by[kind];
    if (question && !out.includes(question)) out.push(question);
  }
  for (const question of rest) if (!out.includes(question)) out.push(question);
  return out.slice(0, 3);
};

const en: AskWords = {
  open: "Ask AI",
  field: "Ask about your solving",
  ask: "Ask",
  stop: "Stop",
  waiting: "Waiting for the answer…",
  using: (provider, model) => (model ? `${provider} · ${model}` : provider),
  providers: {
    anthropic: "Claude API",
    openai: "OpenAI-compatible",
    "claude-cli": "Claude CLI",
  },
  provider: "Provider",
  key: "API key",
  keyKept: "A key is kept. Type a new one to replace it.",
  model: "Model",
  address: "Address",
  kept: {
    web: "The key stays in this browser's storage on this device. It is not synced and not part of a backup.",
    desktop:
      "The key is kept in this computer's keychain. It is not synced and not part of a backup.",
    cli: "Uses the claude command installed on this computer, with your own sign-in. No key is needed. It is run without tools.",
  },
  sent: (host) =>
    `A question sends its text and this summary to ${host}, and to nobody else. Nothing is sent until you ask.`,
  sentCli:
    "A question gives its text and this summary to the claude command, which sends them to Anthropic under your sign-in. Nothing is sent until you ask.",
  summary: "What is sent",
  save: "Save",
  cancel: "Cancel",
  remove: "Remove key",
  off: "Turn off",
  failures: {
    key: "The provider did not accept this key.",
    rate: "The provider's rate limit is reached. Try again in a minute.",
    billing: "The provider reports a billing problem on this account.",
    model: "The provider does not know this model.",
    busy: "The provider is overloaded or down. Try again later.",
    offline: "No connection to the provider.",
    refused: "The model declined to answer.",
    cut: "The answer was cut off at the length limit.",
    timeout: "No answer in two minutes.",
    cli: "The claude command could not answer.",
    address: "This address cannot be used: https, or http on this computer.",
    provider: "The provider returned an error.",
  },
  questions: (kinds) =>
    pick(
      kinds,
      {
        warm: "How should I warm up before solves that count?",
        hours: "When in the day should I practise?",
        weekday: "Which days should I keep for serious practice?",
        fatigue: "How long should one sitting be?",
        after: "What do I do differently after a bad solve?",
        outliers: "How much do my worst solves cost me?",
        pace: "Is my pace of improvement holding?",
        slower: "Why did I get slower lately?",
        plateau: "What is holding my average where it is?",
        gap: "How do breaks affect me?",
        steady: "What changed in my consistency?",
        rate: "What is behind my DNF rate?",
      },
      [
        "What stands out most in these numbers?",
        "What do these numbers not tell me yet?",
        "How steady am I?",
      ],
    ),
};

const ru: AskWords = {
  open: "Спросить ИИ",
  field: "Спросите о сборках",
  ask: "Спросить",
  stop: "Остановить",
  waiting: "Ждём ответ…",
  using: en.using,
  providers: {
    anthropic: "Claude API",
    openai: "OpenAI-совместимый",
    "claude-cli": "Claude CLI",
  },
  provider: "Провайдер",
  key: "API-ключ",
  keyKept: "Ключ сохранён. Введите новый, чтобы заменить его.",
  model: "Модель",
  address: "Адрес",
  kept: {
    web: "Ключ хранится только в этом браузере на этом устройстве. Он не синхронизируется и не попадает в резервную копию.",
    desktop:
      "Ключ хранится в связке ключей этого компьютера. Он не синхронизируется и не попадает в резервную копию.",
    cli: "Используется команда claude, установленная на этом компьютере, с вашим входом. Ключ не нужен. Она запускается без инструментов.",
  },
  sent: (host) =>
    `Вопрос отправляет свой текст и эту сводку на ${host}, и больше никому. Пока вы не спросите, ничего не отправляется.`,
  sentCli:
    "Вопрос передаёт свой текст и эту сводку команде claude, а она отправляет их в Anthropic под вашим входом. Пока вы не спросите, ничего не отправляется.",
  summary: "Что отправляется",
  save: "Сохранить",
  cancel: "Отмена",
  remove: "Удалить ключ",
  off: "Отключить",
  failures: {
    key: "Провайдер не принял этот ключ.",
    rate: "Достигнут лимит запросов провайдера. Повторите через минуту.",
    billing: "Провайдер сообщает о проблеме с оплатой в этом аккаунте.",
    model: "Провайдер не знает такой модели.",
    busy: "Провайдер перегружен или недоступен. Повторите позже.",
    offline: "Нет соединения с провайдером.",
    refused: "Модель отказалась отвечать.",
    cut: "Ответ обрезан: достигнут предел длины.",
    timeout: "Нет ответа за две минуты.",
    cli: "Команда claude не смогла ответить.",
    address: "Этот адрес не подходит: нужен https или http на этом компьютере.",
    provider: "Провайдер вернул ошибку.",
  },
  questions: (kinds) =>
    pick(
      kinds,
      {
        warm: "Как мне разминаться перед важными сборками?",
        hours: "В какое время дня мне лучше тренироваться?",
        weekday: "Какие дни оставить для серьёзной тренировки?",
        fatigue: "Какой длины должен быть один подход?",
        after: "Что я делаю иначе после неудачной сборки?",
        outliers: "Во что мне обходятся худшие сборки?",
        pace: "Держится ли мой темп улучшения?",
        slower: "Почему в последнее время сборки стали медленнее?",
        plateau: "Что держит моё среднее на месте?",
        gap: "Как на меня влияют перерывы?",
        steady: "Что изменилось в моей стабильности?",
        rate: "Что стоит за моей долей DNF?",
      },
      [
        "Что больше всего выделяется в этих числах?",
        "Чего эти числа пока не показывают?",
        "Насколько стабильны мои сборки?",
      ],
    ),
};

export const askWords: Record<"en" | "ru", AskWords> = { en, ru };
