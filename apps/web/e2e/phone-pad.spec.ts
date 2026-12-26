import { expect, test } from "@playwright/test";
import { tourSeen } from "./helpers";

const worker =
  process.env.PAD_TEST_ORIGIN ??
  `http://127.0.0.1:${Number(process.env.PW_PORT ?? 4173) + 1}`;
const time = 'main > output[data-part="time"]';

test("a paired phone times the solve and adds +2 after a delayed stop", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Uses Chromium touch input");
  const computer = await browser.newContext();
  await tourSeen(computer);
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const host = await computer.newPage();
    const pad = await phone.newPage();
    let releaseStop: (() => void) | undefined;
    let disconnect: (() => void) | undefined;
    let connections = 0;
    await pad.routeWebSocket(/\/api\/pad\/.*\/phone(?:\?.*)?$/, (route) => {
      connections++;
      disconnect = () => route.close({ code: 1012 });
      const server = route.connectToServer();
      route.onMessage((message) => {
        if (
          typeof message === "string" &&
          JSON.parse(message).type === "stop"
        ) {
          releaseStop = () => server.send(message);
        } else server.send(message);
      });
    });
    await host.goto(`${worker}/#/settings/timer`);
    await host.locator('[data-action="phone-pad-toggle"]').click();
    const codeLink = host.locator('[data-part="pairing-code"]');
    await expect(codeLink).toHaveAttribute(
      "href",
      /^https:\/\/cubehaus\.app\/pad#[A-Z2-9]{6}$/,
    );
    const code = (await codeLink.getAttribute("href"))?.split("#")[1];
    await pad.goto(`${worker}/pad#${code}`);
    await expect(host.locator('[data-setting="phone-pad-status"]')).toHaveText(
      "Connected",
    );
    await host.locator('[data-action="settings-close"]').click();
    const phoneTimer = pad.locator('[data-part="phone-pad"]');
    const hostTimer = host.locator("main[data-phase]");
    await expect(phoneTimer).toHaveAttribute("data-configured", "true");

    const cdp = await phone.newCDPSession(pad);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      x = 195,
      y = 422,
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });
    await touch("touchStart");
    await touch("touchEnd");
    await expect(phoneTimer).toHaveAttribute("data-phase", "inspecting");
    await expect(hostTimer).toHaveAttribute("data-phase", "inspecting");
    await touch("touchStart");
    await expect(phoneTimer).toHaveAttribute("data-phase", "ready");
    await touch("touchEnd");
    await expect(hostTimer).toHaveAttribute("data-phase", "running");
    await expect(host.locator(time)).toHaveText("0");
    await pad.waitForTimeout(180);
    await touch("touchStart");
    await touch("touchEnd");
    const phoneTime = pad.locator(time);
    await expect(phoneTime).toHaveAttribute("data-penalty", "ok");
    const result = await phoneTime.textContent();
    // Let the computer run more than a second beyond the phone's stop.
    await expect(host.locator(time)).not.toHaveText("0");
    await expect(hostTimer).toHaveAttribute("data-phase", "running");
    expect(releaseStop).toBeDefined();
    releaseStop?.();
    await expect(host.locator(time)).toHaveText(result ?? "");
    const row = host.locator('[data-part="solves"] > li[data-solve-id]');
    await expect(row).toHaveCount(1);

    expect(disconnect).toBeDefined();
    disconnect?.();
    await expect.poll(() => connections).toBe(2);
    await expect(phoneTimer).toHaveAttribute("data-configured", "true");
    await expect(row).toHaveCount(1);

    await touch("touchStart");
    await touch("touchMove", 230);
    await touch("touchMove", 290);
    await touch("touchEnd");
    await expect(phoneTime).toHaveAttribute("data-penalty", "plus2");
    await expect(row).toHaveAttribute("data-penalty", "plus2");
    await expect(host.locator(time)).toHaveText(
      (await phoneTime.textContent()) ?? "",
    );
    // DNF, then +2 on it, then DNF again: the phone and the computer say the same.
    const swipe = async (x: number, y: number) => {
      const from = { x: 195, y: 400 };
      await touch("touchStart", from.x, from.y);
      await touch("touchMove", from.x + x / 2, from.y + y / 2);
      await touch("touchMove", from.x + x, from.y + y);
      await touch("touchEnd", from.x + x, from.y + y);
    };
    for (const [x, y, penalty] of [
      [0, 95, "dnf"],
      [95, 0, "plus2"],
      [0, 95, "dnf"],
    ] as const) {
      await swipe(x, y);
      await expect(phoneTime).toHaveAttribute("data-penalty", penalty);
      await expect(row).toHaveAttribute("data-penalty", penalty);
    }
  } finally {
    await phone.close();
    await computer.close();
  }
});

test("a code that has ended stays in the field with why", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "One engine is enough");
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const pad = await phone.newPage();
    // The worker refuses a code it no longer knows (PAD_EXPIRED).
    await pad.routeWebSocket(/\/api\/pad\/.*\/phone(?:\?.*)?$/, (route) =>
      route.close({ code: 4000 }),
    );
    const field = pad.getByLabel("Code");
    const why = pad.locator('[data-part="pad-refused"]');
    await pad.goto(`${worker}/pad#ABCDEF`);
    await expect(why).toHaveText(
      "This code has expired. The computer has a new one.",
    );
    await expect(field).toHaveValue("ABCDEF");
    await field.fill("ABCDEG");
    await expect(why).toHaveCount(0);

    await pad.goto(`${worker}/pad#OLD1`);
    await pad.reload();
    await expect(field).toHaveValue("OLD1");
    await expect(why).toHaveText(
      "No computer has this code. Check it on the computer.",
    );
    await expect(pad.getByRole("button", { name: "Connect" })).toBeDisabled();
  } finally {
    await phone.close();
  }
});

