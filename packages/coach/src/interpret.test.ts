import { loadBase } from "@cubehaus/algs/base";
import { cubeState, type Face, inverseMove } from "@cubehaus/cube";
import { expect, it } from "vitest";
import { seededRandom } from "./fixture";
import { grip, outerTurns, rotateTo } from "./grip";
import * as coach from "./index";

export function raw(word: string, gap = 75) {
  const moves = word.split(" ");
  return {
    moves,
    offsets: moves.map((_, i) => i * gap),
    clock: "cube-clock" as const,
  };
}

export function check(
  input: coach.SensorTurns,
  expected: string,
  options: coach.InterpretSettings = {},
) {
  const saved = JSON.stringify(input);
  const reading = coach.interpretTurns(input, options);
  const word = reading.moves.map((m) => m.move).join(" ");
  expect(word, input.moves.join(" ")).toBe(expected);
  const start = "D F' U2 L B";
  const replay = cubeState(3, [start, word].join(" "));
  expect(grip(replay)).toBe(reading.finalFrame);
  expect(cubeState(3, rotateTo(replay, "UF"), replay)).toEqual(
    cubeState(3, [start, ...input.moves].join(" ")),
  );
  expect(JSON.stringify(input)).toBe(saved);
  expect(coach.interpretTurns(JSON.parse(saved), reading.settings)).toEqual(
    reading,
  );
  expect(
    reading.moves.flatMap((m) =>
      Array.from({ length: m.to - m.from }, (_, i) => m.from + i),
    ),
  ).toEqual(input.moves.map((_, i) => i));
  return reading;
}

it("reads either order of M prime, and the next turn in the new grip", () => {
  expect(coach).toHaveProperty("interpretTurns");
  expect(coach.SLICE_WINDOW_MS).toBe(130);
  for (const word of ["R' L F", "L R' F"]) {
    const result = check(raw(word, 130), "M' U");
    expect(result.moves[0]).toMatchObject({
      from: 0,
      to: 2,
      before: "UF",
      after: "FD",
      evidence: "time",
    });
    expect(result.counts).toMatchObject({
      stm: 2,
      htm: 3,
      qtm: 3,
      rotations: 0,
      tps: 2 / 0.26,
    });
    expect(result.pairGaps).toContainEqual(
      expect.objectContaining({ gapMs: 130, accepted: true }),
    );
  }
});

it("keeps measured rejections, interleaved turns and cancellations", () => {
  const result = check(raw("R L'", 131), "R L'");
  expect(result.pairGaps[0]).toMatchObject({ gapMs: 131, accepted: false });
  check(raw("R L'", 131), "M", { windowMs: 140 });
  check(raw("R L", 25), "R L");
  check(raw("R L' R' L"), "M M'");
  expect(check(raw("R' F L", 25), "R' F L").pairGaps[0]).toMatchObject({
    accepted: false,
    reason: "interleaved",
  });
  check(raw("R L' F R' L"), "M D M'");
});

it("pairs a complete double in every delivery order, including a slow middle gap", () => {
  for (const word of [
    "R R L' L'",
    "L' L' R R",
    "R L' R L'",
    "L' R L' R",
    "R L' L' R",
    "L' R R L'",
    "R2 L2",
    "R' R' L L",
  ]) {
    const r = check(raw(word, 110), "M2");
    expect(r.counts).toMatchObject({ stm: 1, htm: 2, qtm: 4, rotations: 0 });
  }
  check({ ...raw("R L' R L'"), offsets: [0, 125, 420, 441] }, "M2");
  check({ ...raw("R R L' L'"), offsets: [0, 110, 118, 231] }, "M2");
  check({ ...raw("R R L' L'"), offsets: [0, 30, 410, 460] }, "R2 L2");
});

it("keeps the U perm in the original grip at speed and reads both LSE examples", () => {
  const random = seededRandom(23);
  for (let trial = 0; trial < 40; trial++) {
    const pair = () => (random() < 0.5 ? "R L'" : "L' R");
    const a = raw(
      [
        pair(),
        pair(),
        "D",
        pair(),
        "F F",
        random() < 0.5 ? "L R'" : "R' L",
        "D",
        pair(),
        pair(),
      ].join(" "),
    );
    let t = 0;
    a.offsets = a.moves.map((_, i) => {
      if (i) t += 20 + Math.floor(random() * 101);
      return t;
    });
    const r = check(a, "M2 U M U2 M' U M2");
    expect(r.finalFrame).toBe("UF");
    expect(r.counts.stm).toBe(7);
  }
  check(raw("R' L F R L' U2 R' L F R L'"), "M' U M U2 M' U M");
  check(raw("R' L F2 R2 L2 B2 R' L"), "M' U2 M2 U2 M'");
});

