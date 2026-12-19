import { useSyncExternalStore } from "react";
import { Switch } from "../screens/Switch";
import {
  browserSaysNo,
  chooseUsage,
  temporaryRefusal,
  usageChosen,
  watchUsage,
} from "./count";

const words = {
  en: "Share usage statistics",
  ru: "Отправлять статистику использования",
};

/**
 * Settings › Data: the anonymous usage counts (usage/count.ts), on this device only. Where
 * the browser asks sites not to track, the switch stands off and cannot be turned on:
 * the browser's word holds whatever the row says.
 */
export function UsageRow({
  language,
  disabled,
}: {
  language: "en" | "ru";
  disabled?: boolean;
}) {
  const chosen = useSyncExternalStore(watchUsage, usageChosen, () => true);
  const temporary = useSyncExternalStore(
    watchUsage,
    temporaryRefusal,
    () => false,
  );
  const refused = browserSaysNo();
  return (
    <li data-setting="usage">
      <label htmlFor="setting-usage">
        {words[language]}
        {temporary && (
          <small role="status">
            <br />
            {language === "ru"
              ? "Выключено. Не удалось сохранить выбор на устройстве."
              : "Off. Couldn’t save this choice on this device."}
          </small>
        )}
      </label>
      <Switch
        id="setting-usage"
        checked={chosen && !refused}
        disabled={disabled || refused}
        onChange={chooseUsage}
      />
    </li>
  );
}
