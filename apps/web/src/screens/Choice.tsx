import {
  type ButtonHTMLAttributes,
  Children,
  isValidElement,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { isMoveKey, moveActive, placeList, typeAhead } from "../choice";
import { haptic } from "../feel/haptics";
import "../design/choice.css";

export type ChoiceOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

/** The `<option>` elements among the children, as the list's lines. */
function optionsOf(children: ReactNode): ChoiceOption[] {
  const options: ChoiceOption[] = [];
  for (const child of Children.toArray(children)) {
    if (!isValidElement(child) || child.type !== "option") continue;
    const props = child.props as {
      value?: string | number;
      disabled?: boolean;
      children?: ReactNode;
    };
    const label = Children.toArray(props.children)
      .filter((part) => typeof part === "string" || typeof part === "number")
      .join("");
    options.push({
      value: String(props.value ?? label),
      label,
      ...(props.disabled ? { disabled: true } : {}),
    });
  }
  return options;
}

/** A run of typed letters ends after this long without another. */
const TYPING_MS = 700;

/**
 * One choice out of a few, the app's own in every browser (DESIGN.md section 17a, *A
 * choice*): the chosen word with a small mark that it opens, and a list of the others
 * that stands by it in the theme's own colours. It takes the place of the system's
 * `<select>`, whose list looked different on every system.
 *
 * The control keeps the keyboard while the list is open (the list's current line is named
 * to a screen reader through `aria-activedescendant`), so nothing has to hand the focus
 * back. Arrows, Home, End and the page keys move, a typed letter finds a line, Enter and
 * Space choose, Escape and Tab leave. A press beside the list closes it and does nothing
 * else.
 */
export function Choice({
  value: given,
  children,
  onChange,
  disabled,
  id,
  ...rest
}: {
  value: string | number | undefined;
  /** The choices, written as `<option value>` elements, as a select's are. */
  children: ReactNode;
  onChange: (value: string) => void;
} & Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "value" | "onChange" | "type" | "role" | "children"
>) {
  const value = String(given ?? "");
  const options = optionsOf(children);
  const own = useId();
  const listId = `${id ?? own}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // The keys move the current line and bring it into view; a pointer only marks it.
  const byKey = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ run: "", at: 0 });
  const chosen = options.findIndex((option) => option.value === value);
  const enabled = (index: number) => !options[index]?.disabled;

  const show = () => {
    if (disabled || options.length === 0) return;
    byKey.current = true;
    // Safari gives a pressed button no focus; the keys are heard here.
    button.current?.focus({ preventScroll: true });
    setActive(
      chosen >= 0 && enabled(chosen)
        ? chosen
        : options.findIndex((_, index) => enabled(index)),
    );
    setOpen(true);
  };
  const close = () => setOpen(false);
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    setOpen(false);
    if (option.value === value) return;
    // A choice made: the phone app's tick, as for a toggle (DESIGN.md section 15a).
    haptic("toggle");
    onChange(option.value);
    // Heard on the page as a select's change is (a `change` that bubbles).
    button.current?.dispatchEvent(new Event("change", { bubbles: true }));
  };

  // The list stands in the top layer where the browser has one (over a dialog too) and
  // is placed by the control each time it opens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed once as it opens.
  useLayoutEffect(() => {
    if (!open) return;
    const over = layer.current;
    const lines = list.current;
    const control = button.current;
    if (!over || !lines || !control) return;
    try {
      over.showPopover?.();
    } catch {
      // Already shown, or no top layer: it is fixed over the page either way.
    }
    lines.style.maxHeight = "";
    lines.style.minWidth = "";
    const anchor = control.getBoundingClientRect();
    lines.style.minWidth = `${Math.ceil(anchor.width)}px`;
    const box = lines.getBoundingClientRect();
    const view = {
      width: document.documentElement.clientWidth,
      height: window.innerHeight,
    };
    const placed = placeList(
      anchor,
      { width: box.width, height: box.height },
      view,
    );
    lines.style.left = `${Math.round(placed.left)}px`;
    lines.style.top = `${Math.round(placed.top)}px`;
    lines.style.maxHeight = `${Math.floor(placed.maxHeight)}px`;
    lines.dataset.above = String(placed.above);
    lines.dataset.side = placed.alignRight ? "right" : "left";
    // A long list opens with the chosen line in view, in its middle.
    const line = lines.children[active] as HTMLElement | undefined;
    if (line && lines.scrollHeight > lines.clientHeight)
      lines.scrollTop =
        line.offsetTop - (lines.clientHeight - line.offsetHeight) / 2;
    // Where it stands depends on the page under it: when that moves, it goes. A scroll
    // heard late, from before it opened, moved nothing: the control is where it was.
    const leave = (event: Event) => {
      if (event.target instanceof Node && lines.contains(event.target)) return;
      if (event.type === "scroll") {
        const now = control.getBoundingClientRect();
        if (
          Math.abs(now.top - anchor.top) < 1 &&
          Math.abs(now.left - anchor.left) < 1
        )
          return;
      }
      setOpen(false);
    };
    window.addEventListener("resize", leave);
    window.addEventListener("blur", leave);
    window.addEventListener("scroll", leave, true);
    window.addEventListener("hashchange", leave);
    return () => {
      window.removeEventListener("resize", leave);
      window.removeEventListener("blur", leave);
      window.removeEventListener("scroll", leave, true);
      window.removeEventListener("hashchange", leave);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !byKey.current) return;
    (list.current?.children[active] as HTMLElement | undefined)?.scrollIntoView(
      {
        block: "nearest",
      },
    );
  }, [open, active]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.nativeEvent.isComposing ||
      (event.altKey && event.key !== "ArrowDown" && event.key !== "ArrowUp")
    )
      return;
    if (event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (!open) {
      if (
        key === "ArrowDown" ||
        key === "ArrowUp" ||
        key === "Enter" ||
        key === " "
      ) {
        event.preventDefault();
        show();
      } else if (key.length === 1 && key !== " ") {
        // A letter opens the list on the line it finds.
        const index = typeAhead(
          options.map((option) => option.label),
          key,
          chosen,
          enabled,
        );
        if (index < 0) return;
        event.preventDefault();
        typed.current = { run: key, at: event.timeStamp };
        byKey.current = true;
        setActive(index);
        setOpen(true);
      }
      return;
    }
    if (key === "Escape") {
      // Only the list closes: the screen under it stays (its own Escape is not heard).
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (key === "Tab") {
      close();
    } else if (key === "Enter" || (key === " " && typed.current.run === "")) {
      event.preventDefault();
      choose(active);
    } else if (isMoveKey(key)) {
      event.preventDefault();
      byKey.current = true;
      setActive(moveActive(active, key, options.length, enabled));
    } else if (key.length === 1) {
      event.preventDefault();
      const run =
        event.timeStamp - typed.current.at > TYPING_MS
          ? key
          : typed.current.run + key;
      typed.current = { run, at: event.timeStamp };
      const index = typeAhead(
        options.map((option) => option.label),
        run,
        active,
        enabled,
      );
      if (index >= 0) {
        byKey.current = true;
        setActive(index);
      }
    }
    if (key.length !== 1 || event.timeStamp - typed.current.at > TYPING_MS)
      typed.current = { run: "", at: 0 };
  };

  return (
    <>
      <button
        {...rest}
        ref={button}
        id={id}
        type="button"
        role="combobox"
        data-part="choice"
        data-value={value}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={
          open && active >= 0 ? `${listId}-${active}` : undefined
        }
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKeyDown}
        // Space presses a button as it comes up: that press is not a second answer.
        onKeyUp={(event) => {
          if (event.key === " ") event.preventDefault();
        }}
        // The keyboard went elsewhere (Tab, a click in another window): the list goes.
        onBlur={close}
      >
        <span data-part="choice-value">{options[chosen]?.label ?? ""}</span>
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: the ground beside the list; keys are the control's.
        // biome-ignore lint/a11y/useKeyWithClickEvents: Escape on the control closes it.
        <div
          ref={layer}
          data-part="choice-layer"
          popover="manual"
          // The control keeps the keyboard whatever is pressed here.
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            // Beside the list: it closes, and the press reaches nothing under it, nor a
            // label around the control (which would press the control again).
            event.preventDefault();
            event.stopPropagation();
            if (event.target === event.currentTarget) close();
          }}
        >
          <div ref={list} id={listId} role="listbox" data-part="choice-list">
            {options.map((option, index) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the control's (aria-activedescendant).
              <div
                key={option.value}
                tabIndex={-1}
                id={`${listId}-${index}`}
                role="option"
                data-value={option.value}
                aria-selected={index === chosen}
                aria-disabled={option.disabled || undefined}
                data-active={index === active || undefined}
                onPointerMove={() => {
                  if (index === active || option.disabled) return;
                  byKey.current = false;
                  setActive(index);
                }}
                onClick={() => choose(index)}
              >
                {option.label}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
