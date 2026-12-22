import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";
import type { TrainSet } from "../train-state";
import { Back } from "./Back";
import { cardAfter, cardTyped, typedKeys } from "./set-keys";

/** How long a word being typed waits for its next letter. */
const TYPING_MS = 900;

const CARD = '[data-action="train-set"]';

/**
 * The chooser of sets (DESIGN.md section 14a): every set as the picture it is known by, a
 * puzzle's under its name. A sheet on a phone and a tablet, a panel under the page's plate
 * with a pointer. One press chooses. With a keyboard: the arrows go by the picture, a word
 * typed goes to the set or the puzzle it begins, Enter chooses, Esc closes.
 */
export function SetSheet({
  sections,
  item,
  opener,
  label,
  back,
  onClose,
}: {
  sections: readonly { id: string; name: string; sets: readonly TrainSet[] }[];
  /** A set's card: its button (`data-set`, `aria-pressed`), and what a long press opens. */
  item: (set: TrainSet) => ReactNode;
  /** The plate it opens from, and stands under with a pointer. */
  opener: RefObject<HTMLButtonElement | null>;
  label: string;
  /** Where the way back leads. */
  back: string;
  onClose(): void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const typed = useRef({ word: "", keys: "", at: 0 });

  // Before the first paint, so the set in view is in its place from the first frame.
  useLayoutEffect(() => {
    const sheet = box.current;
    if (!sheet || sheet.open) return;
    const plate = opener.current?.getBoundingClientRect();
    if (plate) {
      sheet.style.setProperty("--at-left", `${plate.left}px`);
      sheet.style.setProperty("--at-top", `${plate.bottom + 8}px`);
    }
    // Opened with a key, the set in view is in hand at once; after a press the keys start
    // from it all the same, and no ring stands round a card nobody has moved to.
    const byKey = opener.current?.matches(":focus-visible") ?? false;
    sheet.showModal();
    const current = sheet.querySelector<HTMLElement>(
      `${CARD}[aria-pressed="true"]`,
    );
    (byKey && current ? current : sheet).focus({ preventScroll: true });
    if (!current) return;
    // Measured in the sheet's own page: the sheet itself may be on its way up.
    const top = sheet.getBoundingClientRect().top - sheet.scrollTop;
    const card = current.getBoundingClientRect();
    const from = card.top - top;
    if (from + card.height > sheet.clientHeight * 0.9)
      sheet.scrollTop = from - (sheet.clientHeight - card.height) / 2;
  }, [opener]);

  const key = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    const taken = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (event.key === "Escape") {
      // Before the screen's own Escape, which leaves Algorithms.
      event.preventDefault();
      onClose();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (
      event.target instanceof Element &&
      event.target.closest('[role="menu"]')
    )
      return;
    const cards = [...(box.current?.querySelectorAll<HTMLElement>(CARD) ?? [])];
    const held = cards.indexOf(document.activeElement as HTMLElement);
    const at =
      held >= 0
        ? held
        : cards.findIndex(
            (card) => card.getAttribute("aria-pressed") === "true",
          );
    const go = (index: number) => {
      if (index < 0) return;
      cards[index]?.focus({ preventScroll: true });
      cards[index]?.scrollIntoView({ block: "nearest" });
    };
    const move = cardAfter(
      event.key,
      at,
      cards.map((card) => card.getBoundingClientRect()),
    );
    if (move !== null) {
      taken();
      go(move);
      return;
    }
    const fresh = event.timeStamp - typed.current.at > TYPING_MS;
    const next = typedKeys(event.key, event.code);
    // A space presses the card in hand, unless it stands inside a word.
    if (!next || (event.key === " " && (fresh || !typed.current.word))) return;
    taken();
    const word = (fresh ? "" : typed.current.word) + next.word;
    const keys = (fresh ? "" : typed.current.keys) + next.key;
    typed.current = { word, keys, at: event.timeStamp };
    const names = cards.map((card) => ({
      name: card.textContent ?? "",
      group: card.closest("section")?.querySelector("h2")?.textContent ?? "",
    }));
    const found = cardTyped(word, names, at);
    go(found >= 0 ? found : cardTyped(keys, names, at));
  };

  return (
    <dialog
      ref={box}
      data-part="train-set-sheet"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={key}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A press beside the panel closes it; one between two cards does nothing.
        if (event.target !== event.currentTarget) return;
        const edge = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < edge.left ||
          event.clientX > edge.right ||
          event.clientY < edge.top ||
          event.clientY > edge.bottom
        )
          onClose();
      }}
    >
      <Back data-action="dialog-close" onClick={onClose}>
        {back}
      </Back>
      <div data-part="train-sets">
        {sections.map(({ id, name, sets }) => (
          <section
            key={id}
            data-part="train-set-group"
            data-sets={id}
            style={{ "--n": sets.length } as CSSProperties}
          >
            <h2 data-part="train-set-puzzle">{name}</h2>
            <ul data-part="train-set-list">
              {sets.map((set) => (
                <li key={set}>{item(set)}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </dialog>
  );
}
