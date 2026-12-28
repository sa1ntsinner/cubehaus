import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { action, openSet } from "./helpers";

// The sets after the common ones (DESIGN.md section 14a): VLS and ZBLL list groups first,
// the second block and Winter Variation are one list. Their data comes when it is asked for.

const part = (page: Page, name: string) =>
  page.locator(`[data-part="${name}"]`);
const cases = (page: Page) =>
  page.locator('[data-part="train-case-list"] > li[data-case-id]');
const group = (page: Page, id: string) =>
  page.locator(`[data-part="train-case-list"] li[data-group="${id}"] button`);
const wayBack = (page: Page) => action(page, "train-close");
const start = (page: Page) =>
  page.goto("/?state=session&algorithms=1&lang=en#/train/pll/learn");

test("ZBLL comes a shape at a time: nothing of it before it is chosen", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    const name = /\/(zbll[^/]*|vls[^/]*|sb[^/]*|wv[^/]*)\.js/.exec(
      request.url(),
    )?.[1];
    if (name) asked.push(name.replace(/-.{8}$/, ""));
  });
  await start(page);
  await expect(cases(page).first()).toBeVisible();
  expect(asked).toEqual([]);
  await openSet(page, "zbll");
  await expect(group(page, "pi")).toBeVisible();
  expect(asked).toEqual(["zbll"]);
  await group(page, "pi").click();
  await expect(page).toHaveURL(/#\/train\/zbll\/learn\/pi$/);
  await expect(cases(page)).toHaveCount(72);
  await expect(part(page, "part-title").locator("h1")).toHaveText("Pi");
  await expect(part(page, "train-group-name").first()).toHaveText("Pi 1");
  await cases(page).nth(13).locator("button").first().click();
  await expect(part(page, "train-case").locator("h2")).toHaveText("Pi 2-2");
  await expect(action(page, "train-alg").first()).toBeVisible();
  expect(asked).toEqual(["zbll", "zbll-pi"]);
});

test("a VLS algorithm picked is remembered; each Back is one level", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await openSet(page, "vls");
  await group(page, "ub-ul").click();
  await expect(cases(page)).toHaveCount(27);
  await cases(page).nth(2).locator("button").first().click();
  await expect(part(page, "train-case").locator("h2")).toHaveText("UB UL 3");
  const second = action(page, "train-alg").nth(1);
  const moves = (await second.getAttribute("data-value")) ?? "";
  await second.click();
  await expect(second).toHaveAttribute("aria-checked", "true");
  await expect(action(page, "train-alg").first()).not.toHaveAttribute(
    "data-value",
    moves,
  );
  await action(page, "train-case-close").click();
  await expect(page).toHaveURL(/#\/train\/vls\/learn\/ub-ul$/);
  await expect(wayBack(page)).toHaveText("VLS");
  await cases(page).nth(2).locator("button").first().click();
  // Opened again, the one in use stands first.
  await expect(action(page, "train-alg").first()).toHaveAttribute(
    "data-value",
    moves,
  );
  await expect(action(page, "train-alg").first()).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await action(page, "train-case-close").click();
  await wayBack(page).click();
  await expect(page).toHaveURL(/#\/train\/vls\/learn$/);
  await expect(group(page, "none")).toBeVisible();
  await wayBack(page).click();
  await expect(page).toHaveURL(/#\/trainers\/learn$/);
});

test("the second block: one list by where the pair is, drilled with its own setups", async ({
  page,
}) => {
  await start(page);
  await openSet(page, "sb");
  await expect(cases(page)).toHaveCount(65);
  await expect(
    cases(page).nth(60).locator('[data-part="case-behind"]'),
  ).toBeVisible();
  // Nothing typed can be read for this set: neither its list nor a case asks for it.
  await expect(action(page, "train-paste")).toHaveCount(0);
  await cases(page).nth(60).locator("button").first().click();
  const open = part(page, "train-case");
  await expect(open.locator("h2")).toHaveText("SB 61");
  // The edge lies at the bottom's back, out of sight: its sticker is drawn beside.
  await expect(open.locator('[data-part="case-behind"]')).toBeVisible();
  await expect(action(page, "own-alg")).toHaveCount(0);
  await action(page, "case-try").click();
  await expect(action(page, "train-setup")).toHaveAttribute("data-value", /\S/);
  await expect(
    open.locator('[data-part="case-stage"] svg').first(),
  ).toBeVisible();
});

test("a link to a case finds its group, and opens over another open case", async ({
  page,
}) => {
  await start(page);
  await openSet(page, "zbll");
  await group(page, "h").click();
  await cases(page).nth(4).locator("button").first().click();
  await expect(part(page, "train-case").locator("h2")).toHaveText("H 1-5");
  const id = await part(page, "train-case").getAttribute("data-case-id");
  await page.goto("about:blank");
  await page.goto(`/?algorithms=1&lang=en#/train/zbll/learn/c/${id}`);
  await expect(page).toHaveURL(new RegExp(`/zbll/learn/h/c/${id}$`));
  await expect(action(page, "train-alg").first()).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#/train/pll/learn/c/pll-01231032";
  });
  await expect(part(page, "train-case").locator("h2")).toHaveText("E");
});
