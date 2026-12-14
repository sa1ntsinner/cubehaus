import { useState } from "react";
import { canShareText, shareText } from "../share";

/**
 * Share, beside a Copy: the system's share sheet with the same text (share.ts). Not drawn
 * where there is no sheet to open (a desktop browser), so Copy stands alone there.
 */
export function ShareButton({
  text,
  label,
  look,
  onPress,
}: {
  /** Read on the press, so it is the text as it stands then. */
  text: () => string;
  label: string;
  /** Its shared look beside its Copy (`data-look`, `data-size`), where it has one. */
  look?: Record<string, string>;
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
      aria-disabled={open || undefined}
      onClick={() => {
        if (open) return;
        onPress?.();
        setOpen(true);
        void shareText(text()).finally(() => setOpen(false));
      }}
    >
      {label}
    </button>
  );
}
