import { encode } from "uqr";
import type { HostPad } from "./host";
import { PUBLIC_SITE } from "./link";
import { padWords } from "./words";

function PairingCode({ code, label }: { code: string; label: string }) {
  const link = `${PUBLIC_SITE}/pad#${code}`;
  const { data } = encode(link, { border: 4 });
  return (
    <li data-setting="phone-pad-code" data-row-action>
      <span>{label}</span>
      <a
        data-part="pairing-code"
        href={link}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${label} ${code}`}
      >
        <code>{code}</code>
        <svg aria-hidden="true" viewBox={`0 0 ${data.length} ${data.length}`}>
          <path
            d={data
              .flatMap((line, y) =>
                line.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")),
              )
              .join("")}
          />
        </svg>
      </a>
    </li>
  );
}

export function PairingRows({
  host,
  enabled,
  language,
}: {
  host: HostPad;
  enabled: boolean;
  language: "en" | "ru";
}) {
  const words = padWords(language);
  const { state } = host;
  const open = state !== null && state.status !== "ended";
  return (
    <>
      <li data-setting="phone-pad" data-row-action>
        <span id="phone-pad-label">{words.title}</span>
        <button
          type="button"
          data-action="phone-pad-toggle"
          data-look="plate"
          data-size="compact"
          aria-describedby="phone-pad-label"
          disabled={!enabled && !open}
          onClick={open ? host.close : host.open}
        >
          {open ? words.disconnect : words.connect}
        </button>
      </li>
      {state?.status === "away" && (
        <li data-setting="phone-pad-status" role="status">
          {words.phoneAway}
        </li>
      )}
      {state?.status === "waiting" || state?.status === "away" ? (
        <PairingCode code={state.code} label={words.code} />
      ) : (
        state && (
          <li data-setting="phone-pad-status" role="status">
            {words[state.status]}
          </li>
        )
      )}
    </>
  );
}
