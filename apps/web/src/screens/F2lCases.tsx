import {
  loadTrainerSet,
  pictureOf,
  slotMirrored,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { holdingFaces } from "@cubehaus/cube/holding";
import {
  Fragment,
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppState, AppView } from "../app-state";
import { catalogueGroups } from "../catalogue";
import { pairPreview } from "../f2l-cards";
import { keepFocusInside } from "../input/tab-loop";
import { digitOf } from "../keys/latin";
import { mark } from "../learn/keep";
import { readSets, type SetKnow } from "../learn/read";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import type { Text } from "../text";
import { caseLabels, type F2lSlot, setOfSlot } from "../train-state";
import type { NamedCase } from "../weak/spots";
import { caseByNumber, stepCase, verticalCase } from "./f2l-cases";
import { PairCards } from "./PairCards";
import "../design/sheet.css";
import "../design/f2l-cases.css";
import { Back } from "./Back";

/**
 * A bad F2L case, from the timer (DESIGN.md section 7, *The mark*): the slot's 41 cases as
 * F2L's page draws and groups them, those being learnt marked. A press or Enter on a case
 * says Learning, the word on its own page, and the sheet closes back to the timer: a known
 * case that went badly is asked for again. A case being learnt is New again, and the sheet
 * stays. The arrows walk the cases, a typed number goes to that case, Esc leaves. Opened
 * from a solve's window it names that solve's case: a press makes it Learning if it is not,
 * says which it was, and the sheet goes back to the window.
 */
export function F2lCases({
  app,
  view,
  words,
  onClose,
  onAdded,
  back = words.timer,
  onNamed,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  onClose: () => void;
  /** Said on the timer once the sheet is gone. */
  onAdded: (said: string) => void;
  /** The way back's words: the timer's, or the solve's it was opened from. */
  back?: string;
  /** Opened from a solve's window: the case pressed is that solve's, by its full name. */
  onNamed?: ((named: NamedCase, name: string) => void) | undefined;
}) {
  const titleId = useId();
  const [slot, setSlot] = useState<F2lSlot>("fr");
  const set = setOfSlot(slot);
  const [cases, setCases] = useState<{
    set: string;
    list: readonly TrainerCaseData[];
  } | null>(null);
  const [read, setRead] = useState<SetKnow | null>(null);
  const [mine, setMine] = useState<ReadonlySet<string> | null>(null);
  const trainer = app.trainer();
  const ru = view.settings.language === "ru";
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: read as a slot opens.
  useEffect(() => {
    let stale = false;
    setMine(null);
    void Promise.all([loadTrainerSet(set), readSets(app, view, [set])]).then(
      ([list, all]) => {
        const now = all.get(set);
        if (stale || !now) return;
        setCases({ set, list });
        setRead(now);
        setMine(
          new Set(
            list
              .map((c) => c.id)
              .filter((id) => now.know.of(id) === "learning"),
          ),
        );
      },
    );
    return () => {
      stale = true;
    };
  }, [set, trainer]);

  const ready = cases?.set === set ? cases.list : null;
  const labels = useMemo(
    () => (ready ? caseLabels(set, ready) : new Map<string, string>()),
    [set, ready],
  );
  const groups = useMemo(() => {
    if (!ready) return [];
    return catalogueGroups(set, ready, ru);
  }, [set, ready, ru]);
  const order = useMemo(() => groups.flatMap((g) => g.cases), [groups]);
  const nameOf = (c: TrainerCaseData) => labels.get(c.id) ?? c.label;

  const list = useRef<HTMLDivElement>(null);
  const pendingCase = useRef<string | null>(null);
  const [focused, setFocused] = useState(0);
  const focusCase = (index: number) => {
    setFocused(index);
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${index}"]`)
      ?.focus({ preventScroll: false });
  };
  // The sheet takes the keys as it opens, so Esc closes it even while its cases are
  // still on their way (a slow phone, a cold start); the first case takes them after.
  const sheet = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    sheet.current?.focus({ preventScroll: true });
  }, []);
  // Changing the slot keeps the same number in reach of Enter.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per slot's cases.
  useEffect(() => {
    if (!ready || !mine) return;
    const target = order.findIndex((c) => c.id === pendingCase.current);
    pendingCase.current = null;
    focusCase(target < 0 ? focused : target);
  }, [ready, mine !== null]);

  const typed = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-index]",
    );
    const digit = digitOf(event);
    if (digit) {
      const now = performance.now();
      const text =
        now - typed.current.at < 800 ? typed.current.text + digit : digit;
      typed.current = { text, at: now };
      const found =
        caseByNumber(text, order.map(nameOf)) ??
        caseByNumber(digit, order.map(nameOf));
      if (found !== null) {
        event.preventDefault();
        focusCase(found);
      }
      return;
    }
    if (!button) return;
    const index = Number(button.dataset.index);
    const next =
      event.key === "ArrowUp" || event.key === "ArrowDown"
        ? verticalCase(
            Array.from(
              list.current?.querySelectorAll<HTMLElement>("[data-index]") ?? [],
              (item) => item.getBoundingClientRect(),
            ),
            index,
            event.key === "ArrowUp" ? -1 : 1,
          )
        : stepCase(index, event.key, order.length);
    if (next === null) return;
    event.preventDefault();
    focusCase(next);
  };

  const toggle = (c: TrainerCaseData) => {
    if (!trainer || !mine || !read) return;
    const name = nameOf(c);
    if (onNamed && mine.has(c.id)) {
      onNamed({ set, caseId: c.id }, name);
      onClose();
      return;
    }
    const inMine = mine.has(c.id);
    const next = new Set(mine);
    if (inMine) next.delete(c.id);
    else next.add(c.id);
    setMine(next);
    mark(
      app,
      set,
      [c.id],
      inMine ? "new" : "learning",
      read.said,
      // What was pressed here before is in turn too.
      new Set([...read.inTurn, ...mine]),
    );
    if (!inMine) {
      onAdded(words.mark.added(name));
      onNamed?.({ set, caseId: c.id }, name);
      onClose();
    }
  };

  let index = -1;
  return (
    <dialog
      ref={sheet}
      data-part="f2l-cases"
      tabIndex={-1}
      data-no-timer
      data-level=""
      // The browser's Back, by input/window-levels.ts.
      onCancel={(cancel) => {
        cancel.preventDefault();
        onClose();
      }}
      open
      aria-modal="true"
      aria-labelledby={titleId}
      onBlur={keepFocusInside}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <Back data-action="dialog-close" onClick={onClose}>
        {back}
      </Back>
      <h1 id={titleId} data-look="title">
        {words.mark.caseTitle}
      </h1>
      {order[focused] ? (
        <PairCards
          current={order[focused]}
          words={words}
          quick
          faces={faces}
          onSelect={(card, position) => {
            pendingCase.current = card.id;
            setSlot(position);
          }}
        />
      ) : (
        <div data-pair-cards="" aria-hidden="true" />
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrows and digits of the cases' grid, handled once for all of them. */}
      <div
        ref={list}
        data-part="f2l-cases-list"
        data-slot={slot}
        aria-busy={!ready || !mine || undefined}
        onKeyDown={keys}
      >
        {ready &&
          mine &&
          groups.map((group) => (
            <Fragment key={group.id}>
              <h2 data-part="f2l-cases-group">{group.name}</h2>
              <ul>
                {group.cases.map((c) => {
                  index++;
                  const at = index;
                  const inMine = mine.has(c.id);
                  return (
                    <li key={c.id} data-case-id={c.id}>
                      <button
                        type="button"
                        data-action="f2l-case"
                        data-index={at}
                        data-mine={inMine ? "" : undefined}
                        aria-pressed={inMine}
                        tabIndex={at === focused ? 0 : -1}
                        onFocus={() => setFocused(at)}
                        onClick={() => toggle(c)}
                      >
                        <SlotDiagram
                          stickers={pairPreview(c.id) ?? pictureOf(c)}
                          faces={faces}
                          mirrored={slotMirrored(slot)}
                        />
                        <span>{nameOf(c)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Fragment>
          ))}
      </div>
    </dialog>
  );
}