it("uses clock gaps across packets and never treats estimated intervals as evidence", () => {
  check({ ...raw("L R'", 95), observations: { notifications: [2, 3] } }, "M'");
  check({ ...raw("L R'", 170), observations: { notifications: [2, 2] } }, "M'");
  for (const observations of [{}, { recoveredIndices: [1] }]) {
    const r = check({ ...raw("L R'", 50), recovered: 1, observations }, "M'");
    expect(r.moves[0]?.evidence).not.toBe("time");
    expect(r.pairGaps[0]).toMatchObject({
      quality: "recovered",
      accepted: true,
    });
    expect(r.counts.approximate).toBe(true);
  }
  expect(
    check({ ...raw("R' L", 0), clock: "arrival" }, "M'").pairGaps[0]?.quality,
  ).toBe("arrival");
});

it("keeps unsupported E and S candidates as faces, even in a fast G perm", () => {
  const g = "R2 U R' U R' U' R U' R2 D U' R' U R D'";
  check(raw(g, 55), g);
  check(raw("F B' D U'", 10), "F B' D U'");
});

it("keeps ordinary half turns intact when a middle pair is unsupported", () => {
  check(raw("U U D' D'"), "U2 D2");
  check(raw("R2 L' L'"), "M2");
  check(raw("L L R2"), "M2");
});

it("fuses a matching grip change once, and preserves the face with no evidence", () => {
  const stream = raw("L F R' F'", 100);
  expect(check(stream, "L F R' F'").moves[0]?.confidence).not.toBe("high");
  const wide = check(
    { ...stream, rotations: [{ move: "x", ms: 95 }] },
    "r U R' U'",
  );
  expect(wide.counts.rotations).toBe(0);
  expect(wide.moves[0]?.evidence).toBe("gyro");
  check({ ...raw("L R' F"), rotations: [{ move: "x", ms: 140 }] }, "M' U");
  check(
    {
      ...raw("R R L' L' D"),
      rotations: [
        { move: "x'", ms: 90 },
        { move: "x'", ms: 245 },
      ],
    },
    "M2 U",
  );
  check({ ...raw("R' L F"), rotations: [{ move: "z", ms: 120 }] }, "M' U");
  check(
    {
      ...raw("R L' F R' L"),
      observations: { steady: [{ from: -80, to: 420 }] },
    },
    "R L' F R' L",
  );
  check({ ...raw("D U' B"), rotations: [{ move: "y", ms: 90 }] }, "E' R");
  check(
    { ...raw("F B'"), observations: { steady: [{ from: -80, to: 125 }] } },
    "S'",
  );
});

it("names independent rotation events in the grip at that point", () => {
  const input = {
    ...raw("U F R", 600),
    rotations: [
      { move: "x", ms: 240 },
      { move: "z", ms: 820 },
    ],
  };
  const r = check(input, "U x U y F");
  expect(r.counts).toMatchObject({
    stm: 3,
    htm: 3,
    qtm: 3,
    rotations: 2,
    tps: 2.5,
  });
  expect(r.moves[1]).toMatchObject({
    from: 1,
    to: 1,
    ms: 240,
    evidence: "gyro",
  });
  check({ ...raw("U R", 700), rotations: [{ move: "z", ms: 360 }] }, "U z D");
  check(input, "U F R", { finalFrame: "UF" });
});

function step(input: coach.SensorTurns, ...algorithms: string[]) {
  return { steps: [{ from: 0, to: input.moves.length, algorithms }] };
}

it("matches only entire case writings in their step, including E and S", () => {
  for (const [sensor, word] of [
    ["U2 D2 L R' F2 B2 R' L", "E2 M E2 M'"],
    ["F B' R F' B", "S' U S"],
    ["L F R' F'", "r U R' U'"],
    ["R U R' U' R' L F R F' L'", "R U R' U' M' U R U' r'"],
    ["R L' F R' L", "R L' F R' L"],
  ] as const) {
    const input = raw(sensor);
    check(input, word, step(input, word));
  }
  const input = raw("L F R' F'");
  const wide = "r U R' U'";
  check(input, "L F R' F'", step(input, wide, "L F R' F'"));
  check(input, "L F R' F'", step(input, "r U R'"));
  check(input, "L F R' F'", { ...step(input, wide), finalFrame: "UF" });
  const conflict = check(
    { ...input, rotations: [{ move: "y", ms: 25 }] },
    wide,
    step(input, wide),
  );
  expect(conflict.moves[0]?.confidence).not.toBe("high");
  const rotation = check(input, "x L U R' U'", step(input, "x L U R' U'"));
  expect(rotation.moves[0]?.evidence).toBe("algorithm");
  expect(rotation.counts.rotations).toBe(1);
  check(raw("L R'", 180), "L R'", step(raw("L R'"), "M'"));
});

