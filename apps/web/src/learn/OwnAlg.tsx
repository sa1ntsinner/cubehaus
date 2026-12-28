import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { readPasted } from "../paste/paste-client";
import type { OwnRecord, ReadMatch } from "../paste/paste-work";
import { isPlace, type Place, shownMatch } from "../paste/rows";
import type { Text } from "../text";

/** A pause in the typing before the field says that something does not solve the case. */
const PAUSE_MS = 700;
const READ_MS = 120;

/**
 * What is read of a typed line. A turn of the cube at its start is the picture's (the case
 * is drawn from where the moves begin), so the one that undoes it at the end goes too.
 */
const lineToRead = (typed: string): string => {
  const line = typed.replace(/\s+/g, " ").trim();
  return /^\(?y/.test(line) ? line.replace(/ ?y(2'?|'2?)?$/, "") : line;
};

type Read = { of: string; match: ReadMatch | null; says: string | null };

/**
 * The last plate of a case's algorithms: a field for the person's own (owner, 2026-12-28).
 * What is typed or pasted is read at once; where it solves the case, `Use` stands in the
 * field, and one press keeps it and makes it theirs. Where it does not, a line says so once
 * the typing rests.
 */
export function OwnAlg({
  places,
  own,
  name,
  nameOf,
  words,
  tabIndex,
  onUse,
}: {
  /** The case as it is stored; Anti-CLL's algorithms are kept as CLL's. */
  places: readonly Place[];
  own: () => Promise<readonly OwnRecord[]>;
  name: string;
  /** The name of another case of this set. */
  nameOf(caseId: string): string | undefined;
  words: Text;
  tabIndex: number | undefined;
  onUse(match: ReadMatch): Promise<void>;
}) {
  const t = words.train;
  const [typed, setTyped] = useState("");
  const [read, setRead] = useState<Read | null>(null);
  const [rested, setRested] = useState(false);
  const [busy, setBusy] = useState(false);
  const says = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const line = lineToRead(typed);
  const live = useRef({ places, own, nameOf, name });
  live.current = { places, own, nameOf, name };
  useEffect(() => {
    setRested(false);
    if (!line) return;
    let stop = () => {};
    let gone = false;
    const soon = setTimeout(async () => {
      const mine = await live.current.own().catch(() => []);
      if (gone) return;
      stop = readPasted(
        { block: line, choices: {}, own: mine },
        {
          rows: ([row]) => {
            if (!row) return;
            const { places, name, nameOf } = live.current;
            const found =
              row.status === "recognised"
                ? row.matches.find((m) => places.some((at) => isPlace(m, at)))
                : undefined;
            const other = shownMatch(
              row,
              places.map(({ set }) => set),
            );
            setRead({
              of: line,
              match: found ?? null,
              says:
                row.status === "unreadable"
                  ? words.paste.unreadable
                  : t.notThis(
                      name,
                      (other?.set === places[0]?.set &&
                        nameOf(other?.caseId ?? "")) ||
                        null,
                    ),
            });
          },
          done: () => undefined,
          failed: () => setRead(null),
        },
      );
    }, READ_MS);
    const pause = setTimeout(() => setRested(true), PAUSE_MS);
    return () => {
      gone = true;
      clearTimeout(soon);
      clearTimeout(pause);
      stop();
    };
  }, [line, t, words]);
  const now = read?.of === line && line ? read : null;
  const match = now?.match ?? null;
  const wrong = now && !match && rested ? now.says : null;
  // Use takes width from the text after the worker recognises the moves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each can change the form height.
  useLayoutEffect(() => {
    const at = field.current;
    if (!at) return;
    const reveal = () => {
      if (document.activeElement !== at || !at.form) return;
      const room = at.closest<HTMLElement>('[data-part="train-case-room"]');
      if (
        !room ||
        !at.closest("[data-large-text]") ||
        window.innerWidth >= 900
      ) {
        at.form.scrollIntoView({ block: "nearest" });
        return;
      }
      const panel = room.parentElement;
      const scroll =
        panel && getComputedStyle(panel).overflowY === "auto" ? panel : room;
      const box = scroll.getBoundingClientRect();
      const field = at.form.getBoundingClientRect();
      // Include the explanation of unfamiliar turns, and the action if it
      // scrolls with the form. The field itself takes priority on a short screen.
      const letters = at
        .closest('[data-part="train-table"]')
        ?.querySelector('[data-part="play-letters"]');
      const bottom =
        scroll === room
          ? (letters ?? at.form).getBoundingClientRect().bottom +
            Number.parseFloat(getComputedStyle(room).paddingBottom)
          : box.top + scroll.scrollHeight - scroll.scrollTop;
      scroll.scrollTop += Math.min(
        field.top - box.top - 4,
        Math.max(0, bottom - box.bottom),
      );
    };
    let width = -1;
    const measure = () => {
      if (width !== at.clientWidth) {
        width = at.clientWidth;
        at.style.height = "auto";
        at.style.height = `${at.scrollHeight}px`;
      }
      reveal();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(at);
    const room = at.closest('[data-part="train-case-room"]');
    if (room) observer.observe(room);
    // The rows above the field can wrap again after the window resize event.
    const table = at.closest('[data-part="train-table"]');
    if (table) observer.observe(table);
    at.addEventListener("focus", reveal);
    window.addEventListener("resize", reveal);
    window.visualViewport?.addEventListener("resize", reveal);
    return () => {
      observer.disconnect();
      at.removeEventListener("focus", reveal);
      window.removeEventListener("resize", reveal);
      window.visualViewport?.removeEventListener("resize", reveal);
    };
  }, [typed, wrong, match]);
  const use = async () => {
    if (!match || busy) return;
    setBusy(true);
    try {
      await onUse(match);
      setTyped("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      data-part="own-alg"
      onSubmit={(event) => {
        event.preventDefault();
        void use();
      }}
    >
      <label data-look="field" data-part="own-alg-field">
        <textarea
          ref={field}
          rows={1}
          aria-label={t.ownAlg}
          aria-describedby={says}
          placeholder={t.ownAlg}
          data-action="own-alg"
          value={typed}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          enterKeyHint="done"
          tabIndex={tabIndex}
          onChange={(event) =>
            setTyped(event.currentTarget.value.replace(/[\r\n]+/g, " "))
          }
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void use();
          }}
        />
        {match && (
          <button
            type="submit"
            data-look="plate"
            data-size="compact"
            data-weight="primary"
            data-action="own-alg-use"
            tabIndex={tabIndex}
          >
            {t.useOwn}
          </button>
        )}
      </label>
      <p id={says} role="status" data-part="own-alg-says">
        {wrong}
      </p>
    </form>
  );
}
