import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { chooseDataFile } from "./helpers";

const KEY = "cubehaus.account.invite";
const plate = '[data-kind="invite"]';

// What must not come is waited for on the page's own clock, moved on by hand: its timers
// are due whatever the machine is doing.
test.beforeEach(async ({ page }) => {
  await page.clock.install();
  // How often the app, once it stands, has read whether the plate may come.
  await page.addInitScript((key) => {
    const asked = { times: 0 };
    Object.assign(window, { asked });
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (name) {
      if (name === key && document.querySelector("main[data-phase]"))
        asked.times++;
      return read.call(this, name);
    };
  }, KEY);
});

/** The page's clock moved on in steps, so that a timer set on the way comes due as well. */
async function pass(page: Page, ms: number) {
  for (let gone = 0; gone < ms; gone += 250) await page.clock.runFor(250);
  // What the last of them led to is drawn.
  await page.evaluate(async () => {
    for (let i = 0; i < 10; i++)
      await new Promise((done) => requestAnimationFrame(done));
  });
}

/**
 * The plate has had its chance to come. The app sets its timer some time after the page has
 * loaded, and a clock moved on before that proves nothing: it is moved until the app has
 * decided about the plate, and then for as long again as a plate allowed would need.
 */
async function decided(page: Page) {
  await expect
    .poll(async () => {
      await page.clock.runFor(250);
      return page.evaluate(
        () => (window as unknown as { asked: { times: number } }).asked.times,
      );
    })
    .toBeGreaterThan(0);
  await pass(page, 2500);
}

/** The plate's marks as a first visit has them (the fixture keeps it closed elsewhere). */
const open = (marks: { shown: number[]; closed: boolean }) =>
  `localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(marks))})`;

/**
 * What the invitation lies on: a scramble's move, the time, the picture, the averages, the
 * file, the session's plate. The whole line is measured, its words with its buttons.
 */
const covered = (page: Page) =>
  page.evaluate((line) => {
    const invite = document.querySelector(line)?.getBoundingClientRect();
    if (!invite) return ["no invitation"];
    return [
      ...document.querySelectorAll<HTMLElement>(
        'main > [data-part="scramble"] :is([data-move], button), main > :is([data-part="time"], [data-part="scramble-picture"], [data-part="stats"], [data-part="file"]), [data-action="session-switch"]',
      ),
    ]
      .filter((part) => {
        const box = part.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          invite.left < box.right - 0.5 &&
          box.left < invite.right - 0.5 &&
          invite.top < box.bottom - 0.5 &&
          box.top < invite.bottom - 0.5
        );
      })
      .map((part) => part.dataset.part ?? part.textContent ?? "");
  }, plate);

test("signed out, the app opens with a line that offers an account, covers nothing and leaves at the first key", async ({
  page,
}) => {
  await page.addInitScript(open({ shown: [], closed: false }));
  await page.goto("/");
  await expect(page.locator(plate)).toBeVisible();
  expect(await covered(page)).toEqual([]);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(plate)).toHaveCount(0);
  const marks = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? "{}"),
    KEY,
  );
  expect(marks.shown).toHaveLength(1);
  expect(marks.closed).toBe(false);
});

test("the plate's Sign in opens the account's sign-in, and its cross ends it for good", async ({
  page,
}) => {
  await page.addInitScript(
    `if (!sessionStorage.getItem("once")) { sessionStorage.setItem("once", "1"); ${open({ shown: [], closed: false })} }`,
  );
  await page.goto("/");
  await page.locator('[data-action="invite-close"]').click();
  await expect(page.locator(plate)).toHaveCount(0);
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? "{}").closed,
      KEY,
    ),
  ).toBe(true);
  await page.reload();
  await decided(page);
  await expect(page.locator(plate)).toHaveCount(0);

  await page.evaluate(open({ shown: [], closed: false }));
  await page.reload();
  await page.locator('[data-action="invite-sign-in"]').click();
  await expect(page).toHaveURL(/#\/settings\/account/);
});

test("the plate rests a day after a visit that showed it", async ({ page }) => {
  await page.addInitScript(open({ shown: [Date.now() - 1000], closed: false }));
  await page.goto("/");
  await decided(page);
  await expect(page.locator(plate)).toHaveCount(0);
});

test("the plate never arrives over inspection or a running solve", async ({
  page,
}) => {
  await page.addInitScript(open({ shown: [], closed: false }));
  await page.goto("/");
  // Inspection is on by default: the first press starts it before the plate is due.
  await expect(page.locator('[data-part="scramble"]')).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(
    page.locator('[data-part="time"][data-phase="inspecting"]'),
  ).toBeVisible();
  await decided(page);
  await expect(page.locator(plate)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(plate)).toBeVisible();
});

/**
 * Solves in a session of the event, the first visit days ago and both asks due; `closed`:
 * the invitation was ended before, and the offer alone is; `name`: the session's.
 */
