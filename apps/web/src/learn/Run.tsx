import type { SetupAsk } from "@cubehaus/algs/random-setup";
import { formatTime } from "@cubehaus/core";
import { type FaceLetter, holdingFaces } from "@cubehaus/cube/holding";
import type { TrainerAttempt } from "@cubehaus/storage";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AppView } from "../app-state";
import { strayControl } from "../input/focus-intent";
import { asksForKeys } from "../keys/KeyLines";
import { goBack, nameHere, replaceRoute } from "../navigation";
import { setups, setupUsed, useSetup } from "../scramble/setups";
import { SetupLine } from "../screens/AlgChoice";
import { Held } from "../screens/case-picture";
import { isGrouped } from "../screens/grouped-sets";
import { WayBack } from "../screens/WayBack";
import type { Text } from "../text";
import { type AlgChoices, caseNickname, myAlgUse } from "../train-state";
import { caseRoute, listRoute } from "../trainers/practice-stack";
import { trainerWords } from "../trainers/words";
import {
  type CubeNow,
  cubeAfter,
  cubeLost,
  cubeMet,
  cubeNow,
  cubeStill,
  cubeUnder,
  cubeWas,
  holdWords,
  kindOfSet,
  PlayPlate,
  seenAside,
  setUpWords,
  TryPane,
  toSolved,
  useCubeAsked,
} from "./Acts";
import { AttemptFoot, useAttempt } from "./Attempt";
import { askFor, asScrambled, caseNote, caseView } from "./algs";
import { StepTiles } from "./CrossPart";
import { leftHere, markHere } from "./entry-keep";
import { Glyph } from "./Glyph";
import { type GoOn, goOnRoute, goOnWord, readGoing } from "./go-on";
import { HeldFor, holdingFor } from "./held-for";
import { KeysSheet } from "./KeysSheet";
import { changeTry, keepTry, settled, takeBackTry, tryOf } from "./keep";
import { failed, isTrouble, type Know } from "./know";
import { keepPlace, keepSet } from "./lesson-place";
import { IdeaTiles } from "./Part";
import { KeysButton } from "./PartTools";
import { noteOpened, partOf } from "./part-place";
import {
  CROSS_SET,
  IDEAS,
  type IdeaId,
  ideaKnow,
  isIdea,
  type Lesson,
  stepMoves,
} from "./parts";
import { KnowPicture } from "./pictures";
import {
  after,
  type CaseItem,
  type CrossItem,
  crossPlan,
  type Item,
  ideaPlan,
  leftOf,
  type Plan,
  reread,
  setPlan,
  wordLeft,
} from "./plan";
import { type App, knowSet, readSets, type SetKnow } from "./read";
import type { RunRoute } from "./routes";
import { CaseStage, CrossStage, type Play, usePlay } from "./Stage";
import { caseNameOf, firstCases, groupNameOf, titleOf } from "./sets";
import { gainOf } from "./slow";
import { type LearnWords, learnWords } from "./words";

const planOf = (app: App, view: AppView, of: RunRoute): Promise<Plan> =>
  of.kind === "cross"
    ? crossPlan(app, view, of.step)
    : of.kind === "idea"
      ? ideaPlan(app, view, of.idea)
      : setPlan(app, view, of.set, {
          group: of.group,
          only: of.only,
          lesson: of.lesson ?? false,
        });

/** One answer back: the set as it was before it, and the try to be told again. */
type Before = {
  items: Item[];
  done: readonly TrainerAttempt[];
  cube: CubeNow;
  attempt: TrainerAttempt;
};

/** The set as it stands, kept with its entry of the history. */
type Left = {
  route: string;
  store: unknown;
  plan: Plan;
  items: Item[];
  done: readonly TrainerAttempt[];
  cube: CubeNow;
  before: Before | null;
  skipped: readonly string[];
};

/** What a lesson left half done had skipped already. */
const skippedOf = (items: readonly Item[]) =>
  items.filter((each) => each.skipped).map((each) => each.key);

/**
 * The button's short set (DESIGN.md section 14c): one thing at a time and nothing to
 * choose. A new case is shown and then tried, one being learnt is tried at once. After a
 * miss the same case is shown again and asked for again; the next one comes only after a
 * right try, and three right rest a case for the day. The set ends by itself, with what
 * it did for each.
 */
