import { loadTrainerSet, type TrainerCaseData } from "@cubehaus/algs/trainer";
import { useEffect, useState } from "react";
import { replaceRoute } from "../navigation";
import {
  CORNER_SIGNS,
  CORNERS,
  LOOK_SIGNS,
  LOOKS,
  type LookId,
  looksOf,
  spokenOf,
} from "./pll-lesson";
import { lessonWords } from "./pll-lesson-words";
import { SideView } from "./SideView";
import type { Language } from "./words";
import "./pll-lesson.css";

type Faces = Readonly<Record<string, string>>;
const INDEX = "#/trainers/pll/guide";
const sign = (six: string, faces: Faces) => (
  <SideView view={`UUUUUUUUU${six}`} faces={faces} />
);

/**
 * PLL from two sides, a lesson (DESIGN.md section 14c): what to look at first and the
 * eleven shapes it leads to. A shape is chosen here and has a screen of its own.
 */
export function PllLesson({
  language,
  faces,
}: {
  language: Language;
  faces: Faces;
}) {
  const t = lessonWords[language];
  return (
    <>
      <p>{t.what}</p>
      <p>{t.first}</p>
      {CORNERS.map((corners) => (
        <section key={corners} data-part="look-corners" data-corners={corners}>
          <h2>
            {sign(CORNER_SIGNS[corners], faces)}
            <span>{t.corners[corners]}</span>
          </h2>
          <ul data-part="looks">
            {LOOKS.filter((look) => look.corners === corners).map(({ id }) => (
              <li key={id}>
                <a href={`${INDEX}/${id}`} data-look-at={id}>
                  {sign(LOOK_SIGNS[id], faces)}
                  <span>{t.name[id]}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <h2>{t.wordsTitle}</h2>
      <dl data-part="look-words">
        {t.words.map(([word, means]) => (
          <div key={word}>
            <dt>{word}</dt>
            <dd>{means}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** One shape: what it is, what tells its cases apart, and the exercise that asks just it. */
export function PllLook({
  id,
  language,
  faces,
  colour,
}: {
  id: LookId;
  language: Language;
  faces: Faces;
  /** The name of a colour, by the face it is on when White is up. */
  colour: Readonly<Record<string, string>>;
}) {
  const t = lessonWords[language];
  const [cases, setCases] = useState<readonly TrainerCaseData[] | null>(null);
  useEffect(() => {
    let stale = false;
    void loadTrainerSet("pll").then((found) => {
      if (!stale) setCases(found);
    });
    return () => {
      stale = true;
    };
  }, []);
  const at = LOOKS.findIndex((look) => look.id === id);
  const next = LOOKS[at + 1]?.id;
  const group = LOOKS[at]?.group;
  const parts = cases ? looksOf(id, cases) : [];
  const said = parts.flatMap(({ tokens }) => tokens);
  const opposite =
    id === "lights-opposite" ||
    id === "lights-neighbour" ||
    said.some((token) => /opposite|neighbour|meet/.test(token)) ||
    parts.some(({ hint }) => hint === "far-opposite");
  // What left and right are the side of: once for the screen where it is one thing.
  const hints = parts.flatMap(({ hint }) => hint ?? []);
  const only =
    hints.length > 1 && new Set(hints).size === 1 ? (hints[0] ?? null) : null;
  return (
    <>
      <div data-part="look-sign">{sign(LOOK_SIGNS[id], faces)}</div>
      {opposite && (
        <dl data-part="look-opposite">
          <dt>{t.opposite}</dt>
          {["FB", "RL"].map((pair) => (
            <dd key={pair}>
              <span aria-hidden="true">
                {[...pair].map((face) => (
                  <i
                    key={face}
                    style={{ background: `var(--pz-${faces[face] ?? face})` }}
                  />
                ))}
              </span>
              {[...pair].map((face) => colour[faces[face] ?? face]).join(" – ")}
            </dd>
          ))}
        </dl>
      )}
      {only && <p>{t.hint[only]}</p>}
      <div data-part="look-parts" data-ready={cases ? "" : undefined}>
        {parts.map(({ tokens, pictures, hint }) => (
          <section key={tokens.join(" ")}>
            <h2>{spokenOf(tokens, t.token)}</h2>
            {hint && !only && <p>{t.hint[hint]}</p>}
            <ul>
              {pictures.map(({ view, label, side }) => (
                <li key={view}>
                  <SideView view={view} faces={faces} />
                  <span>{side ? `${label}, ${t.side[side]}` : label}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <footer data-part="look-foot">
        <a
          href={`#/trainers/pll/practice/recognise/${group}`}
          data-look="plate"
          data-weight="primary"
          data-action="look-practise"
        >
          {t.practise}
        </a>
        {next && (
          // The next shape takes this one's place: the way back is the list of them.
          <a
            href={`${INDEX}/${next}`}
            data-look="plate"
            data-action="look-next"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              replaceRoute(`${INDEX}/${next}`);
            }}
          >
            {t.next(t.name[next])}
          </a>
        )}
      </footer>
    </>
  );
}
