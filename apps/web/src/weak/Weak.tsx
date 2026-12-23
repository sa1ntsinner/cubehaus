import { casesOf, groupOf, type PllGroup } from "@cubehaus/algs/pll-tree";
import { viewOf } from "@cubehaus/algs/recognition";
import {
  type F2lSetId,
  f2lOrder,
  loadTrainerSet,
  slotMirrored,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import type { MarkedSolve } from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
import type { TrainerAttempt } from "@cubehaus/storage";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { AppState, AppView } from "../app-state";
import { pairPreview } from "../f2l-cards";
import { dayOfMs, dayRange } from "../goals/model";
import { storeOf } from "../goals/useToday";
import { backWithin } from "../navigation";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import { CaseThumb, Held } from "../screens/case-picture";
import { Segmented } from "../screens/Segmented";
import { textFor } from "../text";
import { LOG } from "../trainers/log";
import { StagePicture } from "../trainers/stage-pictures";
import {
  rememberWeak,
  takeWeak,
  weakFromPractice,
} from "../trainers/trainers-return";
import { openExercise } from "./open";
import {
  crossSpots,
  exerciseOf,
  type F2lSet,
  f2lSpots,
  type GroupWhere,
  lookSpots,
  markSpots,
  rankSpots,
  type Spot,
  verdictOf,
  WINDOWS,
  type WindowDays,
  windowStart,
} from "./spots";
import { type WeakWords, weakWords } from "./words";
import "./weak.css";
import { Back } from "../screens/Back";
import { Chevron } from "../screens/Chevron";

type Language = "en" | "ru";
const WINDOW_IDS = WINDOWS.map(String) as readonly WindowId[];
type WindowId = `${WindowDays}`;
const F2L_SETS: readonly F2lSetId[] = [
  "f2l",
  "f2l-left",
  "f2l-back",
  "f2l-back-left",
];
const SLOTS = {
  f2l: "fr",
  "f2l-left": "fl",
  "f2l-back": "br",
  "f2l-back-left": "bl",
} as const;

type Data = {
  cross: TrainerAttempt[];
  pll: TrainerAttempt[];
  oll: TrainerAttempt[];
  f2l: F2lSet[];
  marked: MarkedSolve[];
  pllCases: readonly TrainerCaseData[];
  ollCases: readonly TrainerCaseData[];
};

/**
 * Weak spots (DESIGN.md section 14f): one list across the trainers and the marks on
 * solves, the weakest first (spots.ts says how each is weighed), over the last 7 or 30
 * days. A line opens the exercise on exactly that.
 */
export function Weak({ app, view }: { app: AppState; view: AppView }) {
  const language: Language = view.settings.language === "ru" ? "ru" : "en";
  const t = weakWords[language];
  const steps = textFor(language).mark.names;
  const faces = holdingFaces(view.settings.holding);
  const slots = textFor(language).train.slots;
  const store = storeOf(view);
  const opening = view.dbState === null;
  const [restored] = useState(takeWeak);
  const [days, setDays] = useState<WindowDays>(restored?.days ?? 7);
  const [data, setData] = useState<Data | null>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let stale = false;
    if (!store) {
      if (!opening)
        setData({
          cross: [],
          pll: [],
          oll: [],
          f2l: [],
          marked: [],
          pllCases: [],
          ollCases: [],
        });
      return;
    }
    const now = Date.now();
    const [, end] = dayRange(dayOfMs(now));
    const from = windowStart(now, Math.max(...WINDOWS));
    void Promise.all([
      store.trainer.attempts(LOG.cross),
      store.trainer.attempts(LOG.pll),
      store.trainer.attempts(LOG.oll),
      Promise.all(
        F2L_SETS.map(async (set) => ({
          set,
          mine: (await store.trainer.cases(set)).map((row) => row.caseId),
          attempts: await store.trainer.attempts(set),
        })),
      ),
      store.goals.marks(from, end),
      loadTrainerSet("pll"),
      loadTrainerSet("oll"),
    ])
      .then(([cross, pll, oll, f2l, marked, pllCases, ollCases]) => {
        if (!stale)
          setData({ cross, pll, oll, f2l, marked, pllCases, ollCases });
      })
      .catch(() => {
        if (!stale)
          setData({
            cross: [],
            pll: [],
            oll: [],
            f2l: [],
            marked: [],
            pllCases: [],
            ollCases: [],
          });
      });
    return () => {
      stale = true;
    };
  }, [store, opening]);

  const read = useMemo(() => {
    if (!data) return null;
    const now = Date.now();
    const from = windowStart(now, days);
    const [, to] = dayRange(dayOfMs(now));
    const pllById = new Map(data.pllCases.map((c) => [c.id, c]));
    const where: GroupWhere = {
      groupOf(caseId, auf) {
        const c = pllById.get(caseId);
        if (!c) return null;
        try {
          return groupOf(viewOf(c, auf & 3));
        } catch {
          return null;
        }
      },
      holds(group, caseId) {
        const label = pllById.get(caseId)?.label;
        return !!label && casesOf(group as PllGroup).includes(label);
      },
    };
    const found = [
      crossSpots(data.cross, from, to),
      f2lSpots(data.f2l, from, to),
      lookSpots("pll", data.pll, from, to, where),
      lookSpots("oll", data.oll, from, to),
      markSpots(data.marked, from, to),
    ];
    return {
      spots: rankSpots(found.map((each) => each.spots)),
      verdict: verdictOf(found),
    };
  }, [data, days]);

  const labels = useMemo(() => {
    const out = new Map<string, string>();
    if (!data) return out;
    for (const c of [...data.pllCases, ...data.ollCases])
      out.set(c.id, c.label);
    for (const set of F2L_SETS)
      for (const place of f2lOrder(set))
        out.set(`${set}:${place.id}`, place.label);
    return out;
  }, [data]);
  const mine = useMemo(
    () =>
      Object.fromEntries(
        (data?.f2l ?? []).map((each) => [each.set, each.mine.length]),
      ),
    [data],
  );

  const lineOf = (spot: Spot): { name: string; figure: string } => {
    switch (spot.kind) {
      case "cross":
        return {
          name: t.cross(spot.optimum),
          figure: t.crossFigure(spot.misses, spot.tries),
        };
      case "f2l": {
        const label = labels.get(`${spot.set}:${spot.caseId}`) ?? spot.caseId;
        const slot = slots[SLOTS[spot.set as F2lSetId] ?? "fr"];
        return {
          name: t.f2l(label, slot),
          // Slow: its time against the usual; missed more than slow: how often.
          figure:
            spot.medianMs === null || spot.medianMs <= spot.usualMs
              ? t.f2lMissed(spot.missed, spot.tries)
              : t.f2lFigure(spot.medianMs, spot.usualMs),
        };
      }
      case "look":
        return {
          name: t.look(
            labels.get(spot.caseId) ?? spot.caseId,
            labels.get(spot.chose) ?? spot.chose,
          ),
          figure: t.lookFigure(spot.misses),
        };
      case "mark":
        return {
          name: t.mark(steps[spot.mark]),
          figure: t.markFigure(spot.misses),
        };
    }
  };

  // The case to train first; a look mixed up shows the case it was taken for at the end.
  const pictureOf = (spot: Spot, taken = false): ReactNode => {
    if (spot.kind === "look") {
      const id = taken ? spot.chose : spot.caseId;
      for (const set of ["pll", "oll"] as const) {
        const c = data?.[`${set}Cases`].find((each) => each.id === id);
        if (c) return <CaseThumb set={set} c={c} />;
      }
      return null;
    }
    if (taken) return null;
    if (spot.kind === "f2l") {
      const stickers = pairPreview(spot.caseId);
      return (
        stickers && (
          <SlotDiagram
            stickers={stickers}
            faces={faces}
            mirrored={slotMirrored(SLOTS[spot.set as F2lSetId] ?? "fr")}
          />
        )
      );
    }
    const step = spot.kind === "cross" ? "cross" : spot.mark;
    return step === "cross" ||
      step === "f2l" ||
      step === "oll" ||
      step === "pll" ? (
      <StagePicture stage={step} faces={faces} />
    ) : null;
  };

  const restoredOnce = useRef(false);
  useEffect(() => {
    if (!read || !restored || restoredOnce.current) return;
    const frame = requestAnimationFrame(() => {
      restoredOnce.current = true;
      const line = Array.from(list.current?.children ?? []).find(
        (el) => el.getAttribute("data-key") === restored.key,
      );
      const button = line?.querySelector("button");
      window.scrollTo({ top: restored.scroll, behavior: "instant" });
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [restored, read]);
  const open = (spot: Spot) => {
    rememberWeak({ days, key: spot.key, scroll: window.scrollY });
    return openExercise(app, exerciseOf(spot, mine));
  };

  // Escape leads back; ↑ ↓ walk the lines; Enter on the page opens the weakest.
  const latest = useRef({ spots: read?.spots ?? [], open });
  latest.current = { spots: read?.spots ?? [], open };
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        backWithin(weakFromPractice() ? "#/trainers" : "#/today");
        return;
      }
      const lines = [
        ...(list.current?.querySelectorAll<HTMLButtonElement>(
          '[data-action="weak-open"]',
        ) ?? []),
      ];
      const at = lines.indexOf(target as HTMLButtonElement);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (lines.length === 0) return;
        if (at < 0 && target?.closest('[data-look="segmented"]')) return;
        event.preventDefault();
        const next =
          at < 0
            ? event.key === "ArrowDown"
              ? 0
              : lines.length - 1
            : Math.min(
                Math.max(at + (event.key === "ArrowDown" ? 1 : -1), 0),
                lines.length - 1,
              );
        lines[next]?.focus();
        return;
      }
      const onBody =
        !target ||
        target === document.body ||
        target.matches("main, [data-part='weak']");
      if (event.key === "Enter" && onBody && !event.repeat) {
        const first = latest.current.spots[0];
        if (first) {
          event.preventDefault();
          void latest.current.open(first);
        }
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);

  const state = read === null ? "loading" : read.verdict;
  return (
    <main
      data-no-timer
      data-part="weak"
      data-look="page"
      data-state={state}
      data-days={days}
      tabIndex={-1}
    >
      <nav>
        <Back href={weakFromPractice() ? "#/trainers" : "#/today"}>
          {weakFromPractice()
            ? language === "ru"
              ? "Практика"
              : "Practice"
            : t.back}
        </Back>
      </nav>
      <header data-part="weak-heading">
        <h1>{t.title}</h1>
        <Segmented
          options={WINDOW_IDS}
          value={String(days) as WindowId}
          label={t.window}
          name={(id) => t.days(Number(id))}
          onChange={(id) => setDays(Number(id) as WindowDays)}
          part="weak-window"
          size="compact"
          item={(id) => ({ "data-days": id })}
        />
      </header>
      {read === null ? null : read.spots.length > 0 ? (
        <Held.Provider value={faces}>
          <ul ref={list} data-look="group" data-part="weak-list">
            {read.spots.map((spot) => {
              const { name, figure } = lineOf(spot);
              const taken = pictureOf(spot, true);
              return (
                <li
                  key={spot.key}
                  data-part="spot"
                  data-kind={spot.kind}
                  data-key={spot.key}
                >
                  <button
                    type="button"
                    data-action="weak-open"
                    title={
                      spot.kind === "cross"
                        ? `${t.crossTip} · Enter`
                        : t.openTip(name)
                    }
                    onClick={() => void open(spot)}
                  >
                    <span data-part="spot-picture" aria-hidden="true">
                      {pictureOf(spot)}
                    </span>
                    <span data-part="spot-name">{name}</span>
                    <span data-part="spot-figure">{figure}</span>
                    {taken && (
                      <span data-part="spot-taken" aria-hidden="true">
                        {taken}
                      </span>
                    )}
                    <span data-part="spot-go" aria-hidden="true">
                      <Chevron />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Held.Provider>
      ) : (
        <p data-part="weak-note" role="status">
          {noteOf(read.verdict, t)}
        </p>
      )}
    </main>
  );
}

function noteOf(verdict: string, t: WeakWords) {
  if (verdict === "clear") return t.clear;
  if (verdict === "thin") return t.thin;
  return t.empty;
}