export function Run({
  app,
  view,
  words,
  route,
  of,
}: {
  app: App;
  view: AppView;
  words: Text;
  route: string;
  of: RunRoute;
}) {
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = learnWords[language];
  // Gone back to (from the page of a case, from the list), the set goes on where it was.
  const [left] = useState(() => {
    const was = location.hash === route ? leftHere<Left>() : null;
    return was?.route === route && was.store === app.trainer() ? was : null;
  });
  const [plan, setPlanned] = useState<Plan | null>(left?.plan ?? null);
  const [items, setItems] = useState<Item[]>(left?.items ?? []);
  const [done, setDone] = useState<readonly TrainerAttempt[]>(left?.done ?? []);
  const [cube, setCube] = useState<CubeNow>(cubeMet);
  const [before, setBefore] = useState<Before | null>(left?.before ?? null);
  const [skipped, setSkipped] = useState<readonly string[]>(
    left?.skipped ?? [],
  );
  /** The try taken back, until it is told again. */
  const [retold, setRetold] = useState<TrainerAttempt | null>(null);
  const [again, setAgain] = useState(0);
  const opening = view.dbState === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a route's set is drawn once, and again when asked for.
  useEffect(() => {
    if (opening) return;
    let stale = false;
    if (left && again === 0) {
      void settled()
        .then(() => reread(app, view, left.plan, left.items, left.done))
        .then((now) => {
          if (stale) return;
          setPlanned(now.plan);
          setItems((was) => (was === left.items ? now.left : was));
        })
        .catch(() => undefined);
      return () => {
        stale = true;
      };
    }
    // What the last set kept is in the database before this one is drawn.
    void settled()
      .then(() => planOf(app, view, of))
      .then((next) => {
        if (stale) return;
        setDone([]);
        setBefore(null);
        setRetold(null);
        setPlanned(next);
        setItems(leftOf(next));
        setSkipped(skippedOf(next.items));
      });
    return () => {
      stale = true;
    };
  }, [opening, route, again]);
  const keepLeft = useRef<((of: Left) => void) | null>(null);
  useLayoutEffect(() => {
    if (location.hash === route) keepLeft.current ??= markHere();
    if (plan)
      keepLeft.current?.({
        route,
        store: app.trainer(),
        plan,
        items,
        done,
        cube,
        before,
        skipped,
      });
  }, [app, route, plan, items, done, cube, before, skipped]);
  // Its part is the one in hand from here on, whether anything in it is answered or not.
  const part =
    of.kind === "cross" ? "cross" : of.kind === "idea" ? "f2l" : partOf(of.set);
  useEffect(() => {
    if (part) noteOpened(part, true);
  }, [part]);
  // A lesson keeps its place as it goes; over, or with nothing done in it yet, it has none.
  useLayoutEffect(() => {
    if (!plan?.lesson) return;
    const [first] = items;
    const begun =
      first && (items.length < plan.items.length || (first.missed ?? false));
    keepPlace(
      plan.lesson.id,
      begun
        ? {
            left: items.map((each) =>
              each.kind === "cross"
                ? { key: each.key, task: each.task }
                : { key: each.key },
            ),
            skipped,
            missed: first.missed ?? false,
            path: plan.lesson.path,
            at: Date.now(),
          }
        : null,
    );
  }, [plan, items, skipped]);
  // So does a set, once something in it is answered; over, it has none.
  const answered = useRef(false);
  useLayoutEffect(() => {
    if (!plan?.keep || !answered.current) return;
    const rights = new Map(items.map((each) => [each.key, each.right]));
    keepSet(
      plan.keep,
      items.length > 0
        ? {
            items: plan.items.map(({ key, need }) => ({
              key,
              right: rights.get(key) ?? need,
            })),
            left: items.map(({ key }) => key),
            skipped,
            missed: items[0]?.missed ?? false,
            at: Date.now(),
          }
        : null,
    );
  }, [plan, items, skipped]);
  const name =
    of.kind === "cross"
      ? t.part.cross
      : of.kind === "idea"
        ? t.ideas[of.idea]
        : of.group !== null && isGrouped(of.set)
          ? groupNameOf(of.set, of.group, words)
          : titleOf(of.set, words);
  useLayoutEffect(() => {
    if (location.hash === route) nameHere(name);
  }, [route, name]);
  const [keysOpen, setKeysOpen] = useState(false);
  const takeBack = useCallback(() => {
    if (!before) return;
    setItems(before.items);
    setDone(before.done);
    const [back] = before.items;
    setCube(cubeWas(before.cube, back?.kind === "case" ? back.of.set : null));
    setRetold(before.attempt);
    // The place kept for the day goes back with it.
    answered.current = true;
    // Until it is told again nothing has been said of the case.
    void takeBackTry(app, before.attempt).catch(() => undefined);
    setBefore(null);
    setSkipped((was) =>
      was.filter((key) => !before.items.some((each) => each.key === key)),
    );
  }, [app, before]);
  useLayoutEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (asksForKeys(event)) {
        event.preventDefault();
        setKeysOpen((open) => !open);
      } else if (document.querySelector("dialog[open]")) return;
      else if (event.code === "KeyZ" && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        takeBack();
      } else if (event.key === "Escape") goBack();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [takeBack]);
  const [now] = items;
  // The scramble of the thing that comes next is made while this one is on the screen.
  const next = items[1] ?? now;
  useEffect(() => {
    if (!plan || !next) return;
    const ask =
      next.kind === "cross"
        ? crossAsk(next)
        : askFor(
            next.of.set,
            next.c,
            seenCase(next, knowNow(plan, next.of.set, done).fluent),
          );
    if (ask) setups().prepare(ask);
  }, [plan, next, done]);
  const first = plan?.items[0];
  // F2L stands on the cross colour chosen on its page, in the set opened from it too.
  const drawn = now ?? first;
  const held =
    drawn?.kind === "case"
      ? holdingFor(view.settings.holding, drawn.of.set, drawn.of.cross)
      : view.settings.holding;
  const faces = useMemo(() => holdingFaces(held), [held]);
  const list = of.kind === "idea" || plan?.set === "f2l" ? "f2l" : plan?.set;
  const crossing = of.kind === "cross" || plan?.part === "cross";
  return (
    <Held.Provider value={faces}>
      <main
        data-no-timer=""
        data-look="page"
        data-part="run"
        data-kind={of.kind}
        data-set={crossing ? "cross" : (list ?? undefined)}
        data-idea={first?.kind === "case" ? first.idea : undefined}
        data-over={plan && !now ? "" : undefined}
      >
        <header data-part="part-way">
          <WayBack data-action="run-close" />
          <span data-part="run-tools">
            {before && (
              <button
                type="button"
                data-look="icon"
                data-action="answer-undo"
                aria-label={t.takeBack(
                  before.attempt.missed ? t.notYet : t.worked,
                )}
                title={t.takeBack(before.attempt.missed ? t.notYet : t.worked)}
                aria-keyshortcuts="Z"
                onClick={takeBack}
              >
                <Glyph name="undo" />
              </button>
            )}
            <KeysButton t={t} onOpen={() => setKeysOpen(true)} />
            {(list || crossing) && (
              <a
                href={`#/train/${list ?? "cross"}/learn`}
                data-look="icon"
                data-action="run-all"
                aria-label={t.allCases}
                title={t.allCases}
              >
                <Glyph name="all" />
              </a>
            )}
          </span>
        </header>
        {plan && plan.items.length > 0 && (
          <SetProgress plan={plan} left={items} skipped={skipped} t={t} />
        )}
        {plan === null ? null : now ? (
          <OneItem
            key={`${again}/${now.key}/${now.asked}/${retold?.id ?? ""}`}
            app={app}
            view={view}
            words={words}
            t={t}
            plan={plan}
            item={now}
            paused={keysOpen}
            done={done}
            cube={cube}
            retold={retold}
            onAgain={() => setCube(cubeStill())}
            onTried={(attempt, left) => {
              answered.current = true;
              setBefore({ items, done, cube, attempt });
              setRetold(null);
              setDone([...done, attempt]);
              setCube(
                attempt.missed
                  ? cubeLost(now.kind === "case" ? now.of.set : null)
                  : left,
              );
              setItems(after(items, !attempt.missed));
            }}
            onSkip={() => {
              // The miss before it can still be taken back, and the case comes with it.
              answered.current = true;
              // Its scramble may be on the cube, unanswered.
              setCube(cubeNow());
              setItems(items.slice(1));
              setSkipped([...skipped, now.key]);
            }}
          />
        ) : (
          <End
            app={app}
            view={view}
            t={t}
            words={words}
            plan={plan}
            done={done}
            of={of}
            name={name}
            onAgain={() => setAgain((count) => count + 1)}
          />
        )}
      </main>
      {keysOpen && (
        <KeysSheet
          words={words}
          t={t}
          place="run"
          onClose={() => setKeysOpen(false)}
        />
      )}
    </Held.Provider>
  );
}

