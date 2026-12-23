import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { SLOTS } from "@cubehaus/cube/pieces";
import {
  f2lKey,
  f2lOf,
  f2lSolved,
  mirrorPattern,
  placePair,
  slotPattern,
  unslotPattern,
} from "@cubehaus/scramble/f2l";
import {
  type F2lSlot,
  f2lLeftStickers,
  f2lState,
  f2lStickers,
  mirrorAlg,
  slotStickers,
} from "@cubehaus/scramble/f2l-state";
import {
  classifyLL,
  lastLayerOf,
  stickersOf,
} from "@cubehaus/scramble/last-layer";
import { fromKey, llKey, ollKey } from "@cubehaus/scramble/last-layer-state";
import { generateTraining } from "@cubehaus/scramble/training";
import { describe, expect, it } from "vitest";
import {
  type BuiltSet,
  buildSet,
  curated,
  mirrored,
  type OneHandedSet,
  render,
  turned,
} from "./build";
import CMLL_SEARCHED from "./candidates/cmll-search.json";
import OLLCP_SCRAMBLES from "./candidates/ollcp-scrambles.json";
import OLLCP_SEARCHED from "./candidates/ollcp-search.json";
import {
  cmllCases,
  cmllOf,
  cmllTables,
  renderCmll,
  searchCase,
  verifyCmll,
} from "./cmll";
import { collWords, sameColour } from "./collwords";
import { lights, upExactly } from "./diagram";
import { buildPairs } from "./f2l-build";
import { pictureOf, trainerSet } from "./index";
import { buildListed, buildListedCmll } from "./listed-trainer";
import {
  buildOllcp,
  ollcpCases,
  ollcpClasses,
  ollcpDone,
  ollcpOf,
  ollcpState,
  renderOllcp,
  searchCase as searchOllcpCase,
  verifyOllcp,
} from "./ollcp";
import { normalize, pairSets } from "./pair-state";
import { tables } from "./search";
import type { SetId } from "./types";
import { kpuzzle, memberState, patternOf, verify, verifyF2l } from "./verify";

const dataFile = (set: SetId) => new URL(`./data/${set}.ts`, import.meta.url);

/**
 * The shipped data is rebuilt here from the candidates. With ALGS_WRITE=1 the build is
 * written; otherwise the committed file must equal it, so nothing unverified or stale
 * ships.
 */
async function rebuilt(
  set:
    | "pll"
    | "oll"
    | "coll"
    | "f2l"
    | "f2l-left"
    | "f2l-back"
    | "f2l-back-left"
    | OneHandedSet,
): Promise<BuiltSet> {
  const slot = SLOTS.find((s) => pairSets[s] === set);
  const built = slot
    ? (await buildPairs(slot)).trainer
    : set.startsWith("oh-")
      ? await oneHanded(set as OneHandedSet)
      : (await buildListed(set as "pll" | "oll" | "coll")).built;
  const text = render(built);
  if (process.env.ALGS_WRITE === "1") writeFileSync(dataFile(set), text);
  expect(readFileSync(dataFile(set), "utf8")).toBe(text);
  return built;
}

/**
 * A one-handed set: PLL or OLL from the lists written for the left hand, or those lists
 * in the mirror for the right.
 */
async function oneHanded(set: OneHandedSet): Promise<BuiltSet> {
  const of = set.startsWith("oh-pll") ? "pll" : "oll";
  const left = curated(`oh-${of}`);
  return buildSet(of, {
    name: set,
    lists: set.endsWith("-right") ? await mirrored(of, left) : left,
  });
}

