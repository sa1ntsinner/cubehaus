import type { Face } from "@cubehaus/cube";
import { holdingFaces } from "@cubehaus/cube/holding";
import type { TrainingBase, TrainingLL } from "@cubehaus/scramble";
import {
  type LastLayerCase,
  lastLayerCases,
} from "@cubehaus/scramble/last-layer";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { keepFocusInside } from "../input/tab-loop";
import { Choice } from "../screens/Choice";
import type { Text } from "../text";
import { KindPicture } from "./KindPicture";
import { CaseDiagram } from "./TrainingDiagrams";
import { isChoosing, type TrainingProfile } from "./training-client";
import "../design/sheet.css";
import "../design/training.css";
import { Back } from "../screens/Back";

/**
 * Drill scrambles for 3×3: the sheet that picks one, and the line under the scramble
 * that says a drill is on. A drill is not a WCA scramble; the line says so in words.
 */

/** The timer's drills: F2L and last-slot cases are drilled in the trainer only. */
export type DrillKind =
  | "official"
  | "cross-choice"
  | TrainingBase["kind"]
  | Exclude<TrainingLL["kind"], "f2l">;

/** The cross colours as cubers name them, by face in the scramble's orientation. */
export const FACES: readonly Face[] = ["U", "D", "F", "B", "R", "L"];
export const RANGES = { "easy-cross": 8, "easy-xcross": 6 } as const;

/** What a search matches: the name, and for OLL the shape of the top edges. */
function caseSearchText(c: LastLayerCase, words: Text): string {
  if (c.kind !== "oll") return c.label;
  const flipped = [0, 1, 2, 3].filter((e) => c.state.eo[e] === 1);
  const shape =
    flipped.length === 0
      ? "cross"
      : flipped.length === 4
        ? "dot"
        : (flipped[1] as number) - (flipped[0] as number) === 2
          ? "line"
          : "L";
  return `${c.label} ${words.drill.group[shape]}`;
}

const defaults = (kind: DrillKind, face: Face): TrainingProfile => {
  switch (kind) {
    case "official":
      return { request: null };
    case "cross-choice":
      return { request: null, choice: true };
    case "easy-cross":
      return { request: { kind, face, length: 4 } };
    case "easy-xcross":
      return { request: { kind, face, length: 3 } };
    case "cross-solved":
      return { request: { kind, face } };
    case "oll":
    case "pll":
    case "coll":
    case "ll":
      return { request: { kind, caseIds: [] } };
    default:
      return { request: { kind } };
  }
};