/**
 * How long the set is and how far through it: a length for each case, filled by thirds as
 * it goes right.
 */
function SetProgress({
  plan,
  left,
  skipped,
  t,
}: {
  plan: Plan;
  left: readonly Item[];
  skipped: readonly string[];
  t: LearnWords;
}) {
  const [now] = left;
  const bars = plan.items
    .map((item) => {
      const still = left.find((each) => each.key === item.key);
      return {
        key: item.key,
        need: item.need,
        right: still ? still.right : item.need,
        // Behind without having gone right: its length stays empty and fades, and counts for
        // nothing.
        skipped: !still && skipped.includes(item.key),
      };
    })
    .map((bar) => (bar.skipped ? { ...bar, right: 0 } : bar));
  const all = bars.reduce((sum, bar) => sum + (bar.skipped ? 0 : bar.need), 0);
  const behind = bars.reduce((sum, bar) => sum + bar.right, 0);
  return (
    <div
      data-part="run-progress"
      role="progressbar"
      aria-label={t.progress(behind, all)}
      aria-valuemin={0}
      aria-valuemax={all}
      aria-valuenow={behind}
    >
      {bars.map((bar) => (
        <i
          key={bar.key}
          data-now={bar.key === now?.key ? "" : undefined}
          data-skipped={bar.skipped ? "" : undefined}
        >
          <b style={{ scale: `${bar.right / bar.need} 1` }} />
        </i>
      ))}
    </div>
  );
}

