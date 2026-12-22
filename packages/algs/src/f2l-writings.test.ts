import { createHash } from "node:crypto";
import { cubeState } from "@cubehaus/cube";
import { crossSolved, SLOTS, slotsSolved } from "@cubehaus/cube/pieces";
import { expect, it } from "vitest";
import {
  familyId,
  loadBase,
  pasteAlgorithms,
  personalAlgorithm,
  personalReader,
} from "./base";
import before from "./candidates/f2l-before.json";
import { buildPairs } from "./f2l-build";
import { f2lOrder } from "./f2l-order";
import { f2lWritings, pairOpening } from "./f2l-writings";
import { closeFrame } from "./family";
import { drags } from "./list-order";
import { loadTrainerSet } from "./load-set";
import { executionKey } from "./merge-variants";
import { canonical, inverse, pairFaces, pairSets, turns } from "./pair-state";
import { startOf } from "./start";
import { verifyF2l } from "./verify";

it("folds a stack on either side of the opening grip into the picture without changing the execution", () => {
  for (const [head, auf, grip, before] of [
    ["U d", 0, "d", 1],
    ["d' U'", 0, "d'", 3],
    ["U y", 2, "y", 3],
    ["U' y U2", 3, "y", 0],
    ["U2 d' U'", 1, "d'", 2],
    ["U y d", 0, "", 2],
    ["y' d", 3, "y2", 0],
    ["U x'", 3, "x'", 0],
    ["U D", 1, "D", 2],
    ["D y", 0, "u", 0],
    ["D' y'", 2, "u'", 2],
    ["u y'", 0, "D", 0],
    ["y u'", 2, "D'", 2],
  ] as const) {
    const body = "R U R' U y";
    const moves = `${head} ${body}`;
    const clean = [grip, body].filter(Boolean).join(" ");
    expect(pairOpening(moves, auf)).toEqual({ moves: clean, auf: before });
    expect(cubeState(3, `${turns[auf]} ${moves}`)).toEqual(
      cubeState(3, `${turns[before]} ${clean}`),
    );
    expect(executionKey("f2l", moves)).toBe(executionKey("f2l", clean));
  }
  expect(executionKey("f2l", "y' R U R' y")).not.toBe(
    executionKey("f2l", "d R U R' y"),
  );
});

it("keeps a genuine offset when the adjacent rotation cannot absorb it", () => {
  const moves = "D y' R U R' y D'";
  expect(pairOpening(moves, 2)).toEqual({ moves, auf: 2 });
});

it("offers the turned insert beside the sledge in Learn's first case", async () => {
  const [first] = f2lOrder("f2l");
  expect(first?.id).toBe("f2l-0101");
  const c = (await loadTrainerSet("f2l")).find((c) => c.id === first?.id);
  expect(
    [...(c?.algs ?? []), ...(c?.retiredAlgs ?? [])].map((a) => a.moves),
  ).toEqual(expect.arrayContaining(["F R' F' R", "F' U F", "y' R' U R y"]));
});

it("keeps both executions of the long front trigger on the same picture", async () => {
  const plain = "F' U2 F U F' U' F";
  const rotated = "y' R' U2 R U R' U' R";
  const id = "f2l-0001";
  expect(await verifyF2l("0001", rotated)).toEqual({ ok: true, auf: 0 });
  const f = (await loadBase("f2l"))
    .byId(id)
    ?.families.find((f) => f.id === familyId(plain));
  const options = [plain, closeFrame(rotated)];
  for (const moves of options) {
    expect(f?.variants).toContainEqual(
      expect.objectContaining({ moves, auf: 0, retired: false, requires: [] }),
    );
    expect(
      (await loadTrainerSet("f2l")).find((c) => c.id === id)?.algs,
    ).toContainEqual(expect.objectContaining({ moves, auf: 0 }));
  }
  const [pasted] = await pasteAlgorithms(rotated);
  const match = pasted?.matches.find((m) => m.set === "f2l");
  expect(match).toMatchObject({ caseId: id, auf: 0, moves: options[1] });
  expect(familyId(rotated)).toBe(f?.id);
});

it("recognises wide turns as U and a change of grip, including on paste", async () => {
  for (const [wide, plain] of [
    ["U' R U R' d R' U' R y", "R U R' U F' U' F"],
    ["R' U R d' R U2 R' y'", "R' U R U' B U2 B'"],
    ["d R' U R d' R U R'", "F' U F U' R U R'"],
  ] as const)
    expect(familyId(wide)).toBe(familyId(plain));
  const moves = "U' R U R' d R' U' R";
  const id = "f2l-0281";
  const record = await personalAlgorithm("f2l", id, moves, 123);
  expect(record.moves).toBe(moves);
  const c = (await (await personalReader([record])).database("f2l")).byId(id);
  const active = c?.families.filter((f) =>
    f.variants.some((v) => !v.retired && v.moves === closeFrame(moves)),
  );
  expect(active?.map((f) => f.id)).toEqual([familyId("R U R' U F' U' F")]);
});

