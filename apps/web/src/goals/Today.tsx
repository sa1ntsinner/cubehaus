import { EVENTS, type EventId, eventInfo, isEventId } from "@cubehaus/core";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppState, AppView } from "../app-state";
import { actionKey } from "../keys/keymap";
import { backToTimer } from "../navigation";
import { Choice } from "../screens/Choice";
import { NavIcon } from "../screens/NavIcon";
import { Segmented } from "../screens/Segmented";
import { trainerOf } from "../weak/practice-return";
import type { DaySnapshot } from "./days";
import { noteFromGoal } from "./goal-return";
import { History } from "./History";
import {
  algorithmKinds,
  DEFAULT_AO12_MS,
  EVERY_DAY,
  GOALS_KEY,
  type Goal,
  inMinutes,
  isCeiling,
  MAX_AO12_MS,
  MAX_GOALS,
  MIN_AO12_MS,
  maxTargetOf,
  onDay,
  planText,
  sameWork,
  takesMinutes,
  UNITS_KEY,
  unitsText,
} from "./model";
import {
  choiceName,
  daysName,
  drillSets,
  FIRST_SOLVES,
  goalName,
  goOnName,
  type KindChoice,
  kindChoices,
  makeGoal,
  presetsOf,
  type StarterId,
  setName,
  starterGoals,
  starters,
  stepOf,
  withGoals,
  workOf,
} from "./plan";
import { type InspectionFigures, setRest } from "./read";
import { TodayMarks } from "./TodayMarks";
import { inTurn, storeOf, useToday } from "./useToday";
import { type TodayWords, todayWords } from "./words";
import "./today.css";

type Language = "en" | "ru";
/** The plan and its units as stored: the same plan, unit for unit. */
const sameText = (a: readonly Goal[], b: readonly Goal[]) =>
  planText(a) === planText(b) && unitsText(a) === unitsText(b);

type GoalPatch = { [Key in keyof Goal]?: Goal[Key] | undefined };

/**
 * Today (DESIGN.md section 14d): the day's goals, each counted from what the app records,
 * the one to do next a press away, and the days kept. `Edit` turns the list into the plan:
 * targets, days, order, a goal paused or taken out, and new ones added.
 */