type OneProps<I extends Item> = {
  app: App;
  view: AppView;
  words: Text;
  t: LearnWords;
  plan: Plan;
  done: readonly TrainerAttempt[];
  item: I;
  paused: boolean;
  cube: CubeNow;
  retold: TrainerAttempt | null;
  /** The case is asked for, perhaps not for the first time. */
  onAgain(): void;
  /** `left` is how a right try leaves the cube. */
  onTried(attempt: TrainerAttempt, left: CubeNow): void;
  onSkip(): void;
};
function OneItem(props: OneProps<Item>) {
  const { item } = props;
  return item.kind === "cross" ? (
    <OneCross {...props} item={item} />
  ) : (
    <OneCase {...props} item={item} />
  );
}

/** What was tried in this set joins what was known when it was drawn. */
function knowNow(
  plan: Plan,
  set: string,
  done: readonly TrainerAttempt[],
): SetKnow {
  const read = plan.read.get(set);
  return knowSet(
    set,
    [...(read?.tries ?? []), ...done.filter((each) => each.setId === set)],
    read?.inTurn ?? new Set(),
    read?.said,
    read?.fluent ?? false,
  );
}
/** A thing that went right once is timed from then on; the first try has no clock. */
const wentRight = (tries: readonly TrainerAttempt[], id: string) =>
  tries.some((each) => each.caseId === id && !failed(each));

/** The same try told again after it was taken back, or a new one; both are kept. */
function told(
  app: App,
  input: Parameters<typeof tryOf>[0],
  retold: TrainerAttempt | null,
  scheduled: boolean,
  /** When a word was tapped for it: after the try, the answer now is what was done last. */
  saidAt = 0,
): TrainerAttempt {
  const fresh = tryOf(input);
  if (!retold || saidAt > retold.at) {
    void keepTry(app, fresh, scheduled).catch(() => undefined);
    return fresh;
  }
  const { missed, grade } = fresh;
  const changed = { ...retold, missed, grade };
  void changeTry(app, changed, scheduled).catch(() => undefined);
  return changed;
}

