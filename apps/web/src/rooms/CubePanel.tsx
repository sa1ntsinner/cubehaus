import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { inPhoneApp, openPhoneSettings } from "../phone-app";
import { addressIn } from "./cube-address";

export type CubeKind = "i4" | "other";
/** Why there is no cube, where one was asked for. */
export type Why =
  | "dismissed"
  | "missing"
  | "off"
  /** Bluetooth itself is switched off on this phone. */
  | "radio"
  | "address"
  | "silent"
  | "model"
  | "lost"
  | "solve";

/** Why a connection failed. The driver's own words are for the log, not for a person. */
export function whyFailed(error: unknown, entered: boolean): Why {
  const { name = "", message = "" } = (error ?? {}) as Partial<Error>;
  if (/Unsupported GiiKER packet|3×3 required|Wrong device/.test(message))
    return "model";
  // The app's own list of cubes closed with none picked.
  if (/cancelled/i.test(message)) return "dismissed";
  if (name === "InvalidStateError" && /turned off/.test(message))
    return "radio";
  if (
    /NotAllowed|Security/.test(name) ||
    /adapter|turned off|BLE unsupported/i.test(message)
  )
    return "off";
  if (name === "NotFoundError") return inPhoneApp() ? "missing" : "dismissed";
  return entered ? "address" : "silent";
}

export function canConnect() {
  return inPhoneApp() || "bluetooth" in navigator;
}

/** One plate for everything said about the connection: a title, one line, what to press. */
function Panel({
  state,
  title,
  line,
  children,
}: {
  state: string;
  title: string;
  line: string;
  children?: ReactNode;
}) {
  return (
    <section data-part="cube-panel" data-state={state}>
      <div role="status">
        <h2>{title}</h2>
        <p>{line}</p>
      </div>
      {children}
    </section>
  );
}

export function CubePanel({
  ru,
  kind,
  why,
  waiting,
  asking,
  provide,
  connect,
  cancel,
}: {
  ru: boolean;
  /** The cube last asked for. */
  kind: CubeKind;
  why: Why | undefined;
  /** The scramble is still being made: there is nothing to connect to yet. */
  waiting: boolean;
  asking: boolean;
  /** The cube waits for its address: takes it. */
  provide: ((mac: string) => void) | undefined;
  connect: (kind: CubeKind) => void;
  cancel: () => void;
}) {
  const t = (en: string, translation: string) => (ru ? translation : en);
  const app = inPhoneApp();
  const [checking, check] = useState(false);
  useEffect(() => {
    if (!asking) check(false);
  }, [asking]);
  const stop = (
    <button
      type="button"
      data-look="plate"
      data-action="cube-cancel"
      onClick={cancel}
    >
      {t("Cancel", "Отмена")}
    </button>
  );
  if (provide)
    return (
      <Address
        ru={ru}
        stop={stop}
        provide={(mac) => {
          check(true);
          provide(mac);
        }}
      />
    );
  if (asking)
    return (
      <Panel
        state="asking"
        title={t("Connecting…", "Подключение…")}
        line={
          checking
            ? t(
                "Checking the address. Up to eight seconds.",
                "Проверяем адрес. До восьми секунд.",
              )
            : app
              ? t(
                  "Turn the cube once to wake it.",
                  "Поверните грань, чтобы разбудить куб.",
                )
              : kind === "i4"
                ? t(
                    "Pick the name that starts with GANi4.",
                    "Выберите имя, которое начинается с GANi4.",
                  )
                : t(
                    "Pick your cube in the browser’s list.",
                    "Выберите куб в списке браузера.",
                  )
        }
      >
        {stop}
      </Panel>
    );
  if (!canConnect())
    return (
      <Panel
        state="none"
        title={t(
          "No Bluetooth in this browser",
          "В этом браузере нет Bluetooth",
        )}
        line={t(
          "Open cubehaus in Chrome or in the iPhone app.",
          "Откройте cubehaus в Chrome или в приложении для iPhone.",
        )}
      />
    );
  const wake = t(
    "Turn the cube once to wake it, then connect again.",
    "Поверните грань, чтобы разбудить куб, и подключите снова.",
  );
  const said: Record<Why, [string, string]> = {
    dismissed: [
      t("No cube chosen", "Куб не выбран"),
      kind === "i4"
        ? t(
            "In the list, pick the name that starts with GANi4.",
            "В списке выберите имя, которое начинается с GANi4.",
          )
        : t("Pick your cube in the list.", "Выберите куб в списке."),
    ],
    missing: [t("Cube not found", "Куб не найден"), wake],
    radio: [
      t("Bluetooth is off", "Bluetooth выключен"),
      t("Turn it on and connect again.", "Включите его и подключите снова."),
    ],
    off: [
      t("Bluetooth is off or not allowed", "Bluetooth выключен или запрещён"),
      app
        ? t(
            "Allow it for cubehaus in the iPhone’s Settings.",
            "Разрешите его для cubehaus в Настройках iPhone.",
          )
        : t(
            "Turn it on and allow it for this site.",
            "Включите его и разрешите для этого сайта.",
          ),
    ],
    address: [
      t("No answer at this address", "По этому адресу нет ответа"),
      t(
        "Check the address, turn the cube once and connect again.",
        "Проверьте адрес, поверните грань и подключите снова.",
      ),
    ],
    silent: [t("The cube did not answer", "Куб не ответил"), wake],
    model: [
      t("This cube is not supported", "Этот куб не поддерживается"),
      t(
        "cubehaus cannot read its turns yet.",
        "cubehaus пока не умеет читать его ходы.",
      ),
    ],
    lost: [t("Cube disconnected", "Куб отключился"), wake],
    solve: [
      t("Cube disconnected", "Куб отключился"),
      t("This solve is not counted.", "Эта сборка не засчитана."),
    ],
  };
  const [title, line] = why
    ? said[why]
    : [
        t("Start with a solved cube", "Начните с собранного куба"),
        t(
          "Hold it white up, green in front.",
          "Белый сверху, зелёный спереди.",
        ),
      ];
  return (
    <Panel state={why ?? "start"} title={title} line={line}>
      <button
        type="button"
        data-look="plate"
        data-weight="primary"
        data-action="cube-connect"
        disabled={waiting}
        onClick={() => connect(kind)}
      >
        {kind === "i4"
          ? t("Connect GAN i4", "Подключить GAN i4")
          : t("Connect the cube", "Подключить куб")}
        <span data-part="cube-key" data-input="keys" aria-hidden="true">
          Enter
        </span>
      </button>
      {/* The iPhone asks once: after a refusal its own Settings are the only way. */}
      {why === "off" && app && (
        <button
          type="button"
          data-look="plate"
          data-action="phone-settings"
          onClick={() => void openPhoneSettings()}
        >
          {t("Open Settings", "Открыть Настройки")}
        </button>
      )}
    </Panel>
  );
}

