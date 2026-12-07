/**
 * The pictures sign-in services show for a person: Google's photo, GitHub's avatar, the
 * WCA's photo. No page loads them from the service (that would tell the service each time
 * the app is opened, and the site's policy allows pictures from itself only). The server
 * fetches the one address the service's own answer gave, once, and keeps a small copy;
 * pages get that copy from this site.
 *
 * Only addresses on the service's own picture hosts are fetched, over HTTPS, following at
 * most two redirects that stay on those hosts. The bytes must be a JPEG, PNG or WebP by
 * their first bytes (whatever the answer's type says) and at most 64 KB, or nothing is kept.
 */
import { nowSeconds, random } from "./auth";
import type { Env } from "./platform";

export type PictureType = "image/jpeg" | "image/png" | "image/webp";
export type PictureProvider = "google" | "github" | "wca";

/** Bytes kept of a picture: the same bound as a photo the person uploads. */
export const pictureBytes = 64_000;
const pictureSeconds = 4_000;

const hosts: Record<PictureProvider, RegExp> = {
  google: /^lh[3-6]\.googleusercontent\.com$/,
  github: /^avatars\.githubusercontent\.com$/,
  wca: /^(avatars|www)\.worldcubeassociation\.org$/,
};

/** Local tests only: the fake provider stands in for the services' picture hosts. */
function fakeBase(env: Env, request: Request) {
  const host = new URL(request.url).hostname;
  return ["127.0.0.1", "localhost"].includes(host) && env.OAUTH_TEST_BASE
    ? new URL(env.OAUTH_TEST_BASE)
    : null;
}

function allowed(
  env: Env,
  request: Request,
  provider: PictureProvider,
  url: URL,
) {
  const fake = fakeBase(env, request);
  if (fake) return url.origin === fake.origin;
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    url.port === "" &&
    hosts[provider].test(url.hostname)
  );
}

/**
 * The address to keep from a service's answer, asked at the size the app shows (256 px
 * where the service takes a size), or null when it is not one of the service's own.
 */
export function pictureUrl(
  env: Env,
  request: Request,
  provider: PictureProvider,
  value: unknown,
): string | null {
  if (typeof value !== "string" || value.length > 1024) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!allowed(env, request, provider, url)) return null;
  if (provider === "google")
    url.pathname = url.pathname.replace(/=s\d+(-c)?$/, "=s256-c");
  if (provider === "github") url.searchParams.set("s", "256");
  return url.toString();
}

/** What the first bytes say the picture is; nothing else is trusted. */
export function sniff(bytes: Uint8Array): PictureType | null {
  const starts = (...values: number[]) =>
    values.every((value, i) => bytes[i] === value);
  const ascii = (from: number, text: string) =>
    [...text].every((char, i) => bytes[from + i] === char.charCodeAt(0));
  if (bytes.length < 16) return null;
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
    return "image/png";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  return null;
}

async function limitedBytes(response: Response) {
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > pictureBytes) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > pictureBytes) return null;
      parts.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}

function base64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** The picture at a service's address, or null for anything that is not one. */
export async function fetchPicture(
  env: Env,
  request: Request,
  provider: PictureProvider,
  address: string,
): Promise<{ type: PictureType; data: string } | null> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const signal = AbortSignal.timeout(pictureSeconds);
  try {
    for (let hop = 0; hop < 3; hop++) {
      if (!allowed(env, request, provider, url)) return null;
      const response = await fetch(url, {
        redirect: "manual",
        signal,
        headers: {
          Accept: "image/webp,image/png,image/jpeg",
          "User-Agent": "cubehaus",
        },
      });
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get("location");
        await response.body?.cancel().catch(() => undefined);
        if (!next) return null;
        url = new URL(next, url);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const bytes = await limitedBytes(response);
      if (!bytes) return null;
      const type = sniff(bytes);
      return type ? { type, data: base64(bytes) } : null;
    }
  } catch {
    return null;
  }
  return null;
}

/** The WCA's photo of a person, unless it is the WCA's stand-in for none. */
export function wcaAvatar(
  env: Env,
  request: Request,
  avatar: unknown,
): string | null {
  const value = avatar as {
    url?: unknown;
    thumb_url?: unknown;
    is_default?: unknown;
  } | null;
  if (!value || typeof value !== "object" || value.is_default === true)
    return null;
  // The thumbnail: the full photo can be megabytes, the thumbnail is small and square.
  return pictureUrl(env, request, "wca", value.thumb_url ?? value.url);
}

/**
 * For an identity kept before pictures were: where its picture is without a new sign-in.
 * GitHub's avatar is at an address made of the person's id; the WCA's public API names the
 * photo of a WCA ID. Google's photo is known only from a sign-in.
 */
async function derivedUrl(
  env: Env,
  request: Request,
  identity: { provider: string; subject: string; wca_id: string | null },
): Promise<string | null> {
  const fake = fakeBase(env, request);
  if (identity.provider === "github" && /^\d{1,20}$/.test(identity.subject))
    return pictureUrl(
      env,
      request,
      "github",
      fake
        ? `${fake.origin}/github/avatar/${identity.subject}?v=4`
        : `https://avatars.githubusercontent.com/u/${identity.subject}?v=4`,
    );
  if (
    identity.provider === "wca" &&
    identity.wca_id &&
    /^\d{4}[A-Z]{4}\d{2}$/.test(identity.wca_id)
  ) {
    const base = fake
      ? `${fake.origin}/wca/persons/`
      : "https://www.worldcubeassociation.org/api/v0/persons/";
    try {
      const response = await fetch(`${base}${identity.wca_id}`, {
        headers: { Accept: "application/json", "User-Agent": "cubehaus" },
        signal: AbortSignal.timeout(pictureSeconds),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const bytes = await limitedBytes(response);
      if (!bytes) return null;
      const body = JSON.parse(new TextDecoder().decode(bytes)) as {
        person?: { avatar?: unknown };
      } | null;
      return wcaAvatar(env, request, body?.person?.avatar);
    } catch {
      return null;
    }
  }
  return null;
}

export const pictureProviders: readonly PictureProvider[] = [
  "google",
  "github",
  "wca",
];

/**
 * Fetches the pictures of the account's services not tried since their last sign-in: once
 * per sign-in, never on every load. A failure leaves the copy there was and is not retried
 * until the next sign-in.
 */
export async function renewPictures(
  env: Env,
  request: Request,
  account: string,
) {
  const { results } = await env.DB.prepare(`SELECT provider, subject, wca_id,
      picture FROM auth_identity
    WHERE account = ? AND picture_tried = 0 AND provider IN ('google', 'github', 'wca')`)
    .bind(account)
    .all<{
      provider: PictureProvider;
      subject: string;
      wca_id: string | null;
      picture: string | null;
    }>();
  await Promise.all(
    results.map(async (identity) => {
      const address =
        identity.picture ?? (await derivedUrl(env, request, identity));
      const found = address
        ? await fetchPicture(env, request, identity.provider, address)
        : null;
      await env.DB.prepare(
        found
          ? `UPDATE auth_identity SET picture = ?, picture_id = ?, picture_type = ?,
              picture_data = ?, picture_tried = ? WHERE provider = ? AND subject = ?`
          : `UPDATE auth_identity SET picture = coalesce(?, picture),
              picture_tried = ? WHERE provider = ? AND subject = ?`,
      )
        .bind(
          ...(found
            ? [address, random(16), found.type, found.data]
            : [address]),
          nowSeconds(),
          identity.provider,
          identity.subject,
        )
        .run();
    }),
  );
}
