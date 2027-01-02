import { useLayoutEffect, useRef, useState } from "react";
import { Segmented } from "../screens/Segmented";
import { KNOWS, type Know } from "./know";
import type { LearnWords } from "./words";

/**
 * A burst of clicks at one spot belongs to the button just pressed, not to what stands
 * in its place by then: another page's link, or the way to take it back.
 */
function swallowRepeats({
  clientX,
  clientY,
}: {
  clientX: number;
  clientY: number;
}) {
  const swallow = (click: MouseEvent) => {
    // A key or a press elsewhere starts a new sequence, even within 400 ms.
    if (
      click.detail === 0 ||
      Math.hypot(click.clientX - clientX, click.clientY - clientY) > 24
    ) {
      window.removeEventListener("click", swallow, true);
      return;
    }
    click.preventDefault();
    click.stopPropagation();
  };
  window.addEventListener("click", swallow, true);
  setTimeout(() => window.removeEventListener("click", swallow, true), 400);
}

/**
 * Many cases marked at once, for a person who knows them already (DESIGN.md section 14c).
 * It stands at the foot of a part's cases, says how many it is about to mark on the button
 * that does it, and its Undo stays until another word is tapped or the app is closed.
 */
export function MarkMany({
  all,
  first,
  firstName,
  t,
  marked,
  onMark,
  onUndo,
}: {
  all: readonly string[];
  /** The cases OLL and PLL begin with, to be marked by themselves. */
  first: readonly string[];
  firstName: string | null;
  t: LearnWords;
  /** What was marked here last, while it can be undone. */
  marked: { ids: readonly string[]; as: Know } | null;
  onMark(ids: readonly string[], as: Know): void;
  onUndo(): void;
}) {
  const [open, setOpen] = useState(false);
  const [which, setWhich] = useState<"all" | "first">("all");
  const [as, setAs] = useState<Know>("known");
  const box = useRef<HTMLElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const byKey = useRef(false);
  const said = useRef(marked);
  useLayoutEffect(() => {
    // What was done and the way to take it back stay in sight, whatever the page has
    // got over them now.
    if (marked && marked !== said.current) {
      // Keep Enter on the result. Tab reaches Undo without activating it.
      if (byKey.current) answer.current?.focus({ preventScroll: true });
      byKey.current = false;
      answer.current?.scrollIntoView({ block: "nearest" });
    }
    said.current = marked;
  }, [marked]);
  const ids = which === "first" && firstName ? first : all;
  useLayoutEffect(() => {
    if (!open) return;
    box.current?.scrollIntoView({ block: "nearest" });
    // Enter marks, and does not press the page's own button under the sheet.
    box.current
      ?.querySelector<HTMLElement>('[data-action="mark-go"]')
      ?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open]);
  if (marked)
    return (
      <div ref={answer} tabIndex={-1} data-part="mark-many">
        <p role="status">{t.marked(marked.ids.length, t.know[marked.as])}</p>
        <button
          type="button"
          data-look="plate"
          data-size="compact"
          data-action="know-undo"
          onClick={(press) => {
            // The row stays when Undo gives way to Mark many.
            if (press.detail === 0)
              answer.current?.focus({ preventScroll: true });
            onUndo();
          }}
        >
          {t.undo}
        </button>
      </div>
    );
  if (!open)
    return (
      <div tabIndex={-1} data-part="mark-many">
        <button
          type="button"
          data-look="plate"
          data-size="compact"
          data-action="mark-open"
          aria-keyshortcuts="G"
          onClick={() => setOpen(true)}
        >
          {t.markMany}
        </button>
      </div>
    );
  return (
    <section
      ref={box}
      data-part="mark-sheet"
      data-which={which}
      aria-label={t.markMany}
    >
      <h2 data-part="train-group-name">{t.markMany}</h2>
      {firstName && (
        <Segmented
          options={["all", "first"] as const}
          value={which}
          part="mark-which"
          label={t.markWhich}
          name={(each) => (each === "all" ? t.all : firstName)}
          onChange={setWhich}
        />
      )}
      <Segmented
        options={KNOWS}
        value={as}
        part="mark-as"
        label={t.markAs}
        name={(each) => t.know[each]}
        onChange={setAs}
      />
      <div data-part="mark-go">
        <button
          type="button"
          data-look="plate"
          data-action="mark-cancel"
          onClick={() => setOpen(false)}
        >
          {t.cancel}
        </button>
        <button
          type="button"
          data-look="plate"
          data-action="mark-go"
          onClick={(press) => {
            byKey.current = press.detail === 0;
            if (!byKey.current) swallowRepeats(press);
            setOpen(false);
            onMark(ids, as);
          }}
        >
          {t.mark(ids.length)}
        </button>
      </div>
    </section>
  );
}
