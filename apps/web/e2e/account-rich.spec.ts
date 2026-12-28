import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/*
 * Settings › Account in a real person's state (testing/account-fixture.ts): every way in
 * linked with long addresses, three services' pictures, an uploaded photo, five devices.
 * The owner found on an iPhone (2026-12-08) a box behind Apple's mark, the plus parted from
 * the pictures, empty picture rounds and rows wrapping unlike their neighbours. These hold
 * at a phone's widths, in both languages, in Chromium and in WebKit.
 */
test.use({
  hasTouch: true,
  isMobile: ({ browserName }, use) => use(browserName === "chromium"),
});

const sizes = [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];

async function open(page: Page, lang: "en" | "ru", extra = "") {
  await page.goto(
    `/?account-fixture=rich&lang=${lang}${extra}#/settings/account`,
  );
  await expect(page.locator('[data-method="google"]')).toBeVisible();
  // The pictures arrive after the rows.
  await expect(
    page.locator('[data-part="picture-choice"] > label > img'),
  ).toHaveCount(extra ? 2 : 4);
  // Measured with the app's own faces, every picture decoded, and the section at rest:
  // it comes up 6 px as it arrives (design/settings.css).
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.querySelectorAll("main img")].map((img) =>
        (img as HTMLImageElement).decode().catch(() => undefined),
      ),
    );
    const section = document.querySelector('[data-part="settings-section"]');
    await Promise.all(
      (section?.getAnimations() ?? []).map(({ finished }) => finished),
    );
  });
}

/** Images on the screen that did not load. */
function unloaded(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>("main img")]
      .filter((img) => img.getClientRects().length > 0)
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.outerHTML.slice(0, 120)),
  );
}

/** Elements of the screen that reach past the window's right edge. */
function pastTheEdge(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("main *")) {
      if (
        el.closest('[data-part="picture-row"]') &&
        el.dataset.part !== "picture-row"
      )
        continue;
      const r = el.getBoundingClientRect();
      if (r.width && r.right > innerWidth + 1)
        out.push(
          `${el.tagName} ${el.dataset.part ?? ""} ${Math.round(r.right)}`,
        );
    }
    return out;
  });
}

for (const size of sizes)
  for (const lang of ["en", "ru"] as const)
    test(`a full account at ${size.width}×${size.height} in ${lang}: every row in one grammar, every picture loaded, nothing past the edge`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await open(page, lang);
      expect(await unloaded(page)).toEqual([]);
      expect(await pastTheEdge(page)).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBeLessThanOrEqual(1);

      // Every way in: the mark, the name and the action in the same places; rows with an
      // address one height, rows without one another.
      const rows = await page
        .locator('[data-group="account-methods"] li[data-row="item"]')
        .evaluateAll((items) =>
          items.map((li) => {
            const box = (part: string) =>
              li
                .querySelector(`:scope > [data-part="${part}"]`)
                ?.getBoundingClientRect();
            const title = box("item-title");
            const actions = box("account-actions");
            const value = box("account-value");
            return {
              method: (li as HTMLElement).dataset.method,
              mark: !!box("item-mark"),
              titleLeft: Math.round(title?.left ?? -1),
              titleLines: Math.round((title?.height ?? 0) / 18),
              actionsRight: Math.round(actions?.right ?? -1),
              actionsTop: Math.round(
                (actions?.top ?? 0) - li.getBoundingClientRect().top,
              ),
              valueLines: value ? Math.round(value.height / 18) : 0,
              height: Math.round(li.getBoundingClientRect().height),
              withValue: !!value,
            };
          }),
        );
      // A passkey is added only where the browser has them (client.ts, `passkeysHere`):
      // WebKit's build for Linux has none, and offers no row that could not work.
      const passkeys = await page.evaluate(
        () =>
          typeof globalThis.PublicKeyCredential === "function" &&
          !!navigator.credentials,
      );
      if (test.info().project.name === "chromium") expect(passkeys).toBe(true);
      expect(rows.map((row) => row.method)).toEqual([
        "email",
        "apple",
        "google",
        "github",
        "wca",
        "passkey",
        ...(passkeys ? ["passkey-add"] : []),
      ]);
      const first = rows[0];
      for (const row of rows) {
        expect(row.mark, row.method).toBe(true);
        expect(row.titleLeft, row.method).toBe(first?.titleLeft);
        expect(row.actionsRight, row.method).toBe(first?.actionsRight);
        expect(row.titleLines, `${row.method} name on one line`).toBe(1);
        expect(
          row.valueLines,
          `${row.method} value on one line`,
        ).toBeLessThanOrEqual(1);
      }
      const withValue = rows.filter((row) => row.withValue);
      const without = rows.filter((row) => !row.withValue);
      expect(new Set(withValue.map((row) => row.height)).size).toBe(1);
      expect(new Set(without.map((row) => row.height)).size).toBe(1);
      expect(new Set(withValue.map((row) => row.actionsTop)).size).toBe(1);

      // Devices: each the same rows, the name above, the actions on the same right edge.
      const devices = await page
        .locator('[data-group="account-devices"] li[data-row="item"]')
        .evaluateAll((items) =>
          items.map((li) => {
            const title = li
              .querySelector(':scope > [data-part="item-title"]')
              ?.getBoundingClientRect();
            const actions = li
              .querySelector(':scope > [data-part="account-actions"]')
              ?.getBoundingClientRect();
            return {
              left: Math.round(title?.left ?? -1),
              right: Math.round(actions?.right ?? -1),
              below: (actions?.top ?? 0) >= (title?.bottom ?? 0) - 1,
            };
          }),
        );
      expect(devices).toHaveLength(5);
      for (const device of devices) {
        expect(device.left).toBe(devices[0]?.left);
        expect(device.right).toBe(devices[0]?.right);
        expect(device.below).toBe(devices[0]?.below);
      }

      // The plus stands on the pictures' line, never parted from them.
      // Read in one go: they are compared with each other.
      const { children, plus, round } = await page
        .locator('[data-part="picture-row"]')
        .evaluate((row) => {
          const top = (selector: string) =>
            row.querySelector(selector)?.getBoundingClientRect().top ??
            Number.NaN;
          return {
            children: row.children.length,
            plus: top('[data-picture="add"]'),
            round: top('[data-part="picture-choice"] > label'),
          };
        });
      expect(children).toBe(2);
      expect(Math.abs(plus - round)).toBeLessThanOrEqual(1);

      // A row's actions are the lighter row plate, 44 px to a finger at its middle.
      const plates = await page
        .locator(
          '[data-screen="account"] li [data-look="plate"][data-size="compact"]',
        )
        .evaluateAll((items) =>
          items.map((el) => {
            el.scrollIntoView({ block: "center" });
            const r = el.getBoundingClientRect();
            const x = r.left + r.width / 2;
            const hits = [-21, 21].map((dy) => {
              const hit = document.elementFromPoint(
                x,
                r.top + r.height / 2 + dy,
              );
              return !!hit && (hit === el || el.contains(hit));
            });
            return { height: Math.round(r.height), reach: hits.every(Boolean) };
          }),
        );
      for (const plate of plates) {
        expect(plate.height).toBe(36);
        expect(plate.reach).toBe(true);
      }
    });

