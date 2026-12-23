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

/**
 * The invitation to an account as the app opens (account/invite.ts says when): a small
 * plate at the top of the timer, signed out only. It leaves by itself: at the first key
 * or touch anywhere else, when another screen opens, or after a while. Its cross ends it
 * for good.
 */
export function AccountInvite({
  client,
  language,
}: {
  client: AccountClient;
  language: "en" | "ru";
}) {
  const { account, available } = useSyncExternalStore(
    client.subscribe,
    client.snapshot,
  );
  const [state, setState] = useState<"waiting" | "shown" | "gone">("waiting");
  const can = !account && available;

  useEffect(() => {
    if (state !== "waiting" || !can) return;
    // Only over the bare timer: it waits out the first-run pictures and other screens.
    const look = () => {
      const marks = readInviteMarks(offerStore());
      const now = Date.now();
      if (!inviteNow(marks, now)) {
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
      writeInviteMarks(offerStore(), {
        ...marks,
        shown: [...marks.shown, now],
      });
      setState("shown");
    };
    let timer = setTimeout(look, ARRIVE_MS);
    return () => clearTimeout(timer);
  }, [state, can]);

  useLayoutEffect(() => {
    if (state !== "shown") return;
    const leave = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-part="invite"]'))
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

  if (state !== "shown" || !can) return null;
  const words = accountWords(language).offer;
  return (
    <aside data-part="invite" data-no-timer aria-label={words.signIn}>
      <span>{words.invite}</span>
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
    </aside>
  );
}
