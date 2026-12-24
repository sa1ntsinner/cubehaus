import type { CoachInsight } from "@cubehaus/coach/history";
import { eventInfo } from "@cubehaus/core";
import { coachLine, coachWords } from "../coach-text";
import type { ProgressModel } from "../progress-worker";

/**
 * What Ask AI sends: a page of aggregates built from what Progress already counted, and
 * the analyser's findings. No solve rows, no scrambles, no comments, no session names,
 * no account: the person reads exactly this text before the first question is sent.
 * Always in English, the language the figures' names are in; the answer's language is
 * asked for apart.
 */

const seconds = (ms: number) => (ms / 1000).toFixed(2);
const signed = (ms: number) => `${ms < 0 ? "-" : "+"}${seconds(Math.abs(ms))}`;
const day = (at: number) => new Date(at).toISOString().slice(0, 10);
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Every kind of finding the analyser tests for, so "not found" can be said. */
const tested: Record<CoachInsight["kind"], string> = {
  hours: "a fastest or slowest part of the day",
  weekday: "a fastest or slowest weekday",
  warm: "a warm-up at the start of a sitting",
  fatigue: "slowing down late in a long sitting",
  gap: "an effect of days off before practice",
  streak: "an effect of many days in a row",
  after:
    "a slower or faster solve right after a DNF, a +2, a bad solve or a best single",
  steady: "a change in consistency",
  pace: "a falling daily median",
  slower: "a rising daily median",
  plateau: "a daily median that holds still",
  outliers: "a material cost of the slowest solves",
  rate: "a change in the DNF or +2 rate",
  inspection: "an effect of inspection time, with the cross length taken out",
  cross: "a cost per move of the shortest cross above a planned cross",
  splits: "a split phase that stopped improving",
};

export function buildSummary(model: ProgressModel): string {
  const lines: string[] = [];
  const info = eventInfo(model.event);
  const { views, coach } = model;
  lines.push(
    "Summary of one speedcuber's own solves (aggregates only; times in seconds).",
    `Event: ${info.label}`,
    `Solves counted: ${model.count}${
      model.drills
        ? " (made on practice scrambles, not full solves; the personal bests below are of full solves)"
        : ""
    }`,
  );
  // The latest single is one solve, not an average: the bests below carry the single.
  const averages = Object.entries(model.current)
    .filter(([name, value]) => name !== "single" && Number.isFinite(value))
    .map(([name, value]) => `${name} ${seconds(value as number)}`);
  if (averages.length) lines.push(`Current averages: ${averages.join(", ")}`);
  if (model.trend?.comparisons.length)
    lines.push(
      `Change of ${model.trend.name}: ${model.trend.comparisons
        .map(
          ({ key, delta }) =>
            `${signed(delta)} ${key === "best" ? "against its best" : key === 30 ? "in 30 days" : "in a year"}`,
        )
        .join(", ")}`,
    );
  if (model.records.length)
    lines.push(
      `Personal bests: ${model.records
        .map(({ name, value, at }) => `${name} ${seconds(value)} (${day(at)})`)
        .join(", ")}`,
    );
  if (coach?.levelMs)
    lines.push(
      `Typical solve now (median of the latest 300): ${seconds(coach.levelMs)}`,
    );
  const { practice } = model;
  lines.push(
    `Practice: ${practice.activeDays} days with solves${
      practice.currentRun ? `, ${practice.currentRun.days} in a row now` : ""
    }${practice.longestRun ? `, longest run ${practice.longestRun.days}` : ""}${
      practice.longestBreak
        ? `, longest break ${practice.longestBreak.days} days`
        : ""
    }`,
  );

  const period =
    views.period === "all" ? "all time" : `the last ${views.period} days`;
  lines.push("", `Habits below are counted over ${period}.`);
  if (coach)
    lines.push(
      `Solves in that period: ${coach.solves}, in ${coach.sittings} sittings (a sitting ends at a 20-minute pause).`,
    );
  const { spread } = views;
  if (spread)
    lines.push(
      `Distribution: median ${seconds(spread.median)}, mean ${seconds(spread.mean)}, DNF ${(
        (spread.dnf / Math.max(1, spread.count + spread.dnf)) * 100
      ).toFixed(1)}%`,
    );
  if (views.steady) {
    const last = views.steady.points.at(-1);
    if (last)
      lines.push(
        `Standard deviation of the last ${views.steady.window} solves: ${seconds(last.value)}`,
      );
  }
  if (views.hours?.some((slot) => slot.mean !== null))
    lines.push(
      `Mean by hour of day (solves): ${views.hours
        .map((slot, hour) =>
          slot.mean === null
            ? null
            : `${hour}h ${seconds(slot.mean)} (${slot.count})`,
        )
        .filter(Boolean)
        .join(", ")}`,
    );
  if (views.weekdays?.some((slot) => slot.mean !== null))
    lines.push(
      `Mean by weekday (solves): ${views.weekdays
        .map((slot, index) =>
          slot.mean === null
            ? null
            : `${weekdays[index]} ${seconds(slot.mean)} (${slot.count})`,
        )
        .filter(Boolean)
        .join(", ")}`,
    );
  if (views.warm)
    lines.push(
      `Solve number in a sitting against the sitting's median, over ${views.warm.sittings} sittings: ${views.warm.points
        .slice(0, 15)
        .map((point, index) => `${index + 1}: ${signed(point.delta)}`)
        .join(", ")}`,
    );
  const weeks = weekly(model.recent);
  if (weeks.length > 1)
    lines.push(
      `Median of daily medians by week, oldest first (last 90 days): ${weeks
        .map(seconds)
        .join(", ")}`,
    );

  lines.push("");
  if (!coach || coach.state === "few")
    lines.push("Findings: too few solves for any statistical test.");
  else {
    lines.push(
      "Findings that passed a statistical test (p < 0.002 after correction, effect at least 1.5% of the solve time; habits tested on sittings or days against the person's level at that date):",
    );
    if (coach.insights.length === 0) lines.push("- none");
    const words = coachWords.en;
    const format = { time: seconds, count: (n: number) => String(n) };
    for (const found of coach.insights)
      lines.push(`- ${coachLine(words.insight(found, format))}`);
    const found = new Set(coach.insights.map((each) => each.kind));
    const missing = (Object.keys(tested) as CoachInsight["kind"][])
      .filter((kind) => !found.has(kind))
      .map((kind) => tested[kind]);
    if (missing.length)
      lines.push(
        `Tested and not found (no effect clear of noise, or too little data): ${missing.join("; ")}.`,
      );
  }
  return lines.join("\n");
}

