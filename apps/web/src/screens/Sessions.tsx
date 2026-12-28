import { eventInfo } from "@cubehaus/core";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AppState, AppView } from "../app-state";
import type { GestureId } from "../gesture-hints";
import { holdToAnchor } from "../input/anchored";
import { attemptOn, onAttempt, settled } from "../input/attempt";
import { moveInMenu } from "../input/menu";
import { DEFAULT_SWIPE, useSwipe } from "../input/use-swipe";
import { listed } from "../session-order";
import type { Text } from "../text";

/** What a long press, a right click or the menu key on the session name offers (DESIGN.md
 * section 18a). */
export interface SessionMenu {
  /** The whole session, line by line (screens/SolveHistory.tsx). */
  history(opener: HTMLElement): void;
  /** A reconstruction for a scramble of one's own (screens/OwnRecon.tsx). */
  own(opener: HTMLElement): void;
  rename(opener: HTMLElement): void;
  /** The drill sheet, for a 3×3 session. */
  scrambles?: ((opener: HTMLElement) => void) | undefined;
  /** Solving a 3×3 with the smart cube, where one can be connected. */
  cube?: (() => void) | undefined;
  /** The scramble picture shown or not, and the word that switches it. */
  picture?: { shown: boolean; toggle(): void } | undefined;
}

/**
 * The open session's name on the status line. A tap or click (or S) opens the switch;
 * on a touch screen a sideways swipe on the name goes to the neighbouring session, the
 * left swipe to the next one, as a page turns. The name follows the finger, and the
 * neighbour's name stands in the room it leaves.
 */
