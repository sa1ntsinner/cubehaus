/**
 * The profile's screens over the timer: my profile (#/profile), editing it
 * (#/profile/edit), the people I follow (#/people) and someone's profile (#/u/<handle>).
 */
import {
  eventLabels,
  formatResult,
  handleProblem,
  liveStreak,
  nameProblem,
  normalizeHandle,
  profileModel,
  viewWords,
  withoutTimes,
} from "@cubehaus/social";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AccountClient } from "../account/client";
import "../design/settings.css";
import "../design/account.css";
import "../design/profile.css";
import { signInFrom } from "../account/return-to";
import { accountWords } from "../account/words";
import { goBack } from "../navigation";
import { ShareButton } from "../screens/ShareButton";
import { Switch } from "../screens/Switch";
import { useEscapeBack, WayBack } from "../screens/WayBack";
import { canShareText } from "../share";
import type { Text } from "../text";
import { type Seen, type SocialClient, SocialError } from "./client";
import { PhotoCrop } from "./PhotoCrop";
import { ProfileView } from "./ProfileView";
import { Flame, Photo } from "./parts";
import type { LocalStats } from "./stats";
import { type SocialWords, socialWords } from "./words";

type Props = {
  route: string;
  words: Text;
  account: AccountClient;
  social: SocialClient;
  stats: LocalStats;
};

const codeOf = (error: unknown) =>
  error instanceof SocialError ? error.code : "server_error";

function copyText(text: string) {
  return navigator.clipboard.writeText(text).then(
    () => true,
    () => false,
  );
}

type Draft = { owner: string; name: string; handle: string; asking: boolean };
const draftKey = "cubehaus.profile.draft";
function readDraft(owner?: string): Draft | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey) ?? "null");
    return owner &&
      draft &&
      draft.owner === owner &&
      typeof draft.name === "string" &&
      typeof draft.handle === "string" &&
      typeof draft.asking === "boolean"
      ? draft
      : null;
  } catch {
    return null;
  }
}
function writeDraft(draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(draftKey, JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey);
  } catch {
    /* A browser without session storage: the visit to the rules starts the screen anew. */
  }
}

const linkOf = (handle: string) => `https://cubehaus.app/u/${handle}`;

function handleFromRoute(route: string): string {
  try {
    return normalizeHandle(decodeURIComponent(route.slice(4)));
  } catch {
    return "";
  }
}

export function SocialScreens(props: Props) {
  useEscapeBack();
  const { route } = props;
  const owner = useSyncExternalStore(
    props.account.subscribe,
    () => props.account.snapshot().account?.id,
  );
  if (route === "#/profile/edit")
    return <ProfileEdit key={owner ?? "guest"} {...props} />;
  if (route === "#/people") return <People {...props} />;
  if (route.startsWith("#/u/"))
    return (
      <UserProfile key={route} {...props} handle={handleFromRoute(route)} />
    );
  return <Profile {...props} />;
}

/** My profile: what this device counted, with the name and photo of the account. */
function Profile({ words, account, social, stats }: Props) {
  const language = words.language;
  const t = socialWords(language);
  const { account: signedIn } = useSyncExternalStore(
    account.subscribe,
    account.snapshot,
  );
  const { me, photo } = useSyncExternalStore(social.subscribe, social.snapshot);
  const local = useSyncExternalStore(stats.subscribe, stats.snapshot);
  useEffect(() => {
    void social.load();
  }, [social]);
  const model = useMemo(
    () =>
      profileModel(
        {
          handle: me?.handle ?? null,
          name: me?.name ?? "",
          photo: me?.photo ?? null,
          wcaId: me?.wcaId ?? null,
          summary: local.summary,
        },
        language,
        Date.now(),
        local.streak,
      ),
    [me, local, language],
  );
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <main
      data-look="page"
      data-part="settings"
      data-screen="profile"
      data-no-timer
    >
      <WayBack data-action="settings-close" />
      <ProfileView
        model={model}
        language={language}
        words={t}
        own
        actions={
          <p data-part="profile-actions">
            {signedIn ? (
              <>
                <a
                  href="#/profile/edit"
                  data-action="profile-edit"
                  data-look="plate"
                  data-size="compact"
                >
                  {t.edit}
                </a>
                <a
                  href="#/people"
                  data-action="profile-people"
                  data-look="plate"
                  data-size="compact"
                >
                  {t.people}
                </a>
                {me?.public && me.handle && !me.hidden && (
                  <HandLink
                    handle={me.handle}
                    copied={copied}
                    onCopied={setCopied}
                    words={t}
                  />
                )}
              </>
            ) : (
              <a
                href="#/settings/account"
                onClickCapture={() => signInFrom(location.hash)}
                data-action="profile-sign-in"
                data-look="plate"
                data-weight="primary"
              >
                {t.signIn}
              </a>
            )}
          </p>
        }
        note={signedIn && me && !me.public ? t.private : null}
        photo={
          <Photo
            src={photo}
            name={me?.name ?? ""}
            handle={me?.handle ?? null}
          />
        }
      />
      {me?.hidden && (
        <p data-part="profile-notice" role="status">
          {t.hidden}
        </p>
      )}
    </main>
  );
}

