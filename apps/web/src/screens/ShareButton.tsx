import { type ReactNode, useState } from "react";
import { canShareText, shareText } from "../share";

/**
 * Share, beside a Copy: the system's share sheet with the same text (share.ts). Not drawn
 * where there is no sheet to open (a desktop browser), so Copy stands alone there.
 */
export function ShareButton({
  text,
  label,
  look,
  icon,
  onPress,
}: {
  /** Read on the press, so it is the text as it stands then. */
  text: () => string;
  label: string;
  /** Its shared look beside its Copy (`data-look`, `data-size`), where it has one. */
  look?: Record<string, string>;
  /** Drawn in place of the word, which is then its name. */
  icon?: ReactNode;
  /** Also run on the press (a menu that closes). */
  onPress?: () => void;
}) {
  const [can] = useState(canShareText);
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <button
      type="button"
      data-action="share"
      data-no-timer
      {...look}
      aria-label={icon ? label : undefined}
      title={icon ? label : undefined}
      aria-disabled={open || undefined}
      onClick={() => {
        if (open) return;
        onPress?.();
        setOpen(true);
        void shareText(text()).finally(() => setOpen(false));
      }}
    >
      {icon ?? label}
    </button>
  );
}

/** The head's one icon: hand the result on, copy it, or the tick once it is copied. */
export function HandIcon({ kind }: { kind: "share" | "copy" | "done" }) {
  return (
    <svg
      data-part="hand-icon"
      width="24"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      {kind === "share" ? (
        <>
          <path d="M12 3.5v11" />
          <path d="M8 7.25L12 3.5l4 3.75" />
          <path d="M8 10.5H6.5V20h11v-9.5H16" />
        </>
      ) : kind === "copy" ? (
        <>
          <rect x="9" y="9" width="11" height="11" rx="2.5" />
          <path d="M15 5.5A1.5 1.5 0 0 0 13.5 4H6a2 2 0 0 0-2 2v7.5A1.5 1.5 0 0 0 5.5 15" />
        </>
      ) : (
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      )}
    </svg>
  );
}
