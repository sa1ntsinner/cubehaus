import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  fontFamilies,
  licenseReport,
} from "../../../scripts/check-licenses.mjs";

const escapeHtml = (text) =>
  text.replace(
    /[&<>"]/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char],
  );

/** The licence and notice files a package ships, as one text. */
function noticeText(directory) {
  return readdirSync(directory)
    .filter((name) => /^(licen[cs]e|copying|notice)/i.test(name))
    .sort()
    .map((name) => readFileSync(join(directory, name), "utf8").trim())
    .join("\n\n");
}

/** The packages of the web app's production dependency tree, by name. */
export function thirdParty(report = licenseReport("@cubehaus/web...")) {
  const packages = Object.entries(report).flatMap(([license, list]) =>
    list.map((pkg) => ({
      name: pkg.name,
      versions: pkg.versions,
      license,
      homepage: pkg.homepage,
      text: pkg.paths.map(noticeText).find(Boolean) ?? "",
    })),
  );
  return packages.sort((a, b) =>
    a.name.replace(/^@/, "").localeCompare(b.name.replace(/^@/, "")),
  );
}

function entry(pkg) {
  const name = `${escapeHtml(pkg.name)} ${escapeHtml(pkg.versions.join(", "))}`;
  const link = /^https:\/\//.test(pkg.homepage ?? "")
    ? ` · <a href="${escapeHtml(pkg.homepage)}">${escapeHtml(pkg.homepage.replace(/^https:\/\/|\/?#readme$/g, ""))}</a>`
    : "";
  const text = pkg.text
    ? `\n          <details><summary>Licence text</summary><pre>${escapeHtml(pkg.text)}</pre></details>`
    : "";
  return `        <li><b>${name}</b>: ${escapeHtml(pkg.license)}${link}${text}</li>`;
}

/** /licenses: the app's licence, its code, and the notices of what it ships. */
export function licensesPage(packages = thirdParty()) {
  // The Gen4 driver is bundled from source, outside the dependency tree.
  const source = readFileSync(
    new URL("../../../packages/hardware/src/gan-cube.ts", import.meta.url),
    "utf8",
  );
  const notice = source
    .split("*/", 1)[0]
    .split("\n")
    .slice(1)
    .map((line) => line.replace(/^ \* ?/, ""))
    .join("\n")
    .trim();
  const list = [
    ...packages,
    {
      name: "gan-web-bluetooth / smartcube-web-bluetooth",
      versions: [],
      license: "MIT",
      text: notice,
    },
  ]
    .map(entry)
    .join("\n");
  const fontList = fontFamilies
    .map(
      ([name, file]) =>
        `        <li><b>${name}</b>: SIL Open Font License 1.1 · <a href="fonts/LICENSES/${file}">licence text</a></li>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light dark" />
    <meta name="description" content="The licence of cubehaus, its source code, and the licences of the code and fonts it includes." />
    <link rel="canonical" href="https://cubehaus.app/licenses" />
    <link rel="icon" type="image/svg+xml" href="favicon.svg" />
    <title>Licences · cubehaus</title>
    <link rel="stylesheet" href="page.css" />
  </head>
  <body>
    <!-- Made by the build from the dependency tree (apps/web/scripts/licenses-page.mjs). -->
    <header>
      <a class="name back" href="./">cubehaus</a>
      <a href="privacy.html">Privacy</a>
      <a href="terms.html">Rules</a>
      <a href="support.html">Support</a>
      <a href="licenses.html" aria-current="page">Licences</a>
      <a href="#ru" lang="ru">По-русски</a>
    </header>

    <main>
      <h1>Licences</h1>
      <p class="lead">
        cubehaus is free and open source under the Mozilla Public License 2.0 (MPL-2.0).
        The code is at <a href="https://github.com/sa1ntsinner/cubehaus">github.com/<wbr />sa1ntsinner/<wbr />cubehaus</a>,
        and the licence at <a href="https://www.mozilla.org/MPL/2.0/">mozilla.org/<wbr />MPL/<wbr />2.0</a>.
      </p>

      <h2>Code it includes</h2>
      <p class="note">The packages the app is built with, each with its licence and the notice it ships. cubing.js is used under MPL-2.0.</p>
      <ul>
${list}
      </ul>

      <h2>Fonts</h2>
      <ul>
${fontList}
      </ul>

      <h2>Voice</h2>
      <ul>
        <li><b>Qwen3-TTS</b> (the Qwen team, Alibaba Cloud): Apache-2.0 · <a href="https://github.com/QwenLM/Qwen3-TTS">github.com/<wbr />QwenLM/<wbr />Qwen3-TTS</a>. The spoken inspection calls were made with it, in a voice designed from a description; the app ships the recorded calls, not the model.</li>
      </ul>

      <hr />

      <div id="ru" lang="ru">
        <header>
          <a class="name back" href="./">cubehaus</a>
          <a href="privacy.html#ru">Приватность</a>
          <a href="terms.html#ru">Правила</a>
          <a href="support.html#ru">Поддержка</a>
          <a href="licenses.html#ru" aria-current="page">Лицензии</a>
        </header>
        <h2 class="title">Лицензии</h2>
        <p class="lead">
          cubehaus бесплатный и открытый, лицензия Mozilla Public License 2.0 (MPL-2.0).
          Код: <a href="https://github.com/sa1ntsinner/cubehaus">github.com/<wbr />sa1ntsinner/<wbr />cubehaus</a>.
        </p>
        <p>Пакеты, из которых собрано приложение, и шрифты перечислены выше, с их лицензиями и текстами уведомлений. Голосовые сигналы инспекции записаны моделью Qwen3-TTS (Apache-2.0) голосом, созданным по описанию; в приложении только сами записи, не модель. Тексты лицензий даны на английском. cubing.js используется по лицензии MPL-2.0.</p>
      </div>
    </main>
  </body>
</html>
`;
}
