import { lazy, Suspense, useEffect, useRef } from "react";
import type { AppView, createAppState } from "../app-state";
import { backToTimer } from "../navigation";
import { Tabs } from "../screens/Tabs";
import type { Text } from "../text";
import { Cross } from "./Cross";
import { Pair } from "./Pair";
import { Recognise } from "./Recognise";
import { Slow } from "./Slow";
import { type TrainerId, trainerWords } from "./words";
import { XCross } from "./XCross";
import "../design/safe-area.css";
import "../design/train.css";
import "./trainers.css";
import "./behavior.css";

const Guide = lazy(() =>
  import("./Guide").then(({ Guide }) => ({ default: Guide })),
);

const IDS: readonly TrainerId[] = [
  "cross",
  "xcross",
  "pair",
  "pll",
  "oll",
  "slow",
];
type Mode = "practice" | "guide";
const MODES: readonly Mode[] = ["practice", "guide"];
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
 * looking, planning an xcross, following the first pair, naming a PLL or an OLL at one
 * look, and slow turning to a metronome. A place of their own, reached from the timer's dumbbell: they stand in a
 * frame like Algorithms' (the trainers where the sets are, Practice and Guide where the
 * modes are), and nothing here leads into Algorithms. The way back is the timer.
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
  // A line of words that scrolls (a phone) fades out at an end where words go on.
  const sets = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const row = sets.current;
    if (!row) return;
    const edges = () => {
      const more = row.scrollWidth - row.clientWidth;
      row.toggleAttribute("data-more-start", more > 1 && row.scrollLeft > 1);
      row.toggleAttribute("data-more-end", row.scrollLeft < more - 1);
    };
    edges();
    row.addEventListener("scroll", edges, { passive: true });
    const sized = new ResizeObserver(edges);
    sized.observe(row);
    return () => {
      row.removeEventListener("scroll", edges);
      sized.disconnect();
    };
  }, []);
  // The trainer on show stays in sight in a line of words that scrolls (a phone).
  useEffect(() => {
    document
      .querySelector<HTMLElement>(
        `[data-action="trainer"][data-trainer="${id}"]`,
      )
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [id]);
  const props = { app, view, t };
  // Slow turning times as the timer does: its screen is the surface a finger holds and
  // Space reaches (Slow.tsx), and only the frame round it is kept from the timer.
  const timed = id === "slow" && mode === "practice";
  const apart = timed ? "" : undefined;
  return (
    <main
      data-no-timer={timed ? undefined : ""}
      data-part="train"
      data-trainers={id}
      data-mode={mode}
    >
      <nav data-no-timer={apart}>
        <a href="#/" data-action="train-close" data-back>
          {words.timer}
        </a>
      </nav>
      <h1 data-no-timer={apart}>{t.title}</h1>
      <div data-part="train-bar" data-no-timer={apart}>
        <p data-part="train-sets" ref={sets}>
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
      ) : id === "slow" ? (
        <Slow {...props} />
      ) : (
        <Recognise key={id} {...props} set={id} />
      )}
    </main>
  );
}
