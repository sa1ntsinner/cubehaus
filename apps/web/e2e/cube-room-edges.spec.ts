import { readFile } from "node:fs/promises";
import type { Download, Page } from "@playwright/test";
import { fakeGan, MAC } from "./fake-gan";
import { expect, test } from "./fixtures";

// What happens in the smart cube's room when things come late, twice or out of order.
test.describe.configure({ timeout: 60_000 });

const FIRST = "R U F2 L' D";
const FIRST_SOLVED = "D' L F2 U' R'";
const SECOND = "L D";
const open = async (page: Page, query = "") => {
  await page.goto(
    `/?test-scramble=${encodeURIComponent(`${FIRST}|${SECOND}`)}${query}#/rooms/practice`,
  );
  await expect(page.locator('[data-part="cube-room"]')).toBeVisible();
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const turn = (page: Page) => page.locator("[data-turn]");
const panel = (page: Page) => page.locator('[data-part="cube-panel"]');
const room = (page: Page) => page.locator('[data-part="cube-room"]');
const pad = (page: Page) => page.locator('[data-part="cube-hand"]');
const review = (page: Page) => page.locator('[data-part="cube-review"]');
const tab = (page: Page, name: string) =>
  review(page).getByRole("radio", { name });
const connect = async (page: Page) => {
  await button(page, "Connect GAN i4").click();
  await expect(turn(page)).toBeVisible();
};
/** The making of scrambles waits until `let go`, or fails. */
const gate = async (page: Page) => {
  await page.addInitScript(() => {
    let open: (() => void) | undefined;
    let fail: ((error: Error) => void) | undefined;
    Object.assign(window, {
      scrambleGate: () =>
        new Promise<void>((done, refuse) => {
          open = done;
          fail = refuse;
        }),
      openGate: () => {
        Object.assign(window, { scrambleGate: undefined });
        open?.();
      },
      failGate: () => fail?.(new Error("No scramble")),
    });
  });
  const call = (name: string) =>
    page.evaluate(
      (key) => (window as unknown as Record<string, () => void>)[key]?.(),
      name,
    );
  return { open: () => call("openGate"), fail: () => call("failGate") };
};
const trace = {
  scramble: "L' B' D' F' U' R' L' B' D' F' U' R'",
  moves: "R U F D B L R U F D B L".split(" "),
  ms: 1650,
  offsets: Array.from({ length: 12 }, (_, i) => i * 150),
};
const file = (solves: unknown[]) => ({
  name: "practice.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify({ format: "cubehaus-turns-v1", solves })),
});
const upload = (page: Page) =>
  page.locator('[data-part="cube-way"] input[type="file"]');
const saved = async (download: Promise<Download>) =>
  JSON.parse(await readFile(await (await download).path(), "utf8"));

test.describe("timing by hand", () => {
  const start = async (page: Page) => {
    await fakeGan(page);
    await open(page);
    await button(page, "Time by hand").click();
    await expect(page.locator("[data-scramble]")).toBeVisible();
  };

  test("the second solve starts from its own first hold, by key", async ({
    page,
  }) => {
    await start(page);
    for (let solve = 0; solve < 3; solve += 1) {
      await page.keyboard.down("Space");
      await expect(pad(page)).toHaveAttribute("data-phase", "ready");
      await page.keyboard.up("Space");
      await expect(room(page)).toHaveAttribute("data-solving", "true");
      await page.waitForTimeout(150);
      // The stop is let go only once the result is on the screen.
      await page.keyboard.down("Space");
      await expect(button(page, "Next solve")).toBeVisible();
      await page.keyboard.up("Space");
      await button(page, "Next solve").click();
      await expect(page.locator("[data-scramble]")).toBeVisible();
      await expect(pad(page)).toContainText("0.00");
    }
  });

  for (const keys of [["Control"], ["Alt"], ["Shift"], ["Control", "KeyJ"]])
    test(`a palm on ${keys.join(" and ")} stops it, as on the timer`, async ({
      page,
    }) => {
      await start(page);
      await page.keyboard.down("Space");
      await expect(pad(page)).toHaveAttribute("data-phase", "ready");
      // A key already held as it starts does not take the others with it.
      if (keys.length > 1) await page.keyboard.down("Control");
      await page.keyboard.up("Space");
      await expect(room(page)).toHaveAttribute("data-solving", "true");
      await page.waitForTimeout(150);
      await page.keyboard.down(keys.at(-1) ?? "");
      await expect(button(page, "Next solve")).toBeVisible();
      for (const key of keys) await page.keyboard.up(key);
    });

  test("the second solve starts from its own first hold, by pointer", async ({
    page,
  }) => {
    await start(page);
    for (let solve = 0; solve < 3; solve += 1) {
      const box = await pad(page).boundingBox();
      if (!box) throw new Error("No pad");
      await page.mouse.move(box.x + box.width / 2, box.y + 60);
      await page.mouse.down();
      await expect(pad(page)).toHaveAttribute("data-phase", "ready");
      await page.mouse.up();
      await expect(room(page)).toHaveAttribute("data-solving", "true");
      await page.waitForTimeout(150);
      await page.mouse.down();
      await expect(button(page, "Next solve")).toBeVisible();
      await page.mouse.up();
      await expect(button(page, "Next solve")).toBeVisible();
      await button(page, "Next solve").click();
      await expect(page.locator("[data-scramble]")).toBeVisible();
    }
  });

  test("a hold left behind is not armed on the way back", async ({ page }) => {
    await start(page);
    await page.keyboard.down("Space");
    await expect(pad(page)).toHaveAttribute("data-phase", "ready");
    await button(page, "Smart cube").click();
    await page.keyboard.up("Space");
    await button(page, "Time by hand").click();
    await expect(pad(page)).toHaveAttribute("data-phase", "idle");
  });

  test("Enter on the pad starts and stops it, and its focus is seen", async ({
    page,
  }) => {
    await start(page);
    await page.keyboard.press("Tab");
    while (!(await pad(page).evaluate((el) => el === document.activeElement)))
      await page.keyboard.press("Tab");
    expect(
      await pad(page).evaluate((el) => getComputedStyle(el).outlineStyle),
    ).not.toBe("none");
    await page.keyboard.press("Enter");
    await expect(room(page)).toHaveAttribute("data-solving", "true");
    await page.waitForTimeout(150);
    await page.keyboard.press("Enter");
    await expect(button(page, "Next solve")).toBeVisible();
  });

  test("a click after a pointer's hold starts nothing twice", async ({
    page,
  }) => {
    await start(page);
    // A press shorter than the hold: no start, whatever click follows it.
    await pad(page).click();
    await page.waitForTimeout(100);
    await expect(room(page)).not.toHaveAttribute("data-solving", "true");
  });

  test("a late scramble is waited for by the pointer as by the keys", async ({
    page,
  }) => {
    const making = await gate(page);
    await fakeGan(page);
    await open(page);
    await button(page, "Time by hand").click();
    const box = await pad(page).boundingBox();
    if (!box) throw new Error("No pad");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(500);
    await page.mouse.up();
    await page.waitForTimeout(100);
    await expect(room(page)).not.toHaveAttribute("data-solving", "true");
    await making.open();
    await expect(page.locator("[data-scramble]")).toBeVisible();
  });

  test("nothing ticks while whole seconds are shown", async ({ page }) => {
    await page.addInitScript(() => {
      let ticks = 0;
      const every = window.setInterval.bind(window);
      const after = window.setTimeout.bind(window);
      const counted = (run: () => void) => () => {
        ticks += 1;
        run();
      };
      Object.assign(window, {
        ticks: () => ticks,
        setInterval: (run: () => void, ms: number) => every(counted(run), ms),
        setTimeout: (run: () => void, ms: number) => after(counted(run), ms),
      });
    });
    await start(page);
    await page.keyboard.down("Space");
    await expect(pad(page)).toHaveAttribute("data-phase", "ready");
    await page.keyboard.up("Space");
    await page.waitForTimeout(200);
    const ticks = () =>
      page.evaluate(() => (window as unknown as { ticks(): number }).ticks());
    const before = await ticks();
    await page.waitForTimeout(1500);
    expect((await ticks()) - before).toBeLessThan(10);
    await expect(pad(page)).toContainText("1");
  });
});

test.describe("connecting", () => {
  test("waits for the scramble, and goes on once it is there", async ({
    page,
  }) => {
    const making = await gate(page);
    const cube = await fakeGan(page, { advert: true, chooser: "wait" });
    await open(page);
    await page.keyboard.press("Enter");
    await button(page, "Connect GAN i4").dispatchEvent("click");
    await expect(panel(page)).toContainText("Start with a solved cube");
    await making.open();
    await expect(button(page, "Connect GAN i4")).toBeEnabled();
    await button(page, "Connect GAN i4").click();
    await expect(panel(page)).toContainText("Connecting…");
    await cube.choose();
    await expect(turn(page)).toHaveText("R");
  });

  test("Enter tries the scramble again where there is none", async ({
    page,
  }) => {
    const making = await gate(page);
    await fakeGan(page, { advert: true });
    await open(page);
    await making.fail();
    await expect(panel(page)).toContainText("No scramble");
    await page.keyboard.press("Enter");
    await expect(panel(page)).not.toContainText("No scramble");
    await making.open();
    await expect(button(page, "Connect GAN i4")).toBeEnabled();
    await expect(turn(page)).toHaveCount(0);
  });

  test("two presses at once open one link, and Disconnect closes it", async ({
    page,
  }) => {
    const cube = await fakeGan(page, { advert: true });
    await open(page);
    await expect(button(page, "Connect GAN i4")).toBeEnabled();
    await button(page, "Connect GAN i4").evaluate((el: HTMLElement) => {
      el.click();
      el.click();
    });
    await expect(turn(page)).toBeVisible();
    expect(await cube.links()).toBe(1);
    await page.getByRole("button", { name: /^GAN i4, battery/ }).click();
    await page.getByRole("menuitem", { name: "Disconnect" }).click();
    expect(await cube.links()).toBe(0);
  });

  test("a chooser answered after Cancel or after leaving opens nothing", async ({
    page,
  }) => {
    const cube = await fakeGan(page, { advert: true, chooser: "wait" });
    await open(page);
    await button(page, "Connect GAN i4").click();
    await cube.chooser();
    await button(page, "Cancel").click();
    await button(page, "Connect GAN i4").click();
    await cube.choose();
    await page.waitForTimeout(300);
    await expect(panel(page)).toContainText("Connecting…");
    expect(await cube.links()).toBe(0);
    await cube.choose();
    await expect(turn(page)).toHaveText("R");
    expect(await cube.links()).toBe(1);
    await cube.drop();
    await button(page, "Connect GAN i4").click();
    await cube.chooser();
    await page.evaluate(() => {
      location.hash = "#/";
    });
    await expect(room(page)).toHaveCount(0);
    await cube.choose();
    await page.waitForTimeout(300);
    expect(await cube.links()).toBe(0);
  });

  test("Cancel at the address closes the link", async ({ page }) => {
    const cube = await fakeGan(page);
    await open(page);
    await button(page, "Connect GAN i4").click();
    await expect(page.getByLabel("Cube MAC address")).toBeVisible();
    expect(await cube.links()).toBe(1);
    await button(page, "Cancel").click();
    expect(await cube.links()).toBe(0);
  });

  test("a cube that comes back unsolved is asked to be solved first", async ({
    page,
  }) => {
    const cube = await fakeGan(page, { advert: true });
    await open(page);
    await connect(page);
    await cube.turn("B L");
    await cube.drop();
    await connect(page).catch(() => {});
    const guide = page.locator('[data-part="cube-guide"]');
    await expect(guide).toHaveText("Solve the cube to begin");
    await cube.turn("L' B'");
    await expect(turn(page)).toHaveText("R");
  });

  test("a UUID beside the address never takes its place", async ({ page }) => {
    await fakeGan(page);
    await open(page);
    await button(page, "Connect GAN i4").click();
    const field = page.getByLabel("Cube MAC address");
    await field.evaluate((input, text) => {
      const data = new DataTransfer();
      data.setData("text", text);
      input.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, `UUID 6E400001-B5A3-F393-E0A9-E50E24DCCA9E, MAC: ${MAC}`);
    await expect(field).toHaveValue(MAC);
  });
});

test.describe("a practice file", () => {
  /** The file's text comes only when `read` is called. */
  const slow = async (page: Page) => {
    await page.addInitScript(() => {
      const text = File.prototype.text;
      let go: () => void = () => {};
      const waits = new Promise<void>((done) => {
        go = done;
      });
      Object.assign(window, { readFile: () => go() });
      File.prototype.text = async function (this: File) {
        await waits;
        return text.call(this);
      };
    });
    return () =>
      page.evaluate(() =>
        (window as unknown as { readFile(): void }).readFile(),
      );
  };

  test("read late, it does not cover a cube already connected", async ({
    page,
  }) => {
    const read = await slow(page);
    const cube = await fakeGan(page, { advert: true });
    await open(page);
    await upload(page).setInputFiles(file([trace]));
    await connect(page);
    await read();
    await page.waitForTimeout(500);
    await expect(room(page)).toHaveAttribute("data-view", "live");
    await cube.turn(`${FIRST} D'`);
    await expect(page.locator('[data-part="cube-running"]')).toBeVisible();
    await cube.turn(FIRST_SOLVED.split(" ").slice(1).join(" "));
    await tab(page, "Session").click();
    await expect(review(page).locator("li").first()).toContainText("1");
  });

  test("read late, it does not take the address field away", async ({
    page,
  }) => {
    const read = await slow(page);
    await fakeGan(page);
    await open(page);
    await upload(page).setInputFiles(file([trace]));
    await button(page, "Connect GAN i4").click();
    await read();
    await page.waitForTimeout(500);
    await expect(page.getByLabel("Cube MAC address")).toBeVisible();
  });
});

test.describe("a result", () => {
  const solved = async (page: Page) => {
    const cube = await fakeGan(page, { advert: true });
    await open(page);
    await connect(page);
    await cube.turn(FIRST);
    // Turns come a fifth of a second apart on the cube's clock and on the wall's.
    for (const move of FIRST_SOLVED.replace("F2", "F F").split(" ")) {
      await cube.turn(move, 200);
      await page.waitForTimeout(150);
    }
    await expect(button(page, "Next solve")).toBeVisible();
    return cube;
  };

  test("a cube lost on it is said, and the result stays", async ({ page }) => {
    const cube = await solved(page);
    await cube.drop();
    await expect(
      page.getByRole("button", { name: /^GAN i4, battery/ }),
    ).toHaveCount(0);
    await expect(page.locator('[data-part="cube-facts"]')).toBeVisible();
    await button(page, "Next solve").click();
    await expect(panel(page)).toContainText("Cube disconnected");
  });

  test("the next scramble is another one", async ({ page }) => {
    await solved(page);
    await button(page, "Next solve").click();
    await expect(turn(page)).toHaveText("L");
    await expect(page.locator("[data-scramble]")).toHaveText(SECOND);
  });

  test("+2 is kept with the solve and beside its raw time", async ({
    page,
  }) => {
    await solved(page);
    await tab(page, "Session").click();
    const plain = page.waitForEvent("download");
    await button(page, "Save practice").click();
    const [before] = (await saved(plain)).solves;
    expect(before.scramble).toBe(FIRST);
    expect(before.moves).toEqual(["D'", "L", "F", "F", "U'", "R'"]);
    expect(before.offsets[0]).toBe(0);
    expect(before.offsets.at(-1)).toBe(before.ms);
    await button(page, "+2").click();
    const late = page.waitForEvent("download");
    await button(page, "Save practice").click();
    expect((await saved(late)).solves).toEqual([{ ...before, plus2: true }]);
  });

  test("the time is said once it is final, and with its penalty", async ({
    page,
  }) => {
    await solved(page);
    const shown = await page.locator("[data-clock]").textContent();
    const said = page.locator('[data-part="cube-said"]');
    await expect(said).toHaveAttribute("role", "status");
    await expect(said).toHaveText(`Time ${shown}`);
    await button(page, "+2").click();
    await expect(said).toHaveText(
      `Time ${await page.locator("[data-clock]").textContent()}, with +2`,
    );
  });

  test("whether the session is saved outlives a change of view", async ({
    page,
  }) => {
    await solved(page);
    await tab(page, "Session").click();
    let downloads = 0;
    page.on("download", () => {
      downloads += 1;
    });
    await button(page, "Save practice").evaluate((el: HTMLElement) => {
      el.click();
      el.click();
    });
    await expect(review(page)).toContainText("Saved to a file");
    await page.waitForTimeout(300);
    expect(downloads).toBe(1);
    await tab(page, "Rhythm").click();
    await tab(page, "Session").click();
    await expect(review(page)).toContainText("Saved to a file");
  });

  test("a press beside the open menu closes it and does nothing else", async ({
    page,
  }) => {
    await solved(page);
    const menu = page.getByRole("menu");
    const more = page.getByRole("button", { name: /^GAN i4, battery/ });
    await more.click();
    await expect(menu).toBeVisible();
    await page
      .locator('[data-part="cube-result"]')
      .click({ position: { x: 5, y: 60 } });
    await expect(menu).toHaveCount(0);
    await expect(button(page, "Next solve")).toBeVisible();
    await more.click();
    await button(page, "+2").click();
    await expect(button(page, "+2")).toHaveAttribute("aria-pressed", "false");
    // The one after it is a press like any other.
    await button(page, "+2").click();
    await expect(button(page, "+2")).toHaveAttribute("aria-pressed", "true");
  });

  test("the keys work from a row that a pointer or Tab left the focus on", async ({
    page,
  }) => {
    await solved(page);
    await review(page)
      .getByRole("button", { name: /Scramble/ })
      .click();
    await page.keyboard.press("ArrowRight");
    await expect(review(page)).toHaveAttribute("data-view", "rhythm");
    await page.keyboard.press("ArrowLeft");
    // A row reached by Tab keeps Enter for itself; the arrows are still the views'.
    const row = review(page).getByRole("button", { name: /Scramble/ });
    await row.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(row).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowRight");
    await expect(review(page)).toHaveAttribute("data-view", "rhythm");
  });
});

test("a chooser closed on a retry keeps the log of the last connection", async ({
  page,
}) => {
  const cube = await fakeGan(page, { advert: true, chooser: "wait" });
  await open(page);
  await button(page, "More").click();
  await page.getByRole("menuitemcheckbox", { name: "Packet log" }).click();
  await page.keyboard.press("Escape");
  await button(page, "Connect GAN i4").click();
  await cube.choose();
  await expect(turn(page)).toBeVisible();
  await cube.turn("R U");
  await page.getByRole("button", { name: /^GAN i4, battery/ }).click();
  await page.getByRole("menuitem", { name: "Disconnect" }).click();
  await button(page, "Connect GAN i4").click();
  await cube.choose(false);
  await expect(panel(page)).toContainText("No cube chosen");
  await button(page, "More").click();
  const log = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save log" }).click();
  const { addressSource, packets } = await saved(log);
  expect(addressSource).toBe("advert");
  // Three questions, the answers to two, two turns.
  expect(packets.length).toBeGreaterThanOrEqual(6);
  expect(JSON.stringify(packets)).not.toContain(MAC);
});

for (const type of ["1", "1.35"])
  test(`Russian rows stay whole at 320, letters at ${type}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await fakeGan(page);
    await open(page, `&state=session&lang=ru&type=${type}`);
    const together = {
      scramble: "L' B' D' F' U' R' L' B' D' F' U' R'",
      moves: trace.moves,
      offsets: [0, 150, 300, 305, 450, 600, 1700, 1850, 2000, 2150, 2300, 2450],
      ms: 2450,
    };
    await upload(page).setInputFiles(file([trace, together]));
    for (const name of ["Сессия", "Ритм", "Этапы"]) {
      await tab(page, name).click();
      const bad = await review(page).evaluate((plate) => {
        const wrong: string[] = [];
        for (const row of plate.querySelectorAll<HTMLElement>(
          '[data-part="cube-row"]',
        )) {
          const cells = [...row.children].filter(
            (cell) => cell.textContent !== "" || cell.matches("svg"),
          );
          let edge = row.getBoundingClientRect().left;
          for (const cell of cells) {
            const words = document.createRange();
            words.selectNodeContents(cell);
            const box = cell.matches("svg")
              ? cell.getBoundingClientRect()
              : words.getBoundingClientRect();
            if (box.left < edge - 1 || box.width < 4)
              wrong.push(`${row.textContent}: ${cell.textContent}`);
            edge = box.right;
          }
          if (edge > row.getBoundingClientRect().right + 1)
            wrong.push(`${row.textContent}: past the edge`);
        }
        return wrong;
      });
      expect(bad).toEqual([]);
    }
  });
