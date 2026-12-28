import { describe, expect, it } from "vitest";
import { CUBES, LUBES, SETUPS, SYSTEMS } from "./index";
import {
  asksDrive,
  asksMagnets,
  cubeNamed,
  ownDrive,
  parseOwn,
  stepsOf,
} from "./own";
import { datedOf, people, setupsOf } from "./people";
import { compared, openedSource, PICKS, picksFor, SHELVES } from "./picks";
import { GOALS, type Goal, kindsOf, mixedKinds, onAlready, plan } from "./plan";

const coatsOf = (goal: Goal) =>
  plan(goal, {}).steps.flatMap(({ coats = [] }) => coats);

describe("the person's cube", () => {
  it("is read back as it was kept", () => {
    const own = {
      cube: "gan-16",
      name: "GAN 16 MagLev",
      drive: "maglev",
      travel: 3,
      force: 8,
      magnets: "medium",
      core: "lubest-pro",
      pieces: "dnm-37",
    };
    expect(parseOwn(JSON.stringify(own))).toEqual(own);
  });

  it("drops what cannot be a value and keeps the rest", () => {
    expect(
      parseOwn(
        JSON.stringify({ cube: "gan-16", travel: 0, force: 2.5, feel: "odd" }),
      ),
    ).toEqual({ cube: "gan-16" });
    for (const text of [null, "", "[]", "3", "{", '"x"'])
      expect(parseOwn(text)).toEqual({});
  });

  it("keeps a cube this build has not heard of, by its name", () => {
    const own = parseOwn('{"cube":"gan-99","name":"GAN 99"}');
    expect(own).toEqual({ cube: "gan-99", name: "GAN 99" });
    expect(cubeNamed(own)).toBe("GAN 99");
  });

  it("cuts a typed name to a length a plate can hold", () => {
    expect(
      parseOwn(JSON.stringify({ name: "x".repeat(90) })).name,
    ).toHaveLength(60);
  });

  it("asks for steps only where the cube has them", () => {
    expect(stepsOf({ cube: "gan-16" })).toEqual({ travel: 6, force: 12 });
    expect(stepsOf({ cube: "weilong-v11" })).toEqual({});
    expect(stepsOf({ name: "My own" })).toEqual({});
  });

  it("knows springs from MagLev, and what the person said wins", () => {
    expect(ownDrive({ cube: "gan-17" })).toBe("maglev");
    expect(ownDrive({ cube: "qiyi-m-pro-v3" })).toBe("springs");
    // Its name says it, though it was sold with springs too.
    expect(ownDrive({ cube: "gan-16" })).toBe("maglev");
    expect(ownDrive({ cube: "weilong-v11", drive: "maglev" })).toBe("maglev");
    expect(ownDrive({ name: "My own" })).toBeNull();
  });

  it("does not guess the version of a cube sold with springs and with MagLev", () => {
    for (const cube of ["tornado-v5", "gan-12", "gan-v100", "weilong-v11"]) {
      expect(ownDrive({ cube }), cube).toBeNull();
      expect(asksDrive({ cube }), cube).toBe(true);
      const core = plan("balance", { cube }).steps[0];
      expect(core?.coats, cube).toHaveLength(1);
      expect(core?.coats?.[0]?.note?.en, cube).toContain("MagLev");
    }
    for (const cube of ["gan-17", "qiyi-m-pro-v3"])
      expect(asksDrive({ cube }), cube).toBe(false);
  });

  it("asks only for steps that change what is said", () => {
    for (const { id } of CUBES.filter(({ puzzle }) => puzzle === "333"))
      for (const drive of ["springs", "maglev"] as const) {
        const own = { cube: id, drive };
        const { travel, force } = stepsOf(own);
        const said = (more: object) =>
          JSON.stringify(GOALS.map((goal) => plan(goal, { ...own, ...more })));
        if (travel) expect(said({ travel: 1 }), id).not.toBe(said({}));
        if (force) expect(said({ force: 2 }), id).not.toBe(said({}));
        if (asksMagnets(own))
          expect(said({ magnets: "strong" }), id).not.toBe(said({}));
        else expect(said({}), id).not.toContain('"magnets"');
      }
  });
});