/**
 * The profile's link, handed on in one way: the system's share sheet, which copies too, or
 * Copy where there is no sheet.
 */
function HandLink({
  handle,
  copied,
  onCopied,
  words: t,
}: {
  handle: string;
  copied: boolean;
  onCopied: (copied: boolean) => void;
  words: SocialWords;
}) {
  const look = { "data-look": "plate", "data-size": "compact" };
  if (canShareText())
    return (
      <ShareButton
        label={t.shareLink}
        look={look}
        text={() => linkOf(handle)}
      />
    );
  return (
    <button
      type="button"
      data-action="profile-copy"
      {...look}
      // As wide saying it is done: it neither shrinks nor changes its line.
      data-label={t.copyLink}
      onClick={() =>
        void copyText(linkOf(handle)).then((done) => {
          onCopied(done);
          setTimeout(() => onCopied(false), 1600);
        })
      }
    >
      {copied ? t.copied : t.copyLink}
    </button>
  );
}

function ProfileEdit({ words, account, social, stats }: Props) {
  const language = words.language;
  const t = socialWords(language);
  const { account: signedIn } = useSyncExternalStore(
    account.subscribe,
    account.snapshot,
  );
  const { me, photo } = useSyncExternalStore(social.subscribe, social.snapshot);
  useEffect(() => {
    void social.load();
  }, [social]);
  // What was typed and the open question outlive a visit to the rules page, which is a
  // page of its own: coming back finds the screen as it was left.
  const local = useSyncExternalStore(stats.subscribe, stats.snapshot);
  const [kept] = useState(() => readDraft(signedIn?.id));
  const [name, setName] = useState(kept?.name ?? me?.name ?? "");
  const [handle, setHandle] = useState(kept?.handle ?? me?.handle ?? "");
  // The profile arrives after the screen: the fields take it once.
  const filled = useRef(kept !== null || me !== null);
  // What was typed before it came is the person's.
  const typed = useRef({ name: false, handle: false });
  useEffect(() => {
    if (filled.current || !me) return;
    filled.current = true;
    if (!typed.current.name) setName(me.name);
    if (!typed.current.handle) setHandle(me.handle ?? "");
  }, [me]);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [asking, setAsking] = useState(kept?.asking ?? false);
  useEffect(() => {
    // The guest render precedes account restoration after a visit to the rules.
    // Leave the draft for the editor keyed by its owner.
    if (!signedIn) return;
    const changed =
      asking ||
      (me !== null && (name !== me.name || handle !== (me.handle ?? "")));
    writeDraft(changed ? { owner: signedIn.id, name, handle, asking } : null);
  }, [asking, name, handle, me, signedIn]);
  const [chosen, setChosen] = useState<Blob | null>(null);
  const [copied, setCopied] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  async function act(what: string, run: () => Promise<unknown>) {
    setPending(what);
    setError(null);
    setMessage(null);
    try {
      await run();
      return true;
    } catch (failure) {
      setError(t.error(codeOf(failure)));
      return false;
    } finally {
      setPending(null);
    }
  }
  const wanted = normalizeHandle(handle);
  const changed =
    me !== null && (name.trim() !== me.name || wanted !== (me.handle ?? ""));
  const waits = !!me?.handleFree && wanted !== (me.handle ?? "");
  function save(event: FormEvent) {
    event.preventDefault();
    const problem =
      (wanted !== (me?.handle ?? "") ? handleProblem(wanted) : null) ??
      nameProblem(name.trim());
    if (problem) {
      setError(t.error(problem));
      return;
    }
    void act("save", () =>
      social.change({
        name,
        ...(wanted !== (me?.handle ?? "") && { handle: wanted }),
      }),
    ).then((done) => done && setMessage(t.saved));
  }
  if (!signedIn)
    return (
      <main
        data-look="page"
        data-part="settings"
        data-screen="account"
        data-no-timer
      >
        <WayBack data-action="settings-close" />
        <h1>{t.title}</h1>
        <p data-part="profile-actions">
          <a
            href="#/settings/account"
            onClickCapture={() => signInFrom(location.hash)}
            data-look="plate"
            data-weight="primary"
          >
            {t.signIn}
          </a>
        </p>
      </main>
    );
  return (
    <main
      data-look="page"
      data-part="settings"
      data-screen="account"
      data-view="profile-edit"
      data-no-timer
    >
      <WayBack data-action="settings-close" />
      <h1>{t.title}</h1>
      <div data-part="profile-photo-row">
        <Photo src={photo} name={name} handle={wanted || null} />
        <span>
          <label
            data-action="photo-choose"
            data-look="plate"
            data-size="compact"
          >
            {me?.photo ? t.changePhoto : t.choosePhoto}
            <input
              ref={file}
              type="file"
              accept="image/*"
              disabled={pending !== null}
              onChange={(event) => {
                const picked = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (picked) {
                  setError(null);
                  setChosen(picked);
                }
              }}
            />
          </label>
          {me?.photo && (
            <button
              type="button"
              data-action="photo-remove"
              data-look="plate"
              data-size="compact"
              data-tone="quiet"
              disabled={pending !== null}
              onClick={() => void act("photo", () => social.removePhoto())}
            >
              {t.removePhoto}
            </button>
          )}
        </span>
      </div>
      <form data-part="account-form" onSubmit={save} noValidate>
        <label data-part="account-field">
          <span>{t.name}</span>
          <input
            name="name"
            autoComplete="off"
            maxLength={60}
            value={name}
            onChange={(event) => {
              typed.current.name = true;
              setName(event.currentTarget.value);
            }}
          />
        </label>
        <label data-part="account-field">
          <span>{t.handle}</span>
          <input
            name="handle"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={21}
            placeholder={t.handlePlaceholder}
            value={handle}
            onChange={(event) => {
              typed.current.handle = true;
              setHandle(event.currentTarget.value.replace(/\s/g, ""));
            }}
          />
        </label>
        <div data-part="account-message">
          {error ? (
            <p role="alert" data-error>
              {error}
            </p>
          ) : waits ? (
            <p role="status">{t.handleWait(me?.handleFree ?? 0)}</p>
          ) : message ? (
            <p role="status">{message}</p>
          ) : null}
        </div>
        <button
          type="submit"
          data-part="account-submit"
          data-look="plate"
          data-weight="primary"
          aria-busy={pending === "save" || undefined}
          disabled={!changed || waits || pending !== null}
        >
          {t.save}
        </button>
      </form>
      <ul data-part="profile-switches" data-look="group">
        <li>
          <label htmlFor="profile-public">{t.public}</label>
          <Switch
            id="profile-public"
            checked={!!me?.public}
            disabled={!me || pending !== null}
            aria-busy={pending === "public" || undefined}
            onChange={(next) => {
              if (!next) {
                setAsking(false);
                void act("public", () => social.change({ public: false }));
              } else if (!me?.handle) setError(t.error("handle_needed"));
              else setAsking(true);
            }}
          />
        </li>
        {asking && (
          <li data-part="profile-ask">
            <h2>{t.publicTitle}</h2>
            <p>{t.publicBody}</p>
            <p>
              {t.publicRule}{" "}
              <a
                href={`terms.html#from-profile${language === "ru" ? "-ru" : ""}`}
                data-action="page-open"
              >
                {t.rules}
              </a>
            </p>
            {me && (
              <details>
                <summary data-look="plate" data-size="compact">
                  {language === "ru"
                    ? "Что увидят другие"
                    : "Preview as a visitor"}
                </summary>
                <ProfileView
                  language={language}
                  words={t}
                  model={profileModel(
                    {
                      ...me,
                      summary:
                        local.summary && !me.times
                          ? withoutTimes(local.summary)
                          : local.summary,
                    },
                    language,
                    Date.now(),
                  )}
                  photo={
                    <Photo src={photo} name={me.name} handle={me.handle} />
                  }
                />
              </details>
            )}
            <p data-part="profile-ask-actions">
              <button
                type="button"
                data-action="profile-make-public"
                data-look="plate"
                data-size="compact"
                data-weight="primary"
                disabled={pending !== null}
                onClick={() =>
                  void act("public", () =>
                    social.change({ public: true, accept: true }),
                  ).then((done) => done && setAsking(false))
                }
              >
                {t.makePublic}
              </button>
              <button
                type="button"
                data-action="profile-ask-cancel"
                data-look="plate"
                data-size="compact"
                onClick={() => setAsking(false)}
              >
                {t.cancel}
              </button>
            </p>
          </li>
        )}
        <li>
          <label htmlFor="profile-times">{t.times}</label>
          <Switch
            id="profile-times"
            checked={!!me?.times}
            disabled={!me || pending !== null}
            aria-busy={pending === "times" || undefined}
            onChange={(next) =>
              void act("times", () => social.change({ times: next }))
            }
          />
        </li>
        {me?.public && me.handle && !me.hidden && (
          <li data-part="profile-link">
            <a href={`/u/${me.handle}`} target="_blank" rel="noopener">
              {/* Too long for its row, it goes on after a slash, not inside a name. */}
              cubehaus.app/
              <wbr />
              u/
              <wbr />
              {me.handle}
            </a>
            <HandLink
              handle={me.handle}
              copied={copied}
              onCopied={setCopied}
              words={t}
            />
          </li>
        )}
      </ul>
      {me?.hidden && (
        <p data-part="profile-notice" role="status">
          {t.hidden}
        </p>
      )}
      {chosen && (
        <PhotoCrop
          file={chosen}
          words={t}
          onCancel={() => setChosen(null)}
          onDone={async (cut) => {
            await social.setPhoto(cut);
            setChosen(null);
          }}
        />
      )}
    </main>
  );
}

