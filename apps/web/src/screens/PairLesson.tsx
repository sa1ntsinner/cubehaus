import { useState } from "react";
import { readPlatform } from "../db/safety";
import { lessonHash, pairInfo } from "../pair-lesson";
import { inPhoneApp } from "../phone-app";
import { LinkCode } from "./LinkCode";
import { ShareButton } from "./ShareButton";

/** Only public case coordinates travel in the link, never the chosen moves. */
export function PairLesson({
  id,
  angle,
  ru,
}: {
  id: string;
  angle: number;
  ru: boolean;
}) {
  const card = pairInfo(id);
  const [copied, setCopied] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  if (!card) return null;
  const url = `https://cubehaus.app/${lessonHash(id, angle)}`;
  return (
    <div data-part="pair-lesson">
      <a
        href="https://speedcubedb.com/a/3x3/F2L"
        target="_blank"
        rel="noopener noreferrer"
      >
        SpeedCubeDB #{card.source}
      </a>
      <button
        type="button"
        data-look="plate"
        data-size="compact"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(url);
            setManual(false);
          } catch {
            setManual(true);
          }
        }}
      >
        <span aria-live="polite">
          {copied === url
            ? ru
              ? "Скопировано"
              : "Copied"
            : ru
              ? "Ссылка на случай"
              : "Copy case link"}
        </span>
      </button>
      <ShareButton
        label={ru ? "Поделиться" : "Share"}
        look={{ "data-look": "plate", "data-size": "compact" }}
        text={() => url}
      />
      <LinkCode link={url} label={ru ? "QR-код" : "QR code"} />
      {!inPhoneApp() && readPlatform().ios && (
        <a href={`cubehaus://${lessonHash(id, angle).slice(2)}`}>
          {ru ? "Открыть в приложении" : "Open in app"}
        </a>
      )}
      {manual && (
        <input
          readOnly
          aria-label={ru ? "Ссылка на случай" : "Case link"}
          value={url}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </div>
  );
}