it("looks up the case from stickers and rejects the same trigger out of context", () => {
  for (const [sensor, word] of [
    ["L F R' F' L' F R F'", "L F R' F' L' F R F'"],
    ["R U R' U' R' L F R F' L'", "R U R' U' M' U R U' r'"],
    [
      "R2 U R' U R' U' R U' R2 D U' R' U R D'",
      "R2 U R' U R' U' R U' R2 D U' R' U R D'",
    ],
  ] as const) {
    const input = raw(sensor);
    const scramble = input.moves.map(inverseMove).reverse().join(" ");
    const r = check(
      {
        ...input,
        scramble,
        observations: { steady: [{ from: -50, to: 2000 }] },
      },
      word,
    );
    expect(r.moves.some((m) => m.evidence === "algorithm")).toBe(true);
  }
  const input = raw("L F R' F' L' F R F'");
  const scramble = input.moves.map(inverseMove).reverse().join(" ");
  check(
    {
      ...input,
      scramble,
      rotations: [
        { move: "x", ms: 80 },
        { move: "x'", ms: 380 },
      ],
    },
    "r U R' U' r' F R F'",
  );
  check({ ...input, scramble: "D" }, "L F R' F' L' F R F'");
  const alg = "S' R U R' U R U2 R' U S";
  const turns = outerTurns(alg.split(" "));
  check(
    {
      ...raw(turns.join(" ")),
      scramble: turns.map(inverseMove).reverse().join(" "),
    },
    alg,
  );
});

it("infers a change of hold at a case boundary only for a matching reading", () => {
  const input = raw("D B U B' U B U2 B'");
  const scramble = input.moves.map(inverseMove).reverse().join(" ");
  const r = check({ ...input, scramble }, "D y R U R' U R U2 R'");
  expect(r.moves[1]?.evidence).toBe("algorithm");
  check({ ...input, scramble }, "D B U B' U B U2 B'", { finalFrame: "UF" });
});

it("recovers random slice and wide variants from the base, with either sensor order and random gaps", async () => {
  const random = seededRandom(521);
  for (const set of ["pll", "oll", "coll", "f2l"] as const) {
    const base = await loadBase(set);
    const choices = base.cases.flatMap((c) => {
      const algorithms = c.families.flatMap((f) =>
        f.variants.map((v) => v.moves),
      );
      // Exclude physically indistinguishable alternatives, including
      // opposite-face commutation and a double reported as two ticks.
      const key = (word: string) => {
        const runs: string[][] = [];
        for (const m of outerTurns(word.split(" "))) {
          const f = m.charAt(0);
          const axis = "URFDLB".indexOf(f) % 3;
          if (axis !== "URFDLB".indexOf(runs.at(-1)?.[0] ?? "?") % 3)
            runs.push([]);
          runs.at(-1)?.push(f);
          if (m.includes("2")) runs.at(-1)?.push(f);
        }
        return runs.map((run) => run.sort().join("")).join(" ");
      };
      const keys = algorithms.map(key);
      return algorithms.flatMap((word, j) => {
        const physical = keys[j] as string;
        return /[MESurfdlb]/.test(word) &&
          keys.indexOf(physical) === keys.lastIndexOf(physical)
          ? [{ word, algorithms }]
          : [];
      });
    });
    expect(choices.length).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) {
      const choice = choices[Math.floor(random() * choices.length)];
      if (!choice) throw Error();
      const { word, algorithms } = choice;
      const moves: string[] = [];
      let centres = cubeState(3, "");
      for (const token of word.split(" ")) {
        const faces = outerTurns([token]).map(
          (t) => centres[t[0] as Face][4] + t.slice(1),
        );
        if (random() < 0.5) faces.reverse();
        if (faces[0]?.includes("2")) {
          const quarters = faces.map(
            (face, k) => face.charAt(0) + (k ? "'" : ""),
          );
          moves.push(...quarters, ...quarters);
        } else moves.push(...faces);
        centres = cubeState(3, token, centres);
      }
      let ms = 0;
      const offsets = moves.map((_, j) => {
        if (j) ms += 20 + Math.floor(random() * 101);
        return ms;
      });
      const input = { moves, offsets };
      check(input, word, step(input, ...algorithms));
    }
  }
});

it("never spends a separate rotation on either adjoining face", () => {
  check({ ...raw("U R", 100), rotations: [{ move: "z", ms: 78 }] }, "U z D");
  check(
    { ...raw("L F R' F' R", 150), rotations: [{ move: "y", ms: 565 }] },
    "r U R' U' z' U",
    { steps: [{ from: 0, to: 4, algorithms: ["r U R' U'"] }] },
  );
});

it("does not use a repaired turn's interpolation as a slice clock", () => {
  const r = check(
    {
      ...raw("R' L F", 340),
      recovered: 1,
      observations: { recoveredIndices: [1] },
    },
    "M' U",
  );
  expect(r.moves[0]?.evidence).toBe("recovered");
  expect(r.pairGaps[0]?.quality).toBe("recovered");
});