const NO_CHOICES: AlgChoices = {};
// An idea is taught the way its sentence tells it, whatever is chosen for the case.
const choicesOf = (item: CaseItem) =>
  item.idea ? NO_CHOICES : item.of.choices;
const seenCase = (item: CaseItem, fluent: boolean) =>
  caseView(
    item.of.set,
    item.c,
    choicesOf(item),
    (moves) => item.of.own.has(`${item.c.id}/${moves}`),
    !fluent,
  );
const crossAsk = ({ task }: CrossItem): SetupAsk => ({
  set: "cross",
  moves: task.setup.join(" "),
  algs: [task.solution.join(" ")],
});
function OneCase({
  app,
  view,
  words,
  t,
  plan,
  done,
  item,
  paused,
  cube,
  retold,
  onAgain,
  onTried,
  onSkip,
}: OneProps<CaseItem>) {
  const ru = words.language === "ru";
  const { of, c, lesson } = item;
  const { set } = of;
  const choices = choicesOf(item);
  const now = knowNow(plan, set, done);
  const label = [caseNameOf(of.labels, c, words), caseNickname(set, c, ru)]
    .filter(Boolean)
    .join(" ");
  const seen = seenCase(item, now.fluent);
  const ask = askFor(set, c, seen);
  // An answer taken back was given over its own scramble.
  const drawn = useSetup(retold ? null : ask, "");
  const scramble = retold?.scramble ?? drawn.scramble;
  const playing = useRef<Play | null>(null);
  const attempt = useAttempt({
    key: item.key,
    first: item.see ? "see" : "try",
    timed: retold
      ? retold.execMs > 0
      : now.know.of(c.id) === "known" || wentRight(now.tries, c.id),
    missed: item.missed ?? false,
    answered: retold?.execMs,
    paused,
    ready: scramble !== null || ask === null,
    onPlay: () => playing.current?.play(),
    onStep: (by) => playing.current?.step(by),
    onTry: () => {
      onAgain();
      playing.current?.stop();
    },
    onSee: () => playing.current?.play(),
    onSkip: item.missed ? onSkip : undefined,
    onSaid: (worked, ms) => {
      setupUsed();
      onTried(
        told(
          app,
          {
            set,
            caseId: c.id,
            ms,
            worked,
            setup: scramble ?? "",
            before: now.tries,
          },
          retold,
          true,
          now.said.get(c.id)?.at,
        ),
        cubeAfter(set, c.id, scramble ?? "", moves),
      );
    },
  });
  // Shown, the case is as its list has it; tried, it is the scramble's.
  useCubeAsked(set, attempt.act === "try" ? scramble : null);
  const setup = (attempt.act === "try" && scramble) || seen.setup;
  const moves = toSolved(set, setup, seen.moves);
  const play = usePlay(item.key, moves.length, item.missed && !retold);
  playing.current = play;
  const { colour } = trainerWords[ru ? "ru" : "en"];
  const holding = holdingFor(view.settings.holding, set, of.cross);
  const top = colour[holdingFaces(holding).U as FaceLetter];
  const note = caseNote(set, c, of.cases, choices, ru, top, !now.fluent);
  const kind = kindOfSet(set, c.id);
  const on = attempt.act === "try" ? cubeUnder(set, c.id, cube) : undefined;
  return (
    <>
      <Room now={c.id}>
        <CaseStage
          set={set}
          c={c}
          stickers={
            setup === seen.setup
              ? seen.stickers
              : asScrambled(set, seen.stickers, setup, on)
          }
          setup={setup}
          moves={moves}
          play={play}
          asked={attempt.act === "try"}
          on={on}
          solved={attempt.stopped}
          label={label}
        />
        {attempt.act === "try" ? (
          <TryPane
            attempt={attempt}
            right={item.need > 1 ? item.right : null}
            t={t}
            name={label}
            say={setUpWords(t, set, c.id, cube)}
            hold={
              plan.hold || !now.fluent || seenAside(set)
                ? holdWords(holding, t, set)
                : null
            }
            kind={kind}
            setup={
              <SetupLine
                alone
                setup={ask ? scramble : ""}
                again={drawn.again}
                words={words}
                tabIndex={undefined}
              />
            }
            moves={moves.join(" ")}
            running={view.settings.running}
            format={(ms) =>
              formatTime(ms, { precision: view.settings.precision })
            }
          />
        ) : (
          <div data-part={lesson ? "lesson" : "run-see"}>
            {lesson ? (
              <h1>{t.lesson[lesson]}</h1>
            ) : (
              <>
                <h1>
                  <a href={caseRoute(set, null, c.id)} data-action="run-case">
                    {label}
                    <Glyph name="on" />
                  </a>
                </h1>
                {note && <p data-part="train-recognise">{note}</p>}
              </>
            )}
            <PlayPlate moves={moves} play={play} t={t} letters={!now.fluent} />
          </div>
        )}
        {attempt.act === "see" && lesson && (
          <LessonOf app={app} view={view} plan={plan} of={lesson} t={t} />
        )}
      </Room>
      <footer data-part="part-foot">
        <AttemptFoot attempt={attempt} t={t} onSkip={onSkip} />
      </footer>
    </>
  );
}

