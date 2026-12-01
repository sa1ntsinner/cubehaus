import {
  type FormEvent,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type AccountClient,
  AccountError,
  accountRequest,
  linkRequest,
  type Provider,
  passkeysHere,
  passwordKey,
} from "./client";
import {
  EmailMark,
  PasskeyMark,
  ProviderButton,
  ProviderMark,
} from "./ProviderButton";
import { DevicesAndSolves } from "./SourceChoice";
import { nativeAccount } from "./transport";
import { accountWords } from "./words";
import "../design/account.css";
import type { SocialClient } from "../social/client";
import { ProfileChip } from "../social/ProfileChip";
import { socialWords } from "../social/words";

/** Whether the browser says it has a connection: sign-in needs one. */
function watchOnline(change: () => void) {
  addEventListener("online", change);
  addEventListener("offline", change);
  return () => {
    removeEventListener("online", change);
    removeEventListener("offline", change);
  };
}
const isOnline = () => navigator.onLine !== false;

type Mode = "login" | "register" | "forgot" | "resend" | "verify" | "reset";

const providerNames: Record<Provider, string> = {
  apple: "Apple",
  google: "Google",
  github: "GitHub",
  wca: "WCA",
};
const providerOrder: Provider[] = ["apple", "google", "github", "wca"];
const oauthResults = [
  "ok",
  "linked",
  "confirm",
  "taken",
  "failed",
  "cancelled",
  "unavailable",
] as const;

