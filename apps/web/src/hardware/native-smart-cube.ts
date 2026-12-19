import { GiiKERCube } from "cubing/bluetooth";

interface NativeBLE {
  initialize(): Promise<void>;
  requestDevice(options: {
    namePrefix: string;
  }): Promise<{ deviceId: string; name?: string }>;
  connect(id: string, lost: () => void): Promise<void>;
  disconnect(id: string): Promise<void>;
  read(id: string, service: string, characteristic: string): Promise<DataView>;
  startNotifications(
    id: string,
    service: string,
    characteristic: string,
    receive: (v: DataView) => void,
  ): Promise<void>;
}

// The narrow GATT subset used by cubing.js 0.66.1's GiiKER driver. Never expose a
// global Web Bluetooth shim: timers and other drivers own their own connections.
export async function nativeGiiKer(signal: AbortSignal, ble: NativeBLE) {
  signal.throwIfAborted();
  await ble.initialize();
  signal.throwIfAborted();
  const { deviceId: id, name } = await ble.requestDevice({ namePrefix: "Gi" });
  signal.throwIfAborted();
  if (name?.startsWith("Gi2")) throw new Error("3×3 required");
  let closed = false;
  let cube: GiiKERCube | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", close);
    void ble.disconnect(id).catch(() => {});
  };
  const lost = () => {
    if (closed) return;
    close();
    cube?.dispatchEvent(new Event("disconnect"));
  };
  const check = () => {
    signal.throwIfAborted();
    if (closed) throw new Error("Disconnected");
  };
  const packet = (value: DataView) => {
    // The driver's initial getPattern() requires a plain 20-byte position.
    if (value.byteLength !== 20 || value.getUint8(18) === 167)
      throw new Error("Unsupported GiiKER packet");
    return new DataView(
      new Uint8Array(value.buffer, value.byteOffset, 20).slice().buffer,
    );
  };
  try {
    await ble.connect(id, lost);
    signal.addEventListener("abort", close, { once: true });
    check();
    const server = {
      device: { name },
      disconnect: close,
      async getPrimaryService(service: string) {
        return {
          async getCharacteristic(channel: string) {
            const target = Object.assign(new EventTarget(), {
              value: new DataView(new ArrayBuffer(0)),
              async readValue() {
                check();
                const value = await ble.read(id, service, channel);
                check();
                return packet(value);
              },
              async startNotifications() {
                check();
                await ble.startNotifications(id, service, channel, (value) => {
                  if (closed) return;
                  try {
                    target.value = packet(value);
                    target.dispatchEvent(
                      new Event("characteristicvaluechanged"),
                    );
                  } catch {
                    lost();
                  }
                });
                check();
              },
            });
            return target;
          },
        };
      },
    };
    cube = await GiiKERCube.connect(
      server as unknown as Parameters<typeof GiiKERCube.connect>[0],
    );
    check();
    return cube;
  } catch (error) {
    close();
    throw error;
  }
}
