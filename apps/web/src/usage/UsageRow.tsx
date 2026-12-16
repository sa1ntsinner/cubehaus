import { useSyncExternalStore } from "react";
import { Switch } from "../screens/Switch";
import { browserSaysNo, chooseUsage, usageChosen, watchUsage } from "./count";

const words = {
  en: "Usage counts",
  ru: "Счётчики использования",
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
  const refused = browserSaysNo();
  return (
    <li data-setting="usage">
      <label htmlFor="setting-usage">{words[language]}</label>
      <Switch
        id="setting-usage"
        checked={chosen && !refused}
        disabled={disabled || refused}
        onChange={chooseUsage}
      />
    </li>
  );
}