export function AccountSettings({
  client,
  social,
  language,
  route,
}: {
  social: SocialClient;
  client: AccountClient;
  language: "en" | "ru";
  route: string;
}) {
  const words = accountWords(language);
  const match = /^#\/settings\/account\/(verify|reset)\/([a-f0-9]{64})$/.exec(
    route,
  );
  const initial =
    match?.[1] === "verify"
      ? "verify"
      : match?.[1] === "reset"
        ? "reset"
        : "login";
  const [mode, setMode] = useState<Mode>(initial);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [remove, setRemove] = useState(false);
  const [rename, setRename] = useState<string>();
  const state = useSyncExternalStore(client.subscribe, client.snapshot);
  const online = useSyncExternalStore(watchOnline, isOnline, () => true);
  useEffect(() => client.retry(), [client]);
  // What a provider's sign-in came back with: /#/settings/account/oauth/<result>.
  const returned = /^#\/settings\/account\/oauth\/([a-z]+)$/.exec(route)?.[1];
  const [question, setQuestion] = useState<{
    email: string;
    provider: Provider;
  }>();
  const [addPassword, setAddPassword] = useState(false);
  // The provider whose page is opening: its button says so until the page takes over.
  const [opening, setOpening] = useState<Provider | "passkey">();
  const [downloading, setDownloading] = useState(false);
  /** What a provider's sign-in came back with, in the browser or in the app. */
  async function settled(value: string | undefined) {
    if (value === undefined) return;
    const result = (oauthResults as readonly string[]).includes(value)
      ? (value as (typeof oauthResults)[number])
      : "failed";
    if (result === "ok" || result === "linked") {
      await client.adopt();
    } else if (result === "confirm") {
      const asked = await accountRequest<{
        email: string;
        provider: Provider;
      }>("pending");
      setQuestion(asked);
      setEmail(asked.email);
    } else if (result !== "cancelled") {
      setError(words.errors[result]);
    }
  }
  function signInWith(provider: Provider | "passkey", link = false) {
    return act(
      async () => settled(await client.provider(provider, link)),
      true,
    );
  }
  // Once, for the address the browser came back to.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per return.
  useEffect(() => {
    if (!returned) return;
    history.replaceState(history.state, "", "#/settings/account");
    void act(() => settled(returned));
  }, [returned]);
  // A browser the app opened for a passkey: sign in here, the app gets the session.
  const forApp = route === "#/settings/account/passkey" && !nativeAccount();
  const [appUrl, setAppUrl] = useState<string>();

  function choose(next: Mode) {
    setMode(next);
    setMessage("");
    setError("");
  }
  /** `signIn`: a provider's sign-in, whose other failures offer email instead. */
  async function act(work: () => Promise<void>, signIn = false) {
    setPending(true);
    setMessage("");
    setError("");
    try {
      await work();
    } catch (problem) {
      // Closing the passkey sheet is not a failure.
      if (
        (problem instanceof DOMException &&
          ["NotAllowedError", "AbortError"].includes(problem.name)) ||
        (problem instanceof AccountError && problem.code === "cancelled")
      )
        return;
      // No connection: a request that never reached the server (fetch's TypeError).
      if (!navigator.onLine || problem instanceof TypeError) {
        setError(words.errors.offline);
        return;
      }
      const code =
        problem instanceof AccountError ? problem.code : "server_error";
      setError(
        signIn &&
          (code === "server_error" || !Object.hasOwn(words.errors, code))
          ? words.errors.failed
          : Object.hasOwn(words.errors, code)
            ? words.errors[code as keyof typeof words.errors]
            : words.errors.server_error,
      );
      if (code === "verify_email") setMode("resend");
    } finally {
      setPending(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOpening(undefined);
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    return act(async () => {
      if (mode === "login") {
        await client.login(email, password);
        setQuestion(undefined);
        return;
      }
      if (mode === "verify" || mode === "reset")
        await linkRequest(mode, match?.[2] ?? "", password);
      else
        await accountRequest(mode, {
          email,
          ...(mode === "register" && {
            key: await passwordKey(password, email, "new"),
          }),
        });
      if (mode === "verify" || mode === "reset") {
        setMode("login");
        setMessage(mode === "verify" ? words.verified : words.resetDone);
        history.replaceState(history.state, "", "#/settings/account");
      } else {
        setMessage(words.sent);
        if (mode === "register") setMode("resend");
      }
    });
  }
  const account = state.account;
  const methods = account?.methods ?? [];
  const passkeys = methods.filter((method) => method.provider === "passkey");
  const canPasskey = passkeysHere();
  // In the apps a passkey signs in through the browser's sheet on cubehaus.app.
  const passkeySignIn = canPasskey || !!nativeAccount();
  if (forApp)
    return (
      <section data-part="settings-section" aria-label={words.title}>
        <div data-part="account-providers">
          {appUrl ? (
            <a href={appUrl} data-action="account-open-app">
              {words.openApp}
            </a>
          ) : (
            <ProviderButton
              data-action="account-passkey-app"
              mark={<PasskeyMark />}
              busy={pending}
              disabled={pending || !canPasskey}
              onClick={() =>
                void act(async () => {
                  const url = await client.passkeyForApp();
                  setAppUrl(url);
                  location.assign(url);
                })
              }
            >
              {words.continuePasskey}
            </ProviderButton>
          )}
        </div>
        {error && (
          <p role="alert" data-error>
            {error}
          </p>
        )}
      </section>
    );
  const hasPassword = methods.some((method) => method.provider === "email");
  const methodCount = methods.length;
  const link = mode === "verify" || mode === "reset";
  // What the providers' buttons wait for; the sign-in form waits alike (a link's form
  // only for the network).
  const closed = !online || (!state.available && !link);
  const newPassword = mode === "register" || link;

  return (
    <section
      data-part="settings-section"
      aria-label={words.title}
      data-sync={account && !link ? state.status : undefined}
    >
      {account && !link ? (
        <>
          <ul>
            <li data-setting="profile">
              <ProfileChip social={social} language={language} named />
              <a href="#/profile" data-action="account-profile" tabIndex={-1}>
                {socialWords(language).title}
              </a>
            </li>
            {account.email && (
              <li>
                <span>{words.email}</span>
                <span data-part="account-value">{account.email}</span>
              </li>
            )}
            {state.question ? (
              <li data-setting="sync-question">
                <span role="status">{words.question}</span>
                <span data-part="account-actions">
                  <button
                    type="button"
                    data-action="account-merge"
                    onClick={() => client.decide("merge")}
                  >
                    {words.add}
                  </button>
                  <button
                    type="button"
                    data-action="account-clean"
                    onClick={() => client.decide("clean")}
                  >
                    {words.clean}
                  </button>
                </span>
              </li>
            ) : (
              // Nothing is said while sync works; only a problem gets a line.
              (state.status === "offline" || state.status === "error") && (
                <li data-setting="sync-status">
                  <span
                    role="status"
                    data-error={state.status === "error" || undefined}
                    title={
                      state.changed
                        ? new Date(state.changed).toLocaleString(language)
                        : undefined
                    }
                  >
                    {words[state.status]}
                  </span>
                  {state.status === "error" && (
                    <button type="button" onClick={client.retry}>
                      {words.retry}
                    </button>
                  )}
                </li>
              )
            )}
          </ul>
          <h2>{words.methods}</h2>
          <ul data-part="account-methods">
            {(account.email || hasPassword) && (
              <li data-method="email">
                {addPassword ? (
                  <form
                    data-part="account-inline"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const password = String(
                        new FormData(event.currentTarget).get("password") ?? "",
                      );
                      void act(async () => {
                        await client.methods("password", password);
                        setAddPassword(false);
                      });
                    }}
                  >
                    <input
                      name="password"
                      type="password"
                      aria-label={words.newPassword}
                      autoComplete="new-password"
                      minLength={12}
                      maxLength={1024}
                      required
                    />
                    <button disabled={pending} type="submit">
                      {words.save}
                    </button>
                    <button type="button" onClick={() => setAddPassword(false)}>
                      {words.cancel}
                    </button>
                  </form>
                ) : (
                  <>
                    <span>
                      <EmailMark />
                      {words.emailPassword}
                    </span>
                    {hasPassword ? (
                      methodCount > 1 && (
                        <button
                          disabled={pending}
                          type="button"
                          onClick={() =>
                            void act(() => client.methods("unlink", "email"))
                          }
                        >
                          {words.unlink}
                        </button>
                      )
                    ) : (
                      <button
                        disabled={pending}
                        type="button"
                        onClick={() => setAddPassword(true)}
                      >
                        {words.link}
                      </button>
                    )}
                  </>
                )}
              </li>
            )}
            {providerOrder.map((provider) => {
              const method = methods.find((item) => item.provider === provider);
              const detail =
                method &&
                method.provider !== "email" &&
                method.provider !== "passkey"
                  ? (method.wcaId ?? method.email ?? method.name)
                  : null;
              return (
                <li key={provider} data-method={provider}>
                  <span>
                    <ProviderMark provider={provider} />
                    {providerNames[provider]}
                  </span>
                  <span data-part="account-actions">
                    {detail && <span data-part="account-value">{detail}</span>}
                    {method ? (
                      methodCount > 1 && (
                        <button
                          disabled={pending}
                          type="button"
                          aria-label={`${words.unlink} ${providerNames[provider]}`}
                          onClick={() =>
                            void act(() => client.methods("unlink", provider))
                          }
                        >
                          {words.unlink}
                        </button>
                      )
                    ) : (
                      <button
                        disabled={pending}
                        type="button"
                        aria-label={`${words.link} ${providerNames[provider]}`}
                        onClick={() => void signInWith(provider, true)}
                      >
                        {words.link}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
            {passkeys.map((passkey) => (
              <li key={passkey.id} data-method="passkey">
                <span>
                  <PasskeyMark />
                  {words.passkey}
                </span>
                <span data-part="account-actions">
                  <span data-part="account-value">
                    {new Date(passkey.created * 1000).toLocaleDateString(
                      language,
                      { day: "numeric", month: "short", year: "numeric" },
                    )}
                  </span>
                  {methodCount > 1 && (
                    <button
                      disabled={pending}
                      type="button"
                      aria-label={`${words.removePasskey} ${words.passkey}`}
                      onClick={() =>
                        void act(() => client.removePasskey(passkey.id))
                      }
                    >
                      {words.removePasskey}
                    </button>
                  )}
                </span>
              </li>
            ))}
            {canPasskey && (
              <li data-method="passkey-add">
                <span>
                  <PasskeyMark />
                  {words.passkey}
                </span>
                <button
                  disabled={pending}
                  type="button"
                  data-action="account-passkey-add"
                  aria-label={`${words.add} ${words.passkey}`}
                  onClick={() => void act(() => client.addPasskey())}
                >
                  {words.add}
                </button>
              </li>
            )}
          </ul>
          <h2>{words.devices}</h2>
          <ul>
            {account.devices.map((device) => (
              <li key={device.id}>
                {rename === device.id ? (
                  <form
                    data-part="account-inline"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const name = String(
                        new FormData(event.currentTarget).get("name") ?? "",
                      );
                      void act(async () => {
                        await client.devices("rename", device.id, name);
                        setRename(undefined);
                      });
                    }}
                  >
                    <input
                      name="name"
                      aria-label={words.rename}
                      defaultValue={device.name}
                      maxLength={80}
                      required
                    />
                    <button disabled={pending} type="submit">
                      {words.save}
                    </button>
                    <button type="button" onClick={() => setRename(undefined)}>
                      {words.cancel}
                    </button>
                  </form>
                ) : (
                  <>
                    <span data-part="account-value">
                      {device.name}
                      {device.current && ` · ${words.current}`}
                    </span>
                    <span data-part="account-actions">
                      <button
                        disabled={pending}
                        type="button"
                        onClick={() => setRename(device.id)}
                      >
                        {words.rename}
                      </button>
                      {!device.current && (
                        <button
                          disabled={pending}
                          type="button"
                          onClick={() =>
                            void act(() => client.devices("revoke", device.id))
                          }
                        >
                          {words.logout}
                        </button>
                      )}
                    </span>
                  </>
                )}
              </li>
            ))}
            {!state.sources && (
              <DevicesAndSolves
                client={client}
                language={language}
                devices={account.devices}
              />
            )}
          </ul>
          <ul>
            <li>
              <button
                data-action="account-download"
                disabled={pending}
                aria-busy={downloading || undefined}
                type="button"
                onClick={() => {
                  // Said at once: the file is gathered from the server first.
                  setDownloading(true);
                  void act(async () => {
                    if (
                      (await client.download(() => social.exported())) ===
                      "downloads"
                    )
                      setMessage(words.downloaded);
                  }).finally(() => setDownloading(false));
                }}
              >
                {downloading ? words.downloading : words.download}
              </button>
            </li>
            <li>
              <button
                disabled={pending}
                type="button"
                onClick={() => void act(() => client.leave("logout"))}
              >
                {words.logout}
              </button>
            </li>
            <li>
              <button
                disabled={pending}
                type="button"
                data-action="account-delete"
                aria-expanded={remove}
                onClick={() => setRemove(!remove)}
              >
                {remove ? words.cancel : words.remove}
              </button>
            </li>
          </ul>
          {remove && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const password = new FormData(event.currentTarget).get(
                  "password",
                );
                void act(async () => {
                  await client.leave(
                    "delete",
                    typeof password === "string" ? password : undefined,
                  );
                  setRemove(false);
                });
              }}
            >
              <p>{words.confirm}</p>
              <ul>
                {hasPassword && (
                  <li>
                    <label htmlFor="remove-password">{words.password}</label>
                    <input
                      autoComplete="current-password"
                      id="remove-password"
                      name="password"
                      type="password"
                      required
                    />
                  </li>
                )}
                <li data-part="account-actions">
                  <button disabled={pending} type="submit">
                    {words.remove}
                  </button>
                </li>
              </ul>
            </form>
          )}
        </>
      ) : (
        <>
          {!link && <p data-part="account-lead">{words.lead}</p>}
          {/* The ways in stay put while the form under them changes, so nothing jumps. */}
          {!link && (
            <div data-part="account-providers">
              {providerOrder
                .filter((provider) => provider !== question?.provider)
                .map((provider) => (
                  <ProviderButton
                    key={provider}
                    data-provider={provider}
                    mark={<ProviderMark provider={provider} button />}
                    busy={pending && opening === provider}
                    disabled={pending || !state.available || !online}
                    onClick={() => {
                      setOpening(provider);
                      void signInWith(provider);
                    }}
                  >
                    {words.continueWith(providerNames[provider])}
                  </ProviderButton>
                ))}
              {passkeySignIn && !question && (
                <ProviderButton
                  data-provider="passkey"
                  mark={<PasskeyMark />}
                  busy={pending && opening === "passkey"}
                  disabled={pending || !state.available || !online}
                  onClick={() => {
                    setOpening("passkey");
                    void signInWith("passkey");
                  }}
                >
                  {words.continuePasskey}
                </ProviderButton>
              )}
              <p data-part="account-or">{words.or}</p>
            </div>
          )}
          {/* Offline, or with the server away, nothing in the form can act: its fields
              and links are disabled alike with its buttons. */}
          <form
            key={mode}
            data-part="account-form"
            onSubmit={(event) => void submit(event)}
          >
            {!link && (
              <label data-part="account-field">
                <span>{words.email}</span>
                <input
                  type="email"
                  name="email"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  disabled={closed}
                  value={email}
                  onChange={(event) => setEmail(event.currentTarget.value)}
                  maxLength={254}
                />
              </label>
            )}
            {mode !== "forgot" && mode !== "resend" && (
              <label data-part="account-field">
                <span>
                  {mode === "reset" || mode === "register"
                    ? words.newPassword
                    : words.password}
                </span>
                <input
                  type="password"
                  name="password"
                  autoComplete={
                    newPassword ? "new-password" : "current-password"
                  }
                  minLength={newPassword ? 12 : undefined}
                  maxLength={1024}
                  required
                  disabled={closed}
                />
              </label>
            )}
            {/* One place for what the form says back, kept even when it is empty. */}
            <div data-part="account-message">
              {error ? (
                <p role="alert" data-error>
                  {error}
                </p>
              ) : message ? (
                <p role="status">{message}</p>
              ) : question && mode === "login" ? (
                <p data-part="account-question">
                  {words.confirmLink(
                    question.email,
                    providerNames[question.provider],
                  )}
                </p>
              ) : !state.available && !link ? (
                <p role="status">{words.unavailable}</p>
              ) : !online ? (
                <p role="status">{words.errors.offline}</p>
              ) : null}
            </div>
            <button
              type="submit"
              data-part="account-submit"
              aria-busy={(pending && !opening) || undefined}
              disabled={
                pending || !online || (mode === "login" && !state.available)
              }
            >
              {mode === "forgot" ? words.send : words[mode]}
            </button>
            <p data-part="account-links">
              {mode === "login" ? (
                question ? (
                  <button
                    type="button"
                    data-action="account-question-cancel"
                    disabled={pending}
                    onClick={() =>
                      void act(async () => {
                        await accountRequest("pending", {});
                        setQuestion(undefined);
                      })
                    }
                  >
                    {words.cancel}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => choose("register")}
                      disabled={pending || closed}
                    >
                      {words.register}
                    </button>
                    <button
                      type="button"
                      onClick={() => choose("forgot")}
                      disabled={pending || closed}
                    >
                      {words.forgot}
                    </button>
                  </>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (link)
                      history.replaceState(
                        history.state,
                        "",
                        "#/settings/account",
                      );
                    choose("login");
                  }}
                  disabled={pending}
                >
                  {link ? words.cancel : words.login}
                </button>
              )}
            </p>
          </form>
        </>
      )}
      {state.merged > 0 && <p role="status">{words.merged(state.merged)}</p>}
      {account && !link && message && <p role="status">{message}</p>}
      {account && !link && error && (
        <p role="alert" data-error>
          {error}
        </p>
      )}
    </section>
  );
}