/** Under a lesson, what it is one of: the three ideas, or the first cases of a set. */
function LessonOf({
  app,
  view,
  plan,
  of,
  t,
}: {
  app: App;
  view: AppView;
  plan: Plan;
  of: Lesson;
  t: LearnWords;
}) {
  const [knows, setKnows] = useState<Know[]>(IDEAS.map(() => "new"));
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once as the idea opens.
  useEffect(() => {
    if (!isIdea(of)) return;
    let stale = false;
    void readSets(app, view, ["f2l"]).then((sets) => {
      const f2l = sets.get("f2l")?.know;
      if (!stale && f2l) setKnows(IDEAS.map((idea) => ideaKnow(idea, f2l)));
    });
    return () => {
      stale = true;
    };
  }, []);
  const [first] = plan.items;
  if (first?.kind !== "case") return null;
  if (isIdea(of))
    return (
      <IdeaTiles
        ideas={IDEAS.map((idea, i) => ({ idea, know: knows[i] ?? "new" }))}
        cases={first.of.cases}
        now={of as IdeaId}
        t={t}
      />
    );
  return (
    <ul data-part="lesson-cases" aria-hidden="true">
      {firstCases(of, first.of.cases).map((c) => (
        <li key={c.id} data-now={c.id === first.c.id ? "" : undefined}>
          <KnowPicture
            set={of}
            c={c}
            stickers={caseView(of, c, first.of.choices).stickers}
            know={c.id === first.c.id ? "known" : "new"}
            small
          />
        </li>
      ))}
    </ul>
  );
}

