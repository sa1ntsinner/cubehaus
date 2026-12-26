import type { HostPad } from "./host";
import { padWords } from "./words";

/**
 * On the timer, where the device line stands: a quiet word while the paired phone cannot be
 * heard. Nothing while it is connected, as for the other timers (HardwareLine).
 */
export function PadLine({
  host,
  language,
}: {
  host: HostPad;
  language: "en" | "ru";
}) {
  const words = padWords(language);
  const status = host.state?.status;
  if (status !== "away" && status !== "dropped") return null;
  return (
    <p
      data-part="notice"
      data-kind="hardware"
      data-device="phone-pad"
      role="status"
      data-no-timer
    >
      {words.title}: {status === "away" ? words.phoneAway : words.dropped}
    </p>
  );
}