/** The median of each calendar week's daily medians, oldest first. */
function weekly(recent: ProgressModel["recent"]): number[] {
  const byWeek = new Map<number, number[]>();
  for (const each of recent) {
    if (each.finiteCount < 5 || !Number.isFinite(each.medianMs)) continue;
    const week = Math.floor((Date.parse(each.day) / 86_400_000 + 3) / 7);
    byWeek.set(week, [...(byWeek.get(week) ?? []), each.medianMs]);
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, list]) => {
      const sorted = list.sort((a, b) => a - b);
      const middle = sorted.length >> 1;
      return sorted.length % 2
        ? (sorted[middle] as number)
        : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
    });
}

/**
 * What the model is told. It answers from the summary alone and says so when the
 * summary cannot answer; the language is the app's.
 */
export function systemPrompt(language: "en" | "ru"): string {
  return [
    "You answer one question from a speedcuber about their own solving. The user message holds the question and a summary of their statistics, computed on their device by the cubehaus timer. The person reads your answer inside the app, under the charts the summary was built from.",
    "Ground every statement in the summary. Use only figures that appear in it, quote the figures you rely on, and never invent, estimate or round up a number that is not there. If the summary cannot answer the question, say which data is missing instead of guessing.",
    "The findings listed as having passed a statistical test are sound. Everything else, such as differences between rows of the hour or weekday tables, may be noise: do not present it as a pattern, and say so if the question depends on it.",
    "Write for an experienced cuber: specific to these numbers, no general advice that would fit anyone, no praise, no exclamation marks. Plain text only, without Markdown, headings or lists. Keep it under 150 words.",
    `Answer in ${language === "ru" ? "Russian" : "English"}. Times are in seconds; write them with a decimal point.`,
  ].join("\n\n");
}

export function userMessage(question: string, summary: string): string {
  return `Question: ${question.trim()}\n\n${summary}`;
}
