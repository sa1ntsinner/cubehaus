import {
  GAN_I4_PREFIX,
  GAN_NAME_PREFIXES,
  ganAdvertMac,
} from "@cubehaus/hardware";

export type ScanKind = "timer" | "i4";
export const prefixes = {
  timer: [...GAN_NAME_PREFIXES, "QY-Timer", "QY-Adapter"],
  i4: [GAN_I4_PREFIX],
};

export function advertAddress(entries: Iterable<[number | string, DataView]>) {
  for (const [company, view] of entries) {
    const mac = ganAdvertMac(
      Number(company),
      new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
    );
    if (mac) return mac;
  }
  return null;
}
