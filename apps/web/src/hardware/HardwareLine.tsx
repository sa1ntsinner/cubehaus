import { useSyncExternalStore } from "react";
import type { Settings } from "../settings";
import { linkState, watchLink } from "./link";
import { hardwareWords, statusWord } from "./words";
import "./hardware.css";

/**
 * On the timer, one quiet line while the chosen outside timer is not connected, with the
 * way to connect it. Nothing while it is connected.
 */
export function HardwareLine({
  input,
  language,
}: {
  input: Settings["timerInput"];
  language: "en" | "ru";
}) {
  const link = useSyncExternalStore(watchLink, linkState);
  if (input === "keys") return null;
  const mine = link.kind === input;
  if (mine && link.status === "connected") return null;
  const words = hardwareWords(language);
  const status = !mine
    ? words.status.off
    : link.status === "lost"
      ? words.lost
      : statusWord(words, input, link.status);
  return (
    <p data-part="notice" data-kind="hardware" role="status">
      {words.title[input]}: {status}
      {(!mine ||
        (link.status !== "listening" &&
          link.status !== "asking" &&
          link.status !== "returning")) && (
        <>
          {" "}
          <a
            href="#/settings/timer/connect"
            data-action="hardware-reconnect"
            data-look="plate"
            data-size="compact"
            data-no-timer
          >
            {words.connect}
          </a>
        </>
      )}
    </p>
  );
}
