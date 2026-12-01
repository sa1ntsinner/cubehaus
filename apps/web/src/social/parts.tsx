/** Small parts the profile's screens share: the flame, a photo, a switch. */
import { FLAME_PATH, monogram } from "@cubehaus/social";
import { useEffect, useState } from "react";
import { photoAddress } from "./client";

/** The app's own flame (packages/social view.ts): filled or an outline by its parent. */
export function Flame() {
  return (
    <svg data-part="flame" viewBox="0 0 24 24" aria-hidden="true">
      <path d={FLAME_PATH} />
    </svg>
  );
}

/**
 * A profile's photo, or its first letter. `src` is a picture already here (the owner's
 * own); `id` a public photo, fetched where the page may not load it itself.
 */
export function Photo({
  id,
  src,
  name,
  handle,
  alt = "",
}: {
  id?: string | null | undefined;
  src?: string | null | undefined;
  name: string;
  handle: string | null;
  alt?: string;
}) {
  const [address, setAddress] = useState<string | null>(() => {
    if (src) return src;
    const found = id ? photoAddress(id) : null;
    return typeof found === "string" ? found : null;
  });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (src) {
      setAddress(src);
      return;
    }
    const found = id ? photoAddress(id) : null;
    if (typeof found === "string" || found === null) {
      setAddress(found);
      return;
    }
    let live = true;
    setAddress(null);
    found.then(
      (url) => live && setAddress(url),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [id, src]);
  if (address && !failed)
    return (
      <img
        data-part="profile-photo"
        src={address}
        width={96}
        height={96}
        alt={alt}
        draggable={false}
        onError={() => setFailed(true)}
      />
    );
  return (
    <span data-part="profile-photo" data-empty="" aria-hidden="true">
      {monogram(name, handle)}
    </span>
  );
}

/** On or off, at once: a switch in the theme's own ink. */
export function Switch({
  id,
  on,
  disabled,
  busy,
  onChange,
}: {
  id: string;
  on: boolean;
  disabled?: boolean;
  busy?: boolean;
  onChange(next: boolean): void;
}) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      data-part="toggle"
      aria-checked={on}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span aria-hidden="true" />
    </button>
  );
}
