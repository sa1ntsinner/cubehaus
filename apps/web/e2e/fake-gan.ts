import {
  fromHex,
  GAN_CUBE_NOTIFY,
  GAN_CUBE_SERVICE,
  GAN_CUBE_WRITE,
  ganCipher,
  hex,
} from "@cubehaus/hardware";
import type { Page } from "@playwright/test";

/**
 * A GAN i4 behind the browser's own Bluetooth: `navigator.bluetooth` is stood in for, and
 * everything over it (the chooser, the address, the encrypted packets, the clock) is the
 * app's real path. It is as strict as a browser: only a device the filters name is found,
 * only a service that was asked for opens, each channel does its own work alone, and
 * nothing arrives before notifications start or after the link is gone. The cube keeps its
 * position between connections and answers with it.
 */
export const MAC = "02:00:00:00:EE:FE";
const NAME = "GANi4_EEFE";
const CODES = { U: 2, R: 32, F: 8, D: 1, L: 16, B: 4 } as const;

type Cycle = {
  corners: readonly number[];
  twists?: readonly number[];
  edges: readonly number[];
  flips?: readonly number[];
};
// Kociemba's cubies, as the packets have them: URF UFL ULB UBR DFR DLF DBL DRB and
// UR UF UL UB DR DF DL DB FR FL BL BR. What stands in each place after a quarter turn.
const TURNS: Record<keyof typeof CODES, Cycle> = {
  U: {
    corners: [3, 0, 1, 2, 4, 5, 6, 7],
    edges: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  },
  R: {
    corners: [4, 1, 2, 0, 7, 5, 6, 3],
    twists: [2, 0, 0, 1, 1, 0, 0, 2],
    edges: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  },
  F: {
    corners: [1, 5, 2, 3, 0, 4, 6, 7],
    twists: [1, 2, 0, 0, 2, 1, 0, 0],
    edges: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
    flips: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  },
  D: {
    corners: [0, 1, 2, 3, 5, 6, 7, 4],
    edges: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  },
  L: {
    corners: [0, 2, 6, 3, 4, 1, 5, 7],
    twists: [0, 1, 2, 0, 0, 2, 1, 0],
    edges: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  },
  B: {
    corners: [0, 1, 3, 7, 4, 5, 2, 6],
    twists: [0, 0, 1, 2, 0, 0, 2, 1],
    edges: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
    flips: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  },
};

/** The cube itself: where every piece is, whoever is listening. */
class Position {
  private corners = Array.from({ length: 8 }, (_, i) => ({ piece: i, by: 0 }));
  private edges = Array.from({ length: 12 }, (_, i) => ({ piece: i, by: 0 }));

  turn(face: keyof typeof CODES, quarters: number) {
    const { corners, twists, edges, flips } = TURNS[face];
    const moved = (
      from: { piece: number; by: number }[],
      places: readonly number[],
      turned: readonly number[] | undefined,
      base: number,
    ) =>
      places.map((place, i) => {
        const { piece, by } = from[place] ?? { piece: 0, by: 0 };
        return { piece, by: (by + (turned?.[i] ?? 0)) % base };
      });
    for (let n = 0; n < quarters; n += 1) {
      this.corners = moved(this.corners, corners, twists, 3);
      this.edges = moved(this.edges, edges, flips, 2);
    }
  }

  /** The state packet, its last corner and last edge left out as the cube leaves them. */
  packet(serial: number) {
    const bits = (values: number[], width: number) =>
      values.map((n) => n.toString(2).padStart(width, "0")).join("");
    const body = [
      bits(
        this.corners.slice(0, 7).map((c) => c.piece),
        3,
      ),
      bits(
        this.corners.slice(0, 7).map((c) => c.by),
        2,
      ),
      "00",
      bits(
        this.edges.slice(0, 11).map((e) => e.piece),
        4,
      ),
      bits(
        this.edges.slice(0, 11).map((e) => e.by),
        1,
      ),
    ]
      .join("")
      .padEnd(128, "0");
    const bytes = body.match(/.{8}/g)?.map((byte) => Number.parseInt(byte, 2));
    return `ed0e${two(serial)}00${hex(new Uint8Array(bytes ?? []))}`;
  }
}
const two = (n: number) => n.toString(16).padStart(2, "0");

/** What the page's side of the stand-in answers to. */
type Hooks = {
  fakeGan: {
    push(bytes: number[]): void;
    drop(gone: boolean): void;
    back(): void;
    settle(pick: boolean): void;
    waiting(): boolean;
    open(): number;
  };
  fakeGanWrote(bytes: number[]): Promise<void>;
};