function OneCross({
  app,
  view,
  words,
  t,
  plan,
  done,
  item,
  paused,
  cube,
  retold,
  onAgain,
  onTried,
  onSkip,
}: OneProps<CrossItem>) {
  const { step, task } = item;
  const play = usePlay(item.key, task.solution.length, item.missed && !retold);
  const drawn = useSetup(retold ? null : crossAsk(item), "");
  const scramble = retold?.scramble ?? drawn.scramble;
  const now = knowNow(plan, CROSS_SET, done);
  const attempt = useAttempt({
    key: item.key,
    first: item.see ? "see" : "try",
    timed: retold
      ? retold.execMs > 0
      : now.fluent || wentRight(now.tries, step),
    missed: item.missed ?? false,
    answered: retold?.execMs,
    paused,
    ready: scramble !== null,
    onPlay: play.play,
    onStep: play.step,
    onTry: () => {
      onAgain();
      play.stop();
    },
    onSee: play.play,
    onSkip: item.missed ? onSkip : undefined,
    onSaid: (worked, ms) => {
      setupUsed();
      onTried(
        told(
          app,
          {
            set: CROSS_SET,
            caseId: step,
            ms,
            worked,
            setup: scramble ?? "",
            before: now.tries,
          },
          retold,
          false,
        ),
        cubeAfter(null, step, scramble ?? "", task.solution),
      );
    },
  });
  useCubeAsked(null, attempt.act === "try" ? scramble : null);
  const setup = (attempt.act === "try" && scramble) || task.setup.join(" ");
  const moves = stepMoves(step);
  const bottom = holdingFaces(view.settings.holding).D as FaceLetter;
  const colour = trainerWords[words.language === "ru" ? "ru" : "en"].colour;
  const label = t.step(moves);
  return (
    <>
      <Room now={item.key}>
        <CrossStage
          setup={setup}
          moves={task.solution}
          play={play}
          solved={attempt.stopped}
          label={label}
        />
        {attempt.act === "try" ? (
          <TryPane
            attempt={attempt}
            right={null}
            t={t}
            name={label}
            say={setUpWords(t, null, step, cube)}
            hold={
              plan.hold || !now.fluent
                ? holdWords(view.settings.holding, t)
                : null
            }
            kind="cross"
            setup={
              <SetupLine
                alone
                setup={scramble}
                again={drawn.again}
                words={words}
                tabIndex={undefined}
              />
            }
            moves={task.solution.join(" ")}
            running={view.settings.running}
            format={(ms) =>
              formatTime(ms, { precision: view.settings.precision })
            }
          />
        ) : (
          <div data-part="lesson">
            <h1>{t.stepSay(moves, colour[bottom])}</h1>
            <PlayPlate moves={task.solution} play={play} t={t} />
          </div>
        )}
      </Room>
      <footer data-part="part-foot">
        <AttemptFoot attempt={attempt} t={t} onSkip={onSkip} />
      </footer>
    </>
  );
}

/**
 * What stands over the buttons. Taller than its room it scrolls there and thins out at the
 * foot while there is more below, so a cut line does not read as the last one.
 */
function Room({ now, children }: { now?: string; children: ReactNode }) {
  const room = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = room.current;
    if (!element) return;
    const look = () =>
      element.toggleAttribute(
        "data-more",
        element.scrollHeight - element.clientHeight - element.scrollTop > 1,
      );
    const size = new ResizeObserver(look);
    const hold = () => {
      size.disconnect();
      size.observe(element);
      for (const part of element.children) size.observe(part);
      look();
    };
    hold();
    const parts = new MutationObserver(hold);
    parts.observe(element, { childList: true });
    element.addEventListener("scroll", look, { passive: true });
    return () => {
      size.disconnect();
      parts.disconnect();
      element.removeEventListener("scroll", look);
    };
  }, []);
  return (
    <div
      ref={room}
      data-part="run-room"
      data-case-now={now}
      data-end={now === undefined ? "" : undefined}
    >
      {children}
    </div>
  );
}

