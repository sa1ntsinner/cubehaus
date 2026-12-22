import { ganMac } from "@cubehaus/hardware";
import { useState } from "react";
import { handOff } from "../backup-file";
import type { GanCapture, GanOptions } from "../hardware/gan-cube";

export function GanPairing({
  ru,
  log,
  connect,
}: {
  ru: boolean;
  log: GanCapture;
  connect: (options: GanOptions) => void;
}) {
  const [record, toggle] = useState(false);
  const [waiting, wait] = useState(false);
  const [provide, ask] = useState<(mac: string) => void>();
  const [entry, type] = useState("");
  const mac = ganMac(entry);
  if (provide)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (mac) {
            provide(mac);
            ask(undefined);
            type("");
          }
        }}
      >
        <label htmlFor="gan-mac">
          {ru ? "MAC-адрес куба" : "Cube MAC address"}
        </label>
        <div>
          <input
            id="gan-mac"
            type="text"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="00:00:00:00:00:00"
            value={entry}
            onChange={(e) => type(e.currentTarget.value)}
          />
        </div>
        <div>
          <button type="submit" disabled={!mac} data-primary="">
            {ru ? "Подключить" : "Connect"}
          </button>
        </div>
      </form>
    );
  if (waiting)
    return <p role="status">{ru ? "Подключение…" : "Connecting…"}</p>;
  return (
    <>
      <button
        type="button"
        data-primary=""
        onClick={() => {
          wait(true);
          if (record) log.start();
          else log.stop();
          connect({
            log,
            requestMac: () =>
              new Promise<string>((resolve) => ask(() => resolve)),
          });
        }}
      >
        {ru ? "Подключить GAN i4" : "Connect GAN i4"}
      </button>
      <button
        type="button"
        aria-pressed={record}
        data-look="toggle"
        onClick={() => toggle(!record)}
      >
        {ru ? "Лог пакетов" : "Packet log"}
      </button>
    </>
  );
}

export function GanLog({ ru, log }: { ru: boolean; log: GanCapture }) {
  const [failed, fail] = useState(false);
  if (!log.size) return null;
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          log.stop();
          fail(false);
          try {
            await handOff("cubehaus-gan-i4.json", log.file());
          } catch {
            fail(true);
          }
        }}
      >
        {ru ? "Сохранить лог" : "Save log"}
      </button>
      {failed && (
        <p role="alert">
          {ru
            ? "Не удалось сохранить лог. Повторите попытку."
            : "Couldn’t save the log. Try again."}
        </p>
      )}
    </>
  );
}
