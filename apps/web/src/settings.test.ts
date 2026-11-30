import { describe, expect, test } from "vitest";
import {
  changeSetting,
  coloursInPlay,
  DEFAULT_SETTINGS,
  defaultSettings,
  isTrainingProfile,
  loadSettings,
  parseStoredSettings,
  resetAllSettings,
  resolveSettings,
} from "./settings";

function memoryStore() {
  const values = new Map<string, string>();
  return {
    values,
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe("settings", () => {
  test("Algorithms is on until a global choice turns it off", async () => {
    const store = memoryStore();
    expect((await loadSettings(store, "s1", "333")).algorithms).toBe(true);
    store.values.set("settings.session.s1", '{"algorithms":false}');
    expect((await loadSettings(store, "s1", "333")).algorithms).toBe(true);
    await changeSetting(store, "algorithms", false);
    expect((await loadSettings(store, "s2", "444")).algorithms).toBe(false);
    await changeSetting(store, "algorithms", true);
    expect((await loadSettings(store, "s1", "333")).algorithms).toBe(true);
  });

  test("reset all settings keeps the language and clears every other choice", async () => {
    const store = {
      ...memoryStore(),
      async setAll(values: Readonly<Record<string, string>>) {
        for (const [key, value] of Object.entries(values))
          await store.set(key, value);
      },
    };
    await changeSetting(store, "language", "ru");
    await changeSetting(store, "layout", "focus");
    await changeSetting(store, "vibration", false);
    await changeSetting(store, "inspection", "off", "s1", "333");
    await resetAllSettings(store, ["s1"]);
    const after = await loadSettings(store, "s1", "333");
    expect(after).toEqual({ ...DEFAULT_SETTINGS, language: "ru" });
  });

  test("defaults are the official ones", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      language: "en",
      algorithms: true,
      theme: "system",
      inspection: "official",
      // Inspection calls are off until chosen (owner, 2026-11-23).
      calls: "off",
      startMode: "space",
      timerInput: "keys",
      holdMs: 300,
      precision: 2,
      running: "seconds",
      entry: "timer",
      splits: null,
      picture: true,
      statSlots: {},
      layout: "lift",
      recordCue: true,
      today: false,
      training: { request: null },
      sizes: {
        scramble: 100,
        picture: 100,
        time: 100,
        averages: 100,
        times: 100,
      },
      holding: "DF",
      awake: true,
      vibration: true,
      cross: "any",
      crossColours: null,
    });
  });

  test("the cross colour is the session's: any by default, assigned from the colours in play", async () => {
    const store = memoryStore();
    await changeSetting(store, "cross", "assigned", "s1", "333");
    await changeSetting(
      store,
      "crossColours",
      ["yellow", "white"],
      "s1",
      "333",
    );
    const s1 = await loadSettings(store, "s1", "333");
    expect(s1.cross).toBe("assigned");
    expect(s1.crossColours).toEqual(["yellow", "white"]);
    // Another session of the puzzle starts as the last one was set.
    expect((await loadSettings(store, "s2", "333")).cross).toBe("assigned");
    for (const bad of [[], ["white", "white"], ["purple"], "white", [1]])
      await expect(
        changeSetting(store, "crossColours", bad as never, "s1"),
      ).rejects.toThrow();
    expect(
      parseStoredSettings('{"cross":"sometimes","crossColours":["pink"]}'),
    ).toEqual({});
  });

  test("the colours in play follow the colours held until chosen: the bottom one and its opposite", () => {
    // Yellow on top: the cross is white, then yellow.
    expect(coloursInPlay({ holding: "DF", crossColours: null })).toEqual([
      "white",
      "yellow",
    ]);
    // White on top: yellow first.
    expect(coloursInPlay({ holding: "UF", crossColours: null })).toEqual([
      "yellow",
      "white",
    ]);
    // Green on top, red in front: blue first.
    expect(coloursInPlay({ holding: "FR", crossColours: null })).toEqual([
      "blue",
      "green",
    ]);
    // Chosen colours keep their order, the main one first when it is among them.
    expect(
      coloursInPlay({
        holding: "DF",
        crossColours: ["green", "white", "yellow"],
      }),
    ).toEqual(["white", "green", "yellow"]);
  });

  test("the colours held on top and in front are kept only as a valid pair", async () => {
    const store = memoryStore();
    await changeSetting(store, "holding", "UF");
    expect((await loadSettings(store, "s1")).holding).toBe("UF");
    // Yellow on top with white in front cannot be held.
    await expect(changeSetting(store, "holding", "DU")).rejects.toThrow();
    store.values.set("settings.global", JSON.stringify({ holding: "DU" }));
    expect((await loadSettings(store, "s1")).holding).toBe("DF");
  });

  test("a drill belongs to its session and a malformed one is ignored", async () => {
    const store = memoryStore();
    const drill = { request: { kind: "easy-cross", face: "D", length: 5 } };
    await changeSetting(store, "training", drill as never, "s1");
    expect((await loadSettings(store, "s1")).training).toEqual(drill);
    expect(
      isTrainingProfile({
        request: { kind: "easy-cross", face: "D", length: 9 },
      }),
    ).toBe(false);
    expect(
      isTrainingProfile({ request: { kind: "pll", caseIds: ["oll-1"] } }),
    ).toBe(false);
    expect(isTrainingProfile({ request: { kind: "oll", caseIds: [] } })).toBe(
      true,
    );
  });

  test("choosing the cross is a drill on official scrambles, kept as such", async () => {
    const store = memoryStore();
    const choosing = { request: null, choice: true } as const;
    expect(isTrainingProfile(choosing)).toBe(true);
    expect(isTrainingProfile({ request: null, choice: false })).toBe(false);
    expect(isTrainingProfile({ request: null, choice: "yes" })).toBe(false);
    await changeSetting(store, "training", choosing, "s1");
    expect((await loadSettings(store, "s1")).training).toEqual(choosing);
  });

  test("layout and quiet record cue persist for the device", async () => {
    const store = memoryStore();
    await changeSetting(store, "layout", "focus", "s1");
    await changeSetting(store, "recordCue", false, "s1");
    expect(await loadSettings(store, "s2")).toMatchObject({
      layout: "focus",
      recordCue: false,
    });
    expect(
      resolveSettings({}, { layout: "times", recordCue: false }),
    ).toMatchObject({
      layout: "lift",
      recordCue: true,
    });
  });

  test("the first run speaks the browser's language; a stored choice wins", async () => {
    const navigator = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      value: { language: "ru-RU", languages: ["ru-RU"] },
      configurable: true,
    });
    try {
      expect(defaultSettings().language).toBe("ru");
      const store = memoryStore();
      expect((await loadSettings(store, "s1")).language).toBe("ru");
      await changeSetting(store, "language", "en");
      expect((await loadSettings(store, "s1")).language).toBe("en");
      await resetAllSettings(
        {
          ...store,
          setAll: async (values) => {
            for (const [key, value] of Object.entries(values))
              await store.set(key, value);
          },
        },
        ["s1"],
      );
      expect((await loadSettings(store, "s1")).language).toBe("en");
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        value: navigator,
        configurable: true,
      });
    }
  });

  test("a session's value overrides the global one, which overrides the default", () => {
    expect(
      resolveSettings(
        { calls: "voice", holdMs: 0 },
        { calls: "off", inspection: "off" },
      ),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      calls: "off",
      holdMs: 0,
      inspection: "off",
    });
  });

  test("DESIGN §12: the picture preference is global and defaults to on", async () => {
    const store = memoryStore();
    await changeSetting(store, "picture", false);
    expect((await loadSettings(store, "s1")).picture).toBe(false);
    expect((await loadSettings(store, "s2")).picture).toBe(false);
    expect(resolveSettings({}, { picture: false }).picture).toBe(true);
  });

  test("malformed stored text and unknown values fall back without throwing", () => {
    expect(parseStoredSettings("{not json")).toEqual({});
    expect(parseStoredSettings("[1,2]")).toEqual({});
    expect(parseStoredSettings("null")).toEqual({});
    expect(parseStoredSettings(null)).toEqual({});
    expect(
      parseStoredSettings(
        JSON.stringify({
          calls: "bell",
          holdMs: 5000,
          precision: 4,
          running: "tenths",
          extra: true,
        }),
      ),
    ).toEqual({ running: "tenths" });
    expect(
      resolveSettings({ holdMs: -1 } as never, { language: "fr" } as never),
    ).toEqual(DEFAULT_SETTINGS);
  });

  test("the device theme survives reload and old running values are preserved", async () => {
    const store = memoryStore();
    await changeSetting(store, "theme", "dark", "s1");
    await changeSetting(store, "running", "tenths");
    expect(await loadSettings(store, "s2")).toMatchObject({
      theme: "dark",
      running: "tenths",
    });
    expect(resolveSettings({ theme: "dark" }, { theme: "light" }).theme).toBe(
      "dark",
    );
    expect(parseStoredSettings('{"theme":"unknown"}')).toEqual({});
  });

  test("changes are stored per scope and read back", async () => {
    const store = memoryStore();
    await changeSetting(store, "calls", "voice");
    await changeSetting(store, "inspection", "off", "s1");
    expect(await loadSettings(store, "s1")).toMatchObject({
      calls: "voice",
      inspection: "off",
    });
    expect(await loadSettings(store, "s2")).toMatchObject({
      calls: "voice",
      inspection: "official",
    });
    await expect(changeSetting(store, "holdMs", 2000)).rejects.toThrow(
      RangeError,
    );
    store.values.set("settings.global", "garbage");
    expect(await loadSettings(store, "s1")).toMatchObject({
      calls: "off",
      inspection: "off",
    });
  });

  test("a session's choice becomes its event's default for new sessions", async () => {
    const store = memoryStore();
    await changeSetting(store, "holdMs", 500);
    await changeSetting(store, "inspection", "off", "bld-a", "333bf");
    await changeSetting(store, "holdMs", 0, "bld-a", "333bf");
    // A new Blindfolded session starts from the event's choice, over the global one.
    expect(await loadSettings(store, "bld-b", "333bf")).toMatchObject({
      inspection: "off",
      holdMs: 0,
    });
    // Another event and the device-wide values are untouched.
    expect(await loadSettings(store, "three", "333")).toMatchObject({
      inspection: "official",
      holdMs: 500,
    });
    // The session's own value still wins over its event's.
    await changeSetting(store, "inspection", "official", "bld-c", "333bf");
    await changeSetting(store, "inspection", "off", "bld-a", "333bf");
    expect(await loadSettings(store, "bld-c", "333bf")).toMatchObject({
      inspection: "official",
    });
  });
});

test("G9: Time entry is a session's, and a new session of the same puzzle starts with it", async () => {
  const store = memoryStore();
  expect((await loadSettings(store, "a", "333")).entry).toBe("timer");
  await changeSetting(store, "entry", "typing", "a", "333");
  expect((await loadSettings(store, "a", "333")).entry).toBe("typing");
  // A second 3×3 session takes the puzzle's last choice; another puzzle keeps its own.
  expect((await loadSettings(store, "b", "333")).entry).toBe("typing");
  expect((await loadSettings(store, "c", "222")).entry).toBe("timer");
  // A choice in b is b's and the puzzle's from then on; a stays as it was set.
  await changeSetting(store, "entry", "timer", "b", "333");
  expect((await loadSettings(store, "a", "333")).entry).toBe("typing");
  expect((await loadSettings(store, "d", "333")).entry).toBe("timer");
});