/** The set is over: what became of each thing in it, and the one way on. */
function End({
  app,
  view,
  t,
  words,
  plan,
  done,
  of,
  name,
  onAgain,
}: {
  app: App;
  view: AppView;
  t: LearnWords;
  words: Text;
  plan: Plan;
  done: readonly TrainerAttempt[];
  of: RunRoute;
  name: string;
  onAgain(): void;
}) {
  const cases = plan.items.filter(
    (item): item is CaseItem => item.kind === "case",
  );
  const empty = plan.items.length === 0;
  // The way on is the one Practice itself would give; from the cases asked for by a word,
  // the same again.
  const [next, setNext] = useState<GoOn | null | undefined>(
    plan.part && !plan.only ? undefined : null,
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once as the set ends.
  useEffect(() => {
    if (!plan.part || plan.only) return;
    let stale = false;
    void settled()
      .then(() => readGoing(app, view))
      .then(({ go }) => {
        // There is nothing left of this one for today: not the same button again.
        if (!stale)
          setNext(empty && goOnRoute(go) === location.hash ? null : go);
      });
    return () => {
      stale = true;
    };
  }, []);
  // Asked for by a word no case has any more: the list says it, there is nothing to end.
  const none =
    empty &&
    plan.only !== undefined &&
    plan.only !== null &&
    of.kind === "set" &&
    !wordLeft(plan, of.set, plan.only);
  useEffect(() => {
    if (none && of.kind === "set") replaceRoute(listRoute(of.set, of.group));
  }, [none, of]);
  // None of them goes slowly or wrong any more: the way on is the list.
  const cured =
    isTrouble(plan.only) && plan.judge?.(done)[plan.only].size === 0;
  const word = cured
    ? t.allCases
    : plan.only
      ? t.only[plan.only]
      : next
        ? goOnWord(next, t, words)
        : empty
          ? t.allCases
          : t.goOnSet(name);
  // Pressed before the next step is read, the button goes there once it is.
  const pressed = useRef(false);
  const go = () => {
    if (next === undefined) {
      pressed.current = true;
      return;
    }
    if (next) {
      const to = goOnRoute(next);
      if (location.hash === to) onAgain();
      else replaceRoute(to);
    } else if ((empty || cured) && of.kind === "set")
      replaceRoute(listRoute(of.set, of.group));
    else onAgain();
  };
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (next === undefined || !pressed.current) return;
    pressed.current = false;
    goRef.current();
  }, [next]);
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.code !== "Space") return;
      if (event.defaultPrevented || event.repeat) return;
      const stray = strayControl(event.target);
      if (
        event.target instanceof Element &&
        event.target.closest("a, button") &&
        !stray
      )
        return;
      stray?.blur();
      event.preventDefault();
      goRef.current();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const { precision } = view.settings;
  const time = (ms: number) => formatTime(ms, { precision });
  const shown = [...new Map(cases.map((item) => [item.c.id, item])).values()];
  // What was understood is the idea or the step, not the cases it was tried on.
  const pairs = of.kind === "idea" || cases[0]?.idea ? cases[0]?.of : undefined;
  const f2l = pairs && knowNow(plan, "f2l", done);
  const steps = plan.steps?.(done);
  // Come to get faster, the person is told the times, before and now.
  const gains = new Map(
    (plan.only === "slow" ? shown : []).flatMap(({ key, c, of }) => {
      const gain = gainOf(
        plan.read.get(of.set)?.tries ?? [],
        done,
        c.id,
        myAlgUse(c, of.choices, of.set)?.used,
      );
      return gain ? [[key, gain] as const] : [];
    }),
  );
  const digits = Math.max(
    0,
    ...[...gains.values()].map(
      ({ before, now }) =>
        `${time(before)}${time(now)}`.replace(/\D/g, "").length,
    ),
  );
  return (
    <>
      <Room>
        <h1 role="status">{empty ? t.rested : t.done}</h1>
        {steps && <StepTiles steps={steps} t={t} />}
        {pairs && f2l && (
          <IdeaTiles
            ideas={IDEAS.map((idea) => ({
              idea,
              know: ideaKnow(idea, f2l.know),
            }))}
            cases={pairs.cases}
            t={t}
          />
        )}
        {!pairs && shown.length > 0 && (
          <ul
            data-part="run-end"
            style={
              gains.size > 0
                ? ({ "--digits": digits } as CSSProperties)
                : undefined
            }
          >
            {shown.map((item) => {
              const { set } = item.of;
              const know = knowNow(plan, set, done).know.of(item.c.id);
              const label = caseNameOf(item.of.labels, item.c, words);
              const gain = gains.get(item.key);
              return (
                <li key={item.key}>
                  <a
                    href={caseRoute(set, null, item.c.id)}
                    data-know={know}
                    aria-label={[
                      label,
                      gain
                        ? t.timeWas(time(gain.before), time(gain.now))
                        : t.know[know],
                    ].join(", ")}
                  >
                    <HeldFor
                      holding={view.settings.holding}
                      set={set}
                      cross={item.of.cross}
                    >
                      <KnowPicture
                        set={set}
                        c={item.c}
                        stickers={
                          caseView(set, item.c, item.of.choices).stickers
                        }
                        know={know}
                      />
                    </HeldFor>
                    <span>{label}</span>
                    {gain && (
                      <span data-part="run-gain">
                        <span>{time(gain.before)}</span> →{" "}
                        <b>{time(gain.now)}</b>
                      </span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </Room>
      <footer data-part="part-foot">
        <button
          type="button"
          data-look="plate"
          data-weight="primary"
          data-action="run-on"
          aria-busy={next === undefined}
          onClick={go}
        >
          {word}
        </button>
      </footer>
    </>
  );
}