export function Training({
  profile,
  holding,
  colourAssigned = false,
  words,
  drilled,
  onChange,
  byAddress = false,
  onClose,
}: {
  /** Opened by its own address: that entry is its Back. */
  byAddress?: boolean;
  profile: TrainingProfile;
  /**
   * The names of the cases the trainer drills in a set: OLL or PLL chosen here with no
   * case picked yet starts from them, so the drill never stands empty when the trainer
   * has cases.
   */
  drilled?(set: "oll" | "pll"): Promise<readonly string[]>;
  holding: string;
  /** The session assigns the cross colour: a cross drill takes it, so it has no colour here. */
  colourAssigned?: boolean;
  words: Text;
  onChange(profile: TrainingProfile): void;
  onClose(): void;
}) {
  const t = words.drill;
  const titleId = useId();
  // The sheet shows each choice at once; the setting is saved behind it.
  const [draft, setDraft] = useState(profile);
  const latest = useRef(draft);
  latest.current = draft;
  const change = (next: TrainingProfile) => {
    latest.current = next;
    setDraft(next);
    onChange(next);
  };
  const request = draft.request;
  // F2L and last-slot cases are drilled in the trainer only.
  const kind: DrillKind = !request
    ? isChoosing(draft)
      ? "cross-choice"
      : "official"
    : request.kind === "f2l" ||
        request.kind === "ls-right" ||
        request.kind === "ls-front"
      ? "official"
      : request.kind;
  // A new cross drill is on the colour held at the bottom.
  const faces = holdingFaces(holding);
  const face: Face =
    request && "face" in request ? request.face : (faces.D as Face);
  const [query, setQuery] = useState("");
  // The chosen kind takes the focus as the sheet opens, without scrolling it: on a touch
  // screen the sheet is still rising from the foot (design/motion.css).
  const chosenKind = useRef<HTMLInputElement>(null);
  useEffect(() => chosenKind.current?.focus({ preventScroll: true }), []);
  const catalogue = useMemo(() => lastLayerCases(), []);
  // OLL or PLL with no case picked starts from the trainer's own drills, if it has any.
  const fillFromTrainer = (option: DrillKind) => {
    if ((option !== "oll" && option !== "pll") || !drilled) return;
    void drilled(option).then((names) => {
      const ids = catalogue[option]
        .filter((c) => names.includes(c.label))
        .map((c) => c.id);
      // Only while the choice still stands empty: a pick made meanwhile wins.
      const r = latest.current.request;
      if (
        ids.length > 0 &&
        r?.kind === option &&
        "caseIds" in r &&
        r.caseIds.length === 0
      )
        change({ request: { kind: option, caseIds: ids } });
    });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the sheet opens.
  useEffect(() => fillFromTrainer(kind), []);
  const kinds: DrillKind[] = [
    "official",
    "easy-cross",
    "easy-xcross",
    "cross-solved",
    "cross-choice",
    "edges-only",
    "corners-only",
    "two-gen",
    "oll",
    "pll",
  ];
  const cases =
    kind === "oll" ? catalogue.oll : kind === "pll" ? catalogue.pll : [];
  const chosen = new Set(
    request && "caseIds" in request ? request.caseIds : [],
  );
  const shown = cases
    .filter((c) => !c.label.endsWith("skip"))
    .filter((c) =>
      caseSearchText(c, words)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    );
  const setCases = (ids: Iterable<string>) =>
    change({
      request: { kind: kind as "oll" | "pll", caseIds: [...ids] },
    });

  return (
    <dialog
      data-part="training"
      tabIndex={-1}
      data-no-timer
      data-level={byAddress ? undefined : ""}
      // The browser's Back, by input/window-levels.ts.
      onCancel={(cancel) => {
        cancel.preventDefault();
        onClose();
      }}
      open
      aria-modal="true"
      aria-label={t.title}
      onBlur={keepFocusInside}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <Back data-action="dialog-close" onClick={onClose}>
        {words.timer}
      </Back>
      <h1 id={titleId} data-look="title">
        {t.title}
      </h1>
      <div data-part="training-body">
        <fieldset
          data-part="training-kinds"
          data-look="group"
          aria-labelledby={titleId}
        >
          {kinds.map((option) => (
            <div key={option} data-kind={option}>
              <label>
                <input
                  type="radio"
                  name="drill"
                  value={option}
                  checked={kind === option}
                  ref={kind === option ? chosenKind : undefined}
                  onChange={() => {
                    const next = defaults(option, face);
                    change(next);
                    fillFromTrainer(option);
                  }}
                />{" "}
                <span data-part="training-picture" aria-hidden="true">
                  <KindPicture kind={option} faces={faces} />
                </span>
                {t.kind[option]}
              </label>
              {kind === option &&
                request &&
                "length" in request &&
                (option === "easy-cross" || option === "easy-xcross") && (
                  <label data-part="training-length">
                    {t.turns}{" "}
                    <Choice
                      data-look="menu"
                      data-action="training-length"
                      value={request.length}
                      onChange={(picked) =>
                        change({
                          request: {
                            ...request,
                            length: Number(picked),
                          },
                        })
                      }
                    >
                      {Array.from(
                        { length: RANGES[option] + 1 },
                        (_, n) => n,
                      ).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </Choice>
                  </label>
                )}
              {kind === option &&
                request &&
                "face" in request &&
                !colourAssigned && (
                  <label data-part="training-face">
                    {t.cross}{" "}
                    <Choice
                      data-look="menu"
                      data-action="training-face"
                      value={request.face}
                      onChange={(picked) =>
                        change({
                          request: {
                            ...request,
                            face: picked as Face,
                          },
                        })
                      }
                    >
                      {FACES.map((side) => (
                        <option key={side} value={side}>
                          {t.colour[side]}
                        </option>
                      ))}
                    </Choice>
                  </label>
                )}
            </div>
          ))}
        </fieldset>
        <p data-heard role="status">
          {(kind === "oll" || kind === "pll") && chosen.size === 0
            ? t.pickOne
            : ""}
        </p>
        {(kind === "oll" || kind === "pll") && (
          <section data-part="training-cases">
            <p data-part="training-case-tools">
              <input
                type="search"
                data-part="training-query"
                aria-label={t.find}
                placeholder={t.find}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />{" "}
              <button
                type="button"
                data-action="training-all"
                data-look="plate"
                data-size="compact"
                onClick={() =>
                  setCases(new Set([...chosen, ...shown.map((c) => c.id)]))
                }
              >
                {t.all}
              </button>{" "}
              <button
                type="button"
                data-action="training-none"
                data-look="plate"
                data-size="compact"
                onClick={() =>
                  setCases(
                    [...chosen].filter((id) => !shown.some((c) => c.id === id)),
                  )
                }
              >
                {t.none}
              </button>
            </p>
            {chosen.size === 0 && <p data-part="training-empty">{t.pickOne}</p>}
            <ul data-part="training-case-list">
              {shown.map((c) => (
                <li key={c.id} data-case-id={c.id}>
                  <button
                    type="button"
                    aria-pressed={chosen.has(c.id)}
                    onClick={() => {
                      const next = new Set(chosen);
                      if (next.has(c.id)) next.delete(c.id);
                      else next.add(c.id);
                      setCases(next);
                    }}
                  >
                    <CaseDiagram
                      stickers={c.stickers}
                      faces={faces}
                      orientationOnly={kind === "oll"}
                    />
                    <span>{c.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </dialog>
  );
}
