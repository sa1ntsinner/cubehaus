import { twoSideTable } from "@cubehaus/algs/recognition";
import {
  loadTrainerSet,
  pictureOf,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { holdingFaces } from "@cubehaus/cube/holding";
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import { groupName } from "../catalogue";
import { keysShown } from "../input/hardware-keys";
import { CaseDiagram } from "../scramble/TrainingDiagrams";
import { type Block, GUIDES, readFor } from "./guides";
import { SideView } from "./SideView";
import type { Language, TrainerId, TrainerWords } from "./words";

/** Text with `moves` between backticks set as moves. */
function rich(text: string): ReactNode {
  return text.split("`").map((part, index) =>
    index % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed sentence.
      <code key={index}>{part}</code>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed sentence.
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

const OLL_GROUPS = ["cross", "dot", "line", "L", "corners"] as const;

/**
 * A trainer's guide (DESIGN.md section 14c): a short page of its own. The tables are
 * drawn from the sticker model when the page is shown.
 */
export function Guide({
  id,
  language,
  holding,
  t,
}: {
  id: TrainerId;
  language: Language;
  holding: string;
  t: TrainerWords;
}) {
  const guide = GUIDES[language][id];
  const needs = guide.blocks.find(
    (block): block is { table: "pll" | "oll" } => "table" in block,
  )?.table;
  const [cases, setCases] = useState<readonly TrainerCaseData[] | null>(null);
  useEffect(() => {
    let stale = false;
    setCases(null);
    if (needs)
      void loadTrainerSet(needs).then((found) => {
        if (!stale) setCases(found);
      });
    return () => {
      stale = true;
    };
  }, [needs]);
  const faces = useMemo(
    () => holdingFaces(holding) as Record<string, string>,
    [holding],
  );
  const keys = keysShown();
  const say = (text: string) => rich(readFor(text, keys));
  const block = (each: Block, index: number) => {
    if ("h" in each) return <h3 key={index}>{each.h}</h3>;
    if ("p" in each) return <p key={index}>{say(each.p)}</p>;
    if ("steps" in each)
      return (
        <ol key={index}>
          {each.steps.map((step) => (
            <li key={step}>{say(step)}</li>
          ))}
        </ol>
      );
    if ("example" in each)
      return (
        <dl key={index} data-part="tr-example">
          {each.lines.map(([name, moves]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{moves}</dd>
            </div>
          ))}
        </dl>
      );
    if ("links" in each)
      return (
        <ul key={index} data-part="tr-links">
          {each.links.map((link) => (
            <li key={link.href}>
              <a href={link.href} target="_blank" rel="noopener noreferrer">
                {link.title}
              </a>
              <span>{link.note}</span>
            </li>
          ))}
        </ul>
      );
    if (!cases) return <div key={index} data-part="tr-table" />;
    if (each.table === "pll")
      return (
        <div key={index} data-part="tr-table" data-table="pll">
          {twoSideTable(cases).map((row) => (
            <section key={row.family}>
              <h4>{t.family[row.family]}</h4>
              <p>
                {t.cases(
                  [...new Set(row.patterns.flatMap((p) => p.labels))].join(
                    ", ",
                  ),
                )}
              </p>
              <ul>
                {row.patterns.map((pattern) => (
                  <li key={pattern.canon}>
                    <SideView view={pattern.view} faces={faces} />
                    <span>{pattern.labels.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      );
    return (
      <div key={index} data-part="tr-table" data-table="oll">
        {OLL_GROUPS.map((group) => (
          <section key={group}>
            <h4>{groupName("oll", group, language === "ru")}</h4>
            <ul>
              {cases
                .filter((c) => c.group === group)
                .map((c) => (
                  <li key={c.id}>
                    <CaseDiagram
                      stickers={pictureOf(c)}
                      faces={faces}
                      orientationOnly
                    />
                    <span>{c.label.replace("OLL ", "")}</span>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    );
  };
  return (
    <article data-part="tr-guide" data-guide={id}>
      <h2>{guide.title}</h2>
      {guide.blocks.map(block)}
    </article>
  );
}
