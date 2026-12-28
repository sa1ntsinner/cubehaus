import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { PICKS } from "@cubehaus/gear";
import { type Change, validChange } from "@cubehaus/sync";
import { expect, test, vi } from "vitest";
import { webDevice } from "../hardware/bluetooth";
import { parentsOf, samePlace } from "../places";
import { narrowed } from "./Chooser";
import { changeOwn, keeper, OWN_KEY, readOwn } from "./own-store";
import { gearRoute, isGear, MINE, pageRoute } from "./routes";
import { gearWords } from "./words";

const store = () => {
  const rows = new Map<string, string>();
  return {
    rows,
    get: async (key: string) => rows.get(key) ?? null,
    set: async (key: string, value: string) => {
      rows.set(key, value);
    },
  };
};

test("the person's cube is kept, and a change keeps the rest of it", async () => {
  const settings = store();
  expect(await readOwn(settings)).toEqual({});
  await changeOwn(settings, () => ({ cube: "gan-16", name: "GAN 16 MagLev" }));
  await changeOwn(settings, (own) => ({ ...own, force: 7 }));
  expect(await readOwn(settings)).toEqual({
    cube: "gan-16",
    name: "GAN 16 MagLev",
    force: 7,
  });
  expect([...settings.rows.keys()]).toEqual([OWN_KEY]);
});

test("a row that cannot be read is no cube, and the next change mends it", async () => {
  const settings = store();
  settings.rows.set(OWN_KEY, "{");
  expect(await readOwn(settings)).toEqual({});
  await changeOwn(settings, (own) => ({ ...own, name: "Mine" }));
  expect(await readOwn(settings)).toEqual({ name: "Mine" });
});

test("a read asked for during a write does not bring the old value back", async () => {
  const settings = store();
  settings.rows.set(OWN_KEY, '{"cube":"gan-16","force":7}');
  let written = () => {};
  const slow = {
    ...settings,
    set: (key: string, value: string) =>
      new Promise<void>((done) => {
        written = () => settings.set(key, value).then(done);
      }),
  };
  const shown: unknown[] = [];
  const kept = keeper(({ own }) => shown.push(own?.force));
  kept.open(slow);
  await kept.settled();
  kept.change((own) => ({ ...own, force: 8 }));
  kept.read();
  await new Promise((r) => setTimeout(r));
  written();
  await kept.settled();
  expect(shown.at(-1)).toBe(8);
  expect(shown.slice(shown.indexOf(8))).not.toContain(7);
});

test("a change that could not be written is said, and goes with the next one", async () => {
  const settings = store();
  let full = true;
  const states: { failed: boolean; own: unknown }[] = [];
  const kept = keeper((state) => states.push(state));
  kept.open({
    get: settings.get,
    set: async (key, value) => {
      if (full) throw new Error("full");
      await settings.set(key, value);
    },
  });
  await kept.settled();
  kept.change((own) => ({ ...own, name: "Mine" }));
  await kept.settled();
  expect(states.at(-1)).toMatchObject({ failed: true, own: { name: "Mine" } });
  kept.read();
  await kept.settled();
  expect(states.at(-1)).toMatchObject({ failed: true, own: { name: "Mine" } });
  full = false;
  kept.change((own) => ({ ...own, feel: "loose" }));
  await kept.settled();
  expect(states.at(-1)?.failed).toBe(false);
  expect(await readOwn(settings)).toEqual({ name: "Mine", feel: "loose" });
});

test("a cube that could not be read is not shown as none", async () => {
  const states: { unread: boolean; own: unknown }[] = [];
  const kept = keeper((state) => states.push(state));
  let broken = true;
  const settings = store();
  settings.rows.set(OWN_KEY, '{"name":"Mine"}');
  kept.open({
    set: settings.set,
    get: async (key) => {
      if (broken) throw new Error("busy");
      return settings.get(key);
    },
  });
  await kept.settled();
  expect(states.at(-1)).toMatchObject({ unread: true });
  broken = false;
  kept.read();
  await kept.settled();
  expect(states.at(-1)).toMatchObject({ unread: false, own: { name: "Mine" } });
});

test("with no database a change is said to be not kept", async () => {
  const states: { failed: boolean; own: unknown }[] = [];
  const kept = keeper((state) => states.push(state));
  kept.open(null);
  kept.change(() => ({ name: "Mine" }));
  await kept.settled();
  expect(states.at(-1)).toMatchObject({ failed: true, own: { name: "Mine" } });
});

test("the row travels to the account as every setting does", () => {
  const device = "11111111-1111-4111-8111-111111111111";
  const change: Change = {
    table: "setting",
    key: [OWN_KEY],
    stamp: `1000:0:${device}`,
    fields: { value: '{"cube":"gan-16"}' },
  };
  expect(validChange(change, device)).toBe(true);
});

test("the three pages are one place, and the person's cube one over it", () => {
  expect(gearRoute("#/gear")).toEqual({
    mine: false,
    page: null,
    person: null,
  });
  expect(gearRoute(pageRoute("pros", "leo-borromeo"))).toEqual({
    mine: false,
    page: "pros",
    person: "leo-borromeo",
  });
  expect(gearRoute("#/gear/nothing").page).toBeNull();
  expect(isGear("#/gears")).toBe(false);
  expect(samePlace(pageRoute("buy"), pageRoute("pros", "x"))).toBe(true);
  expect(samePlace("#/gear", MINE)).toBe(false);
  expect(parentsOf(MINE).at(-1)).toBe("#/gear");
});