describe("a set-up", () => {
  const places = (own: Parameters<typeof plan>[1], goal = "control" as const) =>
    plan(goal, own).steps.map(({ place }) => place);

  it("goes lube first, then tension, then magnets", () => {
    expect(places({})).toEqual(["core", "tracks", "tension", "magnets"]);
  });

  it("takes every lube and amount from a recipe whose page was read", () => {
    for (const goal of GOALS) {
      const { recipe, steps } = plan(goal, {});
      const system = SYSTEMS.find(({ id }) => id === recipe);
      for (const source of system?.sources ?? [])
        expect(source.read).toBe("page");
      const lubed = steps.flatMap(({ place, coats = [] }) =>
        coats.map((coat) => ({ place, ...coat })),
      );
      expect(lubed.length, goal).toBeGreaterThan(0);
      for (const step of lubed)
        expect(
          system?.steps.some(
            (each) =>
              each.place === step.place &&
              each.lubes.join() === step.lubes.join() &&
              each.amount === step.amount,
          ),
          `${goal} ${step.place}`,
        ).toBe(true);
    }
  });

  it("lubes no springs in a MagLev cube", () => {
    for (const goal of GOALS)
      expect(places({ cube: "gan-17" }, goal as never)).not.toContain("core");
    expect(
      plan("balance", { cube: "weilong-v11", drive: "springs" }).steps[0]
        ?.coats?.[0]?.lubes,
    ).toEqual(["lubest-pro"]);
  });

  it("says nothing of magnets to a cube without them", () => {
    for (const cube of ["qiyi-warrior-s", "gan-11-air", "gocube-edge"])
      for (const goal of GOALS)
        expect(places({ cube }, goal as never), cube).not.toContain("magnets");
  });

  it("puts no lube into the core of a smart cube, where its electronics are", () => {
    for (const cube of ["gan-i-carry-4", "qiyi-smart", "gan-i4"])
      for (const goal of GOALS)
        expect(places({ cube }, goal as never), cube).not.toContain("core");
  });

  it("keeps lube out of the core of a smart version of a cube also sold plain", () => {
    for (const cube of CUBES)
      if (cube.variants.includes("smart") && cube.variants[0] !== "smart")
        for (const drive of ["springs", undefined] as const)
          for (const goal of GOALS) {
            const own = { cube: cube.id, ...(drive && { drive }) };
            for (const { place, coats = [] } of plan(goal, own).steps)
              if (place === "core")
                for (const { note } of coats)
                  expect(note?.en, `${cube.id} ${goal}`).toContain("smart");
          }
  });

  it("warns whoever named no listed cube that a smart one has electronics in its core", () => {
    for (const own of [
      {},
      { name: "GAN i3 smart" },
      { name: "GAN i3 smart", drive: "springs" as const },
    ]) {
      let cores = 0;
      for (const goal of GOALS)
        for (const { place, coats = [] } of plan(goal, own).steps)
          if (place === "core")
            for (const { note } of coats) {
              cores++;
              expect(note?.en, goal).toContain("smart version");
              expect(note?.ru, goal).toContain("смарт-версии");
            }
      expect(cores).toBe(3);
    }
  });

  it("asks nothing of a PB WR that it cannot do, or that nobody can read", () => {
    // Sold at the weakest push; shops disagree on which end of its magnets is strong.
    expect(places({ cube: "pb-wr" }, "speed" as never)).toEqual(["pieces"]);
    for (const goal of GOALS)
      expect(places({ cube: "pb-wr" }, goal as never)).not.toContain("magnets");
    expect(asksMagnets({ cube: "pb-wr" })).toBe(false);
  });

  it("counts only the first lube of a place as done: the next goes over it anew", () => {
    const [step] = plan("balance", { cube: "gan-17" }).steps;
    const coats = step?.coats ?? [];
    expect(onAlready(coats, 0, "adheron")).toBe(true);
    expect(onAlready(coats, 1, "dnm-37")).toBe(false);
    expect(onAlready(coats, 0, undefined)).toBe(false);
  });

  it("gives the MagLev numbers to no GAN 16 on springs", () => {
    const own = { cube: "gan-16", drive: "springs" } as const;
    const { steps, factory } = plan("balance", own);
    expect(steps.some(({ scales }) => scales)).toBe(false);
    expect(factory).toEqual([]);
    expect(stepsOf(own)).toEqual({});
  });

  it("starts a GAN 16 from the maker's own numbers", () => {
    const { steps, factory } = plan("balance", { cube: "gan-16" });
    expect(steps.find(({ place }) => place === "tension")?.scales).toEqual([
      { of: 6, to: 3, which: "travel" },
      { of: 12, to: 8, which: "force" },
    ]);
    expect(factory.some(({ url }) => url.includes("gancube.com"))).toBe(true);
  });

  it("moves one step from where the cube is, and never past the end", () => {
    const force = (goal: "speed" | "control", now: number) =>
      plan(goal, { cube: "gan-16", force: now }).steps.find(
        ({ place }) => place === "tension",
      );
    expect(force("control", 8)?.scales).toEqual([
      { which: "force", from: 8, to: 9, of: 12 },
    ]);
    expect(force("speed", 8)?.scales?.[0]?.to).toBe(7);
    expect(force("control", 12)).toBeUndefined();
    expect(force("speed", 1)).toBeUndefined();
  });

  it("names which setting moves, and does not tell a loose cube to loosen", () => {
    const say = (goal: "balance" | "speed" | "control", own: object) =>
      plan(goal, own).steps.find(({ place }) => place === "tension")?.say?.en;
    expect(say("speed", { cube: "gan-16" })).toMatch(/^Tension/);
    expect(say("control", { cube: "pb-wr" })).toMatch(/^Elasticity/);
    for (const cube of ["gan-356-maglev", "gan-14", "gan-15"])
      expect(say("speed", { cube }), cube).toMatch(/^Tension.*centre travel/);
    expect(say("speed", { cube: "qiyi-m-pro-v3" })).toMatch(/^Springs/);
    expect(say("speed", { cube: "swift-super" })).toBe(
      "Tension one step looser.",
    );
    expect(say("speed", { cube: "tornado-v5" })).toContain("six sides");
    expect(say("balance", { cube: "pb-wr" })).not.toContain("Loosen");
  });

  it("says so where a recipe does not give the amount", () => {
    for (const goal of GOALS)
      for (const { amount, note } of coatsOf(goal))
        if (!amount) expect(note?.en, goal).toContain("not published");
  });

  it("has each place once, with its lubes in the order they go on", () => {
    for (const goal of GOALS) {
      const all = places({}, goal as never);
      expect(new Set(all).size, goal).toBe(all.length);
    }
    const pieces = plan("balance", {}).steps.find(
      ({ place }) => place === "pieces",
    );
    expect(pieces?.coats?.map(({ lubes }) => lubes)).toEqual([
      ["adheron"],
      ["dnm-37"],
    ]);
  });

  it("names another kind of lube beside every one, and the shop's own as its own", () => {
    for (const goal of GOALS)
      for (const { lubes } of coatsOf(goal))
        expect(kindsOf(lubes), `${goal} ${lubes}`).not.toEqual([]);
    expect(kindsOf(["lubest-xmt-10", "adheron-lite"])).toEqual([
      "thin",
      "medium",
    ]);
    // Two of the three are no silicones: a silicone is not "another" beside them.
    expect(mixedKinds(["fz-calm", "silk", "fz-stealth"])).toBe(true);
    expect(mixedKinds(["lubest-xmt-10", "adheron-lite"])).toBe(false);
    expect(plan("balance", {}).house).toEqual(["lubest-pro", "adheron"]);
    expect(plan("balance", { cube: "gan-17" }).house).toEqual(["adheron"]);
    expect(plan("quiet", {}).house).toEqual([]);
  });

  it("gives no number for a cube whose scale nobody explained", () => {
    const step = plan("control", {
      cube: "qiyi-m-pro-v3",
      force: 4,
    }).steps.find(({ place }) => place === "tension");
    expect(step?.scales).toBeUndefined();
    expect(step?.say).toBeDefined();
  });

  it("leaves out what the cube has already", () => {
    expect(places({ feel: "tight", magnets: "strong" })).toEqual([
      "core",
      "tracks",
    ]);
  });

  it("changes neither tension nor magnets for a quieter cube", () => {
    expect(places({}, "quiet" as never)).toEqual(["core", "pieces"]);
  });
});