// origin/main at 6eda656c. Include open cases and inactive ids, and the
// original trainer choices with their picture angle and retirement status.
const baseline = {
  FR: [
    "33361d5df5e4f6384213ac79519789a4fa84cb7c1924d51d5670ed5d6affb5d6",
    "8ba97076c247979b5fa85685dbc2041f05e5855532a40570acb9a8231167bedc",
  ],
  FL: [
    "fe378317648a932b78e8762bf985ea650a4591aefe7e3558ec87b8e9e75bf31f",
    "0e9d9d467dbb1ae713b6ce4a95fffd415ff60cc947e7615861e303065472cb49",
  ],
  BR: [
    "0d35f39a5f493f6e3713635a539210014dd3f142c14eb1c58ca83e7947c3f838",
    "a0dfb30479abe839ecffeba297fe7263497f43c63e4bfafd09209506b9dd441c",
  ],
  BL: [
    "60b9fedd439a4509ee5a7028f538504e7884e083adbe25f39efc47729787fdc3",
    "133ffbd918013c3f422dac7d902b0a133e5021034ad0d218da781f04b7444c2b",
  ],
};
const digest = (rows: unknown) =>
  createHash("sha256").update(JSON.stringify(rows)).digest("hex");

for (const slot of SLOTS) {
  const set = pairSets[slot];
  it(`${set} retains every original id and saved choice at its old angle`, async () => {
    const db = await loadBase(set);
    const { previous } = await buildPairs(slot);
    expect(digest(previous.sort())).toBe(baseline[slot][0]);
    for (const [id, families] of previous)
      expect(db.byId(id)?.families.map((f) => f.id)).toEqual(
        expect.arrayContaining(families),
      );
    const data = await loadTrainerSet(set);
    const snapshot = data.map((c) => {
      const old = before[c.id as keyof typeof before];
      const choices = [...c.algs, ...(c.retiredAlgs ?? [])];
      const choice = (moves: string, retired: boolean) => {
        const a = choices.find(
          (a) => a.moves === moves || a.aliases?.includes(moves),
        );
        expect.assert(a, `${c.id} ${moves}`);
        const angle =
          a.moves === moves
            ? a.auf
            : db
                .byId(c.id)
                ?.families.flatMap((f) => f.variants)
                .find((v) => !v.retired && v.moves === a.moves)
                ?.aliases?.find((x) => x.moves === moves)?.auf;
        expect(angle).toBeDefined();
        return [moves, angle, retired];
      };
      for (const moves of old.moves) choice(moves, false);
      return [
        c.id,
        c.state,
        old.moves[0],
        [
          ...old.moves
            .filter((m) => !/[yd]/.test(m))
            .map((m) => choice(m, false)),
          ...("retired" in old ? old.retired : []).map((m) => choice(m, true)),
        ].sort(),
      ];
    });
    expect(digest(snapshot)).toBe(baseline[slot][1]);
  }, 60000);
  it(`${set} offers both wrist turns for each front or back trigger`, async () => {
    const db = await loadBase(set);
    for (const c of db.cases)
      for (const f of c.families) {
        const live = f.variants.filter((v) => !v.retired);
        for (const v of live) {
          if (!/^[URFLBD2' ]+$/.test(v.moves) || !/[FB]/.test(v.moves))
            continue;
          for (const y of ["y", "y'"]) {
            // A D offset and its first y can share one wide turn.
            const options = live.filter((o) =>
              [o, ...(o.aliases ?? [])].some(
                (a) =>
                  a.moves.split(" ").find((t) => t.startsWith("y")) === y &&
                  a.auf === v.auf,
              ),
            );
            expect(options.length, `${c.id} ${v.moves} ${y}`).toBeGreaterThan(
              0,
            );
            if (!/[FB].*[RL].*[FB]/.test(v.moves)) {
              expect(
                options.some((o) => !/[FB]/.test(o.moves)),
                v.moves,
              ).toBe(true);
            }
          }
        }
      }
  });
  it(`${set} solves every variant at the stated angle with exactly the listed free slots`, async () => {
    const db = await loadBase(set);
    for (const c of db.cases) {
      const first = c.families[0]?.variants[0];
      expect.assert(first);
      const picture = ((first.setup ?? 0) - first.auf + 4) % 4;
      const from = inverse(
        [turns[first.auf], first.moves].filter(Boolean).join(" "),
      );
      for (const f of c.families)
        for (const v of f.variants) {
          const word = [turns[v.auf], v.moves].filter(Boolean).join(" ");
          const start = cubeState(3, inverse(word));
          const key = canonical(pairFaces(start, slot));
          const end = cubeState(3, `${from} ${word}`);
          const done = slotsSolved(end);
          if (
            key.key !== c.key ||
            (key.auf + picture) % 4 !== 0 ||
            !crossSolved(start) ||
            slotsSolved(start).includes(slot) ||
            !crossSolved(end) ||
            !done.includes(slot) ||
            SLOTS.some(
              (s) =>
                !first.requires.includes(s) &&
                !v.requires.includes(s) &&
                !done.includes(s),
            ) ||
            SLOTS.some(
              (s) =>
                s !== slot &&
                slotsSolved(start).includes(s) === v.requires.includes(s),
            )
          )
            throw Error(`${c.id} ${word}`);
        }
    }
  });
}

it("turns only the front trigger and joins a neighbouring U to the grip change", async () => {
  const words = f2lWritings("R U R' U F' U' F", 0);
  expect(words).toContainEqual({ moves: "R U R' U y' R' U' R y", auf: 0 });
  expect(words).toContainEqual({ moves: "R U R' d R' U' R y", auf: 0 });
  expect(f2lWritings("F' U F", 1)).toContainEqual({
    moves: "d R' U R y",
    auf: 0,
  });
  expect(f2lWritings("B U' B'", 3)).toContainEqual({
    moves: "d' R U' R' y'",
    auf: 0,
  });
  expect(f2lWritings("U' R U R' d R' U' R y", 0)).toContainEqual({
    moves: "U' R U R' U F' U' F",
    auf: 0,
  });
  expect(f2lWritings("F' U F U' R U R'", 1)).toEqual(
    expect.arrayContaining([
      { moves: "d R' U R y U' R U R'", auf: 0 },
      { moves: "y' R' U R d' R U R'", auf: 1 },
      { moves: "d R' U R d' R U R'", auf: 0 },
    ]),
  );
});

it("keeps the identity family for a change of grip alone", () => {
  expect(familyId("x")).toBe("identity");
});

it("keeps the borrowed slot and partner on regripped offsets", async () => {
  for (const set of Object.values(pairSets)) {
    const db = await loadBase(set);
    for (const c of db.cases)
      for (const f of c.families)
        for (const v of f.variants) {
          if (!v.offset || v.source === "regrip") continue;
          for (const { moves } of f2lWritings(v.moves, v.auf)) {
            const other = f.variants.find(
              (o) =>
                o.moves === moves || o.aliases?.some((a) => a.moves === moves),
            );
            expect(other?.offset, moves).toBe(v.offset);
            expect(other?.restore).toBe(v.restore);
            expect(other?.keyhole).toBe(v.keyhole);
            expect(other?.partner).toEqual(v.partner);
            expect(other?.pseudo).toEqual(v.pseudo);
          }
        }
  }
});

for (const set of Object.values(pairSets)) {
  it(`${set} includes a turned R/U or L/U choice whenever the protected base offers one`, async () => {
    const db = await loadBase(set);
    const cases = await loadTrainerSet(set);
    for (const c of cases) {
      const live = db
        .byId(c.id)
        ?.families.flatMap((f) =>
          f.variants.filter((v) => !v.retired && !v.requires.length),
        );
      expect.assert(live);
      for (const a of c.algs)
        expect(
          live.some((v) => v.moves === a.moves && v.auf === a.auf),
          `${c.id} ${a.moves}`,
        ).toBe(true);
      for (const grip of [/^[RUy2' ]+$/, /^[LUy2' ]+$/]) {
        const matches = ({ moves }: { moves: string }) =>
          moves.includes("y") && grip.test(moves);
        if (live.some(matches))
          expect(c.algs.some(matches), `${c.id} ${grip}`).toBe(true);
      }
    }
  });
  it(`${set} keeps every distinct protected grip in the flat list`, async () => {
    const db = await loadBase(set);
    for (const c of await loadTrainerSet(set)) {
      const grips = new Set(c.algs.map((a) => startOf(a, "none").moves));
      const families = db.byId(c.id)?.families ?? [];
      const star = families[0]?.variants[0];
      expect.assert(star, c.id);
      for (const f of families)
        for (const v of f.variants)
          if (!v.retired && !v.requires.length && !drags(v, star))
            expect(grips.has(startOf(v, "none").moves), v.moves).toBe(true);
    }
  });
  it(`${set} retains an unrotated writing and resolves every active variant to its own family`, async () => {
    const db = await loadBase(set);
    for (const c of db.cases) {
      // A plain writing can live under the stronger family's spelling of
      // a half turn. It still has to resolve to a live, unrotated grip.
      const plain = new Set(
        c.families
          .flatMap((f) => f.variants)
          .filter((v) => !v.retired && !/[xyzd]/.test(v.moves))
          .flatMap((v) => [v.moves, ...(v.aliases ?? []).map((a) => a.moves)]),
      );
      for (const f of c.families) {
        const live = f.variants.filter((v) => !v.retired);
        if (!live.length) continue;
        expect(
          f.variants.some((v) => plain.has(v.moves)),
          `${c.id} ${live[0]?.moves}`,
        ).toBe(true);
        for (const v of live) expect(familyId(v.moves, c), v.moves).toBe(f.id);
      }
    }
  });
}
