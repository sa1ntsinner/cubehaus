import type { Route } from "@playwright/test";
import { expect, test } from "./fixtures";

// Ask AI talks to the provider the person set up, with their own key. Here the provider
// is a stand-in that answers the way the real APIs stream; no real key, no real request.
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "POST, OPTIONS",
};
const sse = (events: object[]) =>
  events
    .map((event) => `event: x\ndata: ${JSON.stringify(event)}\n\n`)
    .join("");
const claudeAnswer = sse([
  { type: "message_start", message: { id: "msg_1" } },
  {
    type: "content_block_delta",
    index: 0,
    delta: { type: "text_delta", text: "Your evenings are 0.32 faster, " },
  },
  {
    type: "content_block_delta",
    index: 0,
    delta: { type: "text_delta", text: "13.36 against 13.68." },
  },
  { type: "message_delta", delta: { stop_reason: "end_turn" } },
  { type: "message_stop" },
]);

test("Ask AI sends the summary to the person's own provider only when asked, and the key can be removed", async ({
  page,
}) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname))
      outside.push(`${request.method()} ${url.origin}${url.pathname}`);
  });
  const asked: { headers: Record<string, string>; body: string }[] = [];
  let status = 200;
  await page.route("https://api.anthropic.com/**", async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: cors });
    asked.push({
      headers: request.headers(),
      body: request.postData() ?? "",
    });
    return status === 200
      ? route.fulfill({
          status,
          headers: { ...cors, "content-type": "text/event-stream" },
          body: claudeAnswer,
        })
      : route.fulfill({
          status,
          headers: { ...cors, "content-type": "application/json" },
          body: JSON.stringify({
            type: "error",
            error: {
              type: "authentication_error",
              message: "invalid x-api-key",
            },
          }),
        });
  });

  await page.goto("/?state=progress-coach#/progress");
  const box = page.locator('[data-part="progress-ask"]');
  // Nothing is set up: one quiet word, and no field.
  await expect(box).toHaveAttribute("data-state", "off");
  await box.locator('[data-action="ask-setup"]').click();

  // The set-up says where the key is kept and shows what would be sent, before anything is.
  await expect(box).toHaveAttribute("data-state", "setup");
  await expect(box.locator('[data-part="ask-model"]')).toHaveValue(
    "claude-opus-5-5",
  );
  await expect(box.locator('[data-part="ask-note"]').first()).toContainText(
    "stays in this browser's storage on this device",
  );
  await expect(box.locator('[data-part="ask-note"]').nth(1)).toContainText(
    "to api.anthropic.com, and to nobody else",
  );
  const summary =
    (await box.locator('[data-part="ask-summary"]').textContent()) ?? "";
  expect(summary).toContain("Summary of one speedcuber's own solves");
  expect(summary).toContain("Findings that passed a statistical test");
  const save = box.locator('[data-action="ask-save"]');
  await expect(save).toBeDisabled();
  await box.locator('[data-part="ask-key"]').fill("sk-test-not-a-real-key");
  await save.click();
  await expect(box).toHaveAttribute("data-state", "on");
  expect(outside).toEqual([]);

  // A question drawn from the person's own findings; the answer is plain text.
  const questions = box.locator('[data-action="ask-question"]');
  await expect(questions).toHaveCount(3);
  await questions.first().click();
  await expect(box.locator('[data-part="ask-said"]')).toHaveText(
    "Your evenings are 0.32 faster, 13.36 against 13.68.",
  );
  expect(asked).toHaveLength(1);
  expect(asked[0]?.headers["x-api-key"]).toBe("sk-test-not-a-real-key");
  expect(asked[0]?.headers["anthropic-dangerous-direct-browser-access"]).toBe(
    "true",
  );
  expect(asked[0]?.headers.cookie).toBeUndefined();
  expect(asked[0]?.headers.referer).toBeUndefined();
  const sent = JSON.parse(asked[0]?.body ?? "{}");
  expect(sent.model).toBe("claude-opus-5-5");
  expect(sent.stream).toBe(true);
  expect(sent.system).toContain("Use only figures that appear in it");
  // Exactly the question and the summary that was shown.
  expect(sent.messages).toHaveLength(1);
  expect(sent.messages[0].content).toBe(
    `Question: ${await box.locator('[data-part="ask-asked"]').textContent()}\n\n${summary}`,
  );
  expect(outside.every((each) => each.includes("api.anthropic.com"))).toBe(
    true,
  );

  // The answer is still there after a reload; a typed question works the same way.
  await page.reload();
  await expect(box.locator('[data-part="ask-said"]')).toHaveText(
    "Your evenings are 0.32 faster, 13.36 against 13.68.",
  );
  // A key the provider refuses is said plainly, with the provider's own words.
  status = 401;
  await box.locator('[data-part="ask-field"]').fill("How steady am I?");
  await box.locator('[data-part="ask-field"]').press("Enter");
  await expect(box.locator('[data-part="ask-failure"]')).toHaveText(
    "The provider did not accept this key. invalid x-api-key",
  );
  // Typing T in the field does not close Progress.
  await box.locator('[data-part="ask-field"]').press("t");
  await expect(page.locator('main[data-part="progress"]')).toBeVisible();

  // The page may reach the two providers and nothing else.
  expect(
    await page.evaluate(() =>
      fetch("https://example.org/v1/messages", { method: "POST" }).then(
        () => "sent",
        () => "blocked",
      ),
    ),
  ).toBe("blocked");

  // Removing the key removes everything kept for Ask AI.
  await box.locator('[data-action="ask-setup"]').click();
  await expect(box.locator('[data-part="ask-note"]').first()).toContainText(
    "A key is kept.",
  );
  await box.locator('[data-action="ask-remove"]').click();
  await expect(box).toHaveAttribute("data-state", "off");
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith("cubehaus.ai")),
    ),
  ).toEqual([]);
});