describe("what to buy", () => {
  it("names only cubes on sale, in their own price", () => {
    for (const [group, picks] of Object.entries(PICKS))
      for (const pick of picks) {
        const cube = CUBES.find(({ id }) => id === pick.cube);
        expect(cube?.made, pick.cube).toBe("yes");
        expect(cube?.puzzle, pick.cube).toBe("333");
        if (group === "smart")
          expect(cube?.variants, pick.cube).toContain("smart");
        else expect(cube?.price, pick.cube).toBe(group);
      }
  });

  it("does not offer the cube the person has, and puts the fourth in where there is one", () => {
    const ids = picksFor("flagship", { cube: "gan-16" }).map(
      ({ cube }) => cube,
    );
    expect(ids).not.toContain("gan-16");
    for (const shelf of SHELVES)
      for (const { cube } of PICKS[shelf])
        expect(picksFor(shelf, { cube }), cube).toHaveLength(
          Math.min(3, PICKS[shelf].length - 1),
        );
  });

  it("links only pages that were opened, and gives none where there is none", () => {
    for (const shelf of SHELVES)
      for (const { cube } of PICKS[shelf]) {
        const source = openedSource(cube);
        if (shelf === "smart") expect(source, cube).toBeUndefined();
        else expect(source?.read, cube).toBe("page");
      }
  });

  it("gives a reason about the cube, not about who is paid to use it", () => {
    for (const shelf of SHELVES)
      for (const { cube, why } of PICKS[shelf])
        expect(why.en, cube).not.toMatch(/solver/i);
  });

  it("compares weights only when every version of one is lighter", () => {
    expect(compared({ cube: "gan-15" }, "gan-17")).toBe("heavier");
    // GAN says 71 g, two shops 66.
    expect(compared({ cube: "weilong-v11" }, "gan-17")).toBeNull();
    expect(compared({ cube: "weilong-gts3-m" }, "gan-17")).toBe("lighter");
    // 66 to 71 g against 71 to 72 g; and a weight nobody opened the page of.
    expect(compared({ cube: "gan-17" }, "tornado-v5")).toBeNull();
    expect(compared({ cube: "gan-17" }, "gan-i4")).toBeNull();
    expect(compared({ name: "My own" }, "gan-17")).toBeNull();
    // A page of these was opened, but not every one: the weight may be a digest's.
    for (const cube of ["swift-super", "rs3m-v5", "gan-356-maglev"])
      for (const other of ["gan-15", "gan-17", "weilong-gts3-m"]) {
        expect(compared({ cube }, other), `${cube} ${other}`).toBeNull();
        expect(compared({ cube: other }, cube), `${other} ${cube}`).toBeNull();
      }
  });
});

