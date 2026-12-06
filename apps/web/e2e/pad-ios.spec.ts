import { expect, test } from "@playwright/test";
import { tourSeen } from "./helpers";

const worker =
  process.env.PAD_TEST_ORIGIN ??
  `http://127.0.0.1:${Number(process.env.PW_PORT ?? 4173) + 1}`;

// Named for the WebKit project too: the first tap on Connect, straight from the code
// field with the keyboard up, must connect (a Back entry taken on blur once undid it).
test("one tap on Connect after typing the code connects the phone", async ({
  browser,
}) => {
  const computer = await browser.newContext();
  await tourSeen(computer);
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: "en-US",
  });
  try {
    const host = await computer.newPage();
    await host.goto(`${worker}/#/settings/timer`);
    await host.locator('[data-action="phone-pad-toggle"]').click();
    const code = (
      await host.locator('[data-part="pairing-code"]').getAttribute("href")
    )?.split("#")[1];
    const pad = await phone.newPage();
    await pad.goto(`${worker}/pad`);
    const field = pad.getByLabel("Code");
    await field.tap();
    await pad.keyboard.type(code ?? "");
    await pad.getByRole("button", { name: "Connect" }).tap();
    await expect(pad.locator('[data-part="pad-message"]')).toHaveText(
      "Connected",
    );
    await expect(pad).toHaveURL(new RegExp(`#${code}$`));
  } finally {
    await phone.close();
    await computer.close();
  }
});
