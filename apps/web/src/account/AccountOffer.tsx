import { useEffect, useState, useSyncExternalStore } from "react";
import type { AppState } from "../app-state";
import type { AccountClient } from "./client";
import {
  accountOffer,
  noteOffered,
  noteSaidNo,
  offerStore,
  readOfferMarks,
  seen,
  writeOfferMarks,
} from "./offer";
import { signInFrom } from "./return-to";
import { nativeAccount } from "./transport";
import { accountWords } from "./words";

/**
 * The timer's one offer of an account (account/offer.ts says when): a line in the status
 * row's message place with Sign in and Not now. Once shown it stays for the visit while
 * the timer waits; `quiet` hides it whenever anything else is going on.
 */
export function AccountOffer({
  app,
  client,
  language,
  quiet,
  standing,
  newest,
  sessions,
  onAsk,
}: {
  app: AppState;
  client: AccountClient;
  language: "en" | "ru";
  /** A solve, inspection, window, another screen or another line: not now. */
  quiet: boolean;
  /**
   * On a phone, the kind of line that has its place on the screen, or null: the offer is
   * there to be measured before it is made. Undefined elsewhere: a due offer is shown.
   */
  standing: string | null | undefined;
  /** The signals that the count may have changed. */
  newest: string | undefined;
  sessions: number;
  /** The offer has been seen: the invitation (AccountInvite.tsx) keeps away this visit. */
  onAsk: (ask: "account") => void;
}) {
  const { account, available } = useSyncExternalStore(
    client.subscribe,
    client.snapshot,
  );
  // The first visit is noted at once, whether or not anything is offered on it.
  const [marks, setMarks] = useState(() => seen(offerStore(), Date.now()));
  const [offered, setOffered] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const possible =
    !account &&
    available &&
    accountOffer({
      signedIn: false,
      available: true,
      solves: Number.POSITIVE_INFINITY,
      now: Date.now(),
      marks,
    });

  // The live solves, counted only while an offer is possible at all.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are the signals.
  useEffect(() => {
    if (!possible || offered) return;
    let live = true;
    const timer = setTimeout(() => {
      void app
        .solveTotal()
        .then((n) => {
          if (live) setTotal(n);
        })
        .catch(() => {});
    }, 1500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [app, possible, offered, newest, sessions]);

  const due =
    offered ||
    (possible &&
      total !== null &&
      accountOffer({
        signedIn: !!account,
        available,
        solves: total,
        now: Date.now(),
        marks,
      }));
  const shown =
    due && !quiet && (standing === undefined || standing === "account");

  // Counted once per visit, the moment it is first in view.
  useEffect(() => {
    if (offered || !shown) return;
    onAsk("account");
    const now = Date.now();
    const next = noteOffered(readOfferMarks(offerStore()) ?? marks, now);
    writeOfferMarks(offerStore(), next);
    setMarks(next);
    setOffered(true);
  }, [offered, shown, marks, onAsk]);

  if (!due || quiet || account) return null;
  const words = accountWords(language).offer;
  return (
    <p data-part="db-state" data-kind="account">
      <span>{nativeAccount() ? words.device : words.browser}</span>{" "}
      <button
        type="button"
        data-no-timer
        data-action="account-offer"
        data-look="plate"
        data-size="compact"
        onClick={() => {
          signInFrom("#/");
          location.hash = "#/settings/account";
        }}
      >
        {words.signIn}
      </button>{" "}
      <button
        type="button"
        data-no-timer
        data-action="account-offer-no"
        data-look="plate"
        data-size="compact"
        onClick={() => {
          const next = noteSaidNo(marks, Date.now());
          writeOfferMarks(offerStore(), next);
          setMarks(next);
          setOffered(false);
        }}
      >
        {words.notNow}
      </button>
    </p>
  );
}
