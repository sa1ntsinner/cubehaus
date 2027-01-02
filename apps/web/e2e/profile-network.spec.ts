import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The profile and People on a network that is slow, silent or gone.

type Answer = (path: string) => Promise<"abort" | object>;
async function signedIn(page: Page, answer: Answer) {
  const account = {
    id: "acc1",
    email: "fox@example.invalid",
    device: "d1",
    devices: [],
    methods: [{ provider: "email" }],
  };
  await page.addInitScript(
    (value) => localStorage.setItem("cubehaus.account.v1", value),
    JSON.stringify(account),
  );
  await page.route("**/api/auth/account", (route) =>
    route.fulfill({ json: account }),
  );
  await page.route("**/api/social/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1);
    const said = await answer(path ?? "");
    if (said === "abort") await route.abort();
    else await route.fulfill({ json: said });
  });
}
const me = {
  handle: "test_fox",
  name: "Old Name",
  public: false,
  times: false,
  accepted: false,
  hidden: false,
  photo: null,
  wcaId: null,
  handleFree: 0,
};

test("a name typed before the profile has come stays", async ({ page }) => {
  let give = () => {};
  const held = new Promise<void>((resolve) => {
    give = resolve;
  });
  await signedIn(page, async () => {
    await held;
    return { profile: me, people: [], blocked: [] };
  });
  await page.goto("/?lang=en#/profile/edit");
  const name = page.locator('input[name="name"]');
  await name.fill("New Name");
  give();
  // The rest of the profile has come.
  await expect(page.locator('input[name="handle"]')).toHaveValue("test_fox");
  await expect(name).toHaveValue("New Name");
});

test("People says that the list did not come, and reads it again by itself or by a press", async ({
  page,
}) => {
  let up = false;
  const person = {
    handle: "ann_lee",
    name: "Ann Lee",
    photo: null,
    streak: 3,
    last: null,
    off: 0,
    pb: null,
  };
  await signedIn(page, async (path) => {
    if (!up) return "abort";
    return path === "people"
      ? { people: [person], blocked: [] }
      : { profile: me };
  });
  await page.goto("/?lang=en#/people");
  const main = page.locator('main[data-view="people"]');
  await expect(main.getByRole("alert")).toHaveText("No connection");
  await main.getByRole("button", { name: "Try again" }).click();
  await expect(main.getByRole("alert")).toHaveText("No connection");
  up = true;
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(main.locator('[data-part="people"] li')).toHaveCount(1);
  await expect(main.getByRole("alert")).toHaveCount(0);
});

test("a person's page says that it is loading, and then that nothing came", async ({
  page,
}) => {
  await page.clock.install();
  await signedIn(page, (path) =>
    path === "user"
      ? new Promise(() => {})
      : Promise.resolve({ profile: me, people: [], blocked: [] }),
  );
  await page.goto("/?lang=en#/u/ann_lee");
  const main = page.locator('main[data-screen="profile"]');
  await expect(main).toBeVisible();
  await page.clock.runFor(1000);
  await expect(main.getByText("Loading…")).toBeVisible();
  await page.clock.runFor(12_000);
  await expect(main.getByRole("alert")).toHaveText("No connection");
  await expect(main.getByRole("button", { name: "Try again" })).toBeVisible();
});

test.describe("opening a profile by touch", () => {
  test.use({ hasTouch: true });
  test("a late profile reply keeps Edit under the finger", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await signedIn(page, async () => {
      await held;
      return { profile: me, people: [], blocked: [] };
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?lang=ru#/profile");
    const edit = page.locator('[data-action="profile-edit"]');
    const before = await edit.evaluate(async (el) => {
      await document.fonts.ready;
      await Promise.allSettled(document.getAnimations().map((a) => a.finished));
      return el.getBoundingClientRect().toJSON();
    });
    release();
    await expect(page.locator('[data-part="profile-head"] h1')).toHaveText(
      me.name,
    );
    const top = await edit.evaluate((el) => el.getBoundingClientRect().top);
    expect.soft(Math.abs(top - before.top)).toBeLessThan(1);
    await page.touchscreen.tap(
      before.left + before.width / 2,
      before.bottom - 6,
    );
    await expect(page).toHaveURL(/#\/profile\/edit$/);
  });
});
