import { describe, expect, test } from "vitest";
import {
  changeSetting,
  coloursInPlay,
  DEFAULT_SETTINGS,
  defaultSettings,
  isTrainingProfile,
  loadSettings,
  migrateSessionScope,
  parseStoredSettings,
  resetAllSettings,
  resolveSettings,
  sessionIsApart,
  setSessionApart,
} from "./settings";

function memoryStore() {
  const values = new Map<string, string>();
  return {
    values,
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => {
      values.set(key, value);
    },
    setAll: async (all: Readonly<Record<string, string>>) => {
      for (const [key, value] of Object.entries(all)) values.set(key, value);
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
      hiddenMenus: [],
      minimalToolbar: false,
      theme: "system",
      accent: "green",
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
      front: "any",
      awake: true,
      vibration: true,
      cross: "any",
      crossColours: null,
      advice: true,
      adviceOpen: false,
    });
  });

  test("the cross colour is every session's: any by default, assigned from the colours in play", async () => {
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
    // It holds for every session, not only the one it was changed in.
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

  test("the front: any side unless one was picked by hand before the choice existed", () => {
    expect(resolveSettings({}, {}).front).toBe("any");
    // Green in front with yellow on top is the top's first front: nothing was picked.
    expect(resolveSettings({ holding: "DF" }, {}).front).toBe("any");
    // Red in front was picked by hand: it stays the person's front.
    expect(resolveSettings({ holding: "DR" }, {}).front).toBe("fixed");
    expect(resolveSettings({ holding: "DR", front: "any" }, {}).front).toBe(
      "any",
    );
    expect(resolveSettings({ front: "sideways" } as never, {}).front).toBe(
      "any",
    );
  });

  test("a drill is kept as chosen and a malformed one is ignored", async () => {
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

  test("a session's own setting of solving overrides the shared one, which overrides the default; nothing else can be a session's", () => {
    expect(
      resolveSettings(
        { calls: "voice", holdMs: 0, inspection: "official" },
        { calls: "off", inspection: "off" },
        { splits: "three" },
      ),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      calls: "voice",
      holdMs: 0,
      inspection: "off",
      splits: "three",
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

  test("a setting of solving changed in one session holds for every session", async () => {
    const store = memoryStore();
    await changeSetting(store, "calls", "voice");
    await changeSetting(store, "inspection", "off", "s1", "333");
    await changeSetting(store, "entry", "typing", "s1", "333");
    for (const [id, event] of [
      ["s1", "333"],
      ["s2", "333"],
      ["s3", "222"],
    ] as const)
      expect(await loadSettings(store, id, event)).toMatchObject({
        calls: "voice",
        inspection: "off",
        entry: "typing",
      });
    expect(await sessionIsApart(store, "s1")).toBe(false);
    await expect(changeSetting(store, "holdMs", 2000)).rejects.toThrow(
      RangeError,
    );
    store.values.set("settings.global", "garbage");
    expect(await loadSettings(store, "s1")).toMatchObject({
      calls: "off",
      inspection: "official",
    });
  });

  test("the parts are every session's of the puzzle, not another puzzle's", async () => {
    const store = memoryStore();
    await changeSetting(store, "splits", "four", "s1", "333");
    expect((await loadSettings(store, "s1", "333")).splits).toBe("four");
    expect((await loadSettings(store, "s2", "333")).splits).toBe("four");
    expect((await loadSettings(store, "s3", "444")).splits).toBeNull();
    await changeSetting(store, "splits", null, "s2", "333");
    expect((await loadSettings(store, "s1", "333")).splits).toBeNull();
  });

  test("a session set apart keeps its own copy: nothing changes at that moment, and from then on its changes are its own", async () => {
    const store = memoryStore();
    await changeSetting(store, "inspection", "off", "a", "333");
    await changeSetting(store, "splits", "three", "a", "333");
    const before = await loadSettings(store, "b", "333");
    await setSessionApart(store, "b", "333", true);
    expect(await sessionIsApart(store, "b")).toBe(true);
    expect(await loadSettings(store, "b", "333")).toEqual(before);
    // Its own from here: the others do not follow it, and it does not follow them.
    await changeSetting(store, "inspection", "official", "b", "333");
    await changeSetting(store, "splits", null, "b", "333");
    await changeSetting(store, "cross", "assigned", "a", "333");
    expect(await loadSettings(store, "b", "333")).toMatchObject({
      inspection: "official",
      splits: null,
      cross: "any",
    });
    expect(await loadSettings(store, "a", "333")).toMatchObject({
      inspection: "off",
      splits: "three",
      cross: "assigned",
    });
    // Back with the rest: its copy is dropped, and it follows the shared values again.
    await setSessionApart(store, "b", "333", false);
    expect(await sessionIsApart(store, "b")).toBe(false);
    expect(await loadSettings(store, "b", "333")).toEqual(
      await loadSettings(store, "a", "333"),
    );
  });
});

describe("settings stored the earlier way", () => {
  const sessions = [
    { id: "main", event: "333" },
    { id: "second", event: "333" },
    { id: "two", event: "222" },
    { id: "bld", event: "333bf" },
  ] as const;
  // As 1.0 wrote them: a choice went to its session and to its event, the parts to the
  // session alone; a session with nothing of its own read its event's, then the global.
  const earlier = (
    store: ReturnType<typeof memoryStore>,
    id: string,
    event: string,
  ) => {
    const read = (key: string) =>
      parseStoredSettings(store.values.get(key) ?? null);
    const own = read(`settings.session.${id}`);
    const all = {
      ...DEFAULT_SETTINGS,
      ...read("settings.global"),
      ...read(`settings.event.${event}`),
      ...own,
      splits: own.splits ?? null,
    };
    return {
      inspection: all.inspection,
      entry: all.entry,
      cross: all.cross,
      crossColours: all.crossColours,
      training: all.training,
      splits: all.splits,
    };
  };
  const scoped = async (
    store: ReturnType<typeof memoryStore>,
    id: string,
    event: (typeof sessions)[number]["event"],
  ) => {
    const now = await loadSettings(store, id, event);
    return {
      inspection: now.inspection,
      entry: now.entry,
      cross: now.cross,
      crossColours: now.crossColours,
      training: now.training,
      splits: now.splits,
    };
  };

  test("every session has in force what it had, and the sessions that agree are no longer apart", async () => {
    const store = memoryStore();
    store.values.set("settings.global", JSON.stringify({ calls: "voice" }));
    // Inspection off in both 3×3 sessions (the second through the event), the parts in
    // the main one only, a drill in the second, typing in 2×2.
    store.values.set(
      "settings.session.main",
      JSON.stringify({ inspection: "off", splits: "four" }),
    );
    store.values.set(
      "settings.event.333",
      JSON.stringify({ inspection: "off", training: { request: null } }),
    );
    store.values.set(
      "settings.session.second",
      JSON.stringify({
        training: { request: { kind: "two-gen" } },
      }),
    );
    store.values.set(
      "settings.session.two",
      JSON.stringify({ entry: "typing" }),
    );
    store.values.set("settings.event.222", JSON.stringify({ entry: "typing" }));
    const before = new Map(
      sessions.map(({ id, event }) => [id, earlier(store, id, event)]),
    );
    expect(await migrateSessionScope(store, sessions)).toBe(true);
    // Each setting where it means something: a blindfolded session has no inspection,
    // and only a 3×3 session has a cross or a drill.
    const meant = (event: string, all: ReturnType<typeof earlier>) => ({
      entry: all.entry,
      splits: all.splits,
      ...(event === "333bf" ? {} : { inspection: all.inspection }),
      ...(event === "333"
        ? {
            cross: all.cross,
            crossColours: all.crossColours,
            training: all.training,
          }
        : {}),
    });
    for (const { id, event } of sessions)
      expect([id, meant(event, await scoped(store, id, event))]).toEqual([
        id,
        meant(event, before.get(id) as ReturnType<typeof earlier>),
      ]);
    // Inspection off is what most sessions with inspection use: it is the shared value,
    // though the 2×2 session, which kept the official one, is now apart for it.
    expect(
      parseStoredSettings(store.values.get("settings.global") ?? null),
    ).toMatchObject({
      calls: "voice",
      inspection: "off",
      entry: "timer",
    });
    expect(await sessionIsApart(store, "main")).toBe(true);
    expect(await sessionIsApart(store, "second")).toBe(true);
    expect(await sessionIsApart(store, "two")).toBe(true);
    expect(await sessionIsApart(store, "bld")).toBe(false);
    // Once: a second run changes nothing, whatever the sessions now hold.
    const after = new Map(store.values);
    expect(await migrateSessionScope(store, sessions)).toBe(false);
    expect(new Map(store.values)).toEqual(after);
  });

  test("one session's choices become the shared ones, and it is not set apart", async () => {
    const store = memoryStore();
    store.values.set(
      "settings.session.only",
      JSON.stringify({ inspection: "off", cross: "assigned", splits: "three" }),
    );
    store.values.set(
      "settings.event.333",
      JSON.stringify({ inspection: "off", cross: "assigned" }),
    );
    const only = [{ id: "only", event: "333" }] as const;
    expect(await migrateSessionScope(store, only)).toBe(true);
    expect(await sessionIsApart(store, "only")).toBe(false);
    expect(await loadSettings(store, "only", "333")).toMatchObject({
      inspection: "off",
      cross: "assigned",
      splits: "three",
    });
    // A new session of any puzzle starts with them; the parts with its own puzzle's.
    expect(await loadSettings(store, "new", "333")).toMatchObject({
      inspection: "off",
      splits: "three",
    });
    expect(await loadSettings(store, "other", "444")).toMatchObject({
      inspection: "off",
      splits: null,
    });
  });

  test("nothing stored the earlier way: nothing is written, and a later change marks the new shape", async () => {
    const store = memoryStore();
    store.values.set("settings.global", JSON.stringify({ calls: "voice" }));
    expect(await migrateSessionScope(store, sessions)).toBe(false);
    expect([...store.values.keys()]).toEqual(["settings.global"]);
    await setSessionApart(store, "main", "333", true);
    await changeSetting(store, "inspection", "off", "main", "333");
    // The one session set apart is not taken for the earlier shape and folded back.
    expect(await migrateSessionScope(store, sessions)).toBe(false);
    expect(await sessionIsApart(store, "main")).toBe(true);
    expect((await loadSettings(store, "second", "333")).inspection).toBe(
      "official",
    );
  });
});

test("G9: Time entry is changed in a session and holds for every session", async () => {
  const store = memoryStore();
  expect((await loadSettings(store, "a", "333")).entry).toBe("timer");
  await changeSetting(store, "entry", "typing", "a", "333");
  expect((await loadSettings(store, "a", "333")).entry).toBe("typing");
  expect((await loadSettings(store, "b", "333")).entry).toBe("typing");
  expect((await loadSettings(store, "c", "222")).entry).toBe("typing");
  // A session set apart keeps its own.
  await setSessionApart(store, "b", "333", true);
  await changeSetting(store, "entry", "timer", "a", "333");
  expect((await loadSettings(store, "b", "333")).entry).toBe("typing");
  expect((await loadSettings(store, "d", "333")).entry).toBe("timer");
});

test("minimal toolbar is opt-in, follows the user between sessions and preserves the trainer setting", async () => {
  const store = memoryStore();
  expect((await loadSettings(store, "s1", "333")).minimalToolbar).toBe(false);
  await changeSetting(store, "minimalToolbar", true);
  expect(await loadSettings(store, "s2", "222")).toMatchObject({
    minimalToolbar: true,
    algorithms: true,
  });
  await resetAllSettings(store, ["s1", "s2"]);
  expect((await loadSettings(store, "s1", "333")).minimalToolbar).toBe(false);
});

test("hidden menus follow the user, reject an empty 3×3 row and reset", async () => {
  const store = memoryStore();
  await changeSetting(store, "hiddenMenus", ["oll", "pll", "today"]);
  expect((await loadSettings(store, "a", "333")).hiddenMenus).toEqual([
    "oll",
    "pll",
    "today",
  ]);
  for (const hiddenMenus of [
    ["unknown"],
    ["pll", "oll", "f2l", "ls", "coll"],
    "pll",
  ])
    expect(
      parseStoredSettings(JSON.stringify({ hiddenMenus })),
    ).not.toHaveProperty("hiddenMenus");
  await resetAllSettings(store, ["a"]);
  expect((await loadSettings(store, "a", "333")).hiddenMenus).toEqual([]);
});

test("an explicit link reveals a hidden set for that visit only", async () => {
  const { visibleMenus, standardSets } = await import("./menu-visibility");
  const hidden = ["pll", "oll"] as const;
  expect(visibleMenus(standardSets, hidden)).toEqual(["coll", "f2l", "ls"]);
  expect(visibleMenus(standardSets, hidden, "oll")).toEqual([
    "oll",
    "coll",
    "f2l",
    "ls",
  ]);
  expect(visibleMenus(["oh-pll", "oh-oll"], hidden)).toEqual([
    "oh-pll",
    "oh-oll",
  ]);
});
test("More respects hidden COLL and CMLL while a direct link can still open a set", async () => {
  const { moreChoices } = await import("./trainers/cube-sets");
  expect(moreChoices(["coll"])).not.toContain("cmll");
  expect(moreChoices(["coll"])).not.toContain("coll");
  expect(moreChoices(["coll"], "cmll")).toContain("cmll");
  expect(moreChoices(["oll", "pll"])).toContain("two-oll");
});
test("the metronome and More are optional trainer tabs", async () => {
  const { validHiddenMenus, visibleMenus } = await import("./menu-visibility");
  expect(validHiddenMenus(["slow", "more"])).toBe(true);
  expect(
    visibleMenus(
      ["cross", "f2l", "pll", "oll", "more", "slow"],
      ["oll", "pll", "more", "slow"],
    ),
  ).toEqual(["cross", "f2l"]);
});
