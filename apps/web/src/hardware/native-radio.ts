/** What the phone's Bluetooth plugin gives before a scan. */
export interface NativeRadio {
  initialize(): Promise<void>;
  isEnabled?(): Promise<boolean>;
}

/**
 * The plugin makes a new Bluetooth manager at every `initialize` and lets go of the old
 * one, and with it, without a word, of whatever was connected: a cube would end the timer's
 * connection and the other way round. So it is asked once, for timers and cubes together,
 * and again only after it failed.
 */
const ready = new WeakMap<NativeRadio, Promise<void>>();

/**
 * Makes Bluetooth ready for a scan. A refusal is a `NotAllowedError`; Bluetooth switched off
 * is said at once, where a scan would only find nothing for its whole length.
 */
export async function openRadio(ble: NativeRadio): Promise<void> {
  let opening = ready.get(ble);
  if (!opening) {
    opening = ble.initialize();
    ready.set(ble, opening);
  }
  try {
    await opening;
  } catch (error) {
    if (ready.get(ble) === opening) ready.delete(ble);
    if (/denied|unauthori[sz]ed/i.test(String(error)))
      throw new DOMException("Bluetooth access denied", "NotAllowedError");
    throw error;
  }
  if ((await ble.isEnabled?.()) === false)
    throw new DOMException("Bluetooth is turned off", "InvalidStateError");
}
