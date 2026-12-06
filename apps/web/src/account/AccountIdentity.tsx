import { handleProblem, normalizeHandle } from "@cubehaus/social";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  type PhotoFrom,
  type SocialClient,
  SocialError,
} from "../social/client";
import { ProfileChip } from "../social/ProfileChip";
import { socialWords } from "../social/words";
import type { AccountClient } from "./client";
import { initialOf, nicknameOf } from "./nickname";
import { accountWords } from "./words";

const serviceNames: Record<Exclude<PhotoFrom, "upload">, string> = {
  google: "Google",
  github: "GitHub",
  wca: "WCA",
};

/**
 * Settings › Account's first rows: who is signed in, as everywhere in the app (the
 * picture and the nickname, account/nickname.ts), the nickname changed in place, and,
 * once there is a picture to choose, which one shows.
 */
export function AccountIdentity({
  client,
  social,
  language,
}: {
  client: AccountClient;
  social: SocialClient;
  language: "en" | "ru";
}) {
  const words = accountWords(language);
  const t = socialWords(language);
  const { account } = useSyncExternalStore(client.subscribe, client.snapshot);
  const { me, photo } = useSyncExternalStore(social.subscribe, social.snapshot);
  const nickname = nicknameOf(account, me);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The round pressed is ringed at once, while the server takes the choice.
  const [choosing, setChoosing] = useState<PhotoFrom | "none" | null>(null);
  const pictures = me?.pictures ?? [];
  // The thumbnails of the pictures to choose from, as they arrive.
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const ids = pictures.map((picture) => picture.id).join(" ");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ids` names the pictures.
  useEffect(() => {
    let live = true;
    for (const picture of pictures)
      social.pictureOf(picture.id).then(
        (src) => live && setThumbs((held) => ({ ...held, [picture.id]: src })),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [ids, social]);

  async function act(run: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await run();
      return true;
    } catch (failure) {
      setError(
        t.error(failure instanceof SocialError ? failure.code : "server_error"),
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  // Until a nickname is set, the field offers what is shown, where it would do as one.
  const suggested = normalizeHandle(nickname);
  const start =
    me?.handle ?? (handleProblem(suggested) === null ? suggested : "");
  const current = me?.photo
    ? (pictures.find((picture) => picture.id === me.photo)?.from ?? null)
    : null;
  const label = (from: PhotoFrom) =>
    from === "upload" ? words.ownPhoto : serviceNames[from];

  return (
    <>
      <li data-setting="profile">
        {editing ? (
          <form
            data-part="account-inline"
            onSubmit={(event) => {
              event.preventDefault();
              const wanted = normalizeHandle(
                String(new FormData(event.currentTarget).get("handle") ?? ""),
              );
              if (wanted === (me?.handle ?? "")) {
                setEditing(false);
                return;
              }
              const problem = handleProblem(wanted);
              if (problem) {
                setError(t.error(problem));
                return;
              }
              if (me?.handleFree) {
                setError(t.handleWait(me.handleFree));
                return;
              }
              void act(() => social.change({ handle: wanted })).then(
                (done) => done && setEditing(false),
              );
            }}
          >
            <input
              name="handle"
              aria-label={t.handle}
              defaultValue={start}
              placeholder={t.handlePlaceholder}
              autoCapitalize="none"
              autoComplete="nickname"
              autoCorrect="off"
              spellCheck={false}
              maxLength={21}
              required
              // biome-ignore lint/a11y/noAutofocus: opened by the person's own press.
              autoFocus
            />
            <button disabled={pending} type="submit">
              {words.save}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              {words.cancel}
            </button>
          </form>
        ) : (
          <>
            <ProfileChip
              social={social}
              language={language}
              named
              label={nickname}
            />
            <button
              type="button"
              data-action="account-nickname"
              aria-label={`${words.change} ${t.handle.toLowerCase()}`}
              disabled={pending}
              onClick={() => {
                setError(null);
                setEditing(true);
              }}
            >
              {words.change}
            </button>
          </>
        )}
      </li>
      {error && (
        <li data-setting="identity-error">
          <span role="alert" data-error>
            {error}
          </span>
        </li>
      )}
      {pictures.length > 0 && (
        <li data-setting="picture">
          <span id="account-picture-label">{words.picture}</span>
          <span
            role="radiogroup"
            aria-labelledby="account-picture-label"
            data-part="picture-choice"
          >
            {[
              ...pictures.map((picture) => ({
                from: picture.from as PhotoFrom | "none",
                src:
                  thumbs[picture.id] ??
                  (current === picture.from ? photo : null),
                name: label(picture.from),
              })),
              { from: "none" as const, src: null, name: words.noPicture },
            ].map((option) => (
              <label key={option.from} data-picture={option.from}>
                <input
                  type="radio"
                  name="account-picture"
                  value={option.from}
                  aria-label={option.name}
                  checked={(choosing ?? current ?? "none") === option.from}
                  disabled={pending}
                  onChange={() => {
                    setChoosing(option.from);
                    void act(() => social.choosePhoto(option.from)).finally(
                      () => setChoosing(null),
                    );
                  }}
                />
                {option.src ? (
                  <img src={option.src} alt="" draggable={false} />
                ) : (
                  <span aria-hidden="true">
                    {option.from === "none"
                      ? initialOf(nickname, words.title)
                      : ""}
                  </span>
                )}
              </label>
            ))}
          </span>
        </li>
      )}
    </>
  );
}
