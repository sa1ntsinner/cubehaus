import { useState } from "react";
import { readPlatform } from "../db/safety";
import { lessonHash, pairInfo } from "../pair-lesson";
import { inPhoneApp } from "../phone-app";
import { canShareText, shareText } from "../share";

/**
 * The case as a link: the system's share sheet where there is one, the clipboard where
 * there is not. Only public case coordinates travel in it, never the chosen moves.
 */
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
  const share = async () => {
    if (canShareText()) {
      await shareText(url);
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setManual(false);
    } catch {
      setManual(true);
    }
  };
  return (
    <div data-part="pair-lesson">
      <button
        type="button"
        data-look="plate"
        data-size="compact"
        data-action="pair-share"
        onClick={() => void share()}
      >
        <span aria-live="polite">
          {copied === url
            ? ru
              ? "Ссылка скопирована"
              : "Link copied"
            : ru
              ? "Поделиться"
              : "Share"}
        </span>
      </button>
      {!inPhoneApp() && readPlatform().ios && (
        <a
          href={`cubehaus://${lessonHash(id, angle).slice(2)}`}
          data-look="plate"
          data-size="compact"
        >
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