describe("trainer sets", () => {
  it("every shipped PLL algorithm solves its case on both models", async () => {
    const built = await rebuilt("pll");
    const cases = trainerSet("pll");
    expect(cases).toHaveLength(21);
    expect(new Set(cases.map((c) => c.label)).size).toBe(21);
    // 2-look PLL as beginners learn it: T and Y place the corners, then the edges.
    expect(
      cases.filter((c) => c.subsets.includes("2-look")).map((c) => c.label),
    ).toEqual(["H", "T", "Ua", "Ub", "Y", "Z"]);
    for (const c of cases) {
      expect(c.algs.length, c.label).toBeGreaterThanOrEqual(1);
      const kept = [...c.algs, ...(c.retiredAlgs ?? [])].flatMap((a) => [
        a.moves,
        ...(a.aliases ?? []),
      ]);
      for (const m of curated("pll")[c.label] ?? [])
        expect(kept).toContain(m.replaceAll("2'", "2"));
      const key = c.id.slice(4);
      // The picture retains its recognition angle.
      const member = memberState("pll", key);
      const pictures = [0, 1, 2, 3].map((k) => stickersOf(turned(member, k)));
      expect(pictures).toContain(pictureOf(c));
      expect(stickersOf(fromKey(c.state))).toBe(pictureOf(c));
      for (const alg of c.algs) {
        const verdict = await verify("pll", key, alg.moves);
        expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
      }
    }
    // T's main algorithm (R U R' U' R' F R2 U' R' U' R U R' F') is shown with its
    // headlights on the left, as it is usually held; read from the picture, not assumed.
    const t = cases.find((c) => c.label === "T");
    expect(t?.algs[0]?.moves).toBe("R U R' U' R' F R2 U' R' U' R U R' F'");
    expect(lights(pictureOf(t as (typeof cases)[number]), "L")).toBe(true);
    // Every case has an explanation, in both languages, backed by its checks (build.ts).
    expect(cases.filter((c) => !c.recognise).map((c) => c.label)).toEqual([]);
    expect(built.rejected.length).toBeGreaterThanOrEqual(0);
  }, 60_000);

  it("every shipped OLL algorithm orients its case", async () => {
    await rebuilt("oll");
    const cases = trainerSet("oll");
    expect(cases.map((c) => c.label)).toEqual(
      Array.from({ length: 57 }, (_, i) => `OLL ${i + 1}`),
    );
    expect(
      cases.filter((c) => c.subsets.includes("2-look")).map((c) => c.label),
    ).toEqual([2, 21, 22, 23, 24, 25, 26, 27, 44, 45].map((n) => `OLL ${n}`));
    for (const c of cases) {
      expect(c.algs.length, c.label).toBeGreaterThanOrEqual(1);
      expect(c.algs.every((a) => a.auf >= 0 && a.auf < 4)).toBe(true);
      for (const alg of c.algs) {
        const verdict = await verify("oll", c.id.slice(4), alg.moves);
        expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
      }
    }
    expect(cases.filter((c) => !c.recognise).map((c) => c.label)).toEqual([]);
    // Sune's picture: a cross, one corner up at the front left, the other three tops on
    // the front, right and back sides' right-hand stickers.
    const sune = cases.find((c) => c.label === "OLL 27");
    expect(sune?.algs[0]?.moves).toBe("R U R' U R U2 R'");
    expect(
      upExactly(
        pictureOf(sune as (typeof cases)[number]),
        "UB",
        "UL",
        "UR",
        "UF",
        "UFL",
        "F2",
        "R2",
        "B2",
      ),
    ).toBe(true);
  }, 60_000);

  it("COLL has 40 cases and every shipped algorithm solves its corners", async () => {
    const built = await rebuilt("coll");
    const cases = trainerSet("coll");
    const count = (group: string) =>
      cases.filter((c) => c.group === group).length;
    expect(cases).toHaveLength(40);
    expect(["H", "Pi", "U", "T", "L", "S", "AS"].map(count)).toEqual([
      4, 6, 6, 6, 6, 6, 6,
    ]);
    for (const c of cases) {
      expect(c.algs.length, c.label).toBeGreaterThanOrEqual(1);
      expect(c.algs.every((a) => a.auf >= 0 && a.auf < 4)).toBe(true);
      for (const alg of c.algs) {
        const verdict = await verify("coll", c.id.slice(5), alg.moves);
        expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
      }
      // A description is read from the picture. Two cases of a shape that read the same
      // are told apart by one sticker of the first that has the colour of another, which
      // holds on its picture and on no twin's.
      const words = collWords(c.group as "S", pictureOf(c));
      const twins = cases.filter(
        (o) =>
          o !== c &&
          o.group === c.group &&
          collWords(o.group as "S", pictureOf(o))?.en === words?.en,
      );
      const apart = sameColour(
        pictureOf(c),
        twins.map((o) => pictureOf(o)),
      );
      if (twins.length > 0) {
        expect(apart, c.label).not.toBeNull();
        const [a, b] = apart as [number, number];
        expect(pictureOf(c)[a]).toBe(pictureOf(c)[b]);
        for (const o of twins)
          expect(pictureOf(o)[a]).not.toBe(pictureOf(o)[b]);
      }
      expect(c.recognise, c.label).toEqual(
        collWords(
          c.group as "S",
          pictureOf(c),
          twins.map((o) => pictureOf(o)),
        ),
      );
    }
    // Every case has one.
    expect(cases.filter((c) => !c.recognise).map((c) => c.label)).toEqual([]);
    // Sune with its corners in place is solved by Sune itself.
    expect(cases.find((c) => c.label === "S 1")?.algs[0]?.moves).toBe(
      "R U R' U R U2 R'",
    );
    expect(built.candidates).toBeGreaterThan(200);
    // A COLL drill scramble reaches its case, read back from the scramble alone.
    const puzzle = await kpuzzle();
    let seed = 7;
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    for (const c of cases.slice(0, 40).filter((_, i) => i % 5 === 0)) {
      const { scramble } = await generateTraining(
        { kind: "coll", caseIds: [c.id] },
        rng,
      );
      expect(classifyLL(puzzle.defaultPattern().applyAlg(scramble)).coll).toBe(
        c.id,
      );
    }
  }, 120_000);
  it.each([
    ["oh-pll", "pll", 21],
    ["oh-oll", "oll", 57],
    ["oh-pll-right", "pll", 21],
    ["oh-oll-right", "oll", 57],
  ] as const)(
    "every shipped %s algorithm solves its %s case on both models",
    async (set, of, count) => {
      const built = await rebuilt(set);
      const cases = trainerSet(set);
      const plain = trainerSet(of);
      expect(cases).toHaveLength(count);
      // The same cases under the same names, in the same order, each with its own picture.
      expect(cases.map((c) => c.label)).toEqual(plain.map((c) => c.label));
      expect(cases.map((c) => c.id)).toEqual(
        plain.map((c) => `${set}-${c.id.slice(4)}`),
      );
      for (const c of cases) {
        const key = c.id.slice(set.length + 1);
        expect(c.algs.length, c.label).toBeGreaterThanOrEqual(1);
        expect(c.algs.every((a) => a.auf >= 0 && a.auf < 4)).toBe(true);
        const member = memberState(of, key);
        expect(
          [0, 1, 2, 3].map((k) => stickersOf(turned(member, k))),
        ).toContain(pictureOf(c));
        for (const alg of c.algs) {
          const verdict = await verify(of, key, alg.moves);
          expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
          // One hand holds the cube: no slice turn, which takes a second hand or the table.
          expect(alg.moves, c.label).not.toMatch(/[MES]/);
        }
      }
      expect(cases.filter((c) => !c.recognise).map((c) => c.label)).toEqual([]);
      expect(built.rejected).toEqual([]);
    },
    120_000,
  );

  it("the right hand's algorithms are the left hand's in the mirror", () => {
    for (const of of ["pll", "oll"] as const) {
      const left = trainerSet(`oh-${of}`).flatMap((c) =>
        c.algs.map((a) => mirrorAlg(a.moves)),
      );
      const right = trainerSet(`oh-${of}-right`).flatMap((c) =>
        c.algs.map((a) => a.moves),
      );
      expect([...right].sort()).toEqual([...left].sort());
    }
    // Ja for the left hand is Jb's mirror for the right.
    const jb = trainerSet("oh-pll").find((c) => c.label === "Jb");
    const ja = trainerSet("oh-pll-right").find((c) => c.label === "Ja");
    expect(ja?.algs[0]?.moves).toBe(mirrorAlg(jb?.algs[0]?.moves as string));
  });

  it("CMLL has 42 cases and every shipped algorithm solves its corners over two whole blocks", async () => {
    const puzzle = await kpuzzle();
    const { built } = await buildListedCmll();
    const text = renderCmll(built);
    if (process.env.ALGS_WRITE === "1") writeFileSync(dataFile("cmll"), text);
    expect(readFileSync(dataFile("cmll"), "utf8")).toBe(text);
    expect(built.rejected).toEqual([]);
    const cases = trainerSet("cmll");
    const count = (group: string) =>
      cases.filter((c) => c.group === group).length;
    expect(cases).toHaveLength(42);
    expect(cases.map((c) => c.id)).toEqual(
      cmllCases().map((c) => `cmll-${c.key}`),
    );
    expect(new Set(cases.map((c) => c.id)).size).toBe(42);
    expect(new Set(cases.map((c) => c.label)).size).toBe(42);
    expect(["O", "H", "Pi", "U", "T", "L", "S", "AS"].map(count)).toEqual([
      2, 4, 6, 6, 6, 6, 6, 6,
    ]);
    // Forty are COLL's corner cases under COLL's names; the two others are all twisted
    // right, two corners swapped.
    const coll = new Map(trainerSet("coll").map((c) => [c.id.slice(5), c]));
    for (const c of cases.filter((c) => c.group !== "O"))
      expect(coll.get(c.id.slice(5))?.label, c.id).toBe(c.label);
    const all = cases.flatMap((c) => c.algs.map((a) => a.moves));
    // No algorithm stands under two cases or twice under one.
    expect(new Set(all).size).toBe(all.length);
    for (const c of cases) {
      const key = c.id.slice(5);
      expect(c.algs.length, c.label).toBeGreaterThanOrEqual(1);
      expect(new Set(c.algs.map((a) => a.moves)).size, c.label).toBe(
        c.algs.length,
      );
      expect(c.algs.every((a) => a.auf >= 0 && a.auf < 4)).toBe(true);
      const base = [0, 1, 2, 3].find(
        (k) => llKey(turned(memberState("coll", key), k)) === c.state,
      ) as number;
      expect(base).toBeDefined();
      for (const alg of c.algs) {
        expect(normalize(alg.moves), c.label).toBe(alg.moves);
        const verdict = verifyCmll(puzzle, key, alg.moves);
        expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
        // The U turns before it are counted from the picture, the main algorithm's.
        if (verdict.ok)
          expect(alg.auf, alg.moves).toBe((verdict.auf - base + 4) % 4);
      }
      // The picture: the member as the main algorithm expects it, the corners' stickers
      // in colour and every edge sticker silent.
      const full = stickersOf(fromKey(c.state));
      const picture = pictureOf(c);
      for (let i = 0; i < 21; i++)
        expect(picture[i], `${c.label} ${i}`).toBe(
          [1, 3, 5, 7, 10, 13, 16, 19].includes(i) ? "x" : full[i],
        );
      expect(full).toBe(stickersOf(turned(memberState("coll", key), base)));
      // Every drill scramble leads to the case with both blocks whole.
      expect(c.scrambles).toHaveLength(8);
      for (const scramble of c.scrambles ?? [])
        expect(
          cmllOf(puzzle.defaultPattern().applyAlg(scramble)),
          scramble,
        ).toBe(key);
    }
    // No two pictures alike from any side.
    expect(
      new Set(
        cases.flatMap((c) => [
          ...new Set([0, 1, 2, 3].map((k) => pictureOf(c, k))),
        ]),
      ).size,
    ).toBe(
      cases.reduce(
        (n, c) => n + new Set([0, 1, 2, 3].map((k) => pictureOf(c, k))).size,
        0,
      ),
    );
    // The plainest one: F R U R' U' F' is found and leads its case.
    expect(all).toContain("F R U R' U' F'");
    // Our search finds the same candidates again for a sample of cases, and its first
    // depth with a solution is the shortest there is in R, U and F.
    const t = cmllTables(puzzle);
    for (const key of ["03210012", "01230222", "01320000"])
      expect(searchCase(t, key)).toEqual(
        (CMLL_SEARCHED as Record<string, string[]>)[key],
      );
  }, 300_000);
  it("OLLCP has 331 cases, each under its OLL case, and every shipped algorithm orients the layer and places its corners", async () => {
    const puzzle = await kpuzzle();
    const searched = OLLCP_SEARCHED as Record<string, string[]>;
    const built = buildOllcp(
      puzzle,
      searched,
      OLLCP_SCRAMBLES as Record<string, string[]>,
      trainerSet("oll"),
    );
    // Every file of the set is rebuilt from the candidates and must be the committed one.
    const dir = new URL("./data/ollcp/", import.meta.url);
    const files = renderOllcp(built);
    if (process.env.ALGS_WRITE === "1") {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir);
      for (const [name, text] of files)
        writeFileSync(new URL(`${name}.ts`, dir), text);
    }
    expect(readdirSync(dir).sort()).toEqual(
      [...files.keys()].map((name) => `${name}.ts`).sort(),
    );
    for (const [name, text] of files)
      expect(readFileSync(new URL(`${name}.ts`, dir), "utf8"), name).toBe(text);
    expect(built.rejected).toEqual([]);
    const {
      loadOllcp,
      loadOllcpGroup,
      OLLCP_INDEX,
      ollcpGroups,
      ollcpPicture,
    } = await import("./ollcp-set");
    const cases = await loadOllcp();
    // 332 classes of flips, corner places and twists; all but the solved one are cases.
    expect(ollcpClasses()).toHaveLength(332);
    expect(cases).toHaveLength(331);
    expect(cases.map((c) => c.id)).toEqual(
      ollcpCases().map((c) => `ollcp-${c.key}`),
    );
    expect(new Set(cases.map((c) => c.id)).size).toBe(331);
    expect(new Set(cases.map((c) => c.label)).size).toBe(331);
    // The list without algorithms says the same as the files.
    expect(OLLCP_INDEX).toEqual(
      cases.map(({ id, label, group, oll, state }) => ({
        id,
        label,
        group,
        oll,
        state,
      })),
    );
    // 58 groups: every OLL case splits by its corners' places into six, into four when a
    // half turn leaves its pattern as it was, into three when a quarter turn does; the
    // skip's two come last.
    const groups = ollcpGroups();
    expect(groups.map((g) => g.oll)).toEqual([
      ...Array.from({ length: 57 }, (_, i) => i + 1),
      0,
    ]);
    const size = (oll: number) =>
      oll === 0
        ? 2
        : oll === 20
          ? 3
          : [1, 21, 55, 56, 57].includes(oll)
            ? 4
            : 6;
    for (const g of groups) {
      expect(g.cases.length, g.label).toBe(size(g.oll));
      expect(g.cases.map((c) => c.label)).toEqual(
        g.cases.map((_, i) => `${g.label}-${i + 1}`),
      );
      expect((await loadOllcpGroup(g.oll)).map((c) => c.id)).toEqual(
        g.cases.map((c) => c.id),
      );
    }
    // The group is the OLL set's own case with the same flips and twists.
    const oll = new Map(trainerSet("oll").map((c) => [c.id, c.label]));
    const tiles = new Map(trainerSet("oll").map((c) => [c.label, c]));
    // Which stickers show the top colour: all a group's cases share with its OLL tile.
    const up = (picture: string) => picture.replace(/[^U]/g, ".");
    const coll = new Map(trainerSet("coll").map((c) => [c.id.slice(5), c]));
    const all = cases.flatMap((c) => c.algs.map((a) => a.moves));
    // No algorithm stands under two cases or twice under one.
    expect(new Set(all).size).toBe(all.length);
    for (const c of cases) {
      const key = c.id.slice(6);
      const shown = fromKey(c.state);
      expect(c.group, c.id).toBe(
        c.oll === 0 ? "OLL skip" : oll.get(`oll-${ollKey(shown)}`),
      );
      if (c.oll > 0) expect(c.group).toBe(`OLL ${c.oll}`);
      // A cross case is a COLL case: the same corners, the same number in its shape.
      if (c.oll >= 21 && c.oll <= 27)
        expect(coll.get(key.slice(4))?.label.split(" ")[1], c.label).toBe(
          c.label.split("-")[1],
        );
      expect(c.algs.length, c.label).toBeGreaterThanOrEqual(1);
      expect(c.algs.length, c.label).toBeLessThanOrEqual(3);
      // The picture's top is the OLL tile's own, so a group's cases differ by corners only.
      const tile = tiles.get(c.group);
      if (tile) expect(up(ollcpPicture(c)), c.label).toBe(up(pictureOf(tile)));

      // The angle of the picture, counted from the case's member.
      const base = [0, 1, 2, 3].find(
        (k) => llKey(turned(ollcpState(key), k)) === c.state,
      ) as number;
      expect(base, c.label).toBeDefined();
      for (const alg of c.algs) {
        expect(normalize(alg.moves), c.label).toBe(alg.moves);
        const verdict = verifyOllcp(puzzle, key, alg.moves);
        expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
        // The U turns before it are counted from the picture.
        if (verdict.ok)
          expect(alg.auf, alg.moves).toBe((verdict.auf - base + 4) % 4);
        // From the cube the picture shows: U as many times as it says, the algorithm,
        // and the layer is oriented with its corners in place.
        const before = ["", "U", "U2", "U'"][alg.auf] as string;
        const cube = patternOf(puzzle, shown);
        expect(
          ollcpDone(
            lastLayerOf(
              (before ? cube.applyAlg(before) : cube).applyAlg(alg.moves),
            ),
          ),
          `${c.id}: ${alg.moves}`,
        ).toBe(true);
      }
      // Every drill scramble leads to the case with the first two layers whole.
      expect(c.scrambles).toHaveLength(8);
      for (const scramble of c.scrambles)
        expect(
          ollcpOf(puzzle.defaultPattern().applyAlg(scramble)),
          scramble,
        ).toBe(key);
    }
    // No two pictures alike from any side.
    const views = cases.map(
      (c) => new Set([0, 1, 2, 3].map((k) => ollcpPicture(c, k))),
    );
    expect(new Set(views.flatMap((v) => [...v])).size).toBe(
      views.reduce((n, v) => n + v.size, 0),
    );
    // Sune's own case: the corners in place, solved by a Sune. The public list's first
    // for it is the left-hand Sune, from the opposite side (U2); the right one follows.
    const sune = cases.find((c) => c.label === "OLL 27-1");
    expect(sune?.algs.slice(0, 2).map((a) => [a.moves, a.auf])).toEqual([
      ["L U L' U L U2 L'", 2],
      ["R U R' U R U2 R'", 0],
    ]);
    // Our search finds the same candidates again for a sample of cases (the whole search
    // is ollcp-search.test.ts, behind ALGS_SEARCH=1).
    const t = tables(puzzle, "solved");
    for (const key of ["000001230222", "001103210012", "010103211221"])
      expect(searchOllcpCase(t, key).algs).toEqual(searched[key]);
  }, 300_000);
  it("F2L has 41 cases and every shipped grip solves the slot", async () => {
    const built = await rebuilt("f2l");
    const cases = trainerSet("f2l");
    expect(cases).toHaveLength(41);
    const count = (group: string) =>
      cases.filter((c) => c.group === group).length;
    expect(["top", "edge", "corner", "slot"].map(count)).toEqual([24, 6, 6, 5]);
    for (const c of cases) {
      expect(c.algs.length).toBeGreaterThan(0);
      expect(c.algs.every((a) => a.auf >= 0 && a.auf < 4)).toBe(true);
      for (const alg of c.algs) {
        expect(normalize(alg.moves), c.label).toBe(alg.moves);
        const verdict = await verifyF2l(c.id.slice(4), alg.moves);
        expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
      }
      // The picture is the pair as the main algorithm expects it.
      expect(pictureOf(c)).toBe(f2lStickers(f2lState(c.state)));
      expect(f2lKey(f2lState(c.state))).toBe(c.id.slice(4));
    }
    // The plainest insert: the case R U' R' makes is solved by R U R'.
    const puzzle = await kpuzzle();
    const made = f2lKey(f2lOf(puzzle.defaultPattern().applyAlg("R U' R'")));
    expect(cases.find((c) => c.id === `f2l-${made}`)?.algs[0]?.moves).toBe(
      "R U R'",
    );
    expect(built.rejected).toEqual([]);
  }, 120_000);
  it("the front left slot has the same 41 cases in the mirror, each algorithm verified there", async () => {
    const built = await rebuilt("f2l-left");
    const right = trainerSet("f2l");
    const left = trainerSet("f2l-left");
    // The same 41 numbers; which mirrored case has which is f2l-order.test.ts's.
    expect(left.map((c) => c.label).sort()).toEqual(
      right.map((c) => c.label).sort(),
    );
    const puzzle = await kpuzzle();
    for (const [i, c] of left.entries()) {
      const r = right[i] as (typeof right)[number];
      const key = r.id.slice(4);
      expect(c.id).toBe(`f2l-left-${key}`);
      expect(c.state).toBe(r.state);
      expect(c.algs.length).toBeGreaterThan(0);
      for (const alg of c.algs) {
        expect(normalize(alg.moves), c.label).toBe(alg.moves);
        const verdict = await verifyF2l(key, alg.moves, "left");
        expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
      }
      // From the cube the picture shows, U turned as many times as the algorithm says,
      // then the algorithm: the first two layers whole. The right slot the same way.
      for (const [set, cube] of [
        [
          c,
          mirrorPattern(placePair(puzzle.defaultPattern(), f2lState(c.state))),
        ],
        [r, placePair(puzzle.defaultPattern(), f2lState(r.state))],
      ] as const)
        for (const alg of set.algs) {
          const before = ["", "U", "U2", "U'"][alg.auf] as string;
          const after = (before ? cube.applyAlg(before) : cube).applyAlg(
            alg.moves,
          );
          expect(f2lSolved(after), `${set.id}: ${alg.moves}`).toBe(true);
        }
      // Its picture is the right one's in the mirror, a U turn there being U' here.
      expect(pictureOf(c)).toBe(f2lLeftStickers(f2lState(c.state)));
      for (const k of [1, 2, 3])
        expect(pictureOf(c, k)).toBe(pictureOf(r, 4 - k).replaceAll("R", "L"));
    }
    // The plainest insert on the left: L' U L makes the case L' U' L solves.
    const made = f2lKey(
      f2lOf(mirrorPattern(puzzle.defaultPattern().applyAlg("L' U L"))),
    );
    expect(left.find((c) => c.id === `f2l-left-${made}`)?.algs[0]?.moves).toBe(
      "L' U' L",
    );
    expect(built.rejected).toEqual([]);
  }, 120_000);
  for (const [set, slot, , insert, solves] of [
    ["f2l-back", "br", "RUB", "R' U R", "R' U' R"],
    ["f2l-back-left", "bl", "LUB", "L U' L'", "L U L'"],
  ] as const)
    it(`the ${slot.toUpperCase()} slot has the same 41 cases, each algorithm verified from its picture`, async () => {
      const built = await rebuilt(set);
      const right = trainerSet("f2l");
      const cases = trainerSet(set);
      expect(cases.map((c) => c.label).sort()).toEqual(
        right.map((c) => c.label).sort(),
      );
      const puzzle = await kpuzzle();
      for (const [i, c] of cases.entries()) {
        const key = (right[i] as (typeof right)[number]).id.slice(4);
        expect(c.id).toBe(`${set}-${key}`);
        expect(c.algs.length).toBeGreaterThan(0);
        expect(c.algs.every((a) => a.auf >= 0 && a.auf < 4)).toBe(true);
        // From the cube the picture shows, U turned as many times as the algorithm
        // says, then the algorithm: the first two layers whole.
        const cube = slotPattern(
          placePair(puzzle.defaultPattern(), f2lState(c.state)),
          slot as F2lSlot,
        );
        for (const alg of c.algs) {
          expect(normalize(alg.moves), c.label).toBe(alg.moves);
          const verdict = await verifyF2l(key, alg.moves, slot as F2lSlot);
          expect(verdict.ok, `${c.label}: ${alg.moves}`).toBe(true);
          const before = ["", "U", "U2", "U'"][alg.auf] as string;
          const after = (before ? cube.applyAlg(before) : cube).applyAlg(
            alg.moves,
          );
          expect(f2lSolved(after), `${c.id}: ${alg.moves}`).toBe(true);
        }
        expect(pictureOf(c)).toBe(
          slotStickers(f2lState(c.state), slot as F2lSlot),
        );
        expect(f2lKey(f2lState(c.state))).toBe(key);
      }
      // The plainest insert into the slot with the side beside it, no B turn.
      const made = f2lKey(
        f2lOf(
          unslotPattern(
            puzzle.defaultPattern().applyAlg(insert),
            slot as F2lSlot,
          ),
        ),
      );
      expect(cases.find((c) => c.id === `${set}-${made}`)?.algs[0]?.moves).toBe(
        solves,
      );
      expect(built.rejected).toEqual([]);
    }, 300_000);
});
