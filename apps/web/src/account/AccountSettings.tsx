import { passwordProblem } from "@cubehaus/sync/credential";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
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
import { offeredProviders, useAvailability } from "./providers";
import { takeReturn } from "./return-to";
import { DevicesAndSolves } from "./SourceChoice";
import { nativeAccount } from "./transport";
import { accountWords } from "./words";
import "../design/account.css";
import { dateFormat, plainYear } from "../intl";
import { openRoute, renameAddress } from "../navigation";
import { AskFirst } from "../screens/AskFirst";
import { Group } from "../screens/SettingsGroup";
import { isWide, watchWide } from "../screens/wide";
import type { SocialClient } from "../social/client";
import { count } from "../usage/count";
import { AccountIdentity } from "./AccountIdentity";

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

/**
 * `login` is the one form for everyone: a known address signs in, a new one is sent the
 * link that creates its account. The others come from a link or from Forgot password.
 */
type Mode = "login" | "forgot" | "resend" | "verify" | "reset";

const providerNames: Record<Provider, string> = {
  apple: "Apple",
  google: "Google",
  github: "GitHub",
  wca: "WCA",
};
const oauthResults = [
  "ok",
  "linked",
  "confirm",
  "taken",
  "failed",
  "cancelled",
  "unavailable",
] as const;

/**
 * An address or ID: an email's own part gives way first (cut with an ellipsis) and its
 * domain last, so a long address stays readable on a narrow phone.
 */
function Value({ text }: { text: string }) {
  const at = text.indexOf("@");
  return (
    <span data-part="account-value" title={text}>
      {at > 0 ? (
        <>
          <span data-part="value-head">{text.slice(0, at)}</span>
          <span data-part="value-tail">{text.slice(at)}</span>
        </>
      ) : (
        <span data-part="value-head">{text}</span>
      )}
    </span>
  );
}

/**
 * One row of the ways in and of the devices, in one grammar at every width (2026-12-08):
 * the mark and the name on the first line with the row's action at its right end, the
 * address, ID, date or "This device" under the name in `dim`. No row differs from its
 * neighbours because its words are longer (account.css).
 */
