import {
  createContext,
  type ReactNode,
  useContext,
  useRef,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useOver } from "../input/over";
import { Setup, SetupRow } from "./Setup";
import "./round.css";

/**
 * After a choice from a menu beside the round: its keys (Space, the digits) are the
 * round's again. In the panel behind the round plate they stay with the panel.
 */
export function giveKeysBack() {
  const at = document.activeElement;
  if (at instanceof HTMLElement && !at.closest('[data-part="tr-setup-panel"]'))
    at.blur();
}

/**
 * A round on a phone (DESIGN.md section 14c): one screen that never scrolls. The object
 * and what is said of it take the room there is, and what comes next is a plate at the
 * foot, in the same place in every exercise and every state. A wider window lays the same
 * parts out as its own rules say: there the two boxes here are no boxes at all.
 */
const PHONE = "(max-width: 699px)";
export const usePhone = () => useMatch(PHONE);

/** A phone on its side: wide, and too low for two drawings one under the other. */
export const useSideways = () =>
  useMatch("(max-height: 500px) and (min-width: 600px)");

function useMatch(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      if (typeof matchMedia !== "function") return () => {};
      const media = matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => typeof matchMedia === "function" && matchMedia(query).matches,
    () => false,
  );
}

/**
 * The room of a round: the object, its figure and what is said. Whatever is taller than
 * the room (the largest text on the smallest phone) scrolls inside it, never the page,
 * and says so (`data-over`): only then does a drag on a timing surface scroll
 * (input/train-behavior.css), so nothing can end up out of reach.
 */
export function Room({ children }: { children: ReactNode }) {
  const room = useRef<HTMLDivElement>(null);
  useOver(room);
  return (
    <div ref={room} data-part="tr-room">
      {children}
    </div>
  );
}

/** Where a phone's header keeps the round plate of an exercise's options. */
export const ToolsPlace = createContext<HTMLElement | null>(null);

type Line = { label: string; control: ReactNode };

/**
 * An exercise's choices. A wide window has the one changed between rounds at the foot
 * beside the round plate, and how it is going under them; on a phone all of it is behind
 * the round plate, which stands in the header, so the screen keeps the task alone.
 */
export function Foot({
  label,
  lead = [],
  figures,
  part = "tr-options",
  low = false,
  children,
}: {
  /** Behind the round plate on a phone on its side as well. */
  low?: boolean;
  label: string;
  /** Its hook in a wide window. */
  part?: string;
  /** Changed between rounds: plates of the foot, lines of a phone's panel. */
  lead?: readonly (Line | null)[];
  /** How it is going. */
  figures?: ReactNode;
  children?: ReactNode;
}) {
  const place = useContext(ToolsPlace);
  const first = lead.filter((line): line is Line => line !== null);
  const phone = usePhone();
  const sideways = useSideways();
  if (phone || (low && sideways))
    return (
      place &&
      createPortal(
        <Setup label={label}>
          {first.map((line) => (
            <SetupRow key={line.label} label={line.label}>
              {line.control}
            </SetupRow>
          ))}
          {children}
          {figures && <div data-part="tr-figures">{figures}</div>}
        </Setup>,
        place,
      )
    );
  return (
    <>
      <div data-part={part} data-no-timer="">
        {first.map((line) => (
          <Slot key={line.label}>{line.control}</Slot>
        ))}
        {children && <Setup label={label}>{children}</Setup>}
      </div>
      {figures}
    </>
  );
}

/**
 * The plate that starts the clock on a phone. Letting go of it starts, as letting go of a
 * hold anywhere on the screen does: a tap is enough, and the time is still the finger's
 * own (`down` when it landed, `at` when it left).
 */
export function StartPlate({
  label,
  onStart,
}: {
  label: string;
  onStart(at: number, down: number): void;
}) {
  const down = useRef<number | null>(null);
  return (
    <button
      type="button"
      data-action="tr-start"
      data-look="plate"
      data-weight="primary"
      onPointerDown={(press) => {
        down.current = press.timeStamp;
      }}
      onClick={(press) => {
        const at = press.timeStamp;
        const from = down.current ?? at;
        down.current = null;
        onStart(at, Math.min(from, at));
      }}
    >
      {label}
    </button>
  );
}
const Slot = ({ children }: { children: ReactNode }) => children;

/** The header's place for the round plate; a press on it is never the exercise's. */
export function Tools({ at }: { at(place: HTMLElement | null): void }) {
  return (
    <div ref={at} data-part="tr-tools" data-no-drill="" data-no-timer="" />
  );
}
