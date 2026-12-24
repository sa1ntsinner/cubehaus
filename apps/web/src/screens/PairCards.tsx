import {
  type F2lSlot,
  slotMirrored,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { pairPictureAt, pairRow, type pairRows } from "../f2l-cards";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import type { Text } from "../text";
import "../design/pair-cards.css";

type Card = (typeof pairRows)[number][number];

/** One case in each of the four slots: the slots as buttons, the open one pressed. */
export function PairCards({
  current,
  words,
  faces,
  tabIndex,
  onSelect,
  quick = false,
}: {
  current: TrainerCaseData;
  words: Text;
  faces?: Record<string, string> | undefined;
  tabIndex?: number | undefined;
  /** Where a case is only chosen, each slot is its picture. */
  quick?: boolean;
  onSelect: (card: Card, slot: F2lSlot, keyboard: boolean) => void;
}) {
  const row = pairRow(current.id);
  if (!row) return null;
  const pictured = (card: Card) => (
    <SlotDiagram
      stickers={pairPictureAt(card)}
      mirrored={slotMirrored(card.slot.toLowerCase() as F2lSlot)}
      faces={faces}
    />
  );
  return (
    <fieldset
      data-part={quick ? "f2l-cases-slot" : "pair-cards"}
      data-pair-cards=""
      aria-label={row[0]?.label}
    >
      {row.map((card) => {
        const slot = card.slot.toLowerCase() as F2lSlot;
        const active = card.id === current.id;
        return (
          <button
            key={card.id}
            type="button"
            data-look="toggle"
            data-action={quick ? "f2l-slot" : "train-slot"}
            data-slot={slot}
            data-value={slot}
            tabIndex={tabIndex}
            aria-label={`${card.slot}, ${words.train.slotNames[slot]}`}
            aria-pressed={active}
            onClick={(event) => {
              if (!active) onSelect(card, slot, event.detail === 0);
            }}
          >
            {quick && pictured(card)}
            {card.slot}
          </button>
        );
      })}
    </fieldset>
  );
}
