import { createExternalGuard, type ExternalEvent } from "@cubehaus/timer";
import { describe, expect, it } from "vitest";
import { Aes128 } from "./aes";
import { crc16ccitt, crc16modbus } from "./crc";
import { encodeGanPacket, GanState, ganEvents, parseGanPacket } from "./gan";
import {
  ackFrames,
  encodeFrames,
  encodeInner,
  encodeQiyiEvent,
  helloFrames,
  parseQiyiEvent,
  QiyiReassembler,
  qiyiEvents,
  qiyiMacFromAdvert,
  qiyiMacFromName,
} from "./qiyi";
import { fromHex, hex } from "./recording";

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

describe("checksums and the block cipher", () => {
  it("match the published check values", () => {
    expect(crc16ccitt(ascii("123456789"))).toBe(0x29b1);
    expect(crc16modbus(ascii("123456789"))).toBe(0x4b37);
  });

  it("AES-128 encrypts the FIPS-197 example and decrypts it back", () => {
    const aes = new Aes128(fromHex("000102030405060708090a0b0c0d0e0f"));
    const plain = fromHex("00112233445566778899aabbccddeeff");
    const cipher = aes.encrypt(plain);
    expect(hex(cipher)).toBe("69c4e0d86a7b0430d8cdb78070b4c55a");
    expect(hex(aes.decrypt(cipher))).toBe(hex(plain));
  });
});

describe("GAN timer packets", () => {
  // Hand-written: 1:07.930 stopped, CRC computed apart from this code.
  const stopped = fromHex("fe 08 01 04 01 07 a2 03 ed 7a");
  const running = fromHex("fe 04 01 03 5d 1e");

  it("reads a stopped time and a running state", () => {
    expect(parseGanPacket(stopped)).toEqual({
      state: GanState.Stopped,
      timeMs: 67_930,
    });
    expect(parseGanPacket(running)).toEqual({ state: GanState.Running });
    expect(
      hex(encodeGanPacket({ state: GanState.Stopped, timeMs: 67_930 })),
    ).toBe(hex(stopped));
  });

  it("refuses a bad CRC, a truncated packet and a wrong length byte", () => {
    const bad = stopped.slice();
    bad[9] = (bad[9] ?? 0) ^ 1;
    expect(parseGanPacket(bad)).toBeNull();
    expect(parseGanPacket(stopped.slice(0, 8))).toBeNull();
    const length = stopped.slice();
    length[1] = 9;
    expect(parseGanPacket(length)).toBeNull();
  });

  it("records one solve from a capture-like sequence, the repeated stop and a reconnect included", () => {
    const guard = createExternalGuard();
    const sequence: number[][] = [
      [GanState.Idle, 0],
      [GanState.HandsOn],
      [GanState.HandsOff],
      [GanState.HandsOn],
      [GanState.GetSet],
      [GanState.Running],
      [GanState.Stopped, 7_346],
      [GanState.Stopped, 7_346],
      [GanState.Finished],
    ];
    const accepted: ExternalEvent[] = [];
    let at = 0;
    const feed = (state: number, timeMs?: number) => {
      const packet = parseGanPacket(
        encodeGanPacket({
          state: state as GanState,
          ...(timeMs === undefined ? {} : { timeMs }),
        }),
      );
      if (!packet) throw new Error("packet did not parse");
      at += 100;
      for (const event of ganEvents(packet, at)) {
        const kept = guard.accept(event);
        if (kept) accepted.push(kept);
      }
    };
    for (const [state, time] of sequence) feed(state ?? 0, time);
    // A reconnect after the stop: the timer reports STOPPED again.
    accepted.push(
      guard.accept({ type: "disconnected", at: 5000 }) as ExternalEvent,
    );
    feed(GanState.Stopped, 7_346);
    // Disconnected mid-solve: no result.
    feed(GanState.Idle, 0);
    feed(GanState.Running);
    guard.accept({ type: "disconnected", at: 9000 });
    feed(GanState.Stopped, 3_000);
    const stops = accepted.filter((e) => e.type === "stopped");
    expect(stops).toEqual([{ type: "stopped", timeMs: 7_346, at: 700 }]);
  });
});

