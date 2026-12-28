import {
  Fragment,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { inMacDesktopApp } from "../desktop-widgets";
import { haptic } from "../feel/haptics";
import { inPhoneApp } from "../phone-app";
import { SetPicture } from "../screens/set-pictures";
import type { Text } from "../text";
import type { TrainSet } from "../train-state";
import { WIDGET_SET_KEY, widgetsChanged } from "../widget-snapshot";
import type { App } from "./read";

/** The sets the home screen's widget can show: those that load whole. */
const hasWidget = (set: TrainSet) => !["vls", "zbll", "sb"].includes(set);
const widgetSetOf = (set: TrainSet): string => (set === "ollcp" ? "oll" : set);

type Widget = { of: string | null; put(set: string | null): void } | null;
/** The set the home screen's widget shows, and the way to change it; null without widgets. */
export function useWidgetSet(app: App): Widget {
  const stored = app.storedSettings();
  const widgets = inPhoneApp() || inMacDesktopApp();
  const [of, setOf] = useState<string | null>(null);
  useEffect(() => {
    if (!widgets || !stored) return;
    let stale = false;
    void stored.get(WIDGET_SET_KEY).then((value) => {
      if (!stale) setOf(value || null);
    });
    return () => {
      stale = true;
    };
  }, [widgets, stored]);
  if (!widgets) return null;
  return {
    of,
    put(next) {
      setOf(next);
      void stored?.set(WIDGET_SET_KEY, next ?? "").then(widgetsChanged);
    },
  };
}

/** A set as a picture and its name. Where there are widgets a long press shows it there. */
export function SetTile({
  id,
  set,
  route,
  name,
  widget = null,
  words,
  hook,
  children,
}: {
  id: string;
  /** Null for the cross, which is no set of cases. */
  set: TrainSet | null;
  route: string;
  name: string;
  widget?: Widget;
  words: Text;
  hook?: Record<`data-${string}`, string>;
  /** Another picture than the set's own. */
  children?: ReactNode;
}) {
  const pressed = widget !== null && set !== null && hasWidget(set);
  const [menu, setMenu] = useState(false);
  const swallow = useRef(false);
  function press(down: ReactPointerEvent) {
    const { clientX, clientY, pointerId } = down;
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    const move = (event: PointerEvent) => {
      if (
        event.pointerId === pointerId &&
        Math.hypot(event.clientX - clientX, event.clientY - clientY) > 8
      )
        stop();
    };
    // As long as a session tile's press.
    const timer = setTimeout(() => {
      stop();
      swallow.current = true;
      haptic("lift");
      setMenu(true);
    }, 450);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }
  // The menu stays on screen (moved in from a side), and a press elsewhere closes it.
  const menuBox = useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const box = element.getBoundingClientRect();
    const margin = 8;
    const shift =
      box.left < margin
        ? margin - box.left
        : box.right > innerWidth - margin
          ? innerWidth - margin - box.right
          : 0;
    if (shift) element.style.setProperty("--shift", `${shift}px`);
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('[data-part="switch-menu"]')
      )
        return;
      setMenu(false);
      swallow.current = false;
    };
    // After the press that opened it has ended.
    const armed = setTimeout(
      () => window.addEventListener("pointerdown", close),
      0,
    );
    return () => {
      clearTimeout(armed);
      window.removeEventListener("pointerdown", close);
    };
  }, [menu]);

  return (
    <li>
      <a
        href={route}
        data-entry={id}
        data-set={set ?? undefined}
        {...hook}
        draggable={false}
        onPointerDown={pressed ? press : undefined}
        onClick={(event) => {
          if (!swallow.current) return;
          swallow.current = false;
          event.preventDefault();
        }}
      >
        <span data-part="cell-picture">
          {children ?? (set && <SetPicture set={set} />)}
        </span>
        <span data-part="cell-word">
          {name.split(" ").map((each, i) => (
            <Fragment key={each}>
              {i > 0 && " "}
              <span>{each}</span>
            </Fragment>
          ))}
        </span>
      </a>
      {pressed && menu && (
        <span data-part="switch-menu" role="menu" ref={menuBox}>
          <button
            type="button"
            role="menuitem"
            data-action="train-widget"
            onClick={() => {
              const of = widgetSetOf(set);
              setMenu(false);
              swallow.current = false;
              widget.put(widget.of === of ? null : of);
            }}
          >
            {widget.of === widgetSetOf(set)
              ? words.train.widgetRemove
              : words.train.widgetShow}
          </button>
        </span>
      )}
    </li>
  );
}
