import { handleProblem, normalizeHandle } from "@cubehaus/social";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  type PhotoFrom,
  type SocialClient,
  SocialError,
} from "../social/client";
import { decodes, PhotoCrop, photoProblem } from "../social/PhotoCrop";
import { ProfileChip } from "../social/ProfileChip";
import { socialWords } from "../social/words";
import type { AccountClient } from "./client";
import { initialOf, nicknameOf } from "./nickname";
import { ProviderMark } from "./ProviderButton";
import { accountWords } from "./words";

const serviceNames: Record<Exclude<PhotoFrom, "upload">, string> = {
  google: "Google",
  github: "GitHub",
  wca: "WCA",
};

/**
 * Settings › Account's first rows: who is signed in, as everywhere in the app (the
 * picture and the nickname, account/nickname.ts), the nickname changed in place, and
 * which picture shows: a sign-in service's, none, or a photo of the person's own, uploaded
 * here (cut on the device by the profile's crop) and then replaced or removed.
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
  // Pictures that could not be had or shown: never an empty round (2026-12-08). A service's
  // shows its mark instead; the person's own photo, their first letter.
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const fail = (id: string) =>
    setFailed((held) => (held.has(id) ? held : new Set(held).add(id)));
  const ids = pictures.map((picture) => picture.id).join(" ");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ids` names the pictures.
  useEffect(() => {
    let live = true;
    for (const picture of pictures)
      social.pictureOf(picture.id).then(
        (src) => live && setThumbs((held) => ({ ...held, [picture.id]: src })),
        () => live && fail(picture.id),
      );
    return () => {
      live = false;
    };
  }, [ids, social]);

  // A photo picked from the device, being cut before it is sent.
  const [chosen, setChosen] = useState<Blob | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  // The crop closed, sent or not: the keyboard is back on the round that opened it.
  const cropping = chosen !== null;
  const wasCropping = useRef(false);
  useEffect(() => {
    if (wasCropping.current && !cropping) upload.current?.focus();
    wasCropping.current = cropping;
  }, [cropping]);

  async function pick(file: File) {
    setError(null);
    const problem = photoProblem(file);
    if (problem) {
      setError(t.error(problem));
      return;
    }
    // A picture this browser cannot show (a HEIC, say) is said here, not in an empty crop.
    if (!(await decodes(file))) {
      setError(t.error("photo_form"));
      return;
    }
    setChosen(file);
  }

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
              data-look="plate"
              data-size="compact"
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
      <li data-setting="picture">
        <span id="account-picture-label">{words.picture}</span>
        {/* The rounds and the plus are one line: it never stands apart (2026-12-08). */}
        <span data-part="picture-row">
          <span
            role="radiogroup"
            aria-labelledby="account-picture-label"
            data-part="picture-choice"
          >
            {[
              ...pictures.map((picture) => ({
                from: picture.from as PhotoFrom | "none",
                id: picture.id as string | null,
                src: failed.has(picture.id)
                  ? null
                  : (thumbs[picture.id] ??
                    (current === picture.from ? photo : null)),
                name: label(picture.from),
              })),
              {
                from: "none" as const,
                id: null,
                src: null,
                name: words.noPicture,
              },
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
                  <img
                    src={option.src}
                    alt=""
                    draggable={false}
                    onError={() => option.id && fail(option.id)}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    data-stand-in={
                      option.from === "none"
                        ? undefined
                        : option.id && failed.has(option.id)
                          ? "failed"
                          : "waiting"
                    }
                  >
                    {option.from === "none" || option.from === "upload"
                      ? option.from === "none" ||
                        (option.id && failed.has(option.id))
                        ? initialOf(nickname, words.title)
                        : ""
                      : option.id &&
                        failed.has(option.id) && (
                          <ProviderMark provider={option.from} />
                        )}
                  </span>
                )}
              </label>
            ))}
          </span>
          {/* Not one of the radios: it opens the device's photos (on a phone, the camera
            too), then the crop; what is sent is chosen at once. */}
          <label data-picture="add" title={words.uploadPhoto}>
            <input
              ref={upload}
              type="file"
              accept="image/*"
              data-action="picture-upload"
              aria-label={words.uploadPhoto}
              disabled={pending || cropping}
              onChange={(event) => {
                const picked = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (picked) void pick(picked);
              }}
            />
            <span aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                aria-hidden="true"
              >
                <path d="M12 5.5v13M5.5 12h13" />
              </svg>
            </span>
          </label>
        </span>
        {/* Out of the list: the rows' own field styles must not reach the crop. */}
        {chosen &&
          createPortal(
            <PhotoCrop
              file={chosen}
              words={t}
              onCancel={() => setChosen(null)}
              onDone={async (cut) => {
                await social.setPhoto(cut);
                setChosen(null);
              }}
            />,
            document.body,
          )}
      </li>
      {pictures.some((picture) => picture.from === "upload") && (
        <li data-setting="picture-own">
          <span>{words.ownPhoto}</span>
          <button
            type="button"
            data-action="picture-remove"
            data-look="plate"
            data-size="compact"
            data-tone="quiet"
            aria-label={`${words.removeOwn} ${words.ownPhoto.toLowerCase()}`}
            disabled={pending}
            onClick={() => {
              void act(() => social.removePhoto()).then(
                (done) => done && upload.current?.focus(),
              );
            }}
          >
            {words.removeOwn}
          </button>
        </li>
      )}
    </>
  );
}
