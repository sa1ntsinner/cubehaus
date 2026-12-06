/**
 * Profiles and following (/api/social, /u/<handle>).
 *
 * A profile is private until its owner makes it public. A public profile shows a name, a
 * handle, a photo, the WCA ID of a linked WCA account, and a small summary its owner's
 * device publishes (streak, year of practice days, achievements, and bests when the owner
 * shows times). It never shows an email address or how the person signs in.
 *
 * A profile that is private, hidden by the administrator or not there at all answers the
 * same way everywhere: nothing tells them apart.
 *
 * Following is by exact handle. Nobody is told who follows them, and followers are never
 * listed or counted. A blocked profile is gone for the one who blocked it, and cannot
 * follow them.
 */
import {
  checkedSummary,
  cleanName,
  handleProblem,
  nameProblem,
  normalizeHandle,
  type Summary,
  withoutTimes,
} from "../../../packages/social/src/index";
import {
  equal,
  keepSession,
  network,
  nowSeconds,
  random,
  rate,
  type Session,
  session,
} from "./auth";
import { type PictureProvider, renewPictures } from "./picture";
import {
  ApiError,
  type Context,
  type Env,
  json,
  mailer,
  readBody,
} from "./platform";
import { profilePage } from "./profile-page";

/** A handle can be changed once in this long; the old one stays its owner's as long. */
const handleRest = 14 * 86400;
/** Photo bytes: the device sends about 60 KB at most. */
const photoBytes = 64_000;
const photoTypes = ["image/webp", "image/jpeg"];
/** What is served: a photo uploaded, or the copy of a sign-in service's picture. */
const servedTypes = [...photoTypes, "image/png"];
const photoId = /^[a-f0-9]{32}$/;
const reasons = ["photo", "name", "impersonation", "other"];
/** Seconds a public page and a photo may be served from Cloudflare's cache. */
const pageAge = 60;
const photoEdgeAge = 300;

export type PublicProfile = {
  handle: string;
  name: string;
  photo: string | null;
  wcaId: string | null;
  times: boolean;
  summary: Summary | null;
};

type Row = {
  account: string;
  handle: string | null;
  name: string;
  public: number;
  times: number;
  terms: number;
  hidden: number;
  photo: string | null;
  photo_from: string | null;
  /** The picture others see (publicPhoto), whether or not the profile is public. */
  shown: string | null;
  summary: string | null;
  handle_changed: number;
};

/**
 * The id of the picture others may see on a profile (row `p`): the photo uploaded, or the
 * copy of the service's picture its owner chose. A picture the app shows its owner only
 * because nothing was chosen yet is never this one.
 */
const publicPhoto = (p: string) => `CASE
  WHEN ${p}.photo_from IN ('google', 'github', 'wca') THEN (SELECT i.picture_id
    FROM auth_identity i WHERE i.account = ${p}.account AND i.provider = ${p}.photo_from)
  WHEN ${p}.photo_from = 'none' THEN NULL
  ELSE ${p}.photo END`;

const columns = `account, handle, name, public, times, terms, hidden, photo, photo_from,
  ${publicPhoto("profile")} AS shown, summary, handle_changed`;

type Picture = { from: "upload" | PictureProvider; id: string };

/** The copies of the account's services' pictures, in the order they were linked. */
async function picturesOf(env: Env, account: string): Promise<Picture[]> {
  const { results } = await env.DB.prepare(`SELECT provider, picture_id AS id
    FROM auth_identity WHERE account = ? AND picture_id IS NOT NULL
    ORDER BY created, rowid`)
    .bind(account)
    .all<{ provider: PictureProvider; id: string }>();
  return results.map((row) => ({ from: row.provider, id: row.id }));
}

/** Every picture the owner can choose from: the photo uploaded first. */
function choicesOf(row: Row | null, pictures: Picture[]): Picture[] {
  return [
    ...(row?.photo ? [{ from: "upload" as const, id: row.photo }] : []),
    ...pictures,
  ];
}

/**
 * The picture the account shows its owner: the one chosen; never chosen (or the chosen
 * service unlinked since), the picture of the service linked first, as `auto`.
 */
