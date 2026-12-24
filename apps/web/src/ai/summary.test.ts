import { coach } from "@cubehaus/coach/history";
import { expect, test } from "vitest";
import { dailyMedians, dailyTotals } from "../day";
import { personalBests } from "../event-solves";
import { progressDetails } from "../progress-data";
import { progressViews } from "../progress-views";
import type { ProgressModel } from "../progress-worker";
import { history } from "../testing/coach-history";
import {
  forgetAll,
  readConfig,
  readKey,
  writeConfig,
  writeKey,
} from "./settings";
import { buildSummary, systemPrompt, userMessage } from "./summary";

function model(): ProgressModel {
  const made = history(41, {
    days: 100,
    planted: { hours: { from: 17, to: 22, ms: -450 } },
  });
  const details = progressDetails(made, made.now, { timeZone: "UTC" });
  const views = progressViews(made.values, made.startedAt, {
    kind: "time",
    now: made.now,
    period: "all",
    timeZone: "UTC",
  });
  const recent = dailyMedians(made.startedAt, made.values, made.now, 90, "UTC");
  return {
    key: "k",
    event: "333",
    count: made.values.length,
    current: Object.fromEntries(
      details.windows.map(({ name, series }) => [name, series.at(-1)]),
    ),
    trend: null,
    series: [],
    records: personalBests(made, "333"),
    beaten: [],
    drills: false,
    days: details.days,
    practice: details.practice,
    today: details.today,
    totals: dailyTotals(made.startedAt, made.values, "UTC"),
    recent,
    views,
    coach: coach(
      { ...made, recent },
      { now: made.now, from: 0, timeZone: "UTC" },
    ),
  };
}

test("what is sent is a page of aggregates and findings, and no solve rows", () => {
  const made = model();
  const summary = buildSummary(made);
  expect(summary).toContain("Event: 3×3");
  expect(summary).toContain(`Solves counted: ${made.count}`);
  expect(summary).toMatch(
    /Current averages: ao5 \d+\.\d\d, ao12 \d+\.\d\d, ao100 /,
  );
  expect(summary).toMatch(
    /Personal bests: single \d+\.\d\d \(\d{4}-\d\d-\d\d\)/,
  );
  expect(summary).toContain("Mean by hour of day (solves):");
  expect(summary).toContain("Mean by weekday (solves): Mon ");
  expect(summary).toContain("- Evenings (17:00–22:00) are your fastest hours:");
  expect(summary).toContain("Tested and not found");
  // Thousands of solves stay a page: nothing grows with the history.
  expect(made.count).toBeGreaterThan(3000);
  expect(summary.length).toBeLessThan(4000);
  expect(summary).not.toMatch(/scramble|comment|session/i);
});

test("the model is told to answer from the summary alone, in the app's language", () => {
  expect(systemPrompt("en")).toContain("Use only figures that appear in it");
  expect(systemPrompt("en")).toContain("Answer in English.");
  expect(systemPrompt("ru")).toContain("Answer in Russian.");
  expect(userMessage("  When?  ", "S")).toBe("Question: When?\n\nS");
});

test("the settings and the key are kept in this browser only, and removed whole", () => {
  const held = new Map<string, string>();
  const storage = {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  } as unknown as Storage;
  expect(readConfig(storage)).toBeNull();
  writeConfig(
    { provider: "openai", model: "m", baseUrl: "https://example.test/v1" },
    storage,
  );
  writeKey("openai", "sk-test", storage);
  // On the web a custom address is not kept: the page can reach one host only.
  expect(readConfig(storage)).toEqual({
    provider: "openai",
    model: "m",
    baseUrl: "https://api.openai.com/v1",
  });
  expect(readKey("openai", storage)).toBe("sk-test");
  expect([...held.keys()].sort()).toEqual([
    "cubehaus.ai",
    "cubehaus.ai.key.openai",
  ]);
  forgetAll(storage);
  expect(held.size).toBe(0);
  held.set("cubehaus.ai", "{broken");
  expect(readConfig(storage)).toBeNull();
});
