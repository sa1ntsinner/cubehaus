/**
 * The profile, the people followed and what is published of this device's solving, kept
 * on the account's server (server/social.ts). Signed out there is none of it: the streak
 * and the achievements are counted on the device all the same (social/stats.ts).
 */
import { type Summary, withoutTimes } from "@cubehaus/social";
import type { AccountClient } from "../account/client";
import { apiFetch, nativeAccount } from "../account/transport";

/** Where the account's picture comes from: a photo uploaded, or a sign-in service's. */
export type PhotoFrom = "upload" | "google" | "github" | "wca";
export type OwnProfile = {
  handle: string | null;
  name: string;
  public: boolean;
  times: boolean;
  accepted: boolean;
  hidden: boolean;
  /** The picture the account shows (to its owner, even one others do not see). */
  photo: string | null;
  /** Where it comes from; null for none (older servers: absent). */
  photoFrom?: PhotoFrom | null;
  /** The pictures to choose from (older servers: absent). */
  pictures?: { from: PhotoFrom; id: string }[];
  wcaId: string | null;
  handleFree: number;
};
export type PublicProfile = {
  handle: string;
  name: string;
  photo: string | null;
  wcaId: string | null;
  times: boolean;
  summary: Summary | null;
};
export type Person = {
  handle: string;
  name: string;
  photo: string | null;
  streak: number;
  last: string | null;
  off: number;
  pb: Summary["pb"];
};
export type Seen = {
  profile: PublicProfile;
  following: boolean;
  own: boolean;
  signedIn: boolean;
};

export class SocialError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function send<T>(
  path: string,
  owner: string | null,
  body?: object,
): Promise<T> {
  let response: Response;
  try {
    response = await apiFetch(
      `/api/social/${path}`,
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...body, account: owner }),
          }
        : owner
          ? { headers: { "X-Cubehaus-Account": owner } }
          : {},
    );
  } catch {
    throw new SocialError("offline");
  }
  if (!response.ok) {
    const answer = await response.json().catch(() => ({}));
    throw new SocialError(
      typeof answer.error === "string" ? answer.error : "server_error",
    );
  }
  return response.json();
}

type Snapshot = {
  /** The account this is the profile of; null signed out. */
  account: string | null;
  me: OwnProfile | null;
  /** The owner's own photo as a data address: shown even while the profile is private. */
  photo: string | null;
  people: Person[] | null;
  blocked: string[];
};

const kept = "cubehaus.profile.v1";
const publishedKey = "cubehaus.profile.published";

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* The server has it; the next start reads it again. */
  }
}

const photos = new Map<string, Promise<string>>();
/**
 * Where an `<img>` finds a public photo. On the web its own address; the apps' pages are
 * not on cubehaus.app and may not load pictures from it, so the app's native code fetches
 * the bytes and the page shows them from memory.
 */
export function photoAddress(id: string): string | Promise<string> {
  const path = `/api/social/photo/${id}`;
  if (!nativeAccount()) return path;
  let found = photos.get(id);
  if (!found) {
    found = apiFetch(path).then(async (response) => {
      if (!response.ok) throw new SocialError("not_found");
      return URL.createObjectURL(await response.blob());
    });
    found.catch(() => photos.delete(id));
    photos.set(id, found);
  }
  return found;
}