export function shownPicture(
  row: Pick<Row, "photo" | "photo_from"> | null,
  pictures: Picture[],
): (Picture & { auto: boolean }) | null {
  const from = row?.photo_from ?? null;
  if (from === "none") return null;
  if (row?.photo && (from === null || from === "upload"))
    return { from: "upload", id: row.photo, auto: false };
  const chosen = pictures.find((picture) => picture.from === from);
  if (chosen) return { ...chosen, auto: false };
  const first = pictures[0];
  return first ? { ...first, auto: true } : null;
}

function ownRow(env: Env, account: string) {
  return env.DB.prepare(`SELECT ${columns} FROM profile WHERE account = ?`)
    .bind(account)
    .first<Row>();
}

function wcaIdOf(env: Env, account: string) {
  return env.DB.prepare(
    "SELECT wca_id FROM auth_identity WHERE account = ? AND provider = 'wca'",
  )
    .bind(account)
    .first<{ wca_id: string | null }>()
    .then((row) => row?.wca_id ?? null);
}

function parsedSummary(text: string | null, times: boolean): Summary | null {
  if (!text) return null;
  try {
    const summary = checkedSummary(JSON.parse(text));
    return summary && !times ? withoutTimes(summary) : summary;
  } catch {
    return null;
  }
}

/** A profile anyone may see, by its handle; null for private, hidden and missing alike. */
async function publicByHandle(
  env: Env,
  handle: string,
): Promise<(PublicProfile & { account: string }) | null> {
  if (handleProblem(handle) === "handle_form") return null;
  const row = await env.DB.prepare(`SELECT p.account, p.handle, p.name, p.times,
      ${publicPhoto("p")} AS photo, p.summary, i.wca_id AS wcaId
    FROM profile p
    LEFT JOIN auth_identity i ON i.account = p.account AND i.provider = 'wca'
    WHERE p.handle = ? AND p.public = 1 AND p.hidden = 0`)
    .bind(handle)
    .first<{
      account: string;
      handle: string;
      name: string;
      times: number;
      photo: string | null;
      summary: string | null;
      wcaId: string | null;
    }>();
  if (!row) return null;
  return {
    account: row.account,
    handle: row.handle,
    name: row.name,
    photo: row.photo,
    wcaId: row.wcaId,
    times: row.times === 1,
    summary: parsedSummary(row.summary, row.times === 1),
  };
}

function publicView({
  account: _,
  ...profile
}: PublicProfile & { account: string }): PublicProfile {
  return profile;
}

/** Cloudflare's cache at this location; absent in tests. */
function edge(): Cache | undefined {
  return (globalThis as { caches?: { default?: Cache } }).caches?.default;
}

const pageKey = (origin: string, handle: string, language: string) =>
  `${origin}/u/${handle}?l=${language}`;
const photoKey = (origin: string, id: string) =>
  `${origin}/api/social/photo/${id}`;

/**
 * Forgets cached copies of a profile's page and photo here. Other locations of the cache
 * keep theirs until they age out: a page for a minute, a photo for five.
 */
async function forget(
  request: Request,
  handles: readonly (string | null | undefined)[],
  photos: readonly (string | null | undefined)[] = [],
) {
  const cache = edge();
  if (!cache) return;
  const { origin } = new URL(request.url);
  const keys = [
    ...handles.flatMap((handle) =>
      handle
        ? [pageKey(origin, handle, "en"), pageKey(origin, handle, "ru")]
        : [],
    ),
    ...photos.flatMap((id) => (id ? [photoKey(origin, id)] : [])),
  ];
  await Promise.all(keys.map((key) => cache.delete(key).catch(() => false)));
}

function visitor(request: Request) {
  return network(request.headers.get("cf-connecting-ip") ?? "local");
}

