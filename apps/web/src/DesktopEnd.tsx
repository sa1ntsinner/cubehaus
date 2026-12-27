import { useEffect, useLayoutEffect, useState } from "react";
import type { AppState } from "./app-state";
import { SaveCopy } from "./db/SafetyLine";
import {
  DESKTOP_END,
  desktopEnd,
  FOOT_AFTER,
  FOOT_STAY,
  type FootTurn,
  footTurn,
} from "./desktop-end";
import { currentSite } from "./site-move";
import type { Text } from "./text";
import "./desktop-end.css";

/** The two ways on: the backup Settings › Data saves, and the site's place to open it. */
function EndWays({
  app,
  words,
  onSaved,
}: {
  app: AppState;
  words: Text;
  onSaved: () => void;
}) {
  return (
    <>
      <SaveCopy
        app={app}
        words={words}
        onSaved={() => {
          desktopEnd.saved();
          onSaved();
        }}
      />
      {/* The window hands an outside link to the system's browser (lib.rs). */}
      <a
        href={`${currentSite}/#/settings/data`}
        target="_blank"
        rel="noreferrer"
        data-no-timer
        data-action="desktop-end-open"
        data-look="plate"
        data-size="compact"
      >
        {words.siteMove.open}
      </a>
    </>
  );
}

function EndClose({ words }: { words: Text }) {
  return (
    <button
      type="button"
      data-no-timer
      data-action="desktop-end-close"
      aria-label={words.desktopEnd.close}
      title={words.desktopEnd.close}
      onClick={desktopEnd.close}
    >
      <svg
        aria-hidden="true"
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      >
        <path d="M7 7l10 10M17 7L7 17" />
      </svg>
    </button>
  );
}

/** The short form: its one plate leads to the whole sentence and both ways on. */
function EndShort({ words }: { words: Text }) {
  return (
    <>
      <span>{words.desktopEnd.short}</span>
      <span data-part="invite-ways">
        <a
          href="#/settings/data/about"
          data-no-timer
          data-action="desktop-end-next"
          data-look="plate"
          data-size="compact"
        >
          <span data-word="next">{words.desktopEnd.next}</span>
          <span data-word="gone">{words.desktopEnd.gone}</span>
        </a>
        <EndClose words={words} />
      </span>
    </>
  );
}

/**
 * The computer app's last notice (desktop-end.ts says when), in the place the invitation to
 * an account has: over the time, on free ground only (StandingPlace in App.tsx). Each form
 * is there to be measured, and the first with room is seen: the whole sentence with both
 * plates, the short one in a row (`data-ground`: wherever the timer is free), and the short
 * one with its plate under it.
 */
export function DesktopEndLine({
  app,
  words,
  onSaved,
}: {
  app: AppState;
  words: Text;
  onSaved: () => void;
}) {
  return (
    <>
      <p data-part="db-state" data-kind={DESKTOP_END} data-form="full">
        <span>{words.desktopEnd.text}</span>
        <span data-part="invite-ways">
          <EndWays app={app} words={words} onSaved={onSaved} />
          <EndClose words={words} />
        </span>
      </p>
      {["row", "column"].map((form) => (
        <p
          key={form}
          data-part="db-state"
          data-kind={DESKTOP_END}
          data-form={form}
          data-ground=""
        >
          <EndShort words={words} />
        </p>
      ))}
    </>
  );
}

/** Whether the notice has its turn in the foot now (desktop-end.ts, `footTurn`). */
export function useEndFoot(may: boolean, attempt: boolean): boolean {
  const [turn, setTurn] = useState<FootTurn>("waiting");
  useEffect(() => {
    if (attempt) setTurn((now) => footTurn(now, false, 0, true));
  }, [attempt]);
  // A layout effect: the key that ends the line is bound with the line itself.
  useLayoutEffect(() => {
    if (turn === "over" || !may) return;
    const from = performance.now();
    const step = (still: boolean) =>
      setTurn((now) =>
        now === turn ? footTurn(now, still, performance.now() - from) : now,
      );
    const timer = setTimeout(
      () => step(true),
      (turn === "waiting" ? FOOT_AFTER : FOOT_STAY) + 20,
    );
    const leave = ({ target }: Event) => {
      if (
        !(target instanceof Element) ||
        !target.closest(`[data-kind="${DESKTOP_END}"] :is(a, button)`)
      )
        setTurn("over");
    };
    if (turn === "shown") {
      window.addEventListener("keydown", leave, true);
      window.addEventListener("pointerdown", leave, true);
    }
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", leave, true);
      window.removeEventListener("pointerdown", leave, true);
      if (turn === "shown") step(false);
    };
  }, [turn, may]);
  return may && turn === "shown";
}

/**
 * No free ground on the axis: the short form passes in the place of the solve's actions,
 * which wait unseen, so nothing moves (desktop-end.css). On a phone they have no row, and
 * it passes where the messages do (`message`).
 */
export function DesktopEndFoot({
  words,
  message = false,
}: {
  words: Text;
  message?: boolean;
}) {
  return (
    <p
      data-part={message ? "notice" : "end-foot"}
      data-kind={DESKTOP_END}
      data-no-timer
      role="status"
    >
      <EndShort words={words} />
    </p>
  );
}

/** The same words and ways in Settings › Data › About, for good. */
export function DesktopEndRow({
  app,
  words,
  onSaved,
}: {
  app: AppState;
  words: Text;
  onSaved: () => void;
}) {
  return (
    <li data-setting={DESKTOP_END}>
      <span>{words.desktopEnd.text}</span>
      <span data-part="export-choice">
        <EndWays app={app} words={words} onSaved={onSaved} />
      </span>
    </li>
  );
}