export function createSocialClient(account: AccountClient) {
  let snapshot: Snapshot = {
    account: null,
    me: null,
    photo: null,
    people: null,
    blocked: [],
  };
  const listeners = new Set<() => void>();
  let summary: Summary | null = null;
  let loading: Promise<void> | null = null;
  // The account's ways in: a service linked or unlinked brings or takes a picture.
  let methods = "";
  const methodsOf = () =>
    JSON.stringify(
      account
        .snapshot()
        .account?.methods?.map((method) => method.provider)
        .sort() ?? [],
    );
  /** Pictures to choose from, by id, as data addresses: held while the app runs. */
  const choices = new Map<string, Promise<string>>();

  function publish(patch: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...patch };
    if (snapshot.account)
      write(kept, {
        account: snapshot.account,
        me: snapshot.me,
        photo: snapshot.photo,
      });
    for (const listener of listeners) listener();
  }

  async function request<T>(path: string, body?: object): Promise<T> {
    const owner = snapshot.account;
    const value = await send<T>(path, owner, body);
    if (snapshot.account !== owner) throw new SocialError("signed_out");
    return value;
  }
  async function ownPhoto(me: OwnProfile) {
    if (!me.photo) return null;
    const held = read<{ id: string; photo: string }>(`${kept}.photo`);
    if (held?.id === me.photo) return held.photo;
    const { type, data } = await request<{ type: string; data: string }>(
      "myphoto",
    );
    const photo = `data:${type};base64,${data}`;
    write(`${kept}.photo`, { id: me.photo, photo });
    return photo;
  }

  async function sendSummary() {
    const { me, account: id } = snapshot;
    if (
      !summary ||
      !me?.public ||
      me.hidden ||
      !id ||
      account.snapshot().status !== "synced"
    )
      return;
    const visible = me.times ? summary : withoutTimes(summary);
    const text = JSON.stringify(visible);
    const mark = `${id}:${me.handle}:${me.times}:${text}`;
    if (read<string>(publishedKey) === mark) return;
    try {
      await request("summary", { summary: visible });
      write(publishedKey, mark);
    } catch {
      /* The next change, or the next start, sends it. */
    }
  }

  function load() {
    const id = snapshot.account;
    if (!id) return Promise.resolve();
    loading ??= (async () => {
      try {
        const { profile } = await request<{ profile: OwnProfile }>("me");
        if (snapshot.account !== id) return;
        publish({ me: profile });
        const photo = await ownPhoto(profile).catch(() => null);
        if (snapshot.account !== id) return;
        publish({ photo });
        await sendSummary();
      } catch (error) {
        // An older server has no profiles: the account works without one.
        if (!(error instanceof SocialError)) throw error;
      } finally {
        if (snapshot.account === id) loading = null;
      }
    })();
    return loading;
  }

  function follow() {
    const id = account.snapshot().account?.id ?? null;
    const linked = methodsOf();
    if (id === snapshot.account) {
      if (id && linked !== methods) {
        methods = linked;
        void load();
      }
      return;
    }
    methods = linked;
    summary = null;
    loading = null;
    choices.clear();
    if (!id) {
      write(kept, null);
      write(`${kept}.photo`, null);
      write(publishedKey, null);
      snapshot = {
        account: null,
        me: null,
        photo: null,
        people: null,
        blocked: [],
      };
      for (const listener of listeners) listener();
      return;
    }
    const held = read<{ account: string; me: OwnProfile; photo: string }>(kept);
    snapshot = {
      account: id,
      me: held?.account === id ? held.me : null,
      photo: held?.account === id ? held.photo : null,
      people: null,
      blocked: [],
    };
    for (const listener of listeners) listener();
    void load();
  }
  account.subscribe(follow);
  follow();

  async function change(body: object) {
    const { profile } = await request<{ profile: OwnProfile }>("profile", body);
    publish({ me: profile });
    await sendSummary();
    return profile;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => snapshot,
    load,
    change,
    /** A square WebP or JPEG, already cut and made small on the device. */
    async setPhoto(file: Blob) {
      const owner = snapshot.account;
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (snapshot.account !== owner) throw new SocialError("signed_out");
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000)
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const data = btoa(binary);
      const { photo: id } = await request<{ photo: string }>("photo", {
        type: file.type,
        data,
      });
      const photo = `data:${file.type};base64,${data}`;
      write(`${kept}.photo`, { id, photo });
      choices.set(id, Promise.resolve(photo));
      if (snapshot.me)
        publish({
          me: {
            ...snapshot.me,
            photo: id,
            photoFrom: "upload",
            pictures: [
              { from: "upload", id },
              ...(snapshot.me.pictures ?? []).filter(
                (picture) => picture.from !== "upload",
              ),
            ],
          },
          photo,
        });
      // The profile had not arrived (an account that never had one, a start offline).
      else await load();
    },
    /** The uploaded photo goes; no picture shows until one is chosen. */
    async removePhoto() {
      await request("photo", { remove: true });
      write(`${kept}.photo`, null);
      if (snapshot.me)
        publish({
          me: {
            ...snapshot.me,
            photo: null,
            photoFrom: null,
            pictures: (snapshot.me.pictures ?? []).filter(
              (picture) => picture.from !== "upload",
            ),
          },
          photo: null,
        });
      else await load();
    },
    /** Shows one of the pictures there are, or none. */
    async choosePhoto(from: PhotoFrom | "none") {
      const { profile } = await request<{ profile: OwnProfile }>("photo", {
        choose: from,
      });
      const photo = await ownPhoto(profile).catch(() => null);
      publish({ me: profile, photo });
    },
    /** One of the pictures to choose from, as a data address. */
    pictureOf(id: string) {
      if (id === snapshot.me?.photo && snapshot.photo)
        return Promise.resolve(snapshot.photo);
      let found = choices.get(id);
      if (!found) {
        found = request<{ type: string; data: string }>(
          `myphoto?id=${encodeURIComponent(id)}`,
        ).then(({ type, data }) => `data:${type};base64,${data}`);
        found.catch(() => choices.delete(id));
        choices.set(id, found);
      }
      return found;
    },
    /** What this device counted, for the public profile; sent only when it changed. */
    offer(next: Summary, owner: string) {
      if (owner !== snapshot.account || account.snapshot().status !== "synced")
        return;
      summary = next;
      void sendSummary();
    },
    async people() {
      const answer = await request<{ people: Person[]; blocked: string[] }>(
        "people",
      );
      publish(answer);
      return answer;
    },
    see: (handle: string) =>
      request<Seen>(`user?h=${encodeURIComponent(handle)}`),
    async follow(handle: string) {
      await request("follow", { handle });
      await this.people().catch(() => undefined);
    },
    async unfollow(handle: string) {
      await request("unfollow", { handle });
      publish({
        people: snapshot.people?.filter((p) => p.handle !== handle) ?? null,
      });
    },
    async block(handle: string) {
      await request("block", { handle });
      publish({
        people: snapshot.people?.filter((p) => p.handle !== handle) ?? null,
        blocked: [...snapshot.blocked.filter((h) => h !== handle), handle],
      });
    },
    async unblock(handle: string) {
      await request("unblock", { handle });
      publish({ blocked: snapshot.blocked.filter((h) => h !== handle) });
    },
    report: (handle: string, reason: string, note: string) =>
      request("report", { handle, reason, note }),
    /** For Download my data: everything the server holds of the profile. */
    exported: () => request<Record<string, unknown>>("export"),
  };
}

export type SocialClient = ReturnType<typeof createSocialClient>;
