import type { EventId } from "@cubehaus/core";
import type { FaceLetter } from "@cubehaus/cube/holding";
import { heldColour, puzzleGlyph } from "../puzzle-glyph";
import { ChoicePicture } from "./Choice";

type Faces = Readonly<Record<FaceLetter, FaceLetter>>;

/**
 * A puzzle's tile picture (puzzle-glyph.ts): a solved puzzle seen in three dimensions
 * (`data-depth="3d"`), in the colours the person holds (`holdingFaces`), with what the
 * event changes in it (a covered layer, a band, a pencil); decoration, so screen readers skip it.
 */
export function PuzzleGlyph({
  event,
  faces,
}: {
  event: EventId;
  faces: Faces;
}) {
  const { shapes } = puzzleGlyph(event);
  return (
    <svg
      data-part="glyph"
      data-depth="3d"
      viewBox="0 0 100 100"
      aria-hidden="true"
    >
      {shapes.map(({ d, colour, shade, rim, pen, open }, index) => (
        <path
          // biome-ignore lint/suspicious/noArrayIndexKey: a drawing's shapes never move.
          key={index}
          d={d}
          data-glyph={
            colour ? heldColour(event, colour, faces) : rim ? "rim" : "core"
          }
          data-shade={colour ? shade : undefined}
          data-pen={pen ? (open ? "open" : "closed") : undefined}
          strokeWidth={pen}
        />
      ))}
    </svg>
  );
}

/** The events' pictures for a list of them (Choice's `marks`), by the event's id. */
export const eventMarks = (events: readonly EventId[], faces: Faces) =>
  Object.fromEntries(
    events.map((event) => [
      event,
      <ChoicePicture key={event}>
        <PuzzleGlyph event={event} faces={faces} />
      </ChoicePicture>,
    ]),
  );

/** Up to four puzzles of a folder, two by two. */
export function FolderGlyph({
  events,
  faces,
}: {
  events: readonly EventId[];
  faces: Faces;
}) {
  return (
    <span data-part="glyph-folder" aria-hidden="true">
      {events.map((event, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the same puzzle can repeat.
        <PuzzleGlyph key={index} event={event} faces={faces} />
      ))}
    </span>
  );
}
