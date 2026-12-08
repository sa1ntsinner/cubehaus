import { type ReactNode, useId } from "react";
import { apple } from "./apple-artwork";
import type { Provider } from "./client";
import githubBlack from "./marks/github-black.svg";
import githubWhite from "./marks/github-white.svg";
import google from "./marks/google.svg";
import wcaNegative from "./marks/wca-negative.svg";
import wcaPositive from "./marks/wca-positive.svg";

/**
 * Each provider's own mark, as its owner publishes it (marks/SOURCES.md): never redrawn or
 * recoloured. The buttons and rows follow the theme, so a mark that comes in a dark and a
 * light cut shows the one for the ground it stands on.
 */
const marks: Partial<Record<Provider, { light: string; dark: string }>> = {
  google: { light: google, dark: google },
  github: { light: githubBlack, dark: githubWhite },
  wca: { light: wcaPositive, dark: wcaNegative },
};

export function ProviderMark({
  provider,
  button,
}: {
  provider: Provider;
  /** On a sign-in button rather than in the list. */
  button?: boolean;
}) {
  // Apple's button takes its left-aligned file whole, as tall as the button: the file
  // carries its own room around the logo and its own white ground (account.css).
  if (button && provider === "apple") {
    if (!apple) return null;
    return (
      <img
        data-part="apple-logo"
        src={apple.button}
        alt=""
        aria-hidden="true"
      />
    );
  }
  if (provider === "apple")
    return apple ? <AppleMark file={apple.dark} /> : null;
  const mark = marks[provider];
  if (!mark) return null;
  return (
    <span data-part="provider-mark" data-mark={provider} aria-hidden="true">
      {mark.light === mark.dark ? (
        <img src={mark.light} alt="" />
      ) : (
        <>
          <img src={mark.light} alt="" data-ground="light" />
          <img src={mark.dark} alt="" data-ground="dark" />
        </>
      )}
    </span>
  );
}

/**
 * Apple's logo-only file is the logo on a square of its own ground (white on black, black
 * on white). On a group's fill that square showed as a box behind the mark (2026-12-08).
 * The file is drawn unchanged as a mask: its white logo lets the ink through, its black
 * square and the room round it do not, so the mark is the logo alone, white on a dark
 * ground and black on a light one (account.css), on any fill. Without Apple's files (the
 * public source) there is no mark.
 */
function AppleMark({ file }: { file: string }) {
  const id = `apple-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <span data-part="provider-mark" data-mark="apple" aria-hidden="true">
      <svg aria-hidden="true" viewBox="18 16 20 20">
        <mask
          id={id}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="56"
          height="56"
        >
          <image href={file} width="56" height="56" />
        </mask>
        <rect width="56" height="56" fill="currentColor" mask={`url(#${id})`} />
      </svg>
    </span>
  );
}

/** A passkey in the app's own drawing (NavIcon's family): a key, ring and bit. */
export function PasskeyMark() {
  return (
    <span data-part="provider-mark" data-mark="passkey" aria-hidden="true">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M13.25 8.25a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z" />
        <path d="M7.25 8.25h0" />
        <path d="m12.1 11.1 7.65 7.65M16.5 15.5l2-2M18.75 17.75l1.75-1.75" />
      </svg>
    </span>
  );
}

/** An envelope in the same drawing, for email and password. */
export function EmailMark() {
  return (
    <span data-part="provider-mark" data-mark="email" aria-hidden="true">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5.25 6h13.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5.25 6Z" />
        <path d="m4.5 7.5 7.5 5.25 7.5-5.25" />
      </svg>
    </span>
  );
}

/**
 * One sign-in button for every way in: the mark at the leading edge, the words centred on
 * the button whether a mark is there or not, all of one height, shape and type.
 */
export function ProviderButton({
  mark,
  busy,
  disabled,
  onClick,
  children,
  ...data
}: {
  mark?: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  "data-provider"?: string;
}) {
  return (
    <button
      type="button"
      data-part="provider-button"
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={onClick}
      {...data}
    >
      {mark}
      <span data-part="provider-title">{children}</span>
    </button>
  );
}
