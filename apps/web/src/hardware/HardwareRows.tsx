import { formatTime } from "@cubehaus/core";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { inPhoneApp, openPhoneSettings } from "../phone-app";
import { Choice } from "../screens/Choice";
import type { Settings } from "../settings";
import { PHONE_APP_URL } from "../support-config";
import { connectHardware, disconnectHardware } from "./connect";
import { type HardwareKind, linkState, watchLink } from "./link";
import { rememberTimer } from "./nearby";
import { bluetoothReach } from "./reach";
import { hardwareWords, statusWord } from "./words";
import "./hardware.css";
import { Back } from "../screens/Back";

/** Settings › Timer: what starts the timer, and the connection when it is outside. */
export function HardwareRows({
  values,
  enabled,
  set,
  sheet,
  onSheet,
  phone,
}: {
  values: Pick<Settings, "timerInput" | "language" | "precision">;
  enabled: boolean;
  set: (value: Settings["timerInput"]) => void;
  sheet: boolean;
  onSheet: (open: boolean) => void;
  /** A touch phone: its own input is the screen, so the first choice says just that. */
  phone: boolean;
}) {
  const words = hardwareWords(values.language);
  const link = useSyncExternalStore(watchLink, linkState);
  const kind = values.timerInput === "keys" ? null : values.timerInput;
  // Where this browser cannot reach a Bluetooth timer at all, the row says so before
  // anyone taps; the iPhone app reaches one through its own plugin ("app").
  const reach = kind === "bluetooth" ? bluetoothReach() : null;
  const blocked =
    reach === "needsApp" || reach === "unsupported" ? reach : null;
  const live =
    link.kind === kind &&
    (link.status === "asking" ||
      link.status === "listening" ||
      link.status === "returning" ||
      link.status === "connected");
  return (
    <>
      <li data-setting="timerInput">
        <label htmlFor="setting-timerInput">{words.input}</label>{" "}
        <Choice
          id="setting-timerInput"
          data-look="menu"
          value={values.timerInput}
          disabled={!enabled}
          onChange={(picked) => {
            const value = picked;
            disconnectHardware();
            set(value === "stackmat" || value === "bluetooth" ? value : "keys");
          }}
        >
          <option value="keys">
            {phone ? words.inputs.screen : words.inputs.keys}
          </option>
          <option value="stackmat">{words.inputs.stackmat}</option>
          <option value="bluetooth">{words.inputs.bluetooth}</option>
        </Choice>
      </li>
      {kind && (
        <li data-setting="hardware" data-row-action>
          <span id="hardware-label">{words.timer}</span>
          <span data-part="hardware-status" role="status">
            {blocked
              ? blocked === "unsupported"
                ? words.bluetoothUnavailable
                : words.status.needsApp
              : statusWord(
                  words,
                  kind,
                  link.kind === kind ? link.status : "off",
                )}
          </span>
          {!blocked && (
            <button
              type="button"
              data-action="hardware-connect"
              data-look="plate"
              data-size="compact"
              aria-describedby="hardware-label"
              disabled={!enabled}
              onClick={() => {
                if (live) disconnectHardware();
                else onSheet(true);
              }}
            >
              {live ? words.disconnect : words.connect}
            </button>
          )}
          {/* An iPhone browser has no Bluetooth: the app that has it, one tap away. */}
          {blocked === "needsApp" && (
            <a
              href={PHONE_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-action="phone-app"
              data-look="plate"
              data-size="compact"
              aria-describedby="hardware-label"
            >
              {words.getApp}
            </a>
          )}
        </li>
      )}
      {kind &&
        sheet &&
        createPortal(
          <ConnectSheet
            kind={kind}
            language={values.language}
            precision={values.precision}
            onClose={() => onSheet(false)}
          />,
          document.body,
        )}
    </>
  );
}

/**
 * One sheet: what to plug in or switch on, a live status line, and a test that asks for
 * one start and stop and shows the time the app heard.
 */
function ConnectSheet({
  kind,
  language,
  precision,
  onClose,
}: {
  kind: HardwareKind;
  language: "en" | "ru";
  precision: 2 | 3;
  onClose: () => void;
}) {
  const words = hardwareWords(language);
  const link = useSyncExternalStore(watchLink, linkState);
  const modal = useRef<HTMLDialogElement>(null);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [mac, setMac] = useState("");
  const macValid = !mac || /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac);
  useEffect(() => {
    if (kind !== "stackmat" || link.status === "asking") return;
    let active = true;
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((devices) => {
        if (active)
          setMicrophones(
            devices.filter(
              (device) =>
                device.kind === "audioinput" &&
                device.deviceId &&
                device.deviceId !== "default",
            ),
          );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [kind, link.status]);
  const reach = kind === "bluetooth" ? bluetoothReach() : null;
  const blocked = reach === "needsApp" || reach === "unsupported";

  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      // Leaving before permission or pairing completes withdraws the request.
      // An established link, on the other hand, belongs to the timer.
      const current = linkState();
      if (
        current.kind === kind &&
        (current.status === "asking" ||
          (kind === "bluetooth" && current.status === "listening") ||
          (current.status === "returning" && current.device === null))
      )
        disconnectHardware();
    };
  }, [kind]);

  const status = blocked
    ? reach === "unsupported"
      ? words.bluetoothUnavailable
      : words.status.needsApp
    : link.kind !== kind
      ? words.status.off
      : link.nearby
        ? words.pick
        : statusWord(words, kind, link.status);
  const live = link.kind === kind && link.status !== "off";
  const failed =
    link.kind === kind &&
    (link.status === "denied" ||
      link.status === "failed" ||
      link.status === "notChosen" ||
      link.status === "notFound" ||
      link.status === "radioOff" ||
      link.status === "noInput" ||
      link.status === "busy" ||
      link.status === "unsupported" ||
      link.status === "lost");

  const connect = (another = false) => {
    // Connect disappears during pairing. Keep keyboard focus inside
    // this dialog so Escape cannot close Settings behind it.
    modal.current?.querySelector<HTMLElement>("[data-back]")?.focus();
    void connectHardware(kind, { deviceId, mac, another });
  };
  const connected = link.kind === kind && link.status === "connected";
  // The iPhone asks once: after a refusal its own Settings are the only way.
  const refused =
    inPhoneApp() && link.kind === kind && link.status === "denied";

  return (
    <dialog
      ref={modal}
      data-part="hardware-sheet"
      data-no-timer
      aria-labelledby="hardware-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Escape closes this sheet only: Settings and the timer listen for it on the window.
      onKeyDown={(event) => {
        if (event.key === "Escape") event.stopPropagation();
      }}
    >
      <section>
        <Back data-action="dialog-close" onClick={onClose}>
          {words.back}
        </Back>
        <h1 id="hardware-title" data-look="title">
          {words.title[kind]}
        </h1>
        {!blocked && <p data-part="hardware-plug">{words.plug[kind]}</p>}
        {microphones.length > 0 && (
          <div data-part="hardware-microphone">
            <label htmlFor="hardware-microphone">{words.microphone}</label>
            <Choice
              id="hardware-microphone"
              value={deviceId}
              onChange={(picked) => {
                const deviceId = picked;
                setDeviceId(deviceId);
                if (live) void connectHardware(kind, { deviceId });
              }}
            >
              <option value="">{words.defaultMic}</option>
              {microphones.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `${words.microphone} ${index + 1}`}
                </option>
              ))}
            </Choice>
          </div>
        )}
        <p
          data-part="hardware-line"
          role="status"
          data-status={blocked ? reach : live ? link.status : "off"}
        >
          {status}
          {live && !failed && link.device ? ` · ${link.device}` : ""}
        </p>
        {link.kind === kind && link.nearby && (
          <ul data-part="hardware-nearby">
            {link.nearby.list.map((timer, index) => (
              <li key={timer.id}>
                <button
                  type="button"
                  data-look="plate"
                  data-action="hardware-pick"
                  onClick={() => link.nearby?.choose(timer.id)}
                >
                  {timer.name}
                  {index === 0 && ` · ${words.nearest}`}
                </button>
              </li>
            ))}
          </ul>
        )}
        {/* A refusal or Bluetooth switched off is not the address's fault. */}
        {kind === "bluetooth" &&
          failed &&
          link.status !== "denied" &&
          link.status !== "radioOff" && (
            <form
              id="hardware-address"
              data-part="hardware-microphone"
              onSubmit={(event) => {
                event.preventDefault();
                if (macValid) connect();
              }}
            >
              <label htmlFor="hardware-mac">{words.mac}</label>
              <input
                id="hardware-mac"
                maxLength={17}
                value={mac}
                onChange={(event) => setMac(event.currentTarget.value)}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                enterKeyHint="go"
              />
            </form>
          )}
        {connected && (
          <p data-part="hardware-test" role="status">
            {link.lastStop === null
              ? words.test
              : words.heard(formatTime(link.lastStop, { precision }))}
          </p>
        )}
        <nav>
          {refused && (
            <button
              type="button"
              data-action="phone-settings"
              data-look="plate"
              data-weight="primary"
              onClick={() => void openPhoneSettings()}
            >
              {words.settings}
            </button>
          )}
          {!blocked && (!live || failed) && (
            <button
              type="button"
              data-action="hardware-start"
              data-look="plate"
              data-weight={refused ? undefined : "primary"}
              disabled={!macValid}
              onClick={() => connect()}
            >
              {words.connect}
            </button>
          )}
          {connected && (
            <button
              type="button"
              data-action="hardware-done"
              data-look="plate"
              onClick={onClose}
            >
              {words.done}
            </button>
          )}
          {/* A timer alone, or chosen before, connects by itself: the way to another. */}
          {connected && reach === "app" && (
            <button
              type="button"
              data-action="hardware-another"
              data-look="plate"
              onClick={() => {
                rememberTimer(null);
                connect(true);
              }}
            >
              {words.another}
            </button>
          )}
        </nav>
      </section>
    </dialog>
  );
}
