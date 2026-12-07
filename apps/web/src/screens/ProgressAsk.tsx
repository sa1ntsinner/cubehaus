import { useEffect, useId, useMemo, useRef, useState } from "react";
import { desktopSetKey, desktopStatus, desktopTransport } from "../ai/desktop";
import {
  type AiConfig,
  AiError,
  type AiFailure,
  type AiProvider,
  type AiTransport,
  ask,
  completionsUrl,
  fetchTransport,
  OPENAI_BASE,
} from "../ai/provider";
import {
  defaultConfig,
  forgetAll,
  readConfig,
  readKey,
  readLast,
  writeConfig,
  writeKey,
  writeLast,
} from "../ai/settings";
import { buildSummary, systemPrompt, userMessage } from "../ai/summary";
import { askWords } from "../ai/words";
import { inDesktopApp } from "../db/native";
import type { ProgressModel } from "../progress-worker";
import { Segmented } from "./Segmented";

/** Where a provider's requests go, as the person should read it. */
function hostOf(config: AiConfig): string {
  if (config.provider === "anthropic") return "api.anthropic.com";
  try {
    return new URL(config.baseUrl || OPENAI_BASE).host;
  } catch {
    return config.baseUrl;
  }
}

/**
 * Ask AI (DESIGN.md section 14): one field under Patterns. A question goes, with the
 * summary the person has read, to the provider they set up themselves; the answer
 * streams in as plain text. Until something is set up it is one quiet word.
 */
export function ProgressAsk({
  model,
  language,
}: {
  model: ProgressModel;
  language: "en" | "ru";
}) {
  const words = askWords[language];
  const desktop = inDesktopApp();
  const [config, setConfig] = useState(() => readConfig());
  const [setup, setSetup] = useState(false);
  const [native, setNative] = useState<{ cli: boolean; keys: AiProvider[] }>();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState(() => readLast());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{
    failure: AiFailure;
    detail?: string | undefined;
  }>();
  const running = useRef<AbortController | null>(null);
  const summary = useMemo(() => buildSummary(model), [model]);
  const kinds = useMemo(
    () => model.coach?.insights.map((each) => each.kind) ?? [],
    [model.coach],
  );

  useEffect(() => {
    if (!desktop) return;
    let stale = false;
    void desktopStatus().then(
      (status) => {
        if (!stale) setNative(status);
      },
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [desktop]);
  useEffect(() => () => running.current?.abort(), []);

  async function send(text: string) {
    const asked = text.trim();
    if (!config || !asked || busy) return;
    const control = new AbortController();
    running.current = control;
    setBusy(true);
    setFailure(undefined);
    setAnswer({ question: asked, answer: "" });
    const transport: AiTransport = desktop
      ? desktopTransport
      : fetchTransport(() => readKey(config.provider));
    let said = "";
    try {
      for await (const piece of ask(
        transport,
        config,
        systemPrompt(language),
        userMessage(asked, summary),
        control.signal,
      )) {
        said += piece;
        setAnswer({ question: asked, answer: said });
      }
      writeLast({ question: asked, answer: said });
      setQuestion("");
    } catch (error) {
      if (!control.signal.aborted)
        setFailure(
          error instanceof AiError
            ? { failure: error.failure, detail: error.detail }
            : { failure: "provider" },
        );
      // What arrived before a stop or a failure stays to be read.
      if (said) writeLast({ question: asked, answer: said });
    } finally {
      if (running.current === control) running.current = null;
      setBusy(false);
    }
  }

  if (setup)
    return (
      <AskSetup
        words={words}
        desktop={desktop}
        native={native}
        config={config}
        summary={summary}
        onClose={() => setSetup(false)}
        onSaved={(next, keys) => {
          setConfig(next);
          if (keys) setNative((now) => (now ? { ...now, keys } : now));
          setSetup(false);
          setFailure(undefined);
        }}
        onRemoved={() => {
          setConfig(null);
          setAnswer(null);
          setNative((now) => (now ? { ...now, keys: [] } : now));
          setSetup(false);
        }}
      />
    );
  if (!config)
    return (
      <div data-part="progress-ask" data-state="off">
        <button
          type="button"
          data-action="ask-setup"
          data-look="word"
          onClick={() => setSetup(true)}
        >
          {words.open}
        </button>
      </div>
    );
  const suggestions = words.questions(kinds);
  return (
    <div data-part="progress-ask" data-state="on">
      <form
        data-part="ask-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send(question);
        }}
      >
        <input
          data-part="ask-field"
          type="text"
          value={question}
          maxLength={400}
          placeholder={words.field}
          aria-label={words.field}
          autoComplete="off"
          enterKeyHint="send"
          onChange={(event) => setQuestion(event.target.value)}
          // The page's keys (T closes Progress) are not for a field being typed in.
          onKeyDown={(event) => event.stopPropagation()}
        />
        {busy ? (
          <button
            type="button"
            data-action="ask-stop"
            data-look="plate"
            onClick={() => running.current?.abort()}
          >
            {words.stop}
          </button>
        ) : (
          <button
            type="submit"
            data-action="ask-send"
            data-look="plate"
            disabled={!question.trim()}
          >
            {words.ask}
          </button>
        )}
      </form>
      {!busy && !answer && (
        <ul data-part="ask-questions">
          {suggestions.map((each) => (
            <li key={each}>
              <button
                type="button"
                data-action="ask-question"
                data-look="word"
                onClick={() => void send(each)}
              >
                {each}
              </button>
            </li>
          ))}
        </ul>
      )}
      {answer && (
        <div data-part="ask-answer" aria-live="polite" aria-busy={busy}>
          <p data-part="ask-asked">{answer.question}</p>
          {(answer.answer || busy) && (
            <p data-part="ask-said">{answer.answer || words.waiting}</p>
          )}
        </div>
      )}
      {failure && (
        <p data-part="ask-failure" role="alert">
          {words.failures[failure.failure]}
          {failure.detail && ` ${failure.detail}`}
        </p>
      )}
      <button
        type="button"
        data-action="ask-setup"
        data-look="word"
        onClick={() => setSetup(true)}
      >
        {words.using(words.providers[config.provider], config.model)}
      </button>
    </div>
  );
}

