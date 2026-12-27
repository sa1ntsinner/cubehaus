/**
 * The public page of a profile, cubehaus.app/u/<handle>, written whole by the server: no
 * script, nothing from another site, no counter. Its look is the app's (public/u.css and
 * public/profile-view.css, the same rules the app's own profile screen uses).
 */
import {
  CAL_CELL,
  FLAME_PATH,
  type Language,
  profileModel,
  viewWords,
} from "../../../packages/social/src/index";
import type { PublicProfile } from "./social";

/**
 * The icon's address with the start of its file's SHA-256, as the build writes it on the
 * other pages (vite.config.ts): a browser keeps an icon by its address. The Worker has no
 * files to read, so it stands here; profile-page.test.ts holds it to the file.
 */
const ICON = "/favicon.svg?v=1779ab3e";

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
/** Text made safe for HTML, in an element or in a quoted attribute. */
export const safe = (text: string) =>
  text.replace(/[&<>"']/g, (char) => entities[char] ?? char);

export function profilePage(
  profile: PublicProfile,
  language: Language,
  origin: string,
  now: number,
): string {
  const words = viewWords(language);
  const model = profileModel(profile, language, now);
  const title = safe(model.title);
  const address = `${origin}/u/${profile.handle}`;
  const description = safe(words.description(model.title, model.streak.days));
  const photo = profile.photo
    ? `${origin}/api/social/photo/${profile.photo}`
    : null;
  const head = [
    `<meta charset="UTF-8" />`,
    `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />`,
    `<meta name="color-scheme" content="light dark" />`,
    // A profile is for the people its owner gives the link to, not for search engines.
    `<meta name="robots" content="noindex" />`,
    `<meta name="referrer" content="no-referrer" />`,
    `<title>${title} · cubehaus</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${safe(address)}" />`,
    `<meta property="og:type" content="profile" />`,
    `<meta property="og:site_name" content="cubehaus" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${safe(address)}" />`,
    `<meta property="og:image" content="${safe(photo ?? `${origin}/icon-512.png`)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<link rel="icon" type="image/svg+xml" href="${ICON}" />`,
    `<link rel="stylesheet" href="/u.css" />`,
    `<link rel="stylesheet" href="/profile-view.css" />`,
  ].join("\n    ");

  const identity = [
    model.handle ? `<span>@${safe(model.handle)}</span>` : "",
    model.wcaId
      ? `<a href="https://www.worldcubeassociation.org/persons/${safe(model.wcaId)}" rel="noopener" aria-label="${safe(words.wca)}: ${safe(model.wcaId)}">${safe(model.wcaId)}</a>`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const slots = model.slots
    .map(
      ({ key, value, label }) =>
        `<div data-key="${key}"${key === "run" ? ` data-today="${model.streak.today}" data-live="${model.streak.days > 0}"` : ""}><dd>${
          key === "run"
            ? `<svg data-part="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="${FLAME_PATH}" /></svg>`
            : ""
        }${safe(value)}</dd><dt>${safe(label)}</dt></div>`,
    )
    .join("");

  const table = (
    columns: readonly { label: string }[],
    rows: readonly { label: string; cells: readonly (string | null)[] }[],
  ) =>
    `<table><thead><tr><td></td>${columns
      .map(({ label }) => `<th scope="col">${safe(label)}</th>`)
      .join("")}</tr></thead><tbody>${rows
      .map(
        ({ label, cells }) =>
          `<tr><th scope="row">${safe(label)}</th>${cells
            .map((cell) => `<td>${cell === null ? "" : safe(cell)}</td>`)
            .join("")}</tr>`,
      )
      .join("")}</tbody></table>`;

  const bests = model.bests.length
    ? `<section data-part="profile-bests"><h2>${safe(words.bests)}</h2>${table(model.columns, model.bests)}</section>`
    : "";

  const achievements =
    model.earned.length || model.barriers.rows.length
      ? `<section data-part="profile-achievements"><h2>${safe(words.achievements)}</h2>${
          model.earned.length
            ? `<ul>${model.earned
                .map(
                  ({ name, date }) =>
                    `<li><span>${safe(name)}</span>${date ? `<time>${safe(date)}</time>` : ""}</li>`,
                )
                .join("")}</ul>`
            : ""
        }${
          model.barriers.rows.length
            ? `<div data-part="profile-barriers">${table(model.barriers.columns, model.barriers.rows)}</div>`
            : ""
        }</section>`
      : "";

  const calendar = model.calendar
    ? `<section data-part="profile-days"><h2>${safe(words.days)}</h2><div><svg data-part="profile-calendar" role="img" aria-label="${safe(words.calendar(model.calendar.active))}" viewBox="0 0 ${model.calendar.width} ${model.calendar.height}">${model.calendar.months
        .map(({ x, name }) => `<text x="${x}" y="9">${safe(name)}</text>`)
        .join("")}${model.calendar.cells
        .map(
          ({ x, y, level }) =>
            `<rect data-level="${level}" x="${x}" y="${y}" width="${CAL_CELL}" height="${CAL_CELL}" />`,
        )
        .join("")}</svg></div></section>`
    : "";

  return `<!doctype html>
<html lang="${language}">
  <head>
    ${head}
  </head>
  <body>
    <main data-part="profile-view">
      <header data-part="profile-head">
        ${
          photo
            ? `<img data-part="profile-photo" src="/api/social/photo/${safe(profile.photo ?? "")}" width="96" height="96" alt="${safe(words.photo(model.title))}" />`
            : `<span data-part="profile-photo" data-empty aria-hidden="true">${safe(model.monogram)}</span>`
        }
        <h1>${title}</h1>
        ${identity ? `<p data-part="profile-identity">${identity}</p>` : ""}
      </header>
      <dl data-part="profile-slots" title="${safe(model.streak.days > 0 ? (model.streak.today ? words.today : words.pending) : "")}">${slots}</dl>
      ${bests}
      ${achievements}
      ${calendar}
    </main>
    <footer><a href="/">cubehaus</a> <span>${safe(words.app)}</span></footer>
  </body>
</html>
`;
}