function ItemRow({
  mark,
  name,
  value,
  actions,
  ...data
}: {
  mark?: ReactNode;
  name: ReactNode;
  value?: string | null | undefined;
  actions?: ReactNode;
  "data-method"?: string;
  "data-device"?: string;
  "data-setting"?: string;
}) {
  return (
    <li data-row="item" {...data}>
      {mark !== undefined && <span data-part="item-mark">{mark}</span>}
      <span data-part="item-title">{name}</span>
      {value && <Value text={value} />}
      {actions && <span data-part="account-actions">{actions}</span>}
    </li>
  );
}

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
  /** The link just asked for: the screen says where it went. `login`: one that creates the
   *  account, for an address that may be new. */
  const [sent, setSent] = useState<"forgot" | "resend" | "login">();
  /** Where that link went: the address may be typed over since. */
  const [sentTo, setSentTo] = useState("");
  /** What a mailed link did: the name of the step after it. */
  const [done, setDone] = useState<string>();
  /** A mailed link that no longer works: the step it leads to asks for a new one. */
  const [expired, setExpired] = useState(false);
  /** The address a mailed link was sent to, for the reader and for password managers. */
  const [linked, setLinked] = useState("");
  const [remove, setRemove] = useState(false);
  const [rename, setRename] = useState<string>();
  /** The device being signed out, asked about in its own row. */
  const state = useSyncExternalStore(client.subscribe, client.snapshot);
  const online = useSyncExternalStore(watchOnline, isOnline, () => true);
  useEffect(() => client.retry(), [client]);
  // On a wide window the groups stand in two columns: who and how at the start, the
  // devices at the end, and the ways out under whichever of the two is shorter. Measured
  // without the ways out, so placing them never moves the answer.
  const wide = useSyncExternalStore(watchWide, isWide, () => false);
  const columns = useRef<HTMLDivElement>(null);
  const listed = !!state.account && mode !== "verify" && mode !== "reset";
  const [leaveStart, setLeaveStart] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows mount when signed in.
  useLayoutEffect(() => {
    const box = columns.current;
    if (!wide || !box) return;
    const height = (id: string) =>
      box.querySelector(`[data-group="${id}"]`)?.getBoundingClientRect()
        .height ?? 0;
    const measure = () =>
      setLeaveStart(
        height("account-devices") >
          height("account-identity") + height("account-methods"),
      );
    measure();
    const watch = new ResizeObserver(measure);
    for (const group of box.querySelectorAll('[data-part="settings-group"]'))
      watch.observe(group);
    return () => watch.disconnect();
  }, [wide, listed]);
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
  const availability = useAvailability();
  const native = nativeAccount();
  // In the iPhone app Apple's own sheet signs in, whatever the website is set up for.
  const offered = offeredProviders(
    native?.kind === "phone"
      ? [...(availability?.providers ?? []), "apple"]
      : (availability?.providers ?? null),
  );
  // Signed in from somewhere else (the timer's offer): back there once sync has settled.
  const [returning, setReturning] = useState<string | null>(null);
  const signedIn = () => setReturning(takeReturn());
  useEffect(() => {
    if (!returning) return;
    // A question about this browser's solves is asked here: the person stays for it.
    if (!state.question && state.status === "synced") openRoute(returning);
  }, [returning, state.question, state.status]);
  /** What a provider's sign-in came back with, in the browser or in the app. */
  async function settled(value: string | undefined) {
    if (value === undefined) return;
    const result = (oauthResults as readonly string[]).includes(value)
      ? (value as (typeof oauthResults)[number])
      : "failed";
    if (result === "ok" || result === "linked") {
      await client.adopt();
      signedIn();
    } else if (result === "confirm") {
      const asked = await accountRequest<{
        email: string;
        provider: Provider;
      }>("pending");
      setQuestion(asked);
      setEmail(asked.email);
    } else if (result === "cancelled") {
      const back = takeReturn();
      if (back) openRoute(back);
    } else {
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
    renameAddress("#/settings/account");
    void act(() => settled(returned));
  }, [returned]);
  // A browser the app opened for a passkey: sign in here, the app gets the session.
  const forApp = route === "#/settings/account/passkey" && !nativeAccount();
  const [appUrl, setAppUrl] = useState<string>();

  function choose(next: Mode) {
    setMode(next);
    setSent(undefined);
    setDone(undefined);
    setExpired(false);
    setMessage("");
    setError("");
    turned.current = true;
  }
  // Another step of the same screen: the keyboard goes on from its heading, which a
  // screen reader then reads.
  const heading = useRef<HTMLHeadingElement>(null);
  const turned = useRef(false);
  useEffect(() => {
    if (!turned.current) return;
    turned.current = false;
    heading.current?.focus();
  });
  /** The link no longer works: the screen turns to asking for a new one. */
  function linkExpired(purpose: "verify" | "reset") {
    // A link that made the account has often done its work already: signing in is what is
    // left, and with an address still not verified that sends a new one by itself.
    choose(purpose === "reset" ? "forgot" : "login");
    setExpired(true);
    renameAddress("#/settings/account");
  }
  // Whose link it is, and whether it still works, before anything is typed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once per link.
  useEffect(() => {
    if (!match) return;
    let left = false;
    const purpose = match[1] as "verify" | "reset";
    accountRequest<{ email: string }>("link", { purpose, token: match[2] })
      .then((answer) => {
        if (!left) setLinked(answer.email);
      })
      .catch((problem) => {
        // Offline or busy: the form says so once it is sent.
        if (
          !left &&
          problem instanceof AccountError &&
          problem.code === "link_expired"
        )
          linkExpired(purpose);
      });
    return () => {
      left = true;
    };
  }, [match?.[2]]);
  // What the form answers is seen: on a phone it may stand under the row of places.
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message || error) answer.current?.scrollIntoView({ block: "nearest" });
  }, [message, error]);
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
      ) {
        const back = signIn ? takeReturn() : null;
        if (back) openRoute(back);
        return;
      }
      // No connection: a request that never reached the server (fetch's TypeError).
      if (!navigator.onLine || problem instanceof TypeError) {
        setError(words.errors.offline);
        return;
      }
      const code =
        problem instanceof AccountError ? problem.code : "server_error";
      // Not a mistake to put right: the screen turns to the link in the mail.
      if (code === "verify_email") {
        choose("resend");
        return;
      }
      if (code === "link_expired" && (mode === "verify" || mode === "reset")) {
        linkExpired(mode);
        return;
      }
      setError(
        signIn &&
          (code === "server_error" || !Object.hasOwn(words.errors, code))
          ? words.errors.failed
          : Object.hasOwn(words.errors, code)
            ? words.errors[code as keyof typeof words.errors]
            : words.errors.server_error,
      );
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
        try {
          await client.login(email, password);
        } catch (problem) {
          // Nobody is told whether an address has an account. A wrong password and a new
          // address get one answer, and a new address gets the link that creates it (a
          // known one gets nothing). A password too short for a new account was a wrong
          // one either way.
          if (
            !(problem instanceof AccountError) ||
            problem.code !== "credentials" ||
            question ||
            availability?.email === false
          )
            throw problem;
          if (passwordProblem(password, "new"))
            throw new AccountError("credentials_short");
          try {
            await accountRequest("register", {
              email,
              key: await passwordKey(password, email, "new"),
              language,
            });
            count("account:signup");
          } catch {
            throw problem;
          }
          // The same answer again: the password was tried once more and is wrong.
          if (sent === "login" && sentTo === email.trim()) throw problem;
          setDone(undefined);
          setSentTo(email.trim());
          setSent("login");
          turned.current = true;
          return;
        }
        setQuestion(undefined);
        // Signed out again, the screen starts anew: what a link had done is past.
        setDone(undefined);
        setSent(undefined);
        signedIn();
        return;
      }
      if (mode === "verify" || mode === "reset")
        await linkRequest(mode, match?.[2] ?? "", password);
      else await accountRequest(mode, { email, language });
      if (mode === "verify" || mode === "reset") {
        choose("login");
        setDone(mode === "verify" ? words.verified : words.resetDone);
        if (linked) setEmail(linked);
        renameAddress("#/settings/account");
      } else {
        // Asked for once more, the screen is the same: it says that it was sent.
        if (sent) setMessage(words.sentAgain);
        else {
          setSentTo(email.trim());
          setSent(mode);
          turned.current = true;
        }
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
      <section
        data-part="settings-section"
        data-enter="app"
        aria-label={words.title}
      >
        <h1>{words.login}</h1>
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
  const newPassword = link;

  const leave: ReactNode = account && !link && (
    <>
      <Group id="account-leave">
        <li data-row="link">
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
        <li data-row="link">
          <button
            disabled={pending}
            type="button"
            data-action="account-logout"
            onClick={() => void act(() => client.leave("logout"))}
          >
            {words.logout}
          </button>
        </li>
        <li data-row="link">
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
      </Group>
      <p data-part="group-note">
        {language === "ru"
          ? "После выхода сборки останутся на этом устройстве. Скачанный файл — отдельная копия данных аккаунта."
          : "Your solves stay on this device after sign-out. The download is a separate copy of account data."}
      </p>
      {remove && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const password = new FormData(event.currentTarget).get("password");
            void act(async () => {
              await client.leave(
                "delete",
                typeof password === "string" ? password : undefined,
              );
              setRemove(false);
            });
          }}
        >
          <p data-part="group-note">{words.confirm}</p>
          <ul data-look="group">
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
              <button
                disabled={pending}
                type="submit"
                data-action="account-delete-confirm"
                data-look="plate"
                data-size="compact"
                data-tone="danger"
              >
                {words.remove}
              </button>
            </li>
          </ul>
        </form>
      )}
    </>
  );
  // This device first, then the others as the server lists them.
  const devices = account
    ? [...account.devices].sort((a, b) => Number(b.current) - Number(a.current))
    : [];

  // Signed out the screen is one block, its heading the step it is at.
  const step = sent
    ? words.sent
    : expired
      ? words.expired
      : mode === "login"
        ? (done ?? words.enter)
        : mode === "resend"
          ? words.verify
          : mode === "reset"
            ? words.reset
            : mode === "verify"
              ? words.create
              : words.reset;
  const submitWord =
    mode === "login"
      ? sent || done
        ? words.login
        : words.continue
      : mode === "forgot" || mode === "resend"
        ? sent
          ? words.resend
          : words.send
        : mode === "verify"
          ? words.create
          : words.reset;
  // What the step is about, where its heading and its fields do not say it.
  const about = sent
    ? {
        forgot: words.sentReset,
        resend: words.sentVerify,
        login: words.newOrWrong,
      }[sent](sentTo)
    : expired
      ? mode === "login"
        ? words.linkUsed
        : words.askAgain
      : mode === "resend"
        ? words.notVerified(email.trim())
        : mode === "verify"
          ? words.toVerify
          : question && mode === "login"
            ? words.confirmLink(
                question.email,
                providerNames[question.provider],
              )
            : undefined;
  const choices =
    mode === "login" &&
    !sent &&
    (offered.length > 0 || (passkeySignIn && !question));

  return (
    <>
      {account && !link && <h1>{words.title}</h1>}
      <section
        data-part="settings-section"
        data-layout={account && !link ? "columns" : undefined}
        data-enter={account && !link ? undefined : sent ? "sent" : mode}
        data-choices={(!account || link) && choices ? "" : undefined}
        aria-label={words.title}
        data-sync={account && !link ? state.status : undefined}
      >
        {account && !link ? (
          <div data-part="account-columns" ref={columns}>
            <div data-part="account-column" data-column="start">
              <Group id="account-identity">
                <AccountIdentity
                  client={client}
                  social={social}
                  language={language}
                />
                {account.email && (
                  <ItemRow
                    data-setting="account-email"
                    name={words.email}
                    value={account.email}
                  />
                )}
                {state.question ? (
                  <li data-setting="sync-question">
                    <span role="status">{words.question}</span>
                    <span data-part="account-actions">
                      <button
                        type="button"
                        data-action="account-merge"
                        data-look="plate"
                        data-weight="primary"
                        data-size="compact"
                        onClick={() => client.decide("merge")}
                      >
                        {words.add}
                      </button>
                      <button
                        type="button"
                        data-action="account-clean"
                        data-look="plate"
                        data-size="compact"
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
                        <button
                          type="button"
                          data-look="plate"
                          data-size="compact"
                          onClick={client.retry}
                        >
                          {words.retry}
                        </button>
                      )}
                    </li>
                  )
                )}
              </Group>
              <Group
                id="account-methods"
                title={words.methods}
                part="account-methods"
              >
                {(account.email || hasPassword) &&
                  (addPassword ? (
                    <li data-method="email">
                      <form
                        data-part="account-inline"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const password = String(
                            new FormData(event.currentTarget).get("password") ??
                              "",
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
                        <button
                          disabled={pending}
                          type="submit"
                          data-look="plate"
                          data-weight="primary"
                          data-size="compact"
                        >
                          {words.save}
                        </button>
                        <button
                          type="button"
                          data-look="plate"
                          data-size="compact"
                          onClick={() => setAddPassword(false)}
                        >
                          {words.cancel}
                        </button>
                      </form>
                    </li>
                  ) : (
                    <ItemRow
                      data-method="email"
                      mark={<EmailMark />}
                      name={words.emailPassword}
                      actions={
                        hasPassword ? (
                          methodCount > 1 && (
                            <button
                              disabled={pending}
                              type="button"
                              data-look="plate"
                              data-size="compact"
                              data-tone="quiet"
                              onClick={() =>
                                void act(() =>
                                  client.methods("unlink", "email"),
                                )
                              }
                            >
                              {words.unlink}
                            </button>
                          )
                        ) : (
                          <button
                            disabled={pending}
                            type="button"
                            data-look="plate"
                            data-size="compact"
                            onClick={() => setAddPassword(true)}
                          >
                            {words.link}
                          </button>
                        )
                      }
                    />
                  ))}
                {offeredProviders([
                  ...offered,
                  ...methods.flatMap((item) =>
                    item.provider === "email" || item.provider === "passkey"
                      ? []
                      : [item.provider],
                  ),
                ]).map((provider) => {
                  const method = methods.find(
                    (item) => item.provider === provider,
                  );
                  const detail =
                    method &&
                    method.provider !== "email" &&
                    method.provider !== "passkey"
                      ? (method.wcaId ?? method.email ?? method.name)
                      : null;
                  return (
                    <ItemRow
                      key={provider}
                      data-method={provider}
                      mark={<ProviderMark provider={provider} />}
                      name={providerNames[provider]}
                      value={detail}
                      actions={
                        method ? (
                          methodCount > 1 && (
                            <button
                              disabled={pending}
                              type="button"
                              data-look="plate"
                              data-size="compact"
                              data-tone="quiet"
                              aria-label={`${words.unlink} ${providerNames[provider]}`}
                              onClick={() =>
                                void act(() =>
                                  client.methods("unlink", provider),
                                )
                              }
                            >
                              {words.unlink}
                            </button>
                          )
                        ) : (
                          <button
                            disabled={pending}
                            type="button"
                            data-look="plate"
                            data-size="compact"
                            aria-label={`${words.link} ${providerNames[provider]}`}
                            onClick={() => void signInWith(provider, true)}
                          >
                            {words.link}
                          </button>
                        )
                      }
                    />
                  );
                })}
                {passkeys.map((passkey) => (
                  <ItemRow
                    key={passkey.id}
                    data-method="passkey"
                    mark={<PasskeyMark />}
                    name={words.passkey}
                    value={plainYear(
                      dateFormat(language === "en" ? "en-GB" : "ru", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }),
                    ).format(new Date(passkey.created * 1000))}
                    actions={
                      methodCount > 1 && (
                        <button
                          disabled={pending}
                          type="button"
                          data-look="plate"
                          data-size="compact"
                          data-tone="quiet"
                          aria-label={`${words.removePasskey} ${words.passkey}`}
                          onClick={() =>
                            void act(() => client.removePasskey(passkey.id))
                          }
                        >
                          {words.removePasskey}
                        </button>
                      )
                    }
                  />
                ))}
                {canPasskey && (
                  <ItemRow
                    data-method="passkey-add"
                    mark={<PasskeyMark />}
                    name={words.passkey}
                    actions={
                      <button
                        disabled={pending}
                        type="button"
                        data-action="account-passkey-add"
                        data-look="plate"
                        data-size="compact"
                        aria-label={`${words.addPasskey} ${words.passkey}`}
                        onClick={() => void act(() => client.addPasskey())}
                      >
                        {words.addPasskey}
                      </button>
                    }
                  />
                )}
              </Group>
              {wide && leaveStart && leave}
            </div>
            <div data-part="account-column" data-column="end">
              <Group id="account-devices" title={words.devices}>
                {devices.map((device) =>
                  rename === device.id ? (
                    <li key={device.id} data-device={device.id}>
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
                        <button
                          disabled={pending}
                          type="submit"
                          data-look="plate"
                          data-weight="primary"
                          data-size="compact"
                        >
                          {words.save}
                        </button>
                        <button
                          type="button"
                          data-look="plate"
                          data-size="compact"
                          onClick={() => setRename(undefined)}
                        >
                          {words.cancel}
                        </button>
                      </form>
                    </li>
                  ) : (
                    <ItemRow
                      key={device.id}
                      data-device={device.id}
                      name={device.name}
                      value={device.current ? words.current : null}
                      actions={
                        <>
                          <button
                            disabled={pending}
                            type="button"
                            data-look="plate"
                            data-size="compact"
                            onClick={() => setRename(device.id)}
                          >
                            {words.rename}
                          </button>
                          {!device.current && (
                            <AskFirst
                              disabled={pending}
                              data-action="device-out"
                              data-look="plate"
                              data-size="compact"
                              data-tone="quiet"
                              said={false}
                              question={
                                language === "ru"
                                  ? `Выйти на устройстве «${device.name}»?`
                                  : `Sign out on ${device.name}?`
                              }
                              yes={words.logout}
                              no={words.cancel}
                              onYes={() =>
                                void act(() =>
                                  client.devices("revoke", device.id),
                                )
                              }
                            >
                              {words.logout}
                            </AskFirst>
                          )}
                        </>
                      }
                    />
                  ),
                )}
                {!state.sources && (
                  <DevicesAndSolves
                    client={client}
                    language={language}
                    devices={account.devices}
                  />
                )}
              </Group>
              {!(wide && leaveStart) && leave}
            </div>
          </div>
        ) : (
          <>
            <h1 ref={heading} tabIndex={-1}>
              {step}
            </h1>
            {about && (
              <p data-part="account-about" role={sent ? "status" : undefined}>
                {about}
              </p>
            )}
            {/* The services are ways in; the steps after that are the address's own. */}
            {choices && (
              <div data-part="account-providers">
                {offered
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
              </div>
            )}
            {choices && <p data-part="account-or">{words.or}</p>}
            {/* Offline, or with the server away, nothing in the form can act: its fields
              and links are disabled alike with its buttons. */}
            <form
              key={`${mode} ${sent ?? ""}`}
              data-part="account-form"
              onSubmit={(event) => void submit(event)}
            >
              {link && linked && (
                <label data-part="account-field">
                  <span>{words.email}</span>
                  <input
                    type="email"
                    name="email"
                    autoComplete="username"
                    readOnly
                    value={linked}
                  />
                </label>
              )}
              {(mode === "login" ||
                (!sent && (mode === "forgot" || expired))) && (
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
                    {mode === "reset" ? words.newPassword : words.password}
                  </span>
                  <input
                    type="password"
                    name="password"
                    autoComplete={link ? "new-password" : "current-password"}
                    minLength={newPassword ? 12 : undefined}
                    maxLength={1024}
                    required
                    disabled={closed}
                    aria-describedby={link ? "account-at-least" : undefined}
                  />
                </label>
              )}
              {link && (
                <p id="account-at-least" data-part="account-hint">
                  {words.atLeast}
                </p>
              )}
              {mode === "login" && (
                <p data-part="account-hint" data-side="end">
                  <button
                    type="button"
                    data-action="account-forgot"
                    data-look="word"
                    onClick={() => choose("forgot")}
                    disabled={pending || closed}
                  >
                    {words.forgot}
                  </button>
                </p>
              )}
              <button
                type="submit"
                data-part="account-submit"
                data-look="plate"
                data-weight={sent && mode !== "login" ? undefined : "primary"}
                aria-busy={(pending && !opening) || undefined}
                disabled={
                  pending || !online || (mode === "login" && !state.available)
                }
              >
                {submitWord}
              </button>
              {mode === "login" && !sent ? (
                question && (
                  <button
                    type="button"
                    data-part="account-other"
                    data-action="account-question-cancel"
                    data-look="plate"
                    disabled={pending}
                    onClick={() =>
                      void act(async () => {
                        await accountRequest("pending", {});
                        setQuestion(undefined);
                        turned.current = true;
                      })
                    }
                  >
                    {words.cancel}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  data-part="account-other"
                  data-action="account-back"
                  data-look="plate"
                  onClick={() => {
                    if (link) renameAddress("#/settings/account");
                    choose("login");
                  }}
                  disabled={pending}
                >
                  {link
                    ? words.cancel
                    : mode === "login"
                      ? words.otherWay
                      : words.backToLogin}
                </button>
              )}
              {/* What the form says back, last in the block: it comes without moving
                anything the hand is on. */}
              <div ref={answer} data-part="account-message">
                {error ? (
                  <p role="alert" data-error>
                    {error}
                  </p>
                ) : message ? (
                  <p role="status">{message}</p>
                ) : !state.available && !link ? (
                  <p role="status">{words.unavailable}</p>
                ) : !online ? (
                  <p role="status">{words.errors.offline}</p>
                ) : null}
              </div>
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
    </>
  );
}