export const Sessions = memo(function Sessions({
  app,
  view,
  words: text,
  onOpen,
  ready,
  onLearned,
  menu,
  expanded,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  onOpen(opener: HTMLElement): void;
  /** Whether a gesture may act now (between solves, nothing open). */
  ready?(): boolean;
  onLearned?(id: GestureId): void;
  /** A few words over the name: a phone's long press, a right click or the menu key. */
  menu?: SessionMenu | undefined;
  /** The sessions are open above it. */
  expanded?: boolean;
}) {
  const enabled =
    view.dbState?.kind === "persistent" || view.dbState?.kind === "memory";
  const current = view.current;
  const name = useRef<HTMLButtonElement>(null);
  const neighbourOf = (step: number) => {
    const shown = listed(view.sessions, current?.id);
    const index = shown.findIndex(({ id }) => id === current?.id);
    return index < 0 ? undefined : shown[index + step];
  };
  useSwipe(name, {
    config: {
      ...DEFAULT_SWIPE,
      directions: [
        ...(neighbourOf(1) ? (["left"] as const) : []),
        ...(neighbourOf(-1) ? (["right"] as const) : []),
      ],
    },
    enabled: () => enabled && settled() && (ready?.() ?? true),
    word: (direction) => neighbourOf(direction === "left" ? 1 : -1)?.name ?? "",
    onCommit: (direction) => {
      const next = neighbourOf(direction === "left" ? 1 : -1);
      if (!next) return;
      void app.selectSession(next.id);
      onLearned?.("session");
    },
  });
  // A phone's long press (450 ms, the finger still) opens the menu; the release that
  // ends it opens nothing else.
  const [open, setOpen] = useState(false);
  const press = useRef<{
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const swallow = useRef(false);
  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(
    () => () => {
      if (press.current) clearTimeout(press.current.timer);
    },
    [],
  );
  // An attempt began meanwhile: neither the press under way nor the menu stays.
  useEffect(
    () =>
      onAttempt(() => {
        if (press.current) clearTimeout(press.current.timer);
        press.current = null;
        setOpen(false);
      }),
    [],
  );
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>("button")?.focus({
      preventScroll: true,
    });
    // A touch beside the menu closes it and nothing else: the timer under it never sees
    // that touch, so it starts no solve.
    const away = (down: PointerEvent) => {
      if (box.current?.contains(down.target as Node)) return;
      down.stopPropagation();
      down.preventDefault();
      setOpen(false);
    };
    const key = (down: KeyboardEvent) => {
      if (moveInMenu(box.current, down)) return;
      if (down.key === "Tab") {
        setOpen(false);
        name.current?.focus({ preventScroll: true });
        return;
      }
      if (down.key !== "Escape") return;
      down.preventDefault();
      down.stopPropagation();
      setOpen(false);
      name.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    // It hangs over the name in the name's own box, and so moves with it.
    const letGo = holdToAnchor(() => name.current, {
      gone: () => setOpen(false),
    });
    return () => {
      letGo();
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);
  const choose = (act: (opener: HTMLElement) => void) => {
    setOpen(false);
    if (name.current) act(name.current);
  };
  return (
    // The name is the control; the rest of the row is the timer's, as the screen is.
    <nav data-part="sessions" aria-label={text.sessions}>
      <button
        ref={name}
        type="button"
        data-action="session-switch"
        data-look="plate"
        data-size="compact"
        data-id={current?.id}
        data-event={current?.event}
        data-long={(current && [...current.name].length > 8) || undefined}
        aria-expanded={open || expanded}
        aria-haspopup="dialog"
        aria-label={
          current ? `${text.sessions}: ${current.name}` : text.sessions
        }
        disabled={!enabled || !current}
        onPointerDown={(down) => {
          endPress();
          swallow.current = false;
          if (!menu || down.pointerType === "mouse" || !settled()) return;
          press.current = {
            x: down.clientX,
            y: down.clientY,
            timer: setTimeout(() => {
              press.current = null;
              if (!(ready?.() ?? true)) return;
              swallow.current = true;
              setOpen(true);
            }, 450),
          };
        }}
        onPointerMove={(move) => {
          const start = press.current;
          if (
            start &&
            Math.hypot(move.clientX - start.x, move.clientY - start.y) > 8
          )
            endPress();
        }}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onContextMenu={(event) => {
          if (!menu) return;
          event.preventDefault();
          if (attemptOn()) return;
          // A right click (or the menu key) opens it; a finger's long press has its own
          // timer above.
          if (press.current === null && !swallow.current) setOpen(true);
        }}
        onKeyDown={(down) => {
          if (!menu) return;
          if (
            down.key === "ContextMenu" ||
            (down.shiftKey && down.key === "F10")
          ) {
            down.preventDefault();
            setOpen(true);
          }
        }}
        onClick={(click) => {
          if (swallow.current) {
            swallow.current = false;
            return;
          }
          onOpen(click.currentTarget);
        }}
      >
        {current && (
          // The puzzle's short label leads, in `dim`, where the name does not already say
          // it (`3×3 · Practice`; a session named `3×3` says it once). Drawn by CSS, so
          // the button's text stays the name.
          <span
            data-part="session-name"
            data-mark={
              current.name.includes(eventInfo(current.event).label)
                ? undefined
                : eventInfo(current.event).label
            }
          >
            {current.name}
          </span>
        )}
        {current && (
          // Up: the sessions open above it.
          <svg
            aria-hidden="true"
            data-part="session-chevron"
            width="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 15l6-6 6 6" />
          </svg>
        )}
      </button>
      {open && menu && (
        <div
          ref={box}
          data-part="session-menu"
          role="menu"
          aria-label={current?.name}
        >
          <button
            type="button"
            role="menuitem"
            data-action="session-history"
            onClick={() => choose(menu.history)}
          >
            {text.sessionMenu.history}
          </button>
          <button
            type="button"
            role="menuitem"
            data-action="session-own"
            onClick={() => choose(menu.own)}
          >
            {text.sessionMenu.own}
          </button>
          {menu.cube && (
            <button
              type="button"
              role="menuitem"
              data-action="cube-practice"
              onClick={() => {
                if (menu.cube) choose(menu.cube);
              }}
            >
              {text.settings.smartCube}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            data-action="session-rename"
            onClick={() => choose(menu.rename)}
          >
            {text.sessionMenu.rename}
          </button>
          {menu.scrambles && (
            <button
              type="button"
              role="menuitem"
              data-action="session-scrambles"
              onClick={() => {
                if (menu.scrambles) choose(menu.scrambles);
              }}
            >
              {text.sessionMenu.scrambles}
            </button>
          )}
          {menu.picture && (
            <button
              type="button"
              role="menuitem"
              data-action="session-picture"
              onClick={() => {
                setOpen(false);
                name.current?.focus({ preventScroll: true });
                menu.picture?.toggle();
              }}
            >
              {menu.picture.shown
                ? text.sessionMenu.hidePicture
                : text.sessionMenu.showPicture}
            </button>
          )}
        </div>
      )}
    </nav>
  );
});
