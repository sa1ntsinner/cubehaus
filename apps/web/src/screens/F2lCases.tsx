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
import { replayDrillChanges, writeDrillChange } from "../db/drill-journal";
import { keepFocusInside } from "../input/tab-loop";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import type { Text } from "../text";
import {
  caseLabels,
  type F2lSlot,
  learnGroups,
  setOfSlot,
} from "../train-state";
import type { NamedCase } from "../weak/spots";
import { caseByNumber, stepCase } from "./f2l-cases";
import { Segmented } from "./Segmented";
import "../design/sheet.css";
import "../design/f2l-cases.css";

const SLOTS: readonly F2lSlot[] = ["fr", "fl", "br", "bl"];

/**
 * A bad F2L case, from the timer (DESIGN.md section 7, *The mark*): the slot's 41 cases as
 * Algorithms draws and groups them, those already in Mine marked. A press or Enter on a
 * case puts it in Mine, exactly as Algorithms does, and the sheet closes back to the timer;
 * a case already in Mine is taken out and the sheet stays. The arrows walk the cases, a
 * typed number goes to that case, Esc leaves. Opened from a solve's window it names that
 * solve's case: a press keeps the case in Mine (adding it if it is not), says which it
 * was, and the sheet goes back to the window.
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
  const [mine, setMine] = useState<ReadonlySet<string> | null>(null);
  const trainer = app.trainer();
  const ru = view.settings.language === "ru";
  const faces = useMemo(
    () => holdingFaces(view.settings.holding),
    [view.settings.holding],
  );

  useEffect(() => {
    let stale = false;
    setMine(null);
    void Promise.all([
      loadTrainerSet(set),
      trainer
        ? replayDrillChanges(trainer).then(() => trainer.cases(set))
        : Promise.resolve([]),
    ]).then(([list, rows]) => {
      if (stale) return;
      setCases({ set, list });
      setMine(new Set(rows.map((row) => row.caseId)));
    });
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
    const byId = new Map(ready.map((c) => [c.id, c]));
    return (learnGroups(set) ?? []).map((group) => ({
      id: group.id,
      name: ru ? group.ru : group.en,
      cases: group.ids.flatMap((id) => byId.get(id) ?? []),
    }));
  }, [set, ready, ru]);
  const order = useMemo(() => groups.flatMap((g) => g.cases), [groups]);
  const nameOf = (c: TrainerCaseData) => labels.get(c.id) ?? c.label;

  const list = useRef<HTMLDivElement>(null);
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
  // The first case takes the keys as the cases arrive (and again on another slot).
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per slot's cases.
  useEffect(() => {
    if (ready && mine) focusCase(0);
  }, [ready, mine !== null]);

  const typed = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const button = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-index]",
    );
    if (/^\d$/.test(event.key)) {
      const now = performance.now();
      const text =
        now - typed.current.at < 800
          ? typed.current.text + event.key
          : event.key;
      typed.current = { text, at: now };
      const found =
        caseByNumber(text, order.map(nameOf)) ??
        caseByNumber(event.key, order.map(nameOf));
      if (found !== null) {
        event.preventDefault();
        focusCase(found);
      }
      return;
    }
    if (!button) return;
    const first = list.current?.querySelector<HTMLElement>("[data-index]");
    const columns = first
      ? Math.max(
          1,
          Math.round(
            (list.current?.querySelector("ul")?.clientWidth ?? 0) /
              (first.closest("li")?.getBoundingClientRect().width || 1),
          ),
        )
      : 1;
    const next = stepCase(
      Number(button.dataset.index),
      event.key,
      columns,
      order.length,
    );
    if (next === null) return;
    event.preventDefault();
    focusCase(next);
  };

  const toggle = (c: TrainerCaseData) => {
    if (!trainer || !mine) return;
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
    const write = writeDrillChange(trainer, {
      set,
      added: inMine ? [] : [c.id],
      removed: inMine ? [c.id] : [],
    }).then(() => app.activity.note("algorithmsMarked"));
    if (inMine)
      void write.catch(() => setMine((was) => new Set(was).add(c.id)));
    else {
      void write.catch(() => {});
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
      open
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
      <button
        type="button"
        data-action="dialog-close"
        data-look="back"
        onClick={onClose}
      >
        {back}
      </button>
      <h1 id={titleId}>{words.mark.caseTitle}</h1>
      <Segmented
        part="f2l-cases-slot"
        size="compact"
        options={SLOTS}
        value={slot}
        label={words.train.slotNames[slot]}
        name={(id) => words.train.slots[id]}
        item={(id) => ({
          title: words.train.slotNames[id],
          "aria-label": words.train.slotNames[id],
        })}
        onChange={setSlot}
      />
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
                          stickers={pictureOf(c)}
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