/** Longer than this without an answer, a read is given up: there is a button instead. */
const READ_MS = 12_000;
/** Shorter than this it says nothing: a word that only flashes is worse than none. */
const SAY_MS = 600;

/** One read of the server's: under way, failed with a code, and asked again. */
type Read = { failed: string | null; slow: boolean; again(): void };

/** Reads on arrival, when asked again, and by itself once the network is back. */
function useRead(run: (() => Promise<unknown>) | null): Read {
  const [turn, setTurn] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new turn reads again.
  useEffect(() => {
    if (!run) return;
    let live = true;
    setFailed(null);
    setSlow(false);
    const word = setTimeout(() => setSlow(true), SAY_MS);
    const end = (code: string | null) => {
      if (!live) return;
      live = false;
      clearTimeout(word);
      clearTimeout(limit);
      setFailed(code);
    };
    const limit = setTimeout(() => end("offline"), READ_MS);
    run().then(
      () => end(null),
      (failure) => end(codeOf(failure)),
    );
    return () => {
      live = false;
      clearTimeout(word);
      clearTimeout(limit);
    };
  }, [run, turn]);
  useEffect(() => {
    if (failed !== "offline") return;
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [failed, again]);
  return { failed, slow, again };
}

/** What stands in the place of a list or a page that has not come. */
function Reading({ read, words: t }: { read: Read; words: SocialWords }) {
  if (!read.failed)
    return (
      <p data-part="profile-missing" role="status">
        {read.slow ? t.reading : ""}
      </p>
    );
  return (
    <div data-part="profile-unread">
      <p data-part="profile-missing" role="alert">
        {read.failed === "server_error" ? t.unread : t.error(read.failed)}
      </p>
      <button
        type="button"
        data-action="profile-again"
        data-look="plate"
        onClick={read.again}
      >
        {t.again}
      </button>
    </div>
  );
}

function People({ words, account, social }: Props) {
  const language = words.language;
  const t = socialWords(language);
  const { account: signedIn } = useSyncExternalStore(
    account.subscribe,
    account.snapshot,
  );
  const { people, blocked } = useSyncExternalStore(
    social.subscribe,
    social.snapshot,
  );
  const [handle, setHandle] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(() => social.people(), [social]);
  const list = useRead(signedIn ? read : null);
  const now = Date.now();
  function follow(event: FormEvent) {
    event.preventDefault();
    const wanted = normalizeHandle(handle);
    if (!wanted) return;
    if (handleProblem(wanted) === "handle_form") {
      setError(t.error("not_found"));
      return;
    }
    setPending(true);
    setError(null);
    social
      .follow(wanted)
      .then(
        () =>
          setHandle((current) =>
            normalizeHandle(current) === wanted ? "" : current,
          ),
        (failure) => setError(t.error(codeOf(failure))),
      )
      .finally(() => setPending(false));
  }
  return (
    <main
      data-look="page"
      data-part="settings"
      data-screen="account"
      data-view="people"
      data-no-timer
    >
      <WayBack data-action="settings-close" />
      <h1>{t.people}</h1>
      {signedIn ? (
        <>
          <form data-part="people-follow" onSubmit={follow}>
            <label data-part="account-field">
              <span aria-hidden="true">@</span>
              <input
                name="handle"
                aria-label={t.handle}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={21}
                placeholder={t.handlePlaceholder}
                value={handle}
                onChange={(event) => {
                  setError(null);
                  setHandle(event.currentTarget.value.replace(/[\s@]/g, ""));
                }}
              />
            </label>
            <button
              type="submit"
              data-action="people-follow"
              data-look="plate"
              data-weight="primary"
              disabled={pending || !handle}
              aria-busy={pending || undefined}
            >
              {t.follow}
            </button>
          </form>
          <div data-part="account-message">
            {error && (
              <p role="alert" data-error>
                {error}
              </p>
            )}
          </div>
          {people === null && <Reading read={list} words={t} />}
          <ul data-part="people" data-look="group">
            {(people ?? []).map((person) => {
              const streak = liveStreak(
                { streak: person.streak, last: person.last, off: person.off },
                now,
              );
              return (
                <li key={person.handle}>
                  <a href={`#/u/${person.handle}`}>
                    <Photo
                      id={person.photo}
                      name={person.name}
                      handle={person.handle}
                    />
                    <span data-part="people-name">
                      {person.name || `@${person.handle}`}
                    </span>
                    {person.pb && (
                      <span data-part="people-pb">
                        {eventLabels[person.pb.e]}{" "}
                        {person.pb.k === "s"
                          ? words.progress.single
                          : `ao${person.pb.k.slice(1)}`}{" "}
                        <b>
                          {formatResult(
                            person.pb.e,
                            person.pb.v,
                            person.pb.k !== "s",
                          )}
                        </b>
                      </span>
                    )}
                    <span
                      data-part="people-streak"
                      data-today={streak.today}
                      data-live={streak.days > 0}
                      title={
                        streak.days > 0
                          ? `${streak.days} ${viewWords(language).run(streak.days)}`
                          : undefined
                      }
                    >
                      <Flame />
                      {streak.days}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
          {blocked.length > 0 && (
            <>
              <h2>{t.blocked}</h2>
              <ul data-part="people-blocked" data-look="group">
                {blocked.map((name) => (
                  <li key={name}>
                    <span>@{name}</span>
                    <button
                      type="button"
                      data-look="plate"
                      data-size="compact"
                      onClick={() =>
                        void social
                          .unblock(name)
                          .catch((failure) =>
                            setError(t.error(codeOf(failure))),
                          )
                      }
                    >
                      {t.unblock}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      ) : (
        <p data-part="profile-actions">
          <a
            href="#/settings/account"
            onClickCapture={() => signInFrom(location.hash)}
            data-look="plate"
            data-weight="primary"
          >
            {t.signInFollow}
          </a>
        </p>
      )}
    </main>
  );
}

function UserProfile({ words, social, handle }: Props & { handle: string }) {
  const language = words.language;
  const t = socialWords(language);
  const [seen, setSeen] = useState<Seen | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("photo");
  const [note, setNote] = useState("");
  const [reported, setReported] = useState(false);
  const read = useCallback(
    () => social.see(handle).then(setSeen),
    [social, handle],
  );
  const page = useRead(handle ? read : null);
  const missing = page.failed === "not_found";
  const model = useMemo(
    () => (seen ? profileModel(seen.profile, language, Date.now()) : null),
    [seen, language],
  );
  async function act(run: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await run();
      return true;
    } catch (failure) {
      setError(t.error(codeOf(failure)));
      return false;
    } finally {
      setPending(false);
    }
  }
  return (
    <main
      data-look="page"
      data-part="settings"
      data-screen="profile"
      data-no-timer
    >
      <WayBack data-action="settings-close" />
      {!handle || missing ? (
        <p data-part="profile-missing">{t.missing}</p>
      ) : (
        !seen && <Reading read={page} words={t} />
      )}
      {seen && model && (
        <ProfileView
          model={model}
          language={language}
          words={t}
          own={seen.own}
          actions={
            !seen.own && (
              <>
                <p data-part="profile-actions">
                  {!seen.signedIn ? (
                    <a
                      href="#/settings/account"
                      onClickCapture={() => signInFrom(location.hash)}
                      data-look="plate"
                      data-weight="primary"
                    >
                      {t.signInFollow}
                    </a>
                  ) : (
                    <>
                      <button
                        type="button"
                        data-action={
                          seen.following ? "profile-unfollow" : "profile-follow"
                        }
                        data-main={seen.following ? undefined : ""}
                        data-look="plate"
                        data-size="compact"
                        data-weight={seen.following ? undefined : "primary"}
                        disabled={pending}
                        onClick={() =>
                          void act(() =>
                            seen.following
                              ? social.unfollow(handle)
                              : social.follow(handle),
                          ).then(
                            (done) =>
                              done &&
                              setSeen({
                                ...seen,
                                following: !seen.following,
                              }),
                          )
                        }
                      >
                        {seen.following ? t.unfollow : t.follow}
                      </button>
                      <button
                        type="button"
                        data-action="profile-report"
                        data-look="plate"
                        data-size="compact"
                        data-tone="quiet"
                        aria-expanded={reporting}
                        disabled={pending || reported}
                        onClick={() => setReporting(!reporting)}
                      >
                        {reported ? t.reported : t.report}
                      </button>
                      <button
                        type="button"
                        data-action="profile-block"
                        data-look="plate"
                        data-size="compact"
                        data-tone="quiet"
                        disabled={pending}
                        onClick={() =>
                          void act(() => social.block(handle)).then((done) => {
                            if (done) goBack();
                          })
                        }
                      >
                        {t.block}
                      </button>
                    </>
                  )}
                </p>
                {error && (
                  <p data-part="profile-notice" role="alert" data-error>
                    {error}
                  </p>
                )}
                {reporting && !reported && (
                  <form
                    data-part="profile-report"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void act(() => social.report(handle, reason, note)).then(
                        (done) => {
                          if (!done) return;
                          setReported(true);
                          setReporting(false);
                        },
                      );
                    }}
                  >
                    <fieldset>
                      <legend>{t.reason}</legend>
                      {Object.entries(t.reasons).map(([value, label]) => (
                        <label key={value}>
                          <input
                            type="radio"
                            name="reason"
                            value={value}
                            checked={reason === value}
                            onChange={() => setReason(value)}
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </fieldset>
                    <textarea
                      name="note"
                      aria-label={t.note}
                      placeholder={t.note}
                      maxLength={500}
                      rows={3}
                      value={note}
                      onChange={(event) => setNote(event.currentTarget.value)}
                    />
                    <p data-part="profile-ask-actions">
                      <button
                        type="submit"
                        data-action="profile-report-send"
                        data-look="plate"
                        data-size="compact"
                        data-weight="primary"
                        disabled={pending}
                      >
                        {t.send}
                      </button>
                      <button
                        type="button"
                        data-action="profile-ask-cancel"
                        data-look="plate"
                        data-size="compact"
                        onClick={() => setReporting(false)}
                      >
                        {t.cancel}
                      </button>
                    </p>
                  </form>
                )}
              </>
            )
          }
          photo={
            <Photo
              id={seen.profile.photo}
              name={seen.profile.name}
              handle={seen.profile.handle}
            />
          }
        />
      )}
    </main>
  );
}