function Address({
  ru,
  provide,
  stop,
}: {
  ru: boolean;
  provide: (mac: string) => void;
  stop: ReactNode;
}) {
  const t = (en: string, translation: string) => (ru ? translation : en);
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [entry, type] = useState("");
  const mac = addressIn(entry);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  // As long as an address, and none: say what one is made of.
  const wrong = !mac && entry.replace(/[^\p{L}\d]/gu, "").length >= 12;
  return (
    <form
      data-part="cube-panel"
      data-state="mac"
      onSubmit={(e) => {
        e.preventDefault();
        if (mac) provide(mac);
      }}
    >
      <div>
        <label htmlFor="gan-mac">
          {t("Cube MAC address", "MAC-адрес куба")}
        </label>
        <p id={id} data-wrong={wrong || undefined}>
          {wrong
            ? t(
                "Six pairs of digits and letters A–F.",
                "Шесть пар из цифр и букв A–F.",
              )
            : t(
                "A Bluetooth scanner on Android shows it. Asked once.",
                "Его покажет сканер Bluetooth на Android. Спросим один раз.",
              )}
        </p>
      </div>
      <input
        ref={field}
        id="gan-mac"
        type="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="characters"
        spellCheck={false}
        enterKeyHint="go"
        placeholder="00:00:00:00:00:00"
        aria-describedby={id}
        aria-invalid={wrong || undefined}
        value={entry}
        onPaste={(e) => {
          // Whatever stood around it, the field keeps the address alone.
          const found = addressIn(e.clipboardData.getData("text"));
          if (!found) return;
          e.preventDefault();
          type(found);
        }}
        onChange={(e) => type(e.currentTarget.value)}
      />
      <div data-part="cube-actions">
        {stop}
        <button
          type="submit"
          data-look="plate"
          data-weight="primary"
          disabled={!mac}
        >
          {t("Connect", "Подключить")}
        </button>
      </div>
    </form>
  );
}
