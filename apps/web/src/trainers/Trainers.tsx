import { lazy, Suspense, useEffect } from "react";
import type { AppView, createAppState } from "../app-state";
import { backToTimer } from "../navigation";
import { Choice } from "../screens/Choice";
import { Tabs } from "../screens/Tabs";
import type { Text } from "../text";
import { Cross } from "./Cross";
import { Pair } from "./Pair";
import { Recognise } from "./Recognise";
import { type TrainerId, trainerWords } from "./words";
import { XCross } from "./XCross";
import "../design/safe-area.css";
import "../design/train.css";
import "./trainers.css";
import "./behavior.css";

const Guide = lazy(() =>
  import("./Guide").then(({ Guide }) => ({ default: Guide })),
);

const IDS: readonly TrainerId[] = ["cross", "xcross", "pair", "pll", "oll"];
type Mode = "practice" | "guide";
const MODES: readonly Mode[] = ["practice", "guide"];
/** The set Algorithms opens on for each puzzle of its own choice. */
const PUZZLE_SET = {
  "333": "pll",
  "333oh": "oh-pll",
  "222": "two-oll",
  "444": "four-parity",
  "555": "five-l2c",
} as const;
type Puzzle = keyof typeof PUZZLE_SET;

export function parseTrainersRoute(hash: string): {
  id: TrainerId;
  mode: Mode;
} {
  const [, , id, mode] = hash.split("/");
  return {
    id: IDS.includes(id as TrainerId) ? (id as TrainerId) : "cross",
    mode: mode === "guide" ? "guide" : "practice",
  };
}

/**
 * The trainers (DESIGN.md section 14c): planning the cross and making it without
 * looking, planning an xcross, following the first pair,
 * and naming a PLL or an OLL at one look. They stand in Algorithms' own frame: the
 * trainers where the sets are, Practice and Guide where the modes are, and the word at
 * the bar's far end leads back to a puzzle's sets.
 */
export function Trainers({
  app,
  view,
  words,
  route,
}: {
  app: ReturnType<typeof createAppState>;
  view: AppView;
  words: Text;
  route: string;
}) {
  const language = view.settings.language === "ru" ? "ru" : "en";
  const t = trainerWords[language];
  const { id, mode } = parseTrainersRoute(route);
  const go = (next: { id?: TrainerId; mode?: Mode }) => {
    location.hash = `#/trainers/${next.id ?? id}/${next.mode ?? mode}`;
  };
  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== "Escape") return;
      backToTimer();
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  // The trainer on show stays in sight in a line of words that scrolls (the narrowest phones).
  useEffect(() => {
    document
      .querySelector<HTMLElement>(
        `[data-action="trainer"][data-trainer="${id}"]`,
      )
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [id]);
  const props = { app, view, t };
  return (
    <main data-no-timer data-part="train" data-trainers={id} data-mode={mode}>
      <nav>
        <a href="#/" data-action="train-close" data-back>
          {words.timer}
        </a>
      </nav>
      <h1>{t.title}</h1>
      <div data-part="train-bar">
        <p data-part="train-sets">
          {IDS.map((each) => (
            <button
              key={each}
              type="button"
              data-action="trainer"
              data-trainer={each}
              aria-pressed={each === id}
              aria-label={
                t.names[each].startsWith(t.tabs[each])
                  ? t.names[each]
                  : `${t.tabs[each]}, ${t.names[each]}`
              }
              onClick={() => go({ id: each })}
            >
              {t.tabs[each]}
            </button>
          ))}
        </p>
        <div data-part="train-modes">
          <Tabs
            part="train-mode-tabs"
            ids={MODES}
            selected={mode}
            label={t.title}
            name={(each) => t.modes[each]}
            choose={(each) => go({ mode: each })}
            item={(each) => ({
              "data-action": "trainer-mode",
              "data-mode": each,
            })}
          />
          <Choice
            value="trainers"
            data-action="train-puzzle"
            data-puzzle="trainers"
            aria-label={`${words.train.puzzle}: ${t.title}`}
            onChange={(next) => {
              if (next in PUZZLE_SET)
                location.hash = `#/train/${PUZZLE_SET[next as Puzzle]}/learn`;
            }}
          >
            {(Object.keys(PUZZLE_SET) as Puzzle[]).map((puzzle) => (
              <option key={puzzle} value={puzzle}>
                {words.train.puzzles[puzzle]}
              </option>
            ))}
            <option value="trainers">{t.title}</option>
          </Choice>
        </div>
      </div>
      {mode === "guide" ? (
        <Suspense fallback={null}>
          <Guide
            id={id}
            language={language}
            holding={view.settings.holding}
            t={t}
          />
        </Suspense>
      ) : id === "cross" ? (
        <Cross {...props} />
      ) : id === "xcross" ? (
        <XCross {...props} />
      ) : id === "pair" ? (
        <Pair {...props} />
      ) : (
        <Recognise key={id} {...props} set={id} />
      )}
    </main>
  );
}