test("Apple's mark stands alone on the group's ground, as large as the others, light on dark and dark on light", async ({
  page,
}) => {
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, "en");
    const apple = page.locator(
      '[data-method="apple"] [data-part="provider-mark"]',
    );
    // Without Apple's files (the public source) there is no mark, and nothing to check.
    if ((await apple.count()) === 0) return;
    const google = page.locator(
      '[data-method="google"] [data-part="provider-mark"]',
    );
    const [a, g] = [await apple.boundingBox(), await google.boundingBox()];
    expect(a?.width).toBe(g?.width);
    expect(a?.height).toBe(g?.height);
    expect(a?.x).toBe(g?.x);
    // The corners of the mark's square are what lies under the group (its fill, or the
    // page's ground where the group has none), its middle the logo.
    const shot = await apple.screenshot();
    const fill = await page
      .locator('[data-group="account-methods"] > ul')
      .evaluate((el) => {
        for (let at: Element | null = el; at; at = at.parentElement) {
          const colour = getComputedStyle(at).backgroundColor;
          if (!/rgba\(.*,\s*0\)$|transparent/.test(colour)) return colour;
        }
        return getComputedStyle(document.body).backgroundColor;
      });
    const [corner, middle, ground] = await page.evaluate(
      async ([data, fill]) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const g = canvas.getContext("2d");
        if (!g) throw new Error("no canvas");
        g.drawImage(image, 0, 0);
        const at = (x: number, y: number) => [
          ...g.getImageData(x, y, 1, 1).data,
        ];
        const probe = document.createElement("canvas").getContext("2d");
        if (!probe) throw new Error("no canvas");
        probe.fillStyle = fill;
        probe.fillRect(0, 0, 1, 1);
        return [
          at(1, 1),
          at(Math.floor(image.width / 2), Math.floor(image.height * 0.6)),
          [...probe.getImageData(0, 0, 1, 1).data],
        ];
      },
      [shot.toString("base64"), fill] as const,
    );
    const near = (x: number[], y: number[]) =>
      x.slice(0, 3).every((v, i) => Math.abs(v - (y[i] ?? 0)) <= 6);
    expect(near(corner, ground), `corner ${corner} vs fill ${ground}`).toBe(
      true,
    );
    const light = (middle[0] ?? 0) > 200;
    expect(light).toBe(scheme === "dark");
  }
});