describe("QiYi timer frames", () => {
  // Built apart from this code (openssl and a separate CRC) for QY-Timer-1234.
  const hello = [
    "00214000b184ec1dd45d0cc825b158664e350c03",
    "01b809c1ebfb8edf9e20f8dceef81e629c",
  ];
  // A record: counter 2, 7.346 s, inspection 12 s, device sequence 7.
  const record = [
    "0020400003fb31106a6b7147778ae765859357b0",
    "0156255cc978f296b59347a0199a140b72",
  ];

  it("derives the MAC from the name and from the advertisement", () => {
    expect(qiyiMacFromName("QY-Timer-1234")).toBe("CC:A1:00:00:12:34");
    expect(qiyiMacFromName("QY-Adapter-ab0f")).toBe("CC:A8:00:00:AB:0F");
    expect(qiyiMacFromName("GAN-1234")).toBeNull();
    expect(
      qiyiMacFromAdvert([0x34, 0x12, 0x00, 0x00, 0xa1, 0xcc, 0x01, 0x21]),
    ).toBe("CC:A1:00:00:12:34");
  });

  it("sends the hello with the reversed MAC, 31 bytes in two frames", () => {
    expect(helloFrames("CC:A1:00:00:12:34").map(hex)).toEqual(hello);
    expect(hex(ackFrames(7)[0] ?? []).slice(0, 8)).toBe("00114000");
  });

  it("reassembles a record from two notifications and turns it into a stop", () => {
    const join = new QiyiReassembler();
    expect(join.push(fromHex(record[0] ?? ""))).toBeNull();
    const message = join.push(fromHex(record[1] ?? ""));
    expect(message).toMatchObject({ sendSeq: 7, ackSeq: 1, command: 0x1003 });
    const data = parseQiyiEvent(message?.payload ?? []);
    expect(data).toEqual([
      { kind: "record", counter: 2, timeMs: 7346, inspectionMs: 12000 },
    ]);
    expect(qiyiEvents(data[0] ?? { kind: "battery", percent: 0 }, 50)).toEqual([
      { type: "stopped", timeMs: 7346, seq: 2, at: 50 },
    ]);
  });

  it("drops an out-of-order continuation and a corrupt block", () => {
    const join = new QiyiReassembler();
    join.push(fromHex(record[0] ?? ""));
    const wrongIndex = fromHex(record[1] ?? "");
    wrongIndex[0] = 2;
    expect(join.push(wrongIndex)).toBeNull();
    const corrupt = fromHex(record[1] ?? "");
    corrupt[5] = (corrupt[5] ?? 0) ^ 0x10;
    join.push(fromHex(record[0] ?? ""));
    expect(join.push(corrupt)).toBeNull();
    expect(join.failures).toBe(2);
  });

  it("splits a three-block message and keeps each record once, a resent one included", () => {
    const guard = createExternalGuard();
    const device = (seq: number, payload: number[]) =>
      encodeFrames(
        encodeInner({ sendSeq: seq, ackSeq: 0, command: 0x1003, payload }),
      );
    const states = encodeQiyiEvent([
      { kind: "state", state: "running", timeMs: 1356 },
      { kind: "battery", percent: 44 },
      { kind: "state", state: "running", timeMs: 2469 },
    ]);
    expect(device(3, states)).toHaveLength(3);
    const join = new QiyiReassembler();
    const events: ExternalEvent[] = [];
    let at = 0;
    const play = (frames: Uint8Array[]) => {
      for (const frame of frames) {
        const message = join.push(frame);
        if (!message) continue;
        at += 1000;
        for (const data of parseQiyiEvent(message.payload))
          for (const event of qiyiEvents(data, at)) {
            const kept = guard.accept(event);
            if (kept) events.push(kept);
          }
      }
    };
    const recordOf = (counter: number, timeMs: number) =>
      encodeQiyiEvent([{ kind: "record", counter, timeMs, inspectionMs: 0 }]);
    play(
      device(1, encodeQiyiEvent([{ kind: "state", state: "idle", timeMs: 0 }])),
    );
    play(
      device(
        2,
        encodeQiyiEvent([{ kind: "state", state: "running", timeMs: 20 }]),
      ),
    );
    play(device(3, states));
    play(device(4, recordOf(1, 5292)));
    play(device(5, recordOf(1, 5292)));
    play(
      device(6, encodeQiyiEvent([{ kind: "state", state: "idle", timeMs: 0 }])),
    );
    play(
      device(
        7,
        encodeQiyiEvent([{ kind: "state", state: "running", timeMs: 20 }]),
      ),
    );
    play(device(8, recordOf(2, 7346)));
    expect(
      events
        .filter((e) => e.type === "stopped")
        .map((e) => e.type === "stopped" && e.timeMs),
    ).toEqual([5292, 7346]);
    expect(events.find((e) => e.type === "running")?.at).toBe(2000 - 20);
  });
});
it.each(["GAN", "QiYi"])(
  "accepts exactly 100 %s results through repeats and resets",
  (driver) => {
    const guard = createExternalGuard();
    const times: number[] = [];
    for (let i = 1; i <= 100; i++) {
      const at = i * 20000;
      const events =
        driver === "GAN"
          ? [
              GanState.Idle,
              GanState.Running,
              GanState.Stopped,
              GanState.Stopped,
            ].flatMap((state) => {
              const packet = parseGanPacket(
                encodeGanPacket({
                  state,
                  timeMs: state === GanState.Stopped ? 10000 + i : 0,
                }),
              );
              return packet ? ganEvents(packet, at) : [];
            })
          : parseQiyiEvent(
              encodeQiyiEvent([
                { kind: "state", state: "idle", timeMs: 0 },
                { kind: "state", state: "running", timeMs: 10 },
                ...Array(2).fill({
                  kind: "record",
                  counter: i,
                  timeMs: 10000 + i,
                  inspectionMs: 0,
                }),
              ]),
            ).flatMap((item) => qiyiEvents(item, at));
      for (const event of events) {
        const accepted = guard.accept(event);
        if (accepted?.type === "stopped") times.push(accepted.timeMs);
      }
    }
    expect(times).toEqual(Array.from({ length: 100 }, (_, i) => 10001 + i));
  },
);