function AskSetup({
  words,
  desktop,
  native,
  config,
  summary,
  onClose,
  onSaved,
  onRemoved,
}: {
  words: (typeof askWords)["en"];
  desktop: boolean;
  native: { cli: boolean; keys: AiProvider[] } | undefined;
  config: AiConfig | null;
  summary: string;
  onClose: () => void;
  onSaved: (config: AiConfig, keys?: AiProvider[]) => void;
  onRemoved: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<AiConfig>(
    () => config ?? defaultConfig("anthropic"),
  );
  const [key, setKey] = useState("");
  const [bad, setBad] = useState(false);
  const providers: AiProvider[] = [
    "anthropic",
    "openai",
    ...(desktop && native?.cli ? (["claude-cli"] as const) : []),
  ];
  const cli = draft.provider === "claude-cli";
  const kept = cli
    ? false
    : desktop
      ? (native?.keys.includes(draft.provider) ?? false)
      : readKey(draft.provider) !== "";
  // A local model server takes no key; everything else needs one.
  const local =
    draft.provider === "openai" && /^http:/.test(draft.baseUrl.trim());
  const ready =
    cli || ((key.trim() !== "" || kept || local) && draft.model.trim() !== "");

  async function save() {
    if (
      draft.provider === "openai" &&
      !completionsUrl(draft.baseUrl || OPENAI_BASE)
    ) {
      setBad(true);
      return;
    }
    const next = { ...draft, model: draft.model.trim() };
    let keys = native?.keys;
    if (!cli && key.trim()) {
      if (desktop) {
        await desktopSetKey(draft.provider, key.trim());
        keys = [...new Set([...(keys ?? []), draft.provider])];
      } else writeKey(draft.provider, key.trim());
    }
    writeConfig(next);
    onSaved(next, keys);
  }

  async function remove() {
    if (desktop)
      for (const provider of ["anthropic", "openai"] as const)
        await desktopSetKey(provider, null).catch(() => {});
    forgetAll();
    onRemoved();
  }

  return (
    <form
      data-part="progress-ask"
      data-state="setup"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void save();
      }}
      onKeyDown={(event) => {
        // The page's keys are not for a form being filled in; Esc leaves it.
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
    >
      <Segmented
        part="ask-providers"
        options={providers}
        value={draft.provider}
        label={words.provider}
        name={(each) => words.providers[each]}
        item={() => ({ "data-action": "ask-provider" })}
        onChange={(each) => {
          setDraft(config?.provider === each ? config : defaultConfig(each));
          setKey("");
          setBad(false);
        }}
      />
      <div data-part="ask-fields">
        {!cli && (
          <label htmlFor={`${id}-key`}>
            <span>{words.key}</span>
            <input
              id={`${id}-key`}
              data-part="ask-key"
              type="password"
              value={key}
              // A key is not a password of this site: no manager should offer or keep it.
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={kept ? "••••••••" : undefined}
              onChange={(event) => setKey(event.target.value)}
            />
          </label>
        )}
        <label htmlFor={`${id}-model`}>
          <span>{words.model}</span>
          <input
            id={`${id}-model`}
            data-part="ask-model"
            type="text"
            value={draft.model}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) =>
              setDraft({ ...draft, model: event.target.value })
            }
          />
        </label>
        {desktop && draft.provider === "openai" && (
          <label htmlFor={`${id}-address`}>
            <span>{words.address}</span>
            <input
              id={`${id}-address`}
              data-part="ask-address"
              type="url"
              value={draft.baseUrl}
              aria-invalid={bad || undefined}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setBad(false);
                setDraft({ ...draft, baseUrl: event.target.value });
              }}
            />
          </label>
        )}
      </div>
      {bad && (
        <p data-part="ask-failure" role="alert">
          {words.failures.address}
        </p>
      )}
      <p data-part="ask-note">
        {cli ? words.kept.cli : desktop ? words.kept.desktop : words.kept.web}{" "}
        {kept && words.keyKept}
      </p>
      <p data-part="ask-note">
        {cli ? words.sentCli : words.sent(hostOf(draft))}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: the text is preformatted, and named as a region */}
      <pre
        data-part="ask-summary"
        role="region"
        aria-label={words.summary}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a long text that scrolls needs the keyboard
        tabIndex={0}
      >
        {summary}
      </pre>
      <div data-part="ask-actions">
        <button
          type="submit"
          data-action="ask-save"
          data-look="plate"
          data-weight="primary"
          disabled={!ready}
        >
          {words.save}
        </button>
        <button
          type="button"
          data-action="ask-cancel"
          data-look="word"
          onClick={onClose}
        >
          {words.cancel}
        </button>
        {config && (
          <button
            type="button"
            data-action="ask-remove"
            data-look="word"
            onClick={() => void remove()}
          >
            {cli ? words.off : words.remove}
          </button>
        )}
      </div>
    </form>
  );
}
