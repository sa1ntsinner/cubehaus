import { EVENTS } from "@cubehaus/core";
import { describe, expect, it } from "vitest";
import { visitorHash } from "../../server/usage";
import { SETTINGS_SECTIONS } from "../screens/Settings";
import { isThemeChoice } from "../theme";
import { trainerIds } from "../trainers/route";
import { screenOf, trainerOf } from "./count";
import {
  COUNTED_SETTINGS,
  PUZZLES,
  readUsageBatch,
  SCREENS,
  TRAINERS,
  USAGE_EVENTS,
  USAGE_LIMITS,
} from "./events";

const batch = (counts: object, extra: object = {}) => ({
  surface: "web",
  version: "1.0.2+d196a2d",
  language: "en",
  counts,
  ...extra,
});

describe("the closed list", () => {
  it("matches the app's own puzzles, trainers, Settings sections and setting values", () => {
    expect([...PUZZLES].sort()).toEqual(EVENTS.map((event) => event.id).sort());
    for (const tab of trainerIds) expect(TRAINERS).toContain(tab);
    for (const section of SETTINGS_SECTIONS)
      expect(SCREENS).toContain(`settings-${section}`);
    for (const theme of COUNTED_SETTINGS.theme)
      expect(isThemeChoice(theme)).toBe(true);
  });

  it("names only fixed words: no digits beyond a puzzle's, nothing free", () => {
    for (const name of USAGE_EVENTS)
      expect(name).toMatch(/^[a-z][a-z0-9-]*(:[a-z0-9-]+){0,2}$/);
  });
});

describe("reading a batch", () => {
  it("takes names from the list with whole counts", () => {
    expect(
      readUsageBatch(
        batch({ open: 1, "screen:settings-data": 2, "solve:333": 12 }),
      ),
    ).toEqual(batch({ open: 1, "screen:settings-data": 2, "solve:333": 12 }));
  });

  it("refuses the whole batch for any name, key or count off the list", () => {
    for (const wrong of [
      batch({ open: 1, "screen:#/u/ann": 1 }),
      batch({ "solve:333:12.34": 1 }),
      batch({ "settings:theme:ocean": 1 }),
      batch({ open: 0 }),
      batch({ open: 1.5 }),
      batch({ open: USAGE_LIMITS.count + 1 }),
      batch({ open: "1" }),
      batch({}),
      batch({ open: 1 }, { account: "a" }),
      batch({ open: 1 }, { surface: "android" }),
      batch({ open: 1 }, { language: "de" }),
      batch({ open: 1 }, { version: "1.0.2 · d196a2d" }),
      batch({ open: 1 }, { version: "anything" }),
      batch(
        Object.fromEntries(
          [...USAGE_EVENTS].slice(0, USAGE_LIMITS.names + 1).map((n) => [n, 1]),
        ),
      ),
      [batch({ open: 1 })],
      null,
      "open",
    ])
      expect(readUsageBatch(wrong)).toBeNull();
  });
});

describe("an address as a screen", () => {
  it("keeps the screen's name and drops every part a person or a link put there", () => {
    expect(screenOf("")).toBe("screen:timer");
    expect(screenOf("#/")).toBe("screen:timer");
    expect(screenOf("#/settings/data")).toBe("screen:settings-data");
    expect(screenOf("#/settings/account/verify/abc123")).toBe(
      "screen:settings-account",
    );
    expect(screenOf("#/settings/whatever")).toBe("screen:settings");
    expect(screenOf("#/u/ann_lee9")).toBe("screen:profile-other");
    expect(screenOf("#/profile/edit")).toBe("screen:profile-edit");
    expect(screenOf("#/trainers/pll/practice/cube/epll")).toBe(
      "screen:trainers",
    );
    expect(screenOf("#token=0123")).toBe("screen:other");
    expect(screenOf("#/progress?x=1")).toBe("screen:progress");
    expect(screenOf("#/nowhere")).toBe("screen:other");
  });

  it("names a trainer by its tab only", () => {
    expect(trainerOf("#/trainers")).toBe("trainer:cross");
    expect(trainerOf("#/trainers/pll/practice/attack")).toBe("trainer:pll");
    expect(trainerOf("#/trainers/f2l-left/practice")).toBe("trainer:f2l");
    expect(trainerOf("#/trainers/cmll/practice")).toBe("trainer:more");
    expect(trainerOf("#/progress")).toBeNull();
  });
});

describe("the day's visitor hash", () => {
  it("is the same for one visitor within a day and unrelated across days", async () => {
    const today = await visitorHash("salt-a", "203.0.113.7", "Browser/1");
    expect(await visitorHash("salt-a", "203.0.113.7", "Browser/1")).toBe(today);
    expect(await visitorHash("salt-b", "203.0.113.7", "Browser/1")).not.toBe(
      today,
    );
    expect(await visitorHash("salt-a", "203.0.113.8", "Browser/1")).not.toBe(
      today,
    );
    expect(today).toMatch(/^[0-9a-f]{32}$/);
    expect(today).not.toContain("203");
  });
});
