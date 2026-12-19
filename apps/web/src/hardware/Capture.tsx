import {
  encodeWav,
  hex,
  type PacketLogEntry,
  type RecordingSidecar,
  scrub,
} from "@cubehaus/hardware";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { backupFileName, download } from "../backup-file";
import { inPhoneApp, shareFile } from "../phone-app";
import { Choice } from "../screens/Choice";
import { bluetoothReach } from "./bluetooth";
import { connectHardware, disconnectHardware } from "./connect";
import {
  type HardwareKind,
  linkState,
  listenLink,
  setPacketTap,
  setTap,
  watchLink,
} from "./link";
import { hardwareWords } from "./words";
import "./hardware.css";
import { Back } from "../screens/Back";

const LIMIT = 30_000;

function newRecording() {
  return {
    started: null as number | null,
    blocks: [] as Float32Array[],
    packets: [] as PacketLogEntry[],
    samples: 0,
    sampleRate: 0,
    decoded: [] as RecordingSidecar["decoded"],
  };
}

export function Capture({ language }: { language: "en" | "ru" }) {
  const w = hardwareWords(language);
  const t = w.capture;
  const link = useSyncExternalStore(watchLink, linkState);
  const [kind, setKind] = useState<HardwareKind>("stackmat");
  const [timer, setTimer] = useState("");
  const [generation, setGeneration] = useState("");
  const [mode, setMode] = useState<NonNullable<RecordingSidecar["mode"]>>("");
  const [cable, setCable] = useState("");
  const [entry, setEntry] = useState("");
  const [displayed, setDisplayed] = useState<string[]>([]);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [saveFailed, setSaveFailed] = useState(false);
  const contents = useRef(newRecording());
  const ownConnection = useRef(false);
  const stem = useRef("");
  const reach = kind === "bluetooth" ? bluetoothReach() : null;
  const blocked = reach === "needsApp" || reach === "unsupported";
  const status = blocked ? reach : link.kind === kind ? link.status : "off";

  useEffect(
    () => () => {
      setTap(null);
      setPacketTap(null);
      if (ownConnection.current) disconnectHardware();
    },
    [],
  );

  const stop = useCallback(() => {
    setTap(null);
    setPacketTap(null);
    setRecording(false);
  }, []);

  useEffect(() => {
    if (!recording) return;
    const tick = setInterval(() => {
      const { started } = contents.current;
      if (started === null) return;
      const ms = Math.min(LIMIT, performance.now() - started);
      setElapsed(Math.floor(ms / 1000));
      if (ms >= LIMIT) stop();
    }, 200);
    const unlisten = listenLink((event) => {
      const capture = contents.current;
      if (event.type === "stopped" && capture.started !== null)
        capture.decoded.push({
          timeMs: event.timeMs,
          at: event.at - capture.started,
        });
    });
    return () => {
      clearInterval(tick);
      unlisten();
    };
  }, [recording, stop]);

  function start() {
    contents.current = newRecording();
    stem.current = backupFileName(new Date(), `signal-${Date.now()}`).slice(
      0,
      -5,
    );
    setDisplayed([]);
    setElapsed(0);
    setSaveFailed(false);
    setRecording(true);
    if (kind === "stackmat")
      setTap((samples, sampleRate) => {
        const capture = contents.current;
        capture.started ??= performance.now();
        capture.sampleRate = sampleRate;
        const remaining = sampleRate * (LIMIT / 1000) - capture.samples;
        if (remaining <= 0) return;
        const block = samples.slice(0, remaining);
        capture.blocks.push(block);
        capture.samples += block.length;
      });
    else
      setPacketTap((dir, bytes, inner) => {
        const capture = contents.current;
        const now = performance.now();
        capture.started ??= now;
        capture.packets.push({
          t: Math.round(now - capture.started),
          dir,
          hex: hex(bytes),
          ...(inner && { inner }),
        });
      });

    // Reconnect for Bluetooth to include service traffic from the first write.
    if (
      kind === "bluetooth" ||
      link.kind !== kind ||
      link.status !== "connected"
    ) {
      ownConnection.current = true;
      void connectHardware(kind);
    }
  }

  const ready = !recording && contents.current.started !== null;
  const health = link.kind === kind ? link.health : null;
  function safe(value: string) {
    return scrub(
      link.device ? value.replaceAll(link.device, "[device]") : value,
    );
  }

  function saveFile(extension: string, data: string | Blob) {
    const name = `${stem.current}.${extension}`;
    const saving = inPhoneApp() ? shareFile(name, data) : download(name, data);
    setSaveFailed(false);
    void saving?.catch(() => setSaveFailed(true));
  }

  function saveJson() {
    const capture = contents.current;
    const audio = kind === "stackmat" ? link.audio : null;
    const sidecar: RecordingSidecar = {
      format: "cubehaus-recording",
      version: 1,
      kind: kind === "stackmat" ? "audio" : "bluetooth",
      license: "CC0-1.0",
      ...(capture.sampleRate && { sampleRate: capture.sampleRate }),
      ...(audio && { requested: audio.requested, actual: audio.actual }),
      device: "[device]",
      timer: safe(timer),
      ...(kind === "stackmat" && { generation: safe(generation), mode }),
      cable: kind === "stackmat" ? safe(cable) : "",
      platform: navigator.userAgent,
      displayed,
      decoded: capture.decoded,
    };
    saveFile(
      "json",
      JSON.stringify(
        {
          ...sidecar,
          ...(kind === "bluetooth" && { packets: capture.packets }),
        },
        null,
        2,
      ),
    );
  }

  function saveWav() {
    const capture = contents.current;
    const samples = new Float32Array(capture.samples);
    let at = 0;
    for (const block of capture.blocks) {
      samples.set(block, at);
      at += block.length;
    }
    const wav = new Uint8Array(encodeWav(samples, capture.sampleRate));
    saveFile("wav", new Blob([wav], { type: "audio/wav" }));
  }

  return (
    <main data-part="hardware-capture" data-look="page" data-no-timer>
      <Back href="#/">{t.back}</Back>
      <h1>{t.title}</h1>
      <p>
        {language === "ru"
          ? (kind === "stackmat"
              ? "До 30 секунд аудио с выбранного входа. Микрофон может записать речь."
              : "До 30 секунд Bluetooth-пакетов и показаний таймера.") +
            " Запись остаётся здесь до сохранения файла. Проверьте его перед публикацией."
          : (kind === "stackmat"
              ? "Up to 30 seconds of audio from the selected input. A microphone may pick up voices."
              : "Up to 30 seconds of Bluetooth packets and timer readings.") +
            " The recording stays here until you save the file. Check it before sharing."}
      </p>
      <ul data-part="capture-rows" data-look="group">
        <li>
          <label htmlFor="capture-kind">{t.kind}</label>
          <Choice
            id="capture-kind"
            data-look="menu"
            value={kind}
            disabled={recording}
            onChange={(picked) => {
              setKind(picked === "bluetooth" ? "bluetooth" : "stackmat");
              contents.current = newRecording();
              setElapsed(0);
              setDisplayed([]);
            }}
          >
            <option value="stackmat">{w.inputs.stackmat}</option>
            <option value="bluetooth">{w.inputs.bluetooth}</option>
          </Choice>
        </li>
        <li>
          <label htmlFor="capture-model">{t.model}</label>
          <input
            id="capture-model"
            maxLength={80}
            value={timer}
            onChange={(event) => setTimer(event.currentTarget.value)}
          />
        </li>
        {kind === "stackmat" && (
          <>
            <li>
              <label htmlFor="capture-generation">{t.generation}</label>
              <input
                id="capture-generation"
                maxLength={30}
                value={generation}
                onChange={(event) => setGeneration(event.currentTarget.value)}
              />
            </li>
            <li>
              <label htmlFor="capture-mode">{t.mode}</label>
              <Choice
                id="capture-mode"
                data-look="menu"
                value={mode}
                onChange={(picked) => {
                  const value = picked;
                  setMode(value === "2-pad" || value === "4-pad" ? value : "");
                }}
              >
                <option value="">{t.unknown}</option>
                <option value="2-pad">{t.pads(2)}</option>
                <option value="4-pad">{t.pads(4)}</option>
              </Choice>
            </li>
            <li>
              <label htmlFor="capture-cable">{t.cable}</label>
              <input
                id="capture-cable"
                maxLength={80}
                value={cable}
                onChange={(event) => setCable(event.currentTarget.value)}
              />
            </li>
          </>
        )}
      </ul>
      <p role="status" data-part="hardware-line">
        {status === "unsupported" && kind === "bluetooth"
          ? w.bluetoothUnavailable
          : w.status[status]}
      </p>
      {health && (
        <p data-part="hardware-line">
          {w.health(health.packetsPerSecond, health.failures, health.polarity)}
        </p>
      )}
      <div data-part="capture-actions">
        {recording ? (
          <button
            type="button"
            data-look="plate"
            data-weight="primary"
            onClick={stop}
          >
            {t.stop}
          </button>
        ) : (
          <button
            type="button"
            data-look="plate"
            data-weight="primary"
            disabled={blocked}
            onClick={start}
          >
            {t.record}
          </button>
        )}
        {(recording || ready) && <span>{t.seconds(elapsed)}</span>}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!/^[\d]+(?::\d{2})?(?:[.,]\d{1,3})?$/.test(entry.trim())) return;
          setDisplayed([...displayed, entry.trim()]);
          setEntry("");
        }}
      >
        <label htmlFor="capture-display">{t.displayed}</label>
        <div data-part="capture-actions">
          <input
            id="capture-display"
            inputMode="decimal"
            maxLength={14}
            value={entry}
            onChange={(event) => setEntry(event.currentTarget.value)}
          />
          <button
            type="submit"
            data-look="plate"
            disabled={!/^[\d]+(?::\d{2})?(?:[.,]\d{1,3})?$/.test(entry.trim())}
          >
            {t.add}
          </button>
        </div>
      </form>
      {displayed.length > 0 && (
        <ol>
          {displayed.map((time, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: displayed times can repeat and are only appended.
            <li key={index}>{time}</li>
          ))}
        </ol>
      )}
      {ready && (
        <div data-part="capture-actions">
          {kind === "stackmat" && (
            <button type="button" data-look="plate" onClick={saveWav}>
              {t.wav}
            </button>
          )}
          <button type="button" data-look="plate" onClick={saveJson}>
            {t.export}
          </button>
        </div>
      )}
      {saveFailed && <p role="alert">{t.saveFailed}</p>}
    </main>
  );
}