async function bothDue(
  page: Page,
  event: string,
  closed = false,
  name = "Practice",
) {
  await page.goto("/#/settings/data");
  await chooseDataFile(page, {
    name: "cstimer.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      JSON.stringify({
        session1: Array.from({ length: 60 }, (_, i) => [
          [0, 10_000 + i * 37],
          "R U R' U'",
          "",
          1_700_000_000 + i * 60,
        ]),
        properties: {
          sessionData: JSON.stringify({
            1: { name, opt: { scrType: event } },
          }),
        },
      }),
    ),
  });
  await page.evaluate(
    ([key, first, closed]) => {
      localStorage.setItem(key, JSON.stringify({ shown: [], closed }));
      localStorage.setItem(
        "cubehaus.account.offer",
        JSON.stringify({ first, offered: [], refused: [] }),
      );
    },
    [KEY, Date.now() - 3 * 86_400_000, closed] as const,
  );
  // Every pair of asks ever seen together, looked for after each change of the page.
  await page.addInitScript(() => {
    const seen = { invite: false, offer: false, both: false };
    Object.assign(window, { seen });
    const visible = (action: string) => {
      const button = document.querySelector(`[data-action="${action}"]`);
      return !!button && getComputedStyle(button).visibility !== "hidden";
    };
    new MutationObserver(() => {
      const invite = visible("invite-close");
      const offer = visible("account-offer");
      seen.invite ||= invite;
      seen.offer ||= offer;
      seen.both ||= invite && offer;
    }).observe(document, { attributes: true, childList: true, subtree: true });
  });
  await page.goto("/#/");
  await page.reload();
  await expect(
    page.locator(`main > [data-part="scramble"][data-event="${event}"]`),
  ).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
}

const seen = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { seen: Record<string, boolean> }).seen,
  );

// Here the two have a place each, the invitation over the time and the offer in the foot:
// only the visit's one ask keeps them apart.
test.describe("on a computer", () => {
  test("the invitation and the offer of an account are never both made in a visit", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await bothDue(page, "333");
    const invite = page.locator('[data-action="invite-close"]');
    const offer = page.locator('[data-action="account-offer-no"]');
    // Both are due in the same moment: whichever is seen first is the visit's.
    await expect(invite.or(offer).first()).toBeVisible({ timeout: 10_000 });
    await decided(page);
    const first = await seen(page);
    expect(first.both).toBe(false);
    expect(first.invite).not.toBe(first.offer);
    if (first.invite) expect(await covered(page)).toEqual([]);
    const made = first.invite ? invite : offer;
    await made.click();
    await expect(made).toHaveCount(0);
    await pass(page, 2500);
    expect(await seen(page)).toEqual(first);
  });

  test("with the invitation closed for good the offer of an account is made", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await bothDue(page, "333", true);
    await expect(page.locator('[data-action="account-offer"]')).toBeVisible({
      timeout: 10_000,
    });
    expect(await seen(page)).toEqual({
      invite: false,
      offer: true,
      both: false,
    });
  });
});

test.describe("on a phone", () => {
  test.use({
    hasTouch: true,
    isMobile: ({ browserName }, use) => use(browserName === "chromium"),
  });
  for (const [event, width, height] of [
    ["333", 844, 390],
    ["fto", 844, 390],
    ["333", 390, 844],
  ] as const)
    test(`at ${width}×${height} with ${event} the invitation covers nothing and never stands with the offer of an account`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await bothDue(page, event);
      const close = page.locator('[data-action="invite-close"]');
      await expect(close).toBeVisible({ timeout: 10_000 });
      await pass(page, 2500);
      expect(await covered(page)).toEqual([]);
      expect(await seen(page)).toEqual({
        invite: true,
        offer: false,
        both: false,
      });
      // Closed, it is not followed by the other ask in the same visit.
      await close.click();
      await expect(close).toHaveCount(0);
      await pass(page, 2500);
      expect(await seen(page)).toEqual({
        invite: true,
        offer: false,
        both: false,
      });
    });

  test("at 568×320 a long session name keeps its whole plate: a line that has no room beside it is not shown", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    const name = "Evening practice at the club";
    await bothDue(page, "333", false, name);
    const session = page.locator('[data-action="session-switch"]');
    await expect(session).toContainText(name);
    // The invitation is due 1.5 s after the timer; the lines about the solves come by then.
    await decided(page);
    const over = await page.evaluate(() => {
      const seen = (part: Element) =>
        getComputedStyle(part).visibility !== "hidden";
      const taken = [
        ...document.querySelectorAll(
          '[data-action="session-switch"], [data-phone-nav] > a',
        ),
      ].map((part) => part.getBoundingClientRect());
      // A line with all it holds: its buttons can be wider than the line itself.
      return [
        ...document.querySelectorAll(
          'main > [data-part="message-place"] > *, main > [data-part="message-place"] > * *',
        ),
      ]
        .filter(seen)
        .filter((part) => {
          const box = part.getBoundingClientRect();
          return taken.some(
            (other) =>
              box.left < other.right - 0.5 &&
              other.left < box.right - 0.5 &&
              box.top < other.bottom - 0.5 &&
              other.top < box.bottom - 0.5,
          );
        })
        .map((part) => part.outerHTML.slice(0, 80));
    });
    expect(over).toEqual([]);
    const box = await session.boundingBox();
    if (!box) throw new Error("no session plate");
    expect(box.width).toBeGreaterThan(200);
    await page.touchscreen.tap(box.x + box.width - 6, box.y + box.height / 2);
    await expect(page.locator('dialog[data-part="switch"]')).toBeVisible();
  });
});