export function Today({ app, view }: { app: AppState; view: AppView }) {
  const language: Language = view.settings.language === "ru" ? "ru" : "en";
  const t = todayWords[language];
  const { model, reload } = useToday(view, { history: true, delay: 300 });
  const store = storeOf(view);
  // The plan as last written here, shown at once while the database takes it.
  const [draft, setDraft] = useState<Goal[] | null>(null);
  const goals = draft ?? model?.goals ?? [];
  const [editing, setEditing] = useState(false);
  // The days gone by stand open where there is a column for them, shut on a phone.
  const [more, setMore] = useState(
    () => window.matchMedia("(min-width: 1100px)").matches,
  );
  const [carry, setCarry] = useState(false);
  const [notice, setNotice] = useState<{
    text: string;
    undo?: Goal[];
  } | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (draft && model && sameText(model.goals, draft)) setDraft(null);
  }, [draft, model]);

  const save = async (next: Goal[], said?: { text: string; undo?: Goal[] }) => {
    setDraft(next);
    if (said) setNotice(said);
    if (store)
      // The units are a key of their own (model.ts `UNITS_KEY`), written with the plan.
      await inTurn(() =>
        store.settings.setAll({
          [GOALS_KEY]: planText(next),
          [UNITS_KEY]: unitsText(next),
        }),
      );
    await reload();
  };

  const today = model?.today ?? "";
  const todays = goals.filter((goal) => today !== "" && onDay(goal, today));
  const doneOf = (goal: Goal) => model?.done.get(goal.id) ?? 0;
  const reached = (goal: Goal) => {
    const done = model?.done.get(goal.id);
    return (
      !isCeiling(goal) &&
      done !== null &&
      done !== undefined &&
      done >= goal.target
    );
  };
  // A ceiling is no work to do: it is not counted among the goals reached or open, and it
  // stands after the open ones, never moving below as done.
  const counted = todays.filter(
    (goal) => !isCeiling(goal) && model?.done.get(goal.id) !== null,
  );
  const doneCount = counted.filter(reached).length;
  const rest = model?.rest ?? false;
  const over = todays.some(
    (goal) => isCeiling(goal) && (model?.done.get(goal.id) ?? 0) > goal.target,
  );
  const order = [
    ...todays.filter((goal) => !isCeiling(goal) && !reached(goal)),
    ...todays.filter(isCeiling),
    ...todays.filter(reached),
  ];
  const next = rest
    ? undefined
    : order.find(
        (goal) =>
          !isCeiling(goal) &&
          !reached(goal) &&
          model?.done.get(goal.id) !== null,
      );
  const notToday = goals.filter((goal) => !todays.includes(goal));
  const allDone =
    counted.length > 0 && doneCount === counted.length && !rest && !over;
  // The first goal still open leads; the others stand under it, those reached fold away.
  const rows = order.filter((goal) => goal !== next && !reached(goal));
  const finished = order.filter(reached);
  const currentEvent = view.current?.event;
  const puzzle = eventInfo(
    currentEvent && isEventId(currentEvent) ? currentEvent : "333",
  ).label;
  const row = (goal: Goal) => (
    <GoalRow
      key={goal.id}
      goal={goal}
      done={model?.done.get(goal.id) ?? null}
      figures={model?.figures.get(goal.id)}
      rest={rest}
      t={t}
      language={language}
      siblings={goals}
      onOpen={() => void open(goal)}
    />
  );

  const open = async (goal: Goal) => {
    if (algorithmKinds.includes(goal.kind) && !view.settings.algorithms)
      await app.setSetting("algorithms", true);
    if (inMinutes(goal) && model && !model.recordOn) {
      location.hash = "#/settings/data";
      return;
    }
    if (goal.kind === "inspection" && model?.done.get(goal.id) === null) {
      location.hash = "#/settings/timer";
      return;
    }
    const work = workOf(goal);
    if (work.crossMode)
      await app
        .storedSettings()
        ?.set("trainers.cross.mode", work.crossMode)
        .catch(() => {});
    if (goal.kind === "solves") {
      const event = goal.event;
      if (event && isEventId(event) && view.current?.event !== event)
        await app.openEvent(event, eventInfo(event).name);
      backToTimer();
      return;
    }
    if (work.route === "#/") backToTimer();
    else {
      // The trainer's header holds this goal's count, a press away from Today.
      if (work.route.startsWith("#/trainers/"))
        noteFromGoal({ id: goal.id, trainer: trainerOf(work.route) });
      location.hash = work.route;
    }
  };

  // Esc and the screen's own key lead back; Enter starts what is next.
  const latest = useRef({ next, open, editing });
  latest.current = { next, open, editing };
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      const target = event.target as HTMLElement | null;
      const typing =
        !!target?.closest(
          "input, textarea, [contenteditable], [role=listbox]",
        ) || !!document.querySelector("[data-part='choice-list']:popover-open");
      if (event.key === "Escape") {
        if (typing) return;
        event.preventDefault();
        if (latest.current.editing) {
          setEditing(false);
          editButton.current?.focus({ preventScroll: true });
        } else backToTimer();
        return;
      }
      if (typing) return;
      if (actionKey(view.keymap, "today", event)) {
        event.preventDefault();
        backToTimer();
        return;
      }
      const onBody =
        !target ||
        target === document.body ||
        target.matches("main, [data-part='today']");
      if (event.key === "Enter" && onBody && !latest.current.editing) {
        const goal = latest.current.next;
        if (goal) {
          event.preventDefault();
          void latest.current.open(goal);
        }
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [view.keymap]);

  const empty = model !== null && goals.length === 0;
  const remove = (goal: Goal) => {
    const name = goalName(goal, t, language, goals);
    void save(
      goals.filter((each) => each.id !== goal.id),
      { text: t.removed(name), undo: goals },
    );
  };
  // A field patched to undefined is taken off the goal (a ceiling's rule turned off).
  const change = (goal: Goal, patch: GoalPatch) =>
    void save(
      goals.map((each) =>
        each.id === goal.id
          ? (Object.fromEntries(
              Object.entries({ ...each, ...patch }).filter(
                ([, value]) => value !== undefined,
              ),
            ) as Goal)
          : each,
      ),
    );
  const move = (goal: Goal, by: -1 | 1) => {
    const at = goals.indexOf(goal);
    const to = at + by;
    if (at < 0 || to < 0 || to >= goals.length) return;
    const list = [...goals];
    list.splice(at, 1);
    list.splice(to, 0, goal);
    void save(list);
  };
  const plan = useRef<HTMLUListElement>(null);
  /**
   * A goal dragged by its grip (2026-12-15): the row follows the finger, the others step
   * aside to show where it lands, and the plan is saved once, on the drop.
   */
  const drag = (goal: Goal, start: ReactPointerEvent<HTMLElement>) => {
    const list = plan.current;
    if (!list || (start.pointerType === "mouse" && start.button !== 0)) return;
    const rows = [
      ...list.querySelectorAll<HTMLElement>(":scope > li[data-goal-id]"),
    ];
    const at = rows.findIndex((row) => row.dataset.goalId === goal.id);
    const lifted = rows[at];
    if (!lifted) return;
    start.preventDefault();
    const boxes = rows.map((row) => row.getBoundingClientRect());
    const height = boxes[at]?.height ?? 0;
    let to = at;
    lifted.dataset.lifted = "";
    const follow = (event: PointerEvent) => {
      if (event.pointerId !== start.pointerId) return;
      event.preventDefault();
      // The row stays within the plan: from the first place to the last.
      const top = (boxes[0]?.top ?? 0) - (boxes[at]?.top ?? 0);
      const bottom = (boxes.at(-1)?.bottom ?? 0) - (boxes[at]?.bottom ?? 0);
      const dy = Math.min(Math.max(event.clientY - start.clientY, top), bottom);
      lifted.style.transform = `translateY(${dy}px)`;
      const middle = (boxes[at]?.top ?? 0) + height / 2 + dy;
      to = at;
      boxes.forEach((box, index) => {
        const centre = box.top + box.height / 2;
        if (index < at && middle <= centre) to = Math.min(to, index);
        if (index > at && middle >= centre) to = Math.max(to, index);
      });
      rows.forEach((row, index) => {
        if (index === at) return;
        const shift =
          index < at && index >= to
            ? height
            : index > at && index <= to
              ? -height
              : 0;
        row.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId !== start.pointerId) return;
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      for (const row of rows) row.style.transform = "";
      delete lifted.dataset.lifted;
      if (event.type !== "pointerup" || to === at) return;
      const order = [...goals];
      order.splice(goals.indexOf(goal), 1);
      order.splice(to, 0, goal);
      void save(order);
    };
    window.addEventListener("pointermove", follow, { passive: false });
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const add = (made: Goal[]) => {
    const result = withGoals(goals, made);
    if (result.added === 0) return 0;
    void save(result.goals, {
      text: t.added(result.added),
      undo: goals,
    });
    return result.added;
  };
  // A first goal of one's own leads into the plan with the kinds still in hand, so the
  // next is added without reaching for the pointer.
  const addFirst = (made: Goal[]) => {
    const added = add(made);
    if (added > 0) {
      setCarry(true);
      setEditing(true);
    }
    return added;
  };
  const addStarter = (id: StarterId) => add(starterGoals(id));

  return (
    <main
      data-no-timer
      data-part="today"
      data-look="page"
      data-mode={editing ? "edit" : "view"}
      data-state={
        model === null
          ? "loading"
          : empty
            ? "empty"
            : rest
              ? "rest"
              : allDone
                ? "done"
                : "open"
      }
      tabIndex={-1}
    >
      <nav>
        <a href="#/" data-back data-look="back">
          {t.back}
        </a>
      </nav>
      <header data-part="today-heading">
        <h1>{t.title}</h1>
        {!empty && model && (
          <div data-part="today-actions">
            {!editing && todays.length > 0 && (
              <button
                type="button"
                data-action="today-rest"
                data-look="icon"
                aria-label={t.rest}
                aria-pressed={rest}
                title={t.restTip}
                onClick={() => {
                  if (store)
                    void inTurn(() =>
                      setRest(
                        store,
                        today,
                        model.days.get(today) as DaySnapshot | undefined,
                        !rest,
                      ),
                    ).then(reload);
                }}
              >
                <RestMark />
              </button>
            )}
            <button
              ref={editButton}
              type="button"
              data-action="today-edit"
              data-look={editing ? "plate" : "icon"}
              data-size={editing ? "compact" : undefined}
              data-weight={editing ? "primary" : undefined}
              aria-label={editing ? undefined : t.edit}
              aria-pressed={editing}
              title={editing ? undefined : t.edit}
              onClick={() => setEditing((now) => !now)}
            >
              {editing ? t.done : <EditMark />}
            </button>
          </div>
        )}
      </header>
      <div data-part="today-body">
        <section data-part="today-goals" aria-label={t.title}>
          {model === null ? null : empty ? (
            <Empty
              t={t}
              language={language}
              goals={goals}
              view={view}
              puzzle={puzzle}
              onStart={(goal) => {
                void save([goal]).then(() => backToTimer());
              }}
              onStarter={addStarter}
              onAdd={addFirst}
            />
          ) : editing ? (
            <>
              <ul ref={plan} data-look="group" data-part="today-plan">
                {goals.map((goal, index) => (
                  <EditRow
                    key={goal.id}
                    goal={goal}
                    t={t}
                    language={language}
                    siblings={goals}
                    first={index === 0}
                    last={index === goals.length - 1}
                    onChange={(patch) => change(goal, patch)}
                    onMove={(by) => move(goal, by)}
                    onGrip={(event) => drag(goal, event)}
                    onRemove={() => remove(goal)}
                  />
                ))}
              </ul>
              <AddGoal
                t={t}
                language={language}
                goals={goals}
                view={view}
                onAdd={add}
                focus={carry}
              />
              <Starters
                t={t}
                language={language}
                goals={goals}
                onStarter={addStarter}
              />
            </>
          ) : (
            <>
              <div data-part="today-top">
                {next && model ? (
                  <>
                    <p data-part="today-left">
                      {leftOf(next, model, t, language)}
                    </p>
                    <button
                      type="button"
                      data-action="today-start"
                      data-look="plate"
                      data-weight="primary"
                      data-goal-id={next.id}
                      aria-keyshortcuts="Enter"
                      title={t.startTip(goalName(next, t, language, goals))}
                      onClick={() => void open(next)}
                    >
                      {t.goOn(goOnName(next, puzzle, t, language))}
                    </button>
                  </>
                ) : (
                  <p data-part="today-summary">
                    {rest
                      ? t.restToday
                      : todays.length === 0
                        ? t.nothingToday
                        : allDone
                          ? allDoneLine(model, t)
                          : t.summary(doneCount, counted.length)}
                  </p>
                )}
              </div>
              {rows.length > 0 && (
                <ul data-look="group" data-part="today-list">
                  {rows.map(row)}
                </ul>
              )}
              {finished.length > 0 && (
                <details data-part="today-done">
                  <summary data-action="today-done">
                    <span>{t.doneFold(finished.length)}</span>
                    <span data-part="goal-go" aria-hidden="true">
                      <Chevron down />
                    </span>
                  </summary>
                  <ul data-look="group" data-part="today-list">
                    {finished.map(row)}
                  </ul>
                </details>
              )}
              {notToday.length > 0 && (
                <section data-part="today-later">
                  <h2>{t.notToday}</h2>
                  <ul data-look="group" data-part="today-later-list">
                    {notToday.map((goal) => (
                      <li key={goal.id} data-part="goal" data-goal-id={goal.id}>
                        <span data-part="goal-name">
                          {goalName(goal, t, language, goals)}
                        </span>
                        <span data-part="goal-days">
                          {goal.paused ? t.paused : daysName(goal.days, t)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
          <p data-part="today-notice" role="status">
            {notice && (
              <>
                <span>{notice.text}</span>
                {notice.undo && (
                  <button
                    type="button"
                    data-action="today-undo"
                    data-look="word"
                    onClick={() => {
                      const before = notice.undo;
                      setNotice(null);
                      if (before) void save(before);
                    }}
                  >
                    {t.undo}
                  </button>
                )}
              </>
            )}
          </p>
          {!editing && model && !empty && (
            <ul data-look="group" data-part="today-weak">
              <li>
                <a href="#/weak" data-action="today-weak">
                  <span>{t.weak}</span>
                  <span data-part="goal-go" aria-hidden="true">
                    <Chevron />
                  </span>
                </a>
              </li>
            </ul>
          )}
        </section>
        {model && !empty && (
          <details
            data-part="today-more"
            open={more}
            onToggle={(event) => setMore(event.currentTarget.open)}
          >
            <summary data-action="today-more">
              <span>{t.history}</span>
              <span data-part="goal-go" aria-hidden="true">
                <Chevron down />
              </span>
            </summary>
            <History
              model={model}
              goals={goals}
              t={t}
              language={language}
              doneOf={doneOf}
            />
            {!editing && <TodayMarks view={view} />}
          </details>
        )}
      </div>
    </main>
  );
}

/** The day done: said, with the practice time when the record has it. */
function allDoneLine(
  model: { done: ReadonlyMap<string, number | null>; goals: Goal[] } | null,
  t: TodayWords,
) {
  const minutes = model?.goals.find((goal) => goal.kind === "minutes");
  const value = minutes ? model?.done.get(minutes.id) : null;
  return typeof value === "number" && value > 0
    ? t.allDoneActive(value)
    : t.allDone;
}

/**
 * What is left of the goal that leads the day (`36 solves left`); a goal that is a share
 * or a median says where it stands against its target instead (`Inspection 7.4 / 8 s`).
 */
function leftOf(
  goal: Goal,
  model: {
    done: ReadonlyMap<string, number | null>;
    figures: ReadonlyMap<string, InspectionFigures>;
  },
  t: TodayWords,
  language: Language,
): string {
  const done = model.done.get(goal.id) ?? 0;
  if (goal.kind === "inspection") {
    const median = model.figures.get(goal.id)?.medianMs ?? null;
    const shown =
      median === null ? "–" : (Math.floor(median / 100) / 10).toFixed(1);
    return `${goalName(goal, t, language)} ${shown} / ${goal.target} ${t.seconds}`;
  }
  if (goal.kind === "cross-plan")
    return `${goalName(goal, t, language)} ${done} / ${goal.target}\u00a0%`;
  return t.left(inMinutes(goal) ? "minutes" : goal.kind, goal.target - done);
}

/** A goal of today: the row is its bar, filled as far as it has come; a press opens its work. */
function GoalRow({
  goal,
  done,
  figures,
  rest,
  t,
  language,
  siblings,
  onOpen,
}: {
  goal: Goal;
  /** The plan it stands in, for its name (plan.ts `goalName`). */
  siblings: readonly Goal[];
  done: number | null;
  figures: InspectionFigures | undefined;
  rest: boolean;
  t: TodayWords;
  language: Language;
  onOpen: () => void;
}) {
  const name = goalName(goal, t, language, siblings);
  const off = done === null;
  const value = done ?? 0;
  const ceiling = isCeiling(goal);
  const inspection = goal.kind === "inspection";
  // A ceiling is never filled as work to do: under it nothing is said, at it and past it
  // the count is what to notice.
  const reached = !off && !ceiling && value >= goal.target;
  const limit = ceiling && value >= goal.target;
  const share = shareOf(goal, done, figures);
  return (
    <li
      data-part="goal"
      data-goal-id={goal.id}
      data-kind={goal.kind}
      data-bound={ceiling ? "max" : undefined}
      data-limit={limit ? (value > goal.target ? "over" : "at") : undefined}
      data-done={reached || undefined}
      data-off={off || undefined}
      data-rest={rest || undefined}
      style={{ "--share": share } as CSSProperties}
    >
      <button
        type="button"
        data-action="goal-open"
        title={
          off ? (inspection ? t.inspectionOffTip : t.recordOffTip) : undefined
        }
        onClick={onOpen}
      >
        <span data-part="goal-fill" aria-hidden="true" />
        <span data-part="goal-name">{name}</span>
        {off ? (
          <span data-part="goal-off">
            {inspection ? t.inspectionOff : t.recordOff}
          </span>
        ) : inspection ? (
          <InspectionCount
            goal={goal}
            figures={figures}
            reached={reached}
            t={t}
          />
        ) : (
          <span data-part="goal-count" data-value={value}>
            {reached && <Check />}
            <b>{value}</b>
            <span data-part="goal-target">
              {" "}
              / {goal.target}
              {inMinutes(goal)
                ? ` ${t.units.minutes}`
                : goal.kind === "cross-plan"
                  ? "\u00a0%"
                  : ""}
            </span>
            {!inMinutes(goal) && <span data-heard> {t.units[goal.kind]}</span>}
          </span>
        )}
        <span data-part="goal-go" aria-hidden="true">
          <Chevron />
        </span>
      </button>
    </li>
  );
}

/**
 * The inspection goal's figures: the day's median over the target (`7.4 / 8 s`), then the
 * share of solves inspected that long (`62 %`); a dash before the first solve measured.
 */
function InspectionCount({
  goal,
  figures,
  reached,
  t,
}: {
  goal: Goal;
  figures: InspectionFigures | undefined;
  reached: boolean;
  t: TodayWords;
}) {
  const median = figures?.medianMs ?? null;
  const share = figures?.share ?? null;
  // Truncated to tenths, as a time is: 7.99 shows 7.9 and is short of 8.
  const shown =
    median === null ? "–" : (Math.floor(median / 100) / 10).toFixed(1);
  const percent = share === null ? null : Math.round(share * 100);
  return (
    <span
      data-part="goal-count"
      data-value={median ?? undefined}
      data-share={percent ?? undefined}
      title={
        median === null || percent === null
          ? undefined
          : t.inspectionTip(shown, percent, goal.target)
      }
    >
      {reached && <Check />}
      <b>{shown}</b>
      <span data-part="goal-target">
        {" "}
        / {goal.target} {t.seconds}
      </span>
      {percent !== null && (
        <span data-part="goal-share"> · {t.keptShare(percent)}</span>
      )}
      <span data-heard> {t.units.inspection}</span>
    </span>
  );
}

/** How far a goal has come, 0 to 1; a ceiling and a goal that cannot be counted, 0. */
function shareOf(
  goal: Goal,
  done: number | null,
  figures: InspectionFigures | undefined,
): number {
  if (done === null || isCeiling(goal)) return 0;
  if (goal.kind === "inspection")
    return Math.min((figures?.medianMs ?? 0) / (goal.target * 1000), 1);
  return Math.min(done / goal.target, 1);
}

function RestMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7z" />
    </svg>
  );
}

function EditMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4.5 19.5l1-4.2L16.3 4.5a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L8.7 18.5z" />
      <path d="M14.5 6.3l3.2 3.2" />
    </svg>
  );
}

function Check() {
  return (
    <svg
      data-part="goal-check"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5.5 12.5l4.25 4.25L18.5 7.5" />
    </svg>
  );
}

function Chevron({
  up = false,
  down = false,
}: {
  up?: boolean;
  down?: boolean;
}) {
  const d = up ? "M6 15l6-6 6 6" : down ? "M6 9l6 6 6-6" : "M9 6l6 6-6 6";
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  );
}

/**
 * A goal in the plan, one row (2026-12-15): a grip that moves it (drag it, or ↑ ↓ while it
 * has the keys; Alt+↑ ↓ from anywhere in the row), its name with its days (which open the
 * weekdays), its target, and removal as a quiet mark at the end.
 */
function EditRow({
  goal,
  t,
  language,
  siblings,
  first,
  last,
  onChange,
  onMove,
  onGrip,
  onRemove,
}: {
  goal: Goal;
  /** The plan it stands in, for its name (plan.ts `goalName`). */
  siblings: readonly Goal[];
  t: TodayWords;
  language: Language;
  first: boolean;
  last: boolean;
  onChange: (patch: GoalPatch) => void;
  onMove: (by: -1 | 1) => void;
  onGrip: (event: ReactPointerEvent<HTMLElement>) => void;
  onRemove: () => void;
}) {
  const [days, setDays] = useState(false);
  const name = goalName(goal, t, language, siblings);
  const row = useRef<HTMLLIElement>(null);
  // Alt with ↑ ↓ moves the goal the keys are in.
  const keys = (event: ReactKeyboardEvent) => {
    const grip = (event.target as HTMLElement).dataset.action === "goal-grip";
    if (
      !(event.altKey || grip) ||
      (event.key !== "ArrowUp" && event.key !== "ArrowDown")
    )
      return;
    event.preventDefault();
    const by = event.key === "ArrowUp" ? -1 : 1;
    if ((by < 0 && first) || (by > 0 && last)) return;
    const focused = document.activeElement as HTMLElement | null;
    const action = focused?.dataset.action;
    onMove(by);
    requestAnimationFrame(() => {
      row.current
        ?.querySelector<HTMLElement>(
          action ? `[data-action="${action}"]` : "button, input",
        )
        ?.focus({ preventScroll: false });
    });
  };
  return (
    <li
      ref={row}
      data-part="goal"
      data-editing
      data-goal-id={goal.id}
      data-kind={goal.kind}
      data-paused={goal.paused || undefined}
      onKeyDown={keys}
    >
      <div data-part="goal-edit">
        <button
          type="button"
          data-action="goal-grip"
          aria-label={`${t.move}: ${name}`}
          aria-keyshortcuts="ArrowUp ArrowDown"
          title={t.moveTip}
          disabled={first && last}
          onPointerDown={onGrip}
        >
          <svg aria-hidden="true" viewBox="0 0 10 16" fill="currentColor">
            <circle cx="2.5" cy="3" r="1.5" />
            <circle cx="7.5" cy="3" r="1.5" />
            <circle cx="2.5" cy="8" r="1.5" />
            <circle cx="7.5" cy="8" r="1.5" />
            <circle cx="2.5" cy="13" r="1.5" />
            <circle cx="7.5" cy="13" r="1.5" />
          </svg>
        </button>
        <button
          type="button"
          data-action="goal-days"
          data-look="word"
          aria-expanded={days}
          onClick={() => setDays((now) => !now)}
        >
          <span data-part="goal-name">{name}</span>
          {/* An every-day goal shows its name alone (no grey line under every row);
              the repeat is still read out. */}
          <span
            data-part="goal-days"
            data-unseen={(!goal.paused && goal.days === EVERY_DAY) || undefined}
          >
            {goal.paused ? t.paused : daysName(goal.days, t)}
          </span>
        </button>
        <Target
          goal={goal}
          t={t}
          name={name}
          onChange={(target) => onChange({ target })}
        />
        <button
          type="button"
          data-action="goal-remove"
          aria-label={`${t.remove}: ${name}`}
          title={t.remove}
          onClick={onRemove}
        >
          <NavIcon name="delete" />
        </button>
      </div>
      {isCeiling(goal) && (
        <div data-part="goal-rules">
          <button
            type="button"
            data-action="goal-night"
            data-look="toggle"
            data-size="compact"
            data-label={t.night}
            aria-pressed={goal.night === true}
            title={t.nightTip}
            onClick={() => onChange({ night: goal.night ? undefined : true })}
          >
            {t.night}
          </button>
          <span data-part="goal-ao12">
            <button
              type="button"
              data-action="goal-ao12"
              data-look="toggle"
              data-size="compact"
              data-label={t.ao12Rule}
              aria-pressed={goal.ao12Ms !== undefined}
              title={t.ao12Tip}
              onClick={() =>
                onChange({
                  ao12Ms:
                    goal.ao12Ms === undefined ? DEFAULT_AO12_MS : undefined,
                })
              }
            >
              {t.ao12Rule}
            </button>
            {goal.ao12Ms !== undefined && (
              <Ao12Limit
                value={goal.ao12Ms}
                t={t}
                onChange={(ao12Ms) => onChange({ ao12Ms })}
              />
            )}
          </span>
        </div>
      )}
      {days && (
        <div data-part="goal-days-edit">
          <fieldset data-part="goal-weekdays">
            <legend>{t.days}</legend>
            {t.dayLetters.map((letter, index) => {
              const bit = 1 << index;
              const on = (goal.days & bit) !== 0;
              return (
                <button
                  // biome-ignore lint/suspicious/noArrayIndexKey: the seven weekdays are fixed.
                  key={index}
                  type="button"
                  data-action="goal-weekday"
                  data-day={index}
                  data-look="toggle"
                  data-size="compact"
                  data-label={letter}
                  aria-pressed={on}
                  aria-label={t.dayNames[index]}
                  title={t.dayNames[index]}
                  onClick={() => {
                    const next = goal.days ^ bit;
                    if (next !== 0) onChange({ days: next });
                  }}
                >
                  {letter}
                </button>
              );
            })}
          </fieldset>
          <button
            type="button"
            data-action="goal-pause"
            data-look="toggle"
            data-size="compact"
            data-label={t.pause}
            aria-pressed={!!goal.paused}
            onClick={() => onChange({ paused: !goal.paused })}
          >
            {t.pause}
          </button>
          {takesMinutes(goal) && (
            // Its screen's minutes in place of its count (2026-12-15); the target starts
            // again from the unit's own first value.
            <button
              type="button"
              data-action="goal-minutes"
              data-look="toggle"
              data-size="compact"
              data-label={t.inMinutes}
              aria-pressed={goal.unit === "minutes"}
              title={t.inMinutesTip}
              onClick={() =>
                onChange(
                  goal.unit === "minutes"
                    ? { unit: undefined, target: presetsOf(goal.kind).start }
                    : { unit: "minutes", target: presetsOf("minutes").start },
                )
              }
            >
              {t.inMinutes}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** A target: − and + on one plate with the number typed between them (↑ ↓ step too). */
function Target({
  goal,
  t,
  name,
  onChange,
}: {
  goal: Goal;
  t: TodayWords;
  name: string;
  onChange: (target: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  // A goal in minutes steps and stops as practice time does.
  const kind = inMinutes(goal) ? "minutes" : goal.kind;
  const most = maxTargetOf(kind);
  const unit = inMinutes(goal) ? t.units.minutes : null;
  const clamp = (value: number) => Math.min(Math.max(value, 1), most);
  const step = (by: -1 | 1) => {
    const size = stepOf(kind, by < 0 ? goal.target - 1 : goal.target);
    const next =
      by > 0
        ? Math.floor(goal.target / size) * size + size
        : Math.ceil(goal.target / size) * size - size;
    onChange(clamp(next));
  };
  const commit = (value: string) => {
    setText(null);
    const number = Number.parseInt(value, 10);
    if (Number.isFinite(number) && number > 0 && number !== goal.target)
      onChange(clamp(number));
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the stepper's group (Switch.tsx), a fieldset would draw a box.
    <span
      role="group"
      data-look="stepper"
      data-part="goal-target-edit"
      data-value={goal.target}
      data-unit={unit ? "" : undefined}
      aria-label={`${t.target}: ${name}`}
    >
      <button
        type="button"
        data-step="down"
        aria-label={t.less}
        disabled={goal.target <= 1}
        onClick={() => step(-1)}
      >
        −
      </button>
      <input
        data-field="bare"
        type="text"
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        spellCheck={false}
        role="spinbutton"
        aria-label={`${t.target}: ${name}`}
        aria-valuenow={goal.target}
        aria-valuetext={unit ? `${goal.target} ${unit}` : undefined}
        aria-valuemin={1}
        aria-valuemax={most}
        value={text ?? String(goal.target)}
        // With its unit beside it the number is as wide as its digits.
        style={
          unit
            ? ({
                "--digits": Math.max(2, (text ?? String(goal.target)).length),
              } as CSSProperties)
            : undefined
        }
        onChange={(input) => setText(input.target.value.replace(/\D/g, ""))}
        onBlur={(input) => commit(input.currentTarget.value)}
        onKeyDown={(input) => {
          if (input.key === "Enter") {
            input.preventDefault();
            commit(input.currentTarget.value);
          } else if (input.key === "Escape") {
            input.preventDefault();
            setText(null);
          } else if (
            !input.altKey &&
            (input.key === "ArrowUp" || input.key === "ArrowDown")
          ) {
            input.preventDefault();
            setText(null);
            step(input.key === "ArrowUp" ? 1 : -1);
          }
        }}
      />
      {/* A goal in minutes carries its unit in the value: `30 min` (2026-12-15). */}
      {unit && (
        <span data-part="goal-target-unit" aria-hidden="true">
          {unit}
        </span>
      )}
      <button
        type="button"
        data-step="up"
        aria-label={t.more}
        disabled={goal.target >= most}
        onClick={() => step(1)}
      >
        +
      </button>
    </span>
  );
}

/**
 * A ceiling's ao12 threshold in seconds to tenths: − and + step 0.1 s (↑ ↓ too), a typed
 * `11.5` or `11,5` is taken on Enter or on leaving the field.
 */
function Ao12Limit({
  value,
  t,
  onChange,
}: {
  value: number;
  t: TodayWords;
  onChange: (ms: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = (value / 1000).toFixed(1);
  const clamp = (ms: number) =>
    Math.min(Math.max(Math.round(ms / 100) * 100, MIN_AO12_MS), MAX_AO12_MS);
  const commit = (typed: string) => {
    setText(null);
    const seconds = Number.parseFloat(typed.replace(",", "."));
    if (Number.isFinite(seconds) && seconds > 0) {
      const ms = clamp(seconds * 1000);
      if (ms !== value) onChange(ms);
    }
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the stepper's group (Switch.tsx), a fieldset would draw a box.
    <span
      role="group"
      data-look="stepper"
      data-part="goal-ao12-edit"
      data-value={value}
      aria-label={t.ao12Rule}
    >
      <button
        type="button"
        data-step="down"
        aria-label={t.less}
        disabled={value <= MIN_AO12_MS}
        onClick={() => onChange(clamp(value - 100))}
      >
        −
      </button>
      <input
        data-field="bare"
        type="text"
        inputMode="decimal"
        enterKeyHint="done"
        autoComplete="off"
        spellCheck={false}
        role="spinbutton"
        aria-label={t.ao12Rule}
        aria-valuenow={value / 1000}
        aria-valuemin={MIN_AO12_MS / 1000}
        aria-valuemax={MAX_AO12_MS / 1000}
        value={text ?? shown}
        onChange={(input) =>
          setText(input.target.value.replace(/[^\d.,]/g, "").slice(0, 5))
        }
        onBlur={(input) => commit(input.currentTarget.value)}
        onKeyDown={(input) => {
          if (input.key === "Enter") {
            input.preventDefault();
            commit(input.currentTarget.value);
          } else if (input.key === "Escape") {
            input.preventDefault();
            setText(null);
          } else if (
            !input.altKey &&
            (input.key === "ArrowUp" || input.key === "ArrowDown")
          ) {
            input.preventDefault();
            setText(null);
            onChange(clamp(value + (input.key === "ArrowUp" ? 100 : -100)));
          }
        }}
      />
      <button
        type="button"
        data-step="up"
        aria-label={t.more}
        disabled={value >= MAX_AO12_MS}
        onClick={() => onChange(clamp(value + 100))}
      >
        +
      </button>
    </span>
  );
}

/**
 * An empty plan: one goal ready in place, 25 solves, its number to change; `Start` keeps it
 * and goes to the timer. An exercise of one's own, or a ready plan, a press away.
 */
function Empty({
  t,
  language,
  goals,
  view,
  puzzle,
  onStart,
  onStarter,
  onAdd,
}: {
  t: TodayWords;
  language: Language;
  goals: Goal[];
  view: AppView;
  puzzle: string;
  onStart: (goal: Goal) => void;
  onStarter: (id: StarterId) => void;
  onAdd: (goals: Goal[]) => number;
}) {
  const [first, setFirst] = useState(() =>
    makeGoal({ kind: "solves", target: FIRST_SOLVES }),
  );
  const [open, setOpen] = useState<"choose" | "plans" | null>(null);
  const name = goalName(first, t, language);
  return (
    <>
      <ul data-look="group" data-part="today-plan">
        <li data-part="goal" data-editing data-kind="solves">
          <div data-part="goal-edit">
            <span data-part="goal-name">{name}</span>
            <Target
              goal={first}
              t={t}
              name={name}
              onChange={(target) => setFirst((was) => ({ ...was, target }))}
            />
          </div>
        </li>
      </ul>
      <div data-part="today-top">
        <button
          type="button"
          data-action="today-first-start"
          data-look="plate"
          data-weight="primary"
          onClick={() => onStart(first)}
        >
          {t.start} {puzzle}
        </button>
      </div>
      <div data-part="today-ways">
        <button
          type="button"
          id="today-choose"
          data-action="today-choose"
          data-look="plate"
          aria-expanded={open === "choose"}
          onClick={() => setOpen((now) => (now === "choose" ? null : "choose"))}
        >
          {t.chooseExercise}
        </button>
        <button
          type="button"
          id="today-plans"
          data-action="today-plans"
          data-look="plate"
          aria-expanded={open === "plans"}
          onClick={() => setOpen((now) => (now === "plans" ? null : "plans"))}
        >
          {t.starters}
        </button>
      </div>
      {open === "choose" && (
        <AddGoal
          t={t}
          language={language}
          goals={goals}
          view={view}
          onAdd={onAdd}
          labelledBy="today-choose"
          focus
        />
      )}
      {open === "plans" && (
        <Starters
          t={t}
          language={language}
          goals={goals}
          onStarter={onStarter}
          labelledBy="today-plans"
        />
      )}
    </>
  );
}

/** The ready plans; under the plate that opened them they need no heading of their own. */
function Starters({
  t,
  language,
  goals,
  onStarter,
  labelledBy,
}: {
  t: TodayWords;
  language: Language;
  goals: Goal[];
  onStarter: (id: StarterId) => void;
  labelledBy?: string;
}) {
  const ids = Object.keys(starters) as StarterId[];
  return (
    <section
      data-part="today-starters"
      aria-labelledby={labelledBy ?? "today-starters"}
    >
      {!labelledBy && <h2 id="today-starters">{t.starters}</h2>}
      <ul data-look="group">
        {ids.map((id) => {
          const list = starters[id];
          const fresh = list.filter(
            (each) => !goals.some((goal) => sameWork(goal, each)),
          );
          return (
            <li key={id} data-row="link">
              <button
                type="button"
                data-action="today-starter"
                data-starter={id}
                disabled={fresh.length === 0}
                title={fresh.length === 0 ? t.inPlan : undefined}
                onClick={() => onStarter(id)}
              >
                <span data-part="starter-name">{t.starterNames[id]}</span>
                <span data-part="starter-goals">
                  {/* A goal's words, its count and the dot after it stay together, so
                      no line starts with a lone number or a dot, and no name breaks. */}
                  {list
                    .map(
                      (each) =>
                        `${goalName(each, t, language).replaceAll(" ", "\u00a0")}\u00a0${each.target}${
                          each.kind === "cross-plan"
                            ? "\u00a0%"
                            : each.kind === "inspection"
                              ? `\u00a0${t.seconds}`
                              : ""
                        }`,
                    )
                    .join("\u00a0· ")}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Adding a goal: the kind as a plate, the number from three presets or typed, Add. The
 * keys: ← → walk the kinds, digits type the number, Enter adds; the focus goes back to
 * the kinds, so the next goal follows at once.
 */
function AddGoal({
  t,
  language,
  goals,
  view,
  onAdd,
  focus,
  labelledBy,
}: {
  t: TodayWords;
  language: Language;
  goals: Goal[];
  view: AppView;
  onAdd: (goals: Goal[]) => number;
  focus?: boolean;
  /** Opened by a plate that names it: no heading, and Add is no second primary. */
  labelledBy?: string;
}) {
  const taken = (choice: KindChoice) =>
    choice.id !== "drill-other" &&
    goals.some((goal) =>
      sameWork(goal, {
        kind: choice.kind,
        set: choice.set,
        bound: choice.bound,
      }),
    );
  const firstFree =
    kindChoices.find((choice) => !taken(choice)) ?? kindChoices[0];
  const [choiceId, setChoiceId] = useState<string>(firstFree?.id ?? "solves");
  const choice =
    kindChoices.find((each) => each.id === choiceId) ??
    (kindChoices[0] as KindChoice);
  const presets = presetsOf(choice.kind, choice.bound);
  const [target, setTarget] = useState<number>(presets.start);
  const [typed, setTyped] = useState<string | null>(null);
  const [event, setEvent] = useState<string>("any");
  const freeSets = drillSets.filter(
    (set) =>
      !["pll", "oll", "coll"].includes(set) &&
      !goals.some((goal) => goal.kind === "drill" && goal.set === set),
  );
  const [otherSet, setOtherSet] = useState<string>(freeSets[0] ?? "cmll");
  const kinds = useRef<HTMLDivElement>(null);
  const full = goals.length >= MAX_GOALS;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on arrival.
  useEffect(() => {
    if (focus)
      kinds.current
        ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
        ?.focus({ preventScroll: true });
  }, []);

  // A kind taken by the plan since (just added): the next free one is chosen.
  useEffect(() => {
    if (!taken(choice)) return;
    const after = kindChoices.slice(kindChoices.indexOf(choice) + 1);
    const free = [...after, ...kindChoices].find((each) => !taken(each));
    if (free) pick(free);
  });

  const puzzles = useMemo(() => {
    const seen = new Set(view.sessions.map((session) => session.event));
    return EVENTS.filter((info) => seen.has(info.id)).map((info) => info.id);
  }, [view.sessions]);

  function pick(next: KindChoice) {
    setChoiceId(next.id);
    if (next.kind !== choice.kind || next.bound !== choice.bound) {
      setTarget(presetsOf(next.kind, next.bound).start);
      setTyped(null);
    }
  }
  const made = (): Goal | null => {
    if (full) return null;
    const number = typed !== null ? Number.parseInt(typed, 10) : target;
    if (!Number.isFinite(number) || number < 1) return null;
    const set = choice.id === "drill-other" ? otherSet : choice.set;
    const goal = makeGoal({
      kind: choice.kind,
      target: Math.min(number, maxTargetOf(choice.kind)),
      ...(choice.kind === "solves" && event !== "any" ? { event } : {}),
      ...(set ? { set } : {}),
      ...(choice.bound ? { bound: choice.bound } : {}),
    });
    return goals.some((each) => sameWork(each, goal)) ? null : goal;
  };
  const submit = () => {
    const goal = made();
    if (!goal) return;
    if (onAdd([goal]) > 0) {
      setTyped(null);
      requestAnimationFrame(() =>
        kinds.current
          ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
          ?.focus({ preventScroll: true }),
      );
    }
  };

  const kindKeys = (input: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = input.target as HTMLElement;
    if (!target.matches('[role="radio"]')) return;
    if (/^\d$/.test(input.key)) {
      input.preventDefault();
      setTyped((now) => `${now ?? ""}${input.key}`.slice(0, 4));
      return;
    }
    if (input.key === "Backspace") {
      input.preventDefault();
      setTyped((now) => (now && now.length > 1 ? now.slice(0, -1) : null));
      return;
    }
    if (input.key === "Enter") {
      input.preventDefault();
      submit();
      return;
    }
    const free = kindChoices.filter((each) => !taken(each));
    const at = free.findIndex((each) => each.id === choice.id);
    const step =
      input.key === "ArrowRight" || input.key === "ArrowDown"
        ? 1
        : input.key === "ArrowLeft" || input.key === "ArrowUp"
          ? -1
          : 0;
    const nextChoice =
      input.key === "Home"
        ? free[0]
        : input.key === "End"
          ? free[free.length - 1]
          : step
            ? free[Math.min(Math.max(at + step, 0), free.length - 1)]
            : undefined;
    if (!nextChoice) return;
    input.preventDefault();
    pick(nextChoice);
    kinds.current
      ?.querySelector<HTMLElement>(`[data-value="${nextChoice.id}"]`)
      ?.focus({ preventScroll: true });
  };

  const presetIds = presets.values.map(String);
  const shown =
    typed ?? (presets.values.includes(target) ? "" : String(target));
  return (
    <section
      data-part="goal-add"
      aria-labelledby={labelledBy ?? "goal-add-title"}
    >
      {!labelledBy && <h2 id="goal-add-title">{t.addTitle}</h2>}
      <div
        ref={kinds}
        role="radiogroup"
        aria-labelledby={labelledBy ?? "goal-add-title"}
        data-part="goal-kinds"
        onKeyDown={kindKeys}
      >
        {kindChoices.map((each) => {
          const name = choiceName(each, t, language);
          const off = taken(each);
          const on = each.id === choice.id;
          return (
            // biome-ignore lint/a11y/useSemanticElements: a plate that presses as every control does (Segmented's reason).
            <button
              key={each.id}
              type="button"
              role="radio"
              data-look="toggle"
              data-size="compact"
              data-part="goal-kind"
              data-value={each.id}
              data-label={name}
              aria-checked={on}
              aria-disabled={off || undefined}
              tabIndex={on ? 0 : -1}
              title={
                off
                  ? t.inPlan
                  : algorithmKinds.includes(each.kind) &&
                      !view.settings.algorithms
                    ? t.needsAlgorithms
                    : undefined
              }
              onClick={() => {
                if (!off) pick(each);
              }}
            >
              {name}
            </button>
          );
        })}
      </div>
      <div data-part="goal-add-row">
        {choice.kind === "solves" && puzzles.length > 1 && (
          <Choice
            data-look="menu"
            data-size="compact"
            data-part="goal-puzzle"
            aria-label={t.puzzle}
            value={event}
            onChange={setEvent}
          >
            <option value="any">{t.anyPuzzle}</option>
            {puzzles.map((id) => (
              <option key={id} value={id}>
                {eventInfo(id as EventId).label}
              </option>
            ))}
          </Choice>
        )}
        {choice.id === "drill-other" && (
          <Choice
            data-look="menu"
            data-size="compact"
            data-part="goal-set"
            aria-label={t.set}
            value={otherSet}
            onChange={setOtherSet}
          >
            {freeSets.map((set) => (
              <option key={set} value={set}>
                {setName(set, language)}
              </option>
            ))}
          </Choice>
        )}
        <Segmented
          part="goal-presets"
          options={presetIds}
          value={
            typed === null && presets.values.includes(target)
              ? String(target)
              : null
          }
          label={t.howMany}
          name={(each) => each}
          onChange={(each) => {
            setTarget(Number(each));
            setTyped(null);
          }}
          item={(each) => ({
            "data-action": "goal-preset",
            "data-target": each,
          })}
        >
          <input
            data-part="goal-typed"
            data-field="bare"
            data-on={shown !== "" || undefined}
            type="text"
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            spellCheck={false}
            aria-label={t.howMany}
            placeholder="…"
            value={shown}
            onChange={(input) => {
              const value = input.target.value.replace(/\D/g, "").slice(0, 4);
              setTyped(value === "" ? null : value);
            }}
            onKeyDown={(input) => {
              if (input.key === "Enter") {
                input.preventDefault();
                submit();
              }
            }}
          />
        </Segmented>
        <button
          type="button"
          data-action="goal-add"
          data-look="plate"
          data-weight={labelledBy ? undefined : "primary"}
          aria-keyshortcuts="Enter"
          disabled={made() === null}
          onClick={submit}
        >
          {t.add}
        </button>
      </div>
    </section>
  );
}