test("a picture that cannot be had shows its service's mark or the first letter, never an empty round", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "en", "&account-broken=google,upload");
  const stand = (from: string) =>
    page.locator(`[data-picture="${from}"] > span[data-stand-in="failed"]`);
  await expect(
    stand("google").locator('[data-mark="google"] img'),
  ).toBeVisible();
  await expect(stand("upload")).toHaveText("A");
  expect(await unloaded(page)).toEqual([]);
  // Every round shows something.
  const empty = await page
    .locator('[data-part="picture-choice"] > label')
    .evaluateAll(
      (labels) =>
        labels.filter(
          (label) =>
            !label.querySelector("img") &&
            !(label.querySelector(":scope > span")?.textContent ?? "").trim(),
        ).length,
    );
  expect(empty).toBe(0);
});

test("the profile's own link goes on after a slash, never inside the name", async ({
  page,
}) => {
  for (const { width, height } of sizes)
    for (const lang of ["en", "ru"]) {
      await page.setViewportSize({ width, height });
      await page.goto(`/?account-fixture=rich&lang=${lang}#/profile/edit`);
      const link = page.locator('[data-part="profile-link"] a');
      await expect(link).toHaveText(/^cubehaus\.app\/u\/\w+$/);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      // The fixture's name, and one as long as a name may be.
      for (const handle of ["anna_cubes", "speedcuber_moscow_26"]) {
        const { lines, past, under } = await link.evaluate(
          (element, handle) => {
            const text = element.lastChild as Text;
            text.data = handle;
            const name = document.createRange();
            name.selectNodeContents(text);
            const row = element.parentElement as HTMLElement;
            const words = name.getBoundingClientRect();
            const button = (
              element.nextElementSibling as HTMLElement
            ).getBoundingClientRect();
            return {
              lines: new Set(
                [...name.getClientRects()].map(({ top }) => Math.round(top)),
              ).size,
              past: row.scrollWidth - row.clientWidth,
              under:
                words.right > button.left &&
                words.bottom > button.top &&
                words.top < button.bottom,
            };
          },
          handle,
        );
        expect(lines, `${handle} ${width} ${lang}`).toBe(1);
        expect(past, `${handle} ${width} ${lang}`).toBeLessThanOrEqual(0);
        expect(under, `${handle} ${width} ${lang}`).toBe(false);
      }
    }
});

test("Copy link keeps its width and its line while it says it is done", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => {} },
    });
    // Where the browser has a share sheet, Share stands in Copy's place.
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/?account-fixture=rich&lang=ru#/profile/edit");
  const copy = page.locator('[data-action="profile-copy"]');
  await expect(copy).toHaveText("Копировать ссылку");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const before = await copy.boundingBox();
  await copy.click();
  await expect(copy).toHaveText("Скопировано");
  const after = await copy.boundingBox();
  expect(Math.abs((after?.width ?? 0) - (before?.width ?? 0))).toBeLessThan(1);
  expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(1);
});

test("a long name in People takes a second line before it is cut", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?account-fixture=rich&lang=en#/people");
  const names = page.locator('[data-part="people-name"]');
  await expect(names.nth(1)).toHaveText("Lena Schwarzenberger-Hoffmann");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const cut = await names.evaluateAll((all) =>
    all
      .filter(
        (name) =>
          name.scrollWidth > name.clientWidth + 1 ||
          name.scrollHeight > name.clientHeight + 1,
      )
      .map((name) => name.textContent),
  );
  expect(cut).toEqual([]);
  // The name keeps clear of the best under it and the streak beside it.
  const [name, best, streak] = await Promise.all(
    ["people-name", "people-pb", "people-streak"].map((part) =>
      page
        .locator('[data-part="people"] li')
        .nth(1)
        .locator(`[data-part="${part}"]`)
        .boundingBox(),
    ),
  );
  if (!name || !best || !streak) throw new Error("A part of the row is gone");
  expect(name.y + name.height).toBeLessThanOrEqual(best.y + 0.5);
  expect(name.x + name.width).toBeLessThanOrEqual(streak.x);
});

for (const lang of ["en", "ru"] as const)
  test(`at 320 px a device's sign-out is asked by its two buttons and no line (${lang})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, lang);
    const device = page.locator(
      '[data-device]:has([data-action="device-out"])',
    );
    const name = await device
      .first()
      .locator('[data-part="item-title"]')
      .textContent();
    await device.first().locator('[data-action="device-out"]').click();
    const asked = page.locator('[data-device]:has([data-part="ask-first"])');
    await expect(asked.locator("button:visible")).toHaveCount(2);
    await expect(asked.locator('[data-part="item-title"]')).toHaveText(
      name ?? "",
    );
    await expect(asked.locator('[data-part="account-value"]')).toHaveCount(0);
    expect(await pastTheEdge(page)).toEqual([]);
  });
