import {
  type F2lSlot,
  slotMirrored,
  type TrainerCaseData,
} from "@cubehaus/algs/trainer";
import { pairAngle, pairPictureAt, pairRow, type pairRows } from "../f2l-cards";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import type { Text } from "../text";
import "../design/pair-cards.css";

type Card = (typeof pairRows)[number][number];

export function PairCards({
  current,
  words,
  faces,
  tabIndex,
  onSelect,
  turns = 0,
  quick = false,
  previewAngle,
}: {
  current: TrainerCaseData;
  words: Text;
  faces?: Record<string, string> | undefined;
  tabIndex?: number | undefined;
  quick?: boolean;
  previewAngle?: number | undefined;
  turns?: number | undefined;
  onSelect: (card: Card, slot: F2lSlot, keyboard: boolean) => void;
}) {
  const row = pairRow(current.id);
  if (!row) return null;
  const angle = previewAngle ?? (quick ? 0 : pairAngle(current, turns));
  const pictured = (card: Card) => (
    <SlotDiagram
      stickers={pairPictureAt(card, angle)}
      mirrored={slotMirrored(card.slot.toLowerCase() as F2lSlot)}
      faces={faces}
    />
  );
  const open = row.find((card) => card.id === current.id);
  const slots = (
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
  // The open case stands large, as every set's does, and the slots are words under it:
  // the picture itself shows which slot it is.
  return quick ? (
    slots
  ) : (
    <>
      <div data-part="train-case-head">{open && pictured(open)}</div>
      {slots}
    </>
  );
}