test("a line is found by its maker, its name and without the spaces", () => {
  const groups = [
    { name: "GAN", items: [{ id: "a", name: "GAN 16 MagLev" }] },
    {
      name: "MoYu",
      items: [
        { id: "b", name: "WeiLong WR M V10" },
        { id: "c", name: "RS3 M V5" },
      ],
    },
  ];
  const ids = (query: string) =>
    narrowed(groups, query).flatMap(({ items }) => items.map(({ id }) => id));
  expect(ids("gan16")).toEqual(["a"]);
  expect(ids("moyu v5")).toEqual(["c"]);
  expect(ids("wrm")).toEqual(["b"]);
  expect(ids(" ")).toEqual(["a", "b", "c"]);
  expect(ids("nothing")).toEqual([]);
});

/** What each smart cube calls itself over Bluetooth. */
const CALLED: Record<string, string> = {
  "gan-i4": "GANi4_EEFE",
  "qiyi-smart": "QY-QYSC-S-0000",
};

test("every smart cube offered is one the timer has a driver for", async () => {
  const requestDevice = vi.fn(
    async (_: { filters: { namePrefix: string }[] }) => {
      throw new Error("nothing chosen");
    },
  );
  vi.stubGlobal("navigator", { bluetooth: { requestDevice } });
  await webDevice(new AbortController().signal, "i4").catch(() => {});
  vi.unstubAllGlobals();
  const own = requestDevice.mock.calls[0]?.[0].filters ?? [];
  const library = readFileSync(
    resolve(
      import.meta.dirname,
      "../../node_modules/cubing/dist/lib/cubing/bluetooth/index.js",
    ),
    "utf8",
  );
  for (const { cube, why } of PICKS.smart) {
    const name = CALLED[cube] ?? "";
    expect(name, cube).not.toBe("");
    if (own.some(({ namePrefix }) => name.startsWith(namePrefix)))
      expect(why.en, cube).toContain("iPhone app");
    else {
      expect(library, cube).toContain(`"${name.slice(0, 7)}"`);
      expect(why.en, cube).toMatch(/^Should connect in Chrome/);
    }
  }
});

test("the first load has none of the guide's words or data", () => {
  const src = resolve(import.meta.dirname, "..");
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    // What is imported as it loads: not types, and not `import()`.
    for (const [, from = ""] of text.matchAll(
      /^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?"([^"]+)"/gm,
    )) {
      if (from === "@cubehaus/gear") seen.add(from);
      if (!from.startsWith(".")) continue;
      for (const end of [".tsx", ".ts", ""]) {
        const next = resolve(dirname(file), from + end);
        if (!/\.tsx?$/.test(next)) continue;
        try {
          readFileSync(next);
        } catch {
          continue;
        }
        visit(next);
        break;
      }
    }
  };
  visit(resolve(src, "main.tsx"));
  expect(seen).toContain(resolve(src, "App.tsx"));
  expect(seen).toContain(resolve(src, "gear/routes.ts"));
  expect(seen).not.toContain(resolve(src, "gear/words.ts"));
  expect(seen).not.toContain("@cubehaus/gear");
});

test("the guide reads none of the texts the build leaves out", () => {
  // vite.config.ts, gearWithoutNotes.
  for (const folder of [
    import.meta.dirname,
    resolve(import.meta.dirname, "../../../../packages/gear/src"),
  ])
    for (const file of readdirSync(folder))
      if (/\.tsx?$/.test(file) && !file.includes(".test."))
        expect(
          // The types name them, and comments are free to.
          file === "types.ts"
            ? ""
            : readFileSync(resolve(folder, file), "utf8").replace(
                /\/\*[\s\S]*?\*\/|\/\/.*/g,
                "",
              ),
          file,
        ).not.toMatch(/\b(?:about|suits|gives|breakIn)\b|BRANDS[^;]*\bnote\b/);
});

test("a water-based lube is kept off the electronics too, where there are or may be any", () => {
  const { en, ru } = gearWords;
  expect(en.keepOff({ cube: "weilong-v11", drive: "springs" })).toBe(
    "Keep it off the springs and screws.",
  );
  expect(en.keepOff({ cube: "gan-17" })).toBe("Keep it off the screws.");
  for (const cube of ["gan-i4", "gan-i-carry-4", "qiyi-smart"]) {
    expect(en.keepOff({ cube }), cube).toContain("and electronics.");
    expect(ru.keepOff({ cube }), cube).toContain("и электронику.");
  }
  for (const own of [{}, { name: "GAN i3 smart" }, { cube: "tornado-v4" }]) {
    expect(en.keepOff(own)).toContain("On a smart cube");
    expect(ru.keepOff(own)).toContain("На смарт-кубе");
  }
});

test("the shelf says before the purchase where the cube's address is found", () => {
  const why = PICKS.smart.find(({ cube }) => cube === "gan-i4")?.why;
  expect(why?.en).toMatch(/MAC address.*Bluetooth scanner on Android/);
  expect(why?.ru).toMatch(/MAC-адрес.*сканер Bluetooth на Android/);
});