test("an OpenAI-compatible provider is asked the same way, in Russian", async ({
  page,
}) => {
  const asked: { headers: Record<string, string>; body: string }[] = [];
  await page.route("https://api.openai.com/**", async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: cors });
    asked.push({ headers: request.headers(), body: request.postData() ?? "" });
    return route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "text/event-stream" },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: "Около 5 сборок." } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await page.goto("/?state=progress-coach&lang=ru#/progress");
  const box = page.locator('[data-part="progress-ask"]');
  await box.locator('[data-action="ask-setup"]').click();
  await box
    .locator('[data-action="ask-provider"][data-value="openai"]')
    .click();
  // The web has one address for it; a custom one is the desktop app's.
  await expect(box.locator('[data-part="ask-address"]')).toHaveCount(0);
  await expect(box.locator('[data-part="ask-note"]').nth(1)).toContainText(
    "на api.openai.com, и больше никому",
  );
  await box.locator('[data-part="ask-key"]').fill("sk-test-not-a-real-key");
  // No model is guessed for another provider: it has to be named.
  await expect(box.locator('[data-action="ask-save"]')).toBeDisabled();
  await box.locator('[data-part="ask-model"]').fill("their-model");
  await box.locator('[data-action="ask-save"]').click();
  await box.locator('[data-part="ask-field"]').fill("Сколько мне разминаться?");
  await box.locator('[data-action="ask-send"]').click();
  await expect(box.locator('[data-part="ask-said"]')).toHaveText(
    "Около 5 сборок.",
  );
  expect(asked[0]?.headers.authorization).toBe("Bearer sk-test-not-a-real-key");
  const sent = JSON.parse(asked[0]?.body ?? "{}");
  expect(sent.model).toBe("their-model");
  expect(sent.messages[0].content).toContain("Answer in Russian.");
  expect(sent.messages[1].content).toContain(
    "Question: Сколько мне разминаться?",
  );
});