describe("the fast ones", () => {
  it("are listed once each, whoever has the person's cube first", () => {
    const all = people({});
    expect(new Set(all.map(({ slug }) => slug)).size).toBe(all.length);
    for (const { slug } of all) expect(slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
    const mine = people({ cube: "gan-v100" });
    expect(mine[0]?.name).toBe("Teodor Zajder");
    expect(mine).toHaveLength(all.length);
  });

  it("say who published each, and the day it was compared with its page", () => {
    for (const { basis, verified, id } of SETUPS) {
      expect(["sponsor", "maker"], id).toContain(basis);
      expect(verified, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("have a date where their page gives one, and say so where it does not", () => {
    const dated = (id: string) => {
      const setup = SETUPS.find((each) => each.id === id);
      return setup && datedOf(setup);
    };
    expect(dated("tymon-gan-16")).toEqual({ published: "2026-08-27" });
    expect(dated("matty-gan-17")).toEqual({});
    // An old set-up does not stand among the new ones as if it were of this year.
    expect(dated("tymon-gan-12")?.of?.en).toContain("July 2022");
  });

  it("have magnets set only on cubes whose owners are asked about theirs", () => {
    for (const { cube, settings, id, person } of SETUPS)
      if (person && settings.some(({ name }) => /magnets|rods/.test(name)))
        expect(asksMagnets({ cube }), id).toBe(true);
  });

  it("have every published set-up, each under a label of its own", () => {
    const seen = people({}).flatMap(({ slug }) => setupsOf(slug, {}));
    expect(seen).toHaveLength(SETUPS.filter(({ person }) => person).length);
    for (const { slug } of people({}))
      for (const language of ["en", "ru"] as const) {
        const labels = setupsOf(slug, {}).map(({ label }) => label[language]);
        expect(new Set(labels).size, `${slug} ${labels}`).toBe(labels.length);
      }
  });

  it("open on the person's own cube where there is a set-up for it", () => {
    expect(
      setupsOf("tymon-kolasinski", { cube: "gan-12" })[0]?.setup.cube,
    ).toBe("gan-12");
  });
});

it("every lube a recipe names is known", () => {
  const known = new Set(LUBES.map(({ id }) => id));
  for (const goal of GOALS)
    for (const { lubes } of coatsOf(goal))
      for (const id of lubes) expect(known.has(id), id).toBe(true);
});
