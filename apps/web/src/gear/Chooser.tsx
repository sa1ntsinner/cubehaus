import { useId, useLayoutEffect, useRef, useState } from "react";
import { keepFocusInside } from "../input/tab-loop";
import { Back } from "../screens/Back";
import type { GearWords } from "./words";
import "../design/sheet.css";
import "../trainers/case-picker.css";

export interface ChooserGroup {
  name: string;
  items: readonly { id: string; name: string }[];
}

const keyOf = (text: string) => text.toLowerCase().replace(/[\s.-]+/g, "");

/** The lines that hold every word typed, in the name or in its maker's. */
export function narrowed(
  groups: readonly ChooserGroup[],
  query: string,
): readonly ChooserGroup[] {
  const words = query.split(/\s+/).map(keyOf).filter(Boolean);
  if (words.length === 0) return groups;
  return groups.flatMap((group) => {
    const items = group.items.filter(({ name }) => {
      const line = keyOf(`${group.name}${name}`);
      return words.every((word) => line.includes(word));
    });
    return items.length > 0 ? [{ ...group, items }] : [];
  });
}

/**
 * One of a long list, a cube or a lube, with a field that finds it by name. A cube the
 * list does not have may be kept by the name typed (`onName`).
 */
export function Chooser({
  title,
  back,
  groups,
  chosen,
  canClear = !!chosen,
  t,
  onChoose,
  onName,
  onClose,
}: {
  title: string;
  back: string;
  groups: readonly ChooserGroup[];
  chosen: string | undefined;
  canClear?: boolean;
  t: GearWords;
  /** Null takes the choice away. */
  onChoose(id: string | null): void;
  onName?: (name: string) => void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const titleId = useId();
  const sheet = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (!sheet.current?.open) sheet.current?.showModal();
    // With a finger the field would bring up the keyboard over the list.
    if (matchMedia("(hover: hover)").matches) field.current?.focus();
    else sheet.current?.focus({ preventScroll: true });
    sheet.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ block: "center" });
  }, []);
  const found = narrowed(groups, query);
  const typed = query.trim();
  const choose = (id: string | null) => {
    onChoose(id);
    onClose();
  };
  return (
    <dialog
      ref={sheet}
      data-part="case-picker"
      data-for="gear"
      data-level=""
      tabIndex={-1}
      data-no-timer
      // The browser's own ways to close it (Escape, Android's Back) close it here too.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-labelledby={titleId}
      onBlur={keepFocusInside}
      onKeyUp={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          if (query) setQuery("");
          else onClose();
        } else if (event.key === "Enter" && event.target === field.current) {
          event.preventDefault();
          const first = found[0]?.items[0];
          if (!typed) return;
          if (first) choose(first.id);
          else if (onName) {
            onName(typed);
            onClose();
          }
        }
      }}
    >
      <Back data-action="dialog-close" onClick={onClose}>
        {back}
      </Back>
      <h1 id={titleId}>{title}</h1>
      <input
        ref={field}
        type="search"
        data-part="case-search"
        value={query}
        maxLength={60}
        aria-label={t.find}
        placeholder={t.find}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      {found.length === 0 &&
        (onName ? (
          <button
            type="button"
            data-look="plate"
            data-action="gear-name"
            onClick={() => {
              onName(typed);
              onClose();
            }}
          >
            {t.keepAs(typed)}
          </button>
        ) : (
          <p role="status">{t.none}</p>
        ))}
      {!typed && canClear && (
        <button
          type="button"
          data-look="plate"
          data-size="compact"
          data-action="gear-clear"
          onClick={() => choose(null)}
        >
          {t.forget}
        </button>
      )}
      {found.map((group) => (
        <section key={group.name} data-part="gear-group">
          <h2>{group.name}</h2>
          <ul>
            {group.items.map(({ id, name }) => (
              <li key={id}>
                <button
                  type="button"
                  data-action="gear-item"
                  data-id={id}
                  aria-current={id === chosen}
                  onClick={() => choose(id)}
                >
                  {name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </dialog>
  );
}