export type FakeCube = {
  /** One or more turns as written (`R`, `U2`, `F'`), `ms` of the cube's clock apart. */
  turn(moves: string, ms?: number): Promise<void>;
  /** The same, told all at once, as a phone hands over what it held back. */
  burst(moves: string, ms?: number): Promise<void>;
  battery(percent: number): Promise<void>;
  /** The link drops for a moment; with `gone`, the cube is out of reach from then on. */
  drop(gone?: boolean): Promise<void>;
  /** Within reach again after `drop(true)`: the app calls it back by itself. */
  back(): Promise<void>;
  /** With `chooser: "wait"`: the oldest chooser still open is answered. */
  choose(pick?: boolean): Promise<void>;
  /** Until a chooser is open: the app loads its driver first, a moment after the press. */
  chooser(): Promise<unknown>;
  /** How many links to the cube are open. */
  links(): Promise<number>;
};

export async function fakeGan(
  page: Page,
  {
    chooser = "pick",
    advert = false,
    mac = MAC,
    battery = 85,
  }: {
    /** `dismiss`: the chooser is closed; `wait`: it stays open until `choose`. */
    chooser?: "pick" | "dismiss" | "wait";
    /** The browser reads the address by itself, so nothing is asked. */
    advert?: boolean;
    mac?: string;
    battery?: number;
  } = {},
): Promise<FakeCube> {
  const cipher = ganCipher(mac);
  const position = new Position();
  let serial = 5;
  let clock = 1000;
  /** The turns made, by serial: a cube keeps its last and tells them when asked. */
  const made = new Map<number, number>();
  const send = (packet: string) =>
    page.evaluate(
      (bytes) => (window as unknown as Hooks).fakeGan.push(bytes),
      [...cipher.encrypt(fromHex(packet.padEnd(40, "0")))],
    );
  await page.exposeFunction("fakeGanWrote", async (bytes: number[]) => {
    const asked = hex(cipher.decrypt(new Uint8Array(bytes)));
    if (asked.startsWith("dd0400ed")) await send(position.packet(serial));
    if (asked.startsWith("d104")) {
      const byte = (at: number) =>
        Number.parseInt(asked.slice(at * 2, at * 2 + 2), 16);
      const [last, count] = [byte(2), byte(4)];
      const told = Array.from({ length: count }, (_, i) =>
        (made.get((last - i) & 255) ?? 0).toString(16),
      );
      await send(`d1${two(1 + count / 2)}${two(last)}${told.join("")}`);
    }
    if (asked.startsWith("dd0400ef")) await send(`ef0200${two(battery)}`);
  });
  await page.addInitScript(
    ({ chooser, advert, ids, name, address }) => {
      type Options = {
        filters?: { namePrefix?: string }[];
        optionalServices?: string[];
        optionalManufacturerData?: number[];
      };
      const links = new Set<{
        hear(bytes: number[]): void;
        lose(): void;
      }>();
      let away = false;
      const waiting: ((pick: boolean) => void)[] = [];
      const refuse = (what: string, why: string) => {
        throw new DOMException(what, why);
      };
      const made = (options: Options) => {
        let value: DataView | undefined;
        let notifying = false;
        const heard = Object.assign(new EventTarget(), {
          properties: { notify: true },
          async startNotifications() {
            if (!gatt.connected) refuse("Not connected", "NetworkError");
            notifying = true;
          },
          async writeValueWithResponse() {
            refuse("Not writable", "NotSupportedError");
          },
        });
        Object.defineProperty(heard, "value", { get: () => value });
        const written = Object.assign(new EventTarget(), {
          properties: { write: true },
          async startNotifications() {
            refuse("Does not notify", "NotSupportedError");
          },
          async writeValueWithResponse(data: ArrayBufferView | ArrayBuffer) {
            if (!gatt.connected) refuse("Not connected", "NetworkError");
            const bytes = ArrayBuffer.isView(data)
              ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
              : new Uint8Array(data);
            void (window as unknown as Hooks).fakeGanWrote([...bytes]);
          },
        });
        const link = {
          hear(bytes: number[]) {
            if (!notifying || !gatt.connected) return;
            value = new DataView(new Uint8Array(bytes).buffer);
            heard.dispatchEvent(new Event("characteristicvaluechanged"));
          },
          lose() {
            gatt.connected = false;
            notifying = false;
            links.delete(link);
            device.dispatchEvent(new Event("gattserverdisconnected"));
          },
        };
        const gatt = {
          connected: false,
          async connect() {
            if (away) refuse("Out of reach", "NetworkError");
            gatt.connected = true;
            links.add(link);
            return {
              async getPrimaryService(service: string) {
                if (!gatt.connected) refuse("Not connected", "NetworkError");
                if (!options.optionalServices?.includes(service))
                  refuse("Not allowed to access the service", "SecurityError");
                if (service !== ids.service)
                  refuse("No such service", "NotFoundError");
                return {
                  async getCharacteristic(id: string) {
                    if (id === ids.notify) return heard;
                    if (id === ids.write) return written;
                    return refuse("No such characteristic", "NotFoundError");
                  },
                };
              },
            };
          },
          disconnect() {
            if (gatt.connected) link.lose();
          },
        };
        const device = Object.assign(new EventTarget(), {
          id: "fake-i4",
          name,
          gatt,
          ...(advert
            ? {
                async watchAdvertisements() {
                  // The company id's low byte is GAN's; the high one is any.
                  const company = 0x0201;
                  const event = new Event("advertisementreceived");
                  const tail = address.map((b) => Number.parseInt(b, 16));
                  const granted =
                    options.optionalManufacturerData?.includes(company);
                  Object.assign(event, {
                    manufacturerData: new Map(
                      granted
                        ? [
                            [
                              company,
                              new DataView(
                                new Uint8Array([0, 1, 2, ...tail.reverse()])
                                  .buffer,
                              ),
                            ],
                          ]
                        : [],
                    ),
                  });
                  device.dispatchEvent(event);
                },
              }
            : {}),
        });
        return device;
      };
      (window as unknown as Pick<Hooks, "fakeGan">).fakeGan = {
        push: (bytes) => {
          for (const link of [...links]) link.hear(bytes);
        },
        drop: (gone) => {
          away = gone;
          for (const link of [...links]) link.lose();
        },
        back: () => {
          away = false;
        },
        settle: (pick) => waiting.shift()?.(pick),
        waiting: () => waiting.length > 0,
        open: () => links.size,
      };
      Object.defineProperty(navigator, "bluetooth", {
        configurable: true,
        value: {
          async requestDevice(options: Options) {
            if (!options.filters?.length)
              throw new TypeError("Either filters or acceptAllDevices");
            const pick =
              chooser === "wait"
                ? await new Promise<boolean>((done) => waiting.push(done))
                : chooser === "pick";
            // What no filter names is not in the list, so it cannot be picked.
            if (
              !pick ||
              !options.filters.some(
                ({ namePrefix }) => namePrefix && name.startsWith(namePrefix),
              )
            )
              refuse("User cancelled", "NotFoundError");
            return made(options);
          },
        },
      });
    },
    {
      chooser,
      advert,
      name: NAME,
      ids: {
        service: GAN_CUBE_SERVICE,
        notify: GAN_CUBE_NOTIFY,
        write: GAN_CUBE_WRITE,
      },
      address: mac.split(":"),
    },
  );
  function* packets(moves: string, ms: number) {
    for (const move of moves.split(/\s+/).filter(Boolean)) {
      const face = move[0] as keyof typeof CODES;
      const back = move.endsWith("'");
      for (let n = move.includes("2") ? 2 : 1; n > 0; n -= 1) {
        position.turn(face, back ? 3 : 1);
        serial = (serial + 1) & 255;
        clock += ms;
        made.set(serial, "DUBFLR".indexOf(face) * 2 + (back ? 1 : 0));
        const at = new Uint8Array(4);
        new DataView(at.buffer).setUint32(0, clock, true);
        const code = CODES[face] + (back ? 64 : 0);
        yield `0107${hex(at)}${two(serial)}00${two(code)}`;
      }
    }
  }
  const chooserOpen = () =>
    page.waitForFunction(() => (window as unknown as Hooks).fakeGan.waiting());
  return {
    chooser: chooserOpen,
    async turn(moves, ms = 150) {
      for (const packet of packets(moves, ms)) await send(packet);
    },
    burst: (moves, ms = 150) =>
      page.evaluate(
        (all) => {
          for (const bytes of all)
            (window as unknown as Hooks).fakeGan.push(bytes);
        },
        [...packets(moves, ms)].map((packet) => [
          ...cipher.encrypt(fromHex(packet.padEnd(40, "0"))),
        ]),
      ),
    battery: (percent) => send(`ef0200${two(percent)}`),
    drop: (gone = false) =>
      page.evaluate(
        (gone) => (window as unknown as Hooks).fakeGan.drop(gone),
        gone,
      ),
    back: () =>
      page.evaluate(() => (window as unknown as Hooks).fakeGan.back()),
    choose: async (pick = true) => {
      await chooserOpen();
      await page.evaluate(
        (yes) => (window as unknown as Hooks).fakeGan.settle(yes),
        pick,
      );
    },
    links: () =>
      page.evaluate(() => (window as unknown as Hooks).fakeGan.open()),
  };
}