test("a code nobody answers says so after 10 s and can be tried again", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "One engine is enough");
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const pad = await phone.newPage();
    await pad.clock.install();
    // The socket opens and nothing ever answers.
    let connections = 0;
    await pad.routeWebSocket(/\/api\/pad\/.*\/phone(?:\?.*)?$/, () => {
      connections++;
    });
    await pad.goto(`${worker}/pad#ABCDEF`);
    const message = pad.locator('[data-part="pad-message"]');
    await expect(message).toHaveText("Connecting…");
    await pad.clock.runFor(10_000);
    await expect(message).toContainText(
      "No answer. Check the internet and the code.",
    );
    const before = connections;
    await pad.locator('[data-action="pad-retry"]').click();
    await expect(message).toHaveText("Connecting…");
    await expect.poll(() => connections).toBeGreaterThan(before);
  } finally {
    await phone.close();
  }
});

test("the pairing survives a desktop reload, says who refused, and ends cleanly", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Uses Chromium touch input");
  const computer = await browser.newContext();
  await tourSeen(computer);
  const phoneContext = () =>
    browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      locale: "en-US",
    });
  const phone = await phoneContext();
  const other = await phoneContext();
  try {
    const host = await computer.newPage();
    const pad = await phone.newPage();
    await host.goto(`${worker}/#/settings/timer`);
    await host.locator('[data-action="phone-pad-toggle"]').click();
    const codeLink = host.locator('[data-part="pairing-code"]');
    const code = (await codeLink.getAttribute("href"))?.split("#")[1];
    await pad.goto(`${worker}/pad#${code}`);
    const status = host.locator('[data-setting="phone-pad-status"]');
    await expect(status).toHaveText("Connected");
    await host.locator('[data-action="settings-close"]').click();
    const line = host.locator('[data-device="phone-pad"]');
    // Connected is how it should be: the timer says nothing about it.
    await expect(host.locator("main[data-phase]")).toHaveAttribute(
      "data-phase",
      "idle",
    );
    await expect(line).toHaveCount(0);
    const message = pad.locator('[data-part="pad-message"]');
    await expect(message).toHaveText("Connected");

    // The phone's hold shows on the computer as the keyboard's does: holding, then ready.
    const cdp = await phone.newCDPSession(pad);
    const touch = (type: "touchStart" | "touchEnd") =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x: 195, y: 422 }],
      });
    const hostTimer = host.locator("main[data-phase]");
    await touch("touchStart");
    await touch("touchEnd");
    await expect(hostTimer).toHaveAttribute("data-phase", "inspecting");
    await touch("touchStart");
    await expect(hostTimer).toHaveAttribute("data-phase", "ready");
    await touch("touchEnd");
    await expect(hostTimer).toHaveAttribute("data-phase", "running");
    await pad.waitForTimeout(300);
    await touch("touchStart");
    await touch("touchEnd");
    await expect(host.locator("li[data-solve-id]")).toHaveCount(1);

    // A reload keeps the same code on both sides, with nothing to do.
    await host.reload();
    await expect(line).toHaveCount(0);
    // After a solve the phone shows its time, not that it is connected.
    await expect(pad.locator('[data-part="phone-pad"]')).toHaveAttribute(
      "data-link",
      "connected",
    );
    await expect(message).toHaveCount(0);

    // Another phone cannot take a code in use; a code nobody opened says so.
    const second = await other.newPage();
    const why = second.locator('[data-part="pad-refused"]');
    await second.goto(`${worker}/pad#${code}`);
    await expect(why).toHaveText("This code is in use on another phone.");
    await second.goto(`${worker}/pad#ZZZZZZ`);
    await expect(why).toHaveText(
      "No computer has this code. Check it on the computer.",
    );

    // The phone disconnects: it lands on an empty code field, the computer can pair again.
    await pad.locator('[data-action="pad-disconnect"]').tap();
    await expect(pad.locator('[data-part="pad-refused"]')).toHaveText(
      "Disconnected. Enter a code to connect again.",
    );
    await expect(pad.getByLabel("Code")).toHaveValue("");
    await expect(line).toHaveText("Phone as a button: The phone disconnected");
    await second.goto(`${worker}/pad#${code}`);
    await expect(second.locator('[data-part="pad-message"]')).toHaveText(
      "Connected",
    );

    // The computer disconnects: the phone hears that the code ended.
    await host.evaluate(() => {
      location.hash = "/settings/timer";
    });
    await host.locator('[data-action="phone-pad-toggle"]').click();
    await expect(why).toHaveText(
      "The computer ended the connection. Enter a new code to connect again.",
    );
  } finally {
    await other.close();
    await phone.close();
    await computer.close();
  }
});

test("the pad speaks the phone's language", async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "One engine is enough");
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: "ru-RU",
  });
  try {
    const pad = await phone.newPage();
    await pad.goto(`${worker}/pad`);
    await expect(pad.getByRole("heading")).toHaveText("Телефон как кнопка");
    await expect(pad.locator("html")).toHaveAttribute("lang", "ru");
    await pad.getByRole("button", { name: "English" }).click();
    await expect(pad.getByRole("heading")).toHaveText("Phone as a button");
    await pad.reload();
    await expect(pad.getByRole("heading")).toHaveText("Phone as a button");
  } finally {
    await phone.close();
  }
});