async function optionalSession(request: Request, env: Env) {
  try {
    return await session(request, env);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

function ownView(row: Row | null, wcaId: string | null, pictures: Picture[]) {
  const shown = shownPicture(row, pictures);
  return {
    handle: row?.handle ?? null,
    name: row?.name ?? "",
    public: row?.public === 1,
    times: row?.times === 1,
    accepted: (row?.terms ?? 0) > 0,
    hidden: row?.hidden === 1,
    /** The picture the account shows (its owner may see one others do not). */
    photo: shown?.id ?? null,
    /** Where it comes from: `upload` or a service; null for none. */
    photoFrom: shown?.from ?? null,
    /** The pictures to choose from. */
    pictures: choicesOf(row, pictures),
    wcaId,
    /** When the handle can next be changed (seconds), 0 for now. */
    handleFree:
      row?.handle && row.handle_changed + handleRest > nowSeconds()
        ? row.handle_changed + handleRest
        : 0,
  };
}

async function ensureRow(env: Env, account: string) {
  await env.DB.prepare(
    "INSERT INTO profile (account, updated) VALUES (?, ?) ON CONFLICT (account) DO NOTHING",
  )
    .bind(account, nowSeconds())
    .run();
}

function decodePhoto(type: unknown, data: unknown) {
  if (typeof type !== "string" || !photoTypes.includes(type))
    throw new ApiError(400, "photo_type");
  if (
    typeof data !== "string" ||
    data.length > 90_000 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
  )
    throw new ApiError(400, "photo_form");
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  } catch {
    throw new ApiError(400, "photo_form");
  }
  if (bytes.length > photoBytes) throw new ApiError(413, "photo_size");
  const ascii = (from: number, text: string) =>
    [...text].every((char, i) => bytes[from + i] === char.charCodeAt(0));
  // The bytes must be what the type says: a browser is told that type and nothing else.
  const real =
    bytes.length > 16 &&
    (type === "image/jpeg"
      ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : ascii(0, "RIFF") && ascii(8, "WEBP"));
  if (!real) throw new ApiError(400, "photo_form");
  return data;
}

async function targetOf(env: Env, input: unknown, own: string) {
  const handle = typeof input === "string" ? normalizeHandle(input) : "";
  const target = await publicByHandle(env, handle);
  if (!target || target.account === own) throw new ApiError(404, "not_found");
  return target;
}

/** A profile by handle for blocking and reporting: any profile with that handle. */
async function anyByHandle(env: Env, input: unknown, own: string) {
  const handle = typeof input === "string" ? normalizeHandle(input) : "";
  if (handleProblem(handle) === "handle_form")
    throw new ApiError(404, "not_found");
  const target = await env.DB.prepare(
    `SELECT account, handle, name, ${publicPhoto("profile")} AS photo, public, hidden
      FROM profile WHERE handle = ?`,
  )
    .bind(handle)
    .first<{
      account: string;
      handle: string;
      name: string;
      photo: string | null;
      public: number;
      hidden: number;
    }>();
  if (!target || target.account === own) throw new ApiError(404, "not_found");
  return target;
}

async function ownApi(
  request: Request,
  env: Env,
  endpoint: string,
  current: Session,
  context?: Context,
): Promise<Response> {
  const me = current.account;
  const limit = (scope: string, max: number) =>
    rate(env, `social-${scope}`, [[`account:${me}`, max]]);

  if (request.method === "GET") {
    if (endpoint === "me") {
      await limit("read", 300);
      // A service signed in through since the last load: its picture's copy is renewed.
      await renewPictures(env, request, me);
      const [row, wcaId, pictures] = await Promise.all([
        ownRow(env, me),
        wcaIdOf(env, me),
        picturesOf(env, me),
      ]);
      return json({ profile: ownView(row, wcaId, pictures) });
    }
    if (endpoint === "myphoto") {
      // The picture the account shows, or with `id` one of those to choose from.
      await limit("read", 300);
      await renewPictures(env, request, me);
      const [row, pictures] = await Promise.all([
        ownRow(env, me),
        picturesOf(env, me),
      ]);
      const wanted = new URL(request.url).searchParams.get("id");
      const picture = wanted
        ? choicesOf(row, pictures).find((choice) => choice.id === wanted)
        : shownPicture(row, pictures);
      if (!picture) throw new ApiError(404, "not_found");
      const found =
        picture.from === "upload"
          ? await env.DB.prepare(`SELECT photo_type AS type, photo_data AS data
              FROM profile WHERE account = ? AND photo = ?`)
              .bind(me, picture.id)
              .first<{ type: string; data: string }>()
          : await env.DB.prepare(`SELECT picture_type AS type, picture_data AS data
              FROM auth_identity WHERE account = ? AND picture_id = ?`)
              .bind(me, picture.id)
              .first<{ type: string; data: string }>();
      if (!found) throw new ApiError(404, "not_found");
      return json({ id: picture.id, type: found.type, data: found.data });
    }
    if (endpoint === "people") {
      await limit("read", 300);
      const [{ results: following }, { results: blocked }] = await Promise.all([
        env.DB.prepare(`SELECT p.handle, p.name, ${publicPhoto("p")} AS photo,
          p.times, p.summary
          FROM profile_follow f JOIN profile p ON p.account = f.target
          WHERE f.account = ?1 AND p.public = 1 AND p.hidden = 0 AND p.handle IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM profile_block b
              WHERE b.account = ?1 AND b.target = f.target)
          ORDER BY f.created`)
          .bind(me)
          .all<{
            handle: string;
            name: string;
            photo: string | null;
            times: number;
            summary: string | null;
          }>(),
        env.DB.prepare(`SELECT p.handle FROM profile_block b
          JOIN profile p ON p.account = b.target
          WHERE b.account = ? AND p.handle IS NOT NULL ORDER BY b.created`)
          .bind(me)
          .all<{ handle: string }>(),
      ]);
      return json({
        people: following.map((row) => {
          const summary = parsedSummary(row.summary, row.times === 1);
          return {
            handle: row.handle,
            name: row.name,
            photo: row.photo,
            streak: summary?.streak ?? 0,
            last: summary?.last ?? null,
            off: summary?.off ?? 0,
            pb: summary?.pb ?? null,
          };
        }),
        blocked: blocked.map((row) => row.handle),
      });
    }
    if (endpoint === "export") {
      await limit("export", 20);
      const [row, wcaId, pictures, photo, copies, follows, blocks, reports] =
        await Promise.all([
          ownRow(env, me),
          wcaIdOf(env, me),
          picturesOf(env, me),
          env.DB.prepare(
            "SELECT photo_type AS type, photo_data AS data FROM profile WHERE account = ? AND photo IS NOT NULL",
          )
            .bind(me)
            .first<{ type: string; data: string }>(),
          env.DB.prepare(`SELECT provider, picture_type AS type, picture_data AS data
          FROM auth_identity WHERE account = ? AND picture_id IS NOT NULL
          ORDER BY created, rowid`)
            .bind(me)
            .all<{ provider: string; type: string; data: string }>(),
          env.DB.prepare(`SELECT p.handle, f.created FROM profile_follow f
          JOIN profile p ON p.account = f.target WHERE f.account = ? ORDER BY f.created`)
            .bind(me)
            .all<{ handle: string | null; created: number }>(),
          env.DB.prepare(`SELECT p.handle, b.created FROM profile_block b
          JOIN profile p ON p.account = b.target WHERE b.account = ? ORDER BY b.created`)
            .bind(me)
            .all<{ handle: string | null; created: number }>(),
          env.DB.prepare(`SELECT handle, reason, note, created FROM profile_report
          WHERE reporter = ? ORDER BY created`)
            .bind(me)
            .all<{
              handle: string;
              reason: string;
              note: string;
              created: number;
            }>(),
        ]);
      return json({
        profile: ownView(row, wcaId, pictures),
        summary: parsedSummary(row?.summary ?? null, true),
        photo,
        // The copies kept of the sign-in services' pictures.
        pictures: copies.results,
        following: follows.results,
        blocked: blocks.results,
        reports: reports.results,
      });
    }
    throw new ApiError(404, "not_found");
  }
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed");

  if (endpoint === "photo") {
    await limit("photo", 12);
    const input = await readBody(request, 140_000);
    await ensureRow(env, me);
    const before = await ownRow(env, me);
    if (input.choose !== undefined) {
      // One of the pictures there is (`upload`, a service's) or `none`: nothing is fetched.
      const from = input.choose;
      const choices = choicesOf(before, await picturesOf(env, me));
      if (from !== "none" && !choices.some((choice) => choice.from === from))
        throw new ApiError(400, "invalid_request");
      await env.DB.prepare(
        "UPDATE profile SET photo_from = ?, updated = ? WHERE account = ?",
      )
        .bind(from as string, nowSeconds(), me)
        .run();
      await forget(request, [before?.handle], [before?.shown]);
      const [row, wcaId, pictures] = await Promise.all([
        ownRow(env, me),
        wcaIdOf(env, me),
        picturesOf(env, me),
      ]);
      return json({ profile: ownView(row, wcaId, pictures) });
    }
    // An upload is the picture from now on; removing it leaves none (not a service's).
    const data =
      input.remove === true ? null : decodePhoto(input.type, input.data);
    const id = data ? random(16) : null;
    await env.DB.prepare(`UPDATE profile SET photo = ?, photo_type = ?, photo_data = ?,
      photo_from = ?, updated = ? WHERE account = ?`)
      .bind(
        id,
        data ? (input.type as string) : null,
        data,
        data ? "upload" : "none",
        nowSeconds(),
        me,
      )
      .run();
    await forget(request, [before?.handle], [before?.photo, before?.shown]);
    return json({ photo: id });
  }

  if (endpoint === "profile") {
    await limit("write", 40);
    const input = await readBody(request, 4096);
    await ensureRow(env, me);
    const before = (await ownRow(env, me)) as Row;
    const now = nowSeconds();
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    const queries = [];
    let handle = before.handle;
    if (input.name !== undefined) {
      const name =
        typeof input.name === "string" ? cleanName(input.name) : null;
      if (name === null) throw new ApiError(400, "name_form");
      const problem = nameProblem(name);
      if (problem) throw new ApiError(400, problem);
      sets.push("name = ?");
      values.push(name);
    }
    if (input.handle !== undefined) {
      const wanted =
        typeof input.handle === "string" ? normalizeHandle(input.handle) : "";
      if (wanted !== before.handle) {
        const problem = handleProblem(wanted);
        if (problem) throw new ApiError(400, problem);
        if (before.handle && before.handle_changed + handleRest > now)
          throw new ApiError(429, "handle_wait");
        const held = await env.DB.prepare(
          "SELECT account FROM profile_handle_hold WHERE handle = ? AND until > ?",
        )
          .bind(wanted, now)
          .first<{ account: string }>();
        if (held && held.account !== me)
          throw new ApiError(409, "handle_taken");
        handle = wanted;
        sets.push("handle = ?", "handle_changed = ?");
        // The first handle is not a change: it can be corrected at once.
        values.push(wanted, before.handle ? now : 0);
        if (before.handle)
          queries.push(
            env.DB.prepare(`INSERT INTO profile_handle_hold (handle, account, until)
              VALUES (?, ?, ?) ON CONFLICT (handle) DO UPDATE SET
              account = excluded.account, until = excluded.until`).bind(
              before.handle,
              me,
              now + handleRest,
            ),
          );
        queries.push(
          env.DB.prepare(
            "DELETE FROM profile_handle_hold WHERE handle = ? OR until <= ?",
          ).bind(wanted, now),
        );
      }
    }
    let accepted = before.terms > 0;
    if (input.accept === true && !accepted) {
      sets.push("terms = ?");
      values.push(now);
      accepted = true;
    }
    if (input.times !== undefined) {
      if (typeof input.times !== "boolean")
        throw new ApiError(400, "invalid_request");
      sets.push("times = ?");
      values.push(input.times ? 1 : 0);
    }
    if (input.public !== undefined) {
      if (typeof input.public !== "boolean")
        throw new ApiError(400, "invalid_request");
      if (input.public) {
        if (!handle) throw new ApiError(400, "handle_needed");
        if (!accepted) throw new ApiError(400, "terms_needed");
      }
      sets.push("public = ?");
      values.push(input.public ? 1 : 0);
      // Made public with a service's picture on show that was never chosen: the person
      // saw it beside the switch, so it is the profile's picture from now on.
      if (input.public && before.public !== 1) {
        const shown = shownPicture(before, await picturesOf(env, me));
        if (shown?.auto) {
          sets.push("photo_from = ?");
          values.push(shown.from);
        }
      }
      // A private profile keeps nothing that was published for it.
      if (!input.public) sets.push("summary = NULL");
    }
    if (sets.length) {
      sets.push("updated = ?");
      values.push(now);
      try {
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE profile SET ${sets.join(", ")} WHERE account = ?`,
          ).bind(...values, me),
          ...queries,
        ]);
      } catch (error) {
        if (error instanceof Error && /UNIQUE/i.test(error.message))
          throw new ApiError(409, "handle_taken");
        throw error;
      }
      await forget(request, [before.handle, handle], [before.shown]);
    }
    const [row, wcaId, pictures] = await Promise.all([
      ownRow(env, me),
      wcaIdOf(env, me),
      picturesOf(env, me),
    ]);
    return json({ profile: ownView(row, wcaId, pictures) });
  }

  if (endpoint === "summary") {
    await limit("summary", 60);
    const input = await readBody(request, 20_000);
    const summary = checkedSummary(input.summary);
    if (!summary) throw new ApiError(400, "invalid_summary");
    // Only a public profile keeps one: a private profile publishes nothing.
    const stored =
      await env.DB.prepare(`UPDATE profile SET summary = ?, updated = ?
      WHERE account = ? AND public = 1 RETURNING handle`)
        .bind(JSON.stringify(summary), nowSeconds(), me)
        .first<{ handle: string | null }>();
    if (!stored) throw new ApiError(409, "profile_private");
    await forget(request, [stored.handle]);
    return json({});
  }

  const input = await readBody(request, 4096);
  if (endpoint === "follow") {
    await limit("follow", 60);
    const target = await targetOf(env, input.handle, me);
    const blocked = await env.DB.prepare(`SELECT 1 AS one FROM profile_block
      WHERE (account = ?1 AND target = ?2) OR (account = ?2 AND target = ?1)`)
      .bind(me, target.account)
      .first();
    if (blocked) throw new ApiError(404, "not_found");
    const { n } = (await env.DB.prepare(
      "SELECT count(*) AS n FROM profile_follow WHERE account = ?",
    )
      .bind(me)
      .first<{ n: number }>()) ?? { n: 0 };
    if (n >= 500) throw new ApiError(409, "follow_limit");
    await env.DB.prepare(`INSERT INTO profile_follow (account, target, created)
      VALUES (?, ?, ?) ON CONFLICT DO NOTHING`)
      .bind(me, target.account, nowSeconds())
      .run();
    return json({ profile: publicView(target) });
  }
  if (endpoint === "unfollow") {
    await limit("follow", 60);
    const handle =
      typeof input.handle === "string" ? normalizeHandle(input.handle) : "";
    await env.DB.prepare(`DELETE FROM profile_follow WHERE account = ?
      AND target = (SELECT account FROM profile WHERE handle = ?)`)
      .bind(me, handle)
      .run();
    return json({});
  }
  if (endpoint === "block") {
    await limit("block", 60);
    const target = await anyByHandle(env, input.handle, me);
    if (target.public !== 1 || target.hidden === 1)
      throw new ApiError(404, "not_found");
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO profile_block (account, target, created)
        VALUES (?, ?, ?) ON CONFLICT DO NOTHING`).bind(
        me,
        target.account,
        nowSeconds(),
      ),
      // Neither follows the other from now on.
      env.DB.prepare(`DELETE FROM profile_follow
        WHERE (account = ?1 AND target = ?2) OR (account = ?2 AND target = ?1)`).bind(
        me,
        target.account,
      ),
    ]);
    return json({});
  }
  if (endpoint === "unblock") {
    await limit("block", 60);
    const handle =
      typeof input.handle === "string" ? normalizeHandle(input.handle) : "";
    await env.DB.prepare(`DELETE FROM profile_block WHERE account = ?
      AND target = (SELECT account FROM profile WHERE handle = ?)`)
      .bind(me, handle)
      .run();
    return json({});
  }
  if (endpoint === "report") {
    await limit("report", 6);
    const target = await anyByHandle(env, input.handle, me);
    if (target.public !== 1 || target.hidden === 1)
      throw new ApiError(404, "not_found");
    if (typeof input.reason !== "string" || !reasons.includes(input.reason))
      throw new ApiError(400, "invalid_request");
    const note =
      typeof input.note === "string" ? cleanName(input.note).slice(0, 500) : "";
    await env.DB.prepare(`INSERT INTO profile_report
      (reporter, target, handle, name, photo, reason, note, created)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(
        me,
        target.account,
        target.handle,
        target.name,
        target.photo,
        input.reason,
        note,
        nowSeconds(),
      )
      .run();
    // The administrator is told by mail where an address is set; the report is kept
    // either way, and a mail that fails changes nothing for the reporter.
    if (env.ADMIN_EMAIL) {
      const { origin } = new URL(request.url);
      const mail = Promise.resolve()
        .then(() =>
          mailer(env, request).send({
            from: "no-reply@cubehaus.app",
            to: env.ADMIN_EMAIL as string,
            subject: `cubehaus: profile reported (${input.reason})`,
            text: [
              `Profile: ${origin}/u/${target.handle}`,
              `Name: ${target.name}`,
              `Reason: ${input.reason}`,
              `Note: ${note || "-"}`,
              "",
              "How to hide a profile or remove a photo: see the moderation notes.",
            ].join("\n"),
          }),
        )
        .catch(() => console.error("Report mail failed"));
      if (context) context.waitUntil(mail);
      else await mail;
    }
    return json({});
  }
  throw new ApiError(404, "not_found");
}

/** /api/social/<endpoint>, and /api/social/photo/<id>. */
export async function socialApi(
  request: Request,
  env: Env,
  path: string,
  context?: Context,
): Promise<Response> {
  const url = new URL(request.url);
  const photo = /^photo\/([^/]+)$/.exec(path)?.[1];
  if (photo !== undefined) {
    if (request.method !== "GET" && request.method !== "HEAD")
      throw new ApiError(405, "method_not_allowed");
    if (!photoId.test(photo)) throw new ApiError(404, "not_found");
    const cache = edge();
    const key = photoKey(url.origin, photo);
    const held = await cache?.match(key);
    if (held) return held;
    await rate(env, "social-public", [[`ip:${visitor(request)}`, 600]]);
    // An uploaded photo, or the copy of the service's picture its owner chose; only of a
    // public profile.
    const row =
      await env.DB.prepare(`SELECT photo_type AS type, photo_data AS data
      FROM profile WHERE photo = ?1 AND public = 1 AND hidden = 0
        AND (photo_from IS NULL OR photo_from = 'upload')
      UNION ALL
      SELECT i.picture_type, i.picture_data FROM auth_identity i
      JOIN profile p ON p.account = i.account AND p.photo_from = i.provider
      WHERE i.picture_id = ?1 AND p.public = 1 AND p.hidden = 0
      LIMIT 1`)
        .bind(photo)
        .first<{ type: string; data: string }>();
    if (!row || !servedTypes.includes(row.type))
      throw new ApiError(404, "not_found");
    const response = new Response(
      Uint8Array.from(atob(row.data), (char) => char.charCodeAt(0)),
      {
        headers: {
          // Only ever one of three image types, never guessed, and nothing in it can run.
          "Content-Type": row.type,
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "Content-Disposition": "inline",
          "Cross-Origin-Resource-Policy": "cross-origin",
          // A new photo has a new address, so a browser may keep this one for a day.
          "Cache-Control": `public, max-age=86400, s-maxage=${photoEdgeAge}`,
        },
      },
    );
    if (cache && request.method === "GET")
      await cache.put(key, response.clone()).catch(() => undefined);
    return response;
  }

  if (!/^[a-z]+$/.test(path)) throw new ApiError(404, "not_found");
  if (path === "user" && request.method === "GET") {
    // A profile as the app shows it. Signed in, it also says whether I follow it.
    const current = await optionalSession(request, env);
    await rate(
      env,
      "social-public",
      current
        ? [[`account:${current.account}`, 600]]
        : [[`ip:${visitor(request)}`, 600]],
    );
    const handle = normalizeHandle(url.searchParams.get("h") ?? "");
    const profile = await publicByHandle(env, handle);
    if (!profile) throw new ApiError(404, "not_found");
    let following = false;
    const own = current?.account === profile.account;
    if (current && !own) {
      const [blocked, follows] = await Promise.all([
        env.DB.prepare(
          "SELECT 1 AS one FROM profile_block WHERE account = ? AND target = ?",
        )
          .bind(current.account, profile.account)
          .first(),
        env.DB.prepare(
          "SELECT 1 AS one FROM profile_follow WHERE account = ? AND target = ?",
        )
          .bind(current.account, profile.account)
          .first(),
      ]);
      // Blocked: gone for me, the same as a profile that is not there.
      if (blocked) throw new ApiError(404, "not_found");
      following = follows !== null;
    }
    const response = json({
      profile: publicView(profile),
      following,
      own,
      signedIn: current !== null,
    });
    return current ? keepSession(env, current, response) : response;
  }
  const current = await session(request, env);
  return keepSession(
    env,
    current,
    await ownApi(request, env, path, current, context),
  );
}

/**
 * /u/<handle>: the public page, or null when there is no such public profile (the caller
 * answers with the site's own not-found page, the same for every reason).
 */
export async function publicPage(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const url = new URL(request.url);
  const handle = /^\/u\/([a-z0-9_]{3,20})\/?$/.exec(url.pathname)?.[1];
  if (!handle || (request.method !== "GET" && request.method !== "HEAD"))
    return null;
  const language = /^\s*ru\b/i.test(
    request.headers.get("accept-language") ?? "",
  )
    ? "ru"
    : "en";
  const cache = edge();
  const key = pageKey(url.origin, handle, language);
  const held = await cache?.match(key);
  if (held) return held;
  try {
    await rate(env, "social-public", [[`ip:${visitor(request)}`, 600]]);
  } catch (error) {
    if (error instanceof ApiError)
      return new Response(null, { status: error.status });
    throw error;
  }
  const profile = await publicByHandle(env, handle);
  if (!profile) return null;
  const response = new Response(
    profilePage(publicView(profile), language, url.origin, Date.now()),
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": `public, max-age=${pageAge}`,
        Vary: "Accept-Language",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
  if (cache && request.method === "GET")
    await cache.put(key, response.clone()).catch(() => undefined);
  return response;
}

/**
 * The administrator's actions on a profile: hide it, show it
 * again, remove its photo, clear its name, list the reports. Guarded by the ADMIN_KEY
 * secret; without one set, the address does not exist.
 */
export async function adminApi(request: Request, env: Env): Promise<Response> {
  const key =
    request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 32 || !equal(key, env.ADMIN_KEY))
    throw new ApiError(404, "not_found");
  if (request.method !== "POST") throw new ApiError(405, "method_not_allowed");
  const input = await readBody(request, 4096);
  if (input.action === "reports") {
    const { results } =
      await env.DB.prepare(`SELECT id, handle, name, photo, reason, note,
        created, resolved FROM profile_report
      WHERE resolved = 0 ORDER BY created DESC LIMIT 200`).all();
    return json({ reports: results });
  }
  const handle = typeof input.handle === "string" ? input.handle : "";
  const row = await env.DB.prepare(
    `SELECT account, handle, ${publicPhoto("profile")} AS photo FROM profile
      WHERE handle = ?`,
  )
    .bind(handle)
    .first<{ account: string; handle: string; photo: string | null }>();
  if (!row) throw new ApiError(404, "no_profile");
  const change: Record<string, string> = {
    hide: "hidden = 1",
    show: "hidden = 0",
    // The uploaded photo goes, and no service's picture takes its place.
    photo:
      "photo = NULL, photo_type = NULL, photo_data = NULL, photo_from = 'none'",
    name: "name = ''",
  };
  const set = typeof input.action === "string" ? change[input.action] : null;
  if (!set) throw new ApiError(400, "invalid_request");
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE profile SET ${set}, updated = ? WHERE account = ?`,
    ).bind(nowSeconds(), row.account),
    env.DB.prepare(
      "UPDATE profile_report SET resolved = ? WHERE target = ? AND resolved = 0",
    ).bind(nowSeconds(), row.account),
  ]);
  await forget(request, [row.handle], [row.photo]);
  return json({ done: input.action, handle: row.handle });
}

/** Before an account goes: its public page and photo leave the cache here too. */
export async function forgetProfile(
  request: Request,
  env: Env,
  account: string,
) {
  const row = await ownRow(env, account).catch(() => null);
  if (row) await forget(request, [row.handle], [row.photo, row.shown]);
}

/** Hourly: handles nobody holds any more. */
export function socialCleanup(env: Env) {
  return env.DB.prepare("DELETE FROM profile_handle_hold WHERE until <= ?")
    .bind(nowSeconds())
    .run();
}
