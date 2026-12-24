import {
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { AccountClient } from "./client";
import { inviteNow, readInviteMarks, writeInviteMarks } from "./invite";
import { offerStore } from "./offer";
import { signInFrom } from "./return-to";
import { accountWords } from "./words";
import "./invite.css";

/** How long the plate waits after the app opens, and how long it stays untouched. */
const ARRIVE_MS = 1500;
const STAY_MS = 14_000;

/** The two asks to sign in on the timer: this invitation and the offer (AccountOffer.tsx). */
export type AccountAsk = "invite" | "account";

/**
 * The invitation to an account as the app opens (account/invite.ts says when): a line in
 * the timer's message place, signed out only. It leaves by itself: at the first key
 * or touch anywhere else, when another screen opens, or after a while. Its cross ends it
 * for good. A visit has one ask to sign in: whichever of this and the offer is seen first.
 */
export function AccountInvite({
  client,
  language,
  quiet,
  standing,
  ask,
  onAsk,
  onUp,
}: {
  client: AccountClient;
  language: "en" | "ru";
  /** Anything else going on, or another line: not now. */
  quiet: boolean;
  /**
   * The kind of line that has its place on the screen, or null: the invitation is there to
   * be measured (StandingPlace in App.tsx), and without room it waits unseen.
   */
  standing: string | null;
  /** The ask this visit has already, if any. */
  ask: AccountAsk | null;
  onAsk: (ask: AccountAsk) => void;
  /** Whether it is on the screen: the other standing lines wait. */
  onUp: (up: boolean) => void;
}) {
  const { account, available } = useSyncExternalStore(
    client.subscribe,
    client.snapshot,
  );
  const [state, setState] = useState<"waiting" | "due" | "shown" | "gone">(
    "waiting",
  );
  const can = !account && available;

  useEffect(() => {
    if (state !== "waiting" || !can) return;
    // Only over the bare timer: it waits out the first-run pictures and other screens.
    const look = () => {
      const marks = readInviteMarks(offerStore());
      if (!inviteNow(marks, Date.now())) {
        setState("gone");
        return;
      }
      // Never over a solve: the timer at rest, nothing held, inspected or running.
      const page = document.querySelector("main[data-phase]");
      const resting =
        page?.getAttribute("data-phase") === "idle" &&
        !page.hasAttribute("data-inspecting");
      const bare =
        resting &&
        (location.hash === "" || location.hash === "#/") &&
        !document.querySelector(
          '[data-part="welcome"], [data-part="tour"], [role="dialog"]',
        );
      if (!bare) {
        timer = setTimeout(look, ARRIVE_MS);
        return;
      }
      setState("due");
    };
    let timer = setTimeout(look, ARRIVE_MS);
    return () => clearTimeout(timer);
  }, [state, can]);

  // Due, it asks for the visit once it could be seen, and counts once it has it.
  const free = can && !quiet && standing === "invite";
  useEffect(() => {
    if (state !== "due" || !free) return;
    if (ask === null) onAsk("invite");
    if (ask !== "invite") return;
    const marks = readInviteMarks(offerStore());
    writeInviteMarks(offerStore(), {
      ...marks,
      shown: [...marks.shown, Date.now()],
    });
    setState("shown");
  }, [state, free, ask, onAsk]);

  // Something else has come up: it does not come back after it.
  useEffect(() => {
    if (state === "shown" && quiet) setState("gone");
  }, [state, quiet]);

  const up = state === "shown" && can;
  useLayoutEffect(() => onUp(up), [onUp, up]);

  useLayoutEffect(() => {
    if (state !== "shown") return;
    const leave = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-kind="invite"]'))
        return;
      setState("gone");
    };
    const gone = () => setState("gone");
    const timer = setTimeout(gone, STAY_MS);
    window.addEventListener("keydown", leave, true);
    window.addEventListener("pointerdown", leave, true);
    window.addEventListener("hashchange", gone);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", leave, true);
      window.removeEventListener("pointerdown", leave, true);
      window.removeEventListener("hashchange", gone);
    };
  }, [state]);

  if (!can || quiet || ask === "account") return null;
  // Due, it is measured out of sight until the visit's ask is its own.
  if (state !== "shown" && state !== "due") return null;
  const words = accountWords(language).offer;
  return (
    <p
      data-part="db-state"
      data-kind="invite"
      data-due={state === "due" ? "" : undefined}
    >
      <span>{words.invite}</span>
      <span data-part="invite-ways">
        <button
          type="button"
          data-no-timer
          data-action="invite-sign-in"
          data-look="plate"
          data-size="compact"
          onClick={() => {
            signInFrom("#/");
            location.hash = "#/settings/account";
          }}
        >
          {words.signIn}
        </button>
        <button
          type="button"
          data-no-timer
          data-action="invite-close"
          aria-label={words.notNow}
          title={words.notNow}
          onClick={() => {
            const marks = readInviteMarks(offerStore());
            writeInviteMarks(offerStore(), { ...marks, closed: true });
            setState("gone");
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          >
            <path d="M7 7l10 10M17 7L7 17" />
          </svg>
        </button>
      </span>
    </p>
  );
}
