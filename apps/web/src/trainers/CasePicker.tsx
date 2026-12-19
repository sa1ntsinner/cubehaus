import {
  Fragment,
  memo,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { keepFocusInside } from "../input/tab-loop";
import { matchPair, speedNumber } from "../pair-search";
import { Back } from "../screens/Back";
import "../design/sheet.css";
import "./case-picker.css";

/**
 * The one case picker of every case trainer (DESIGN.md section 14c): PLL, OLL, COLL and
 * More's sets on the cube, and F2L's Cases. A plate that says how many cases are in the
 * drill opens the list: on a phone a sheet over the screen, on a wide screen a panel at
 * its side. Cases are chosen a group at a time (a slot, a set, PLL's kinds), by how
 * well they are known, all or none, or one by one. The ids are the cases' own, so a
 * choice and the person's results stay the same cases whatever the screen.
 */
export type PickCase = {
  id: string;
  label: string;
  /** Its small picture, drawn only when its group is open. */
  picture?: (() => ReactNode) | undefined;
};
export type PickGroup = {
  id: string;
  name: string;
  cases: readonly PickCase[];
  /** A case may have multiple independently selectable cards. */
  rows?: readonly {
    heading?: string | undefined;
    label: string;
    cards: readonly PickCase[];
  }[];
};
export type CaseState = "new" | "learning" | "weak" | "known";
export const CASE_STATES: readonly CaseState[] = [
  "new",
  "learning",
  "weak",
  "known",
];

export type PickerWords = {
  cases: string;
  count: (chosen: number, total: number) => string;
  title: string;
  all: string;
  none: string;
  search: string;
  noMatches: string;
  emptyHint: string;
  only: string;
  states: Record<CaseState, string>;
  show: (count: number) => string;
  hide: string;
  groups: Record<string, string>;
};

/** A set's cases in its own groups, in the set's order. */
export function groupsOf<
  C extends { id: string; label: string; group: string },
>(
  cases: readonly C[],
  words: PickerWords,
  labels?: ReadonlyMap<string, string>,
  picture?: (c: C) => ReactNode,
): PickGroup[] {
  const groups = new Map<string, PickGroup & { cases: PickCase[] }>();
  for (const c of cases) {
    const group =
      groups.get(c.group) ??
      groups
        .set(c.group, {
          id: c.group,
          name: words.groups[c.group] ?? c.group,
          cases: [],
        })
        .get(c.group);
    group?.cases.push({
      id: c.id,
      label: labels?.get(c.id) ?? c.label,
      picture: picture ? () => picture(c) : undefined,
    });
  }
  return [...groups.values()];
}

/**
 * A case's state from its own attempts, oldest first: none is new; a miss as the last is
 * weak; three right in a row to the last is known; anything else is being learnt.
 */
export function caseStates(
  attempts: readonly { caseId: string; grade: string; missed?: boolean }[],
): Map<string, CaseState> {
  const runs = new Map<string, { good: number; last: "good" | "miss" }>();
  for (const attempt of attempts) {
    const miss = attempt.missed === true || attempt.grade === "again";
    const was = runs.get(attempt.caseId);
    runs.set(attempt.caseId, {
      good: miss ? 0 : (was?.good ?? 0) + 1,
      last: miss ? "miss" : "good",
    });
  }
  const states = new Map<string, CaseState>();
  for (const [id, run] of runs)
    states.set(
      id,
      run.last === "miss" ? "weak" : run.good >= 3 ? "known" : "learning",
    );
  return states;
}

/**
 * The stored choice: `all`, or the groups chosen whole (`g:` and the group's id) and the
 * single cases, a space apart. Whole groups keep the text short (ZBLS alone has 302).
 */
export function readPick(
  text: string | null,
  groups: readonly PickGroup[],
): Set<string> {
  const every = groups.flatMap((g) => g.cases.map((c) => c.id));
  if (!text || text === "all") return new Set(every);
  const chosen = new Set<string>();
  const known = new Set(every);
  for (const word of text.split(" ")) {
    if (word.startsWith("g:")) {
      const group = groups.find((g) => g.id === word.slice(2));
      for (const c of group?.cases ?? []) chosen.add(c.id);
    } else if (known.has(word)) chosen.add(word);
  }
  // A choice that names none of these cases any more is the whole list again.
  return chosen.size > 0 ? chosen : new Set(every);
}
export function writePick(
  chosen: ReadonlySet<string>,
  groups: readonly PickGroup[],
): string {
  const total = groups.reduce((sum, g) => sum + g.cases.length, 0);
  if (chosen.size >= total) return "all";
  const words: string[] = [];
  for (const group of groups) {
    const ids = group.cases.map((c) => c.id);
    if (ids.length > 0 && ids.every((id) => chosen.has(id)))
      words.push(`g:${group.id}`);
    else words.push(...ids.filter((id) => chosen.has(id)));
  }
  return words.join(" ");
}

export function CasePicker({
  groups,
  chosen,
  states,
  words,
  back,
  title,
  onChange,
}: {
  groups: readonly PickGroup[];
  chosen: ReadonlySet<string>;
  states: ReadonlyMap<string, CaseState>;
  words: PickerWords;
  /** The way back's words: the trainer it belongs to. */
  back: string;
  /** The sheet's title: the set's name (PLL, F2L). */
  title: string;
  onChange: (next: Set<string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const plate = useRef<HTMLButtonElement>(null);
  const total = groups.reduce((sum, g) => sum + g.cases.length, 0);
  const count = groups.reduce(
    (sum, g) => sum + g.cases.filter((c) => chosen.has(c.id)).length,
    0,
  );
  const close = () => setOpen(false);
  // The focus goes back to the plate once the sheet is gone: while it stands it keeps
  // the focus inside itself.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) plate.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);
  return (
    <>
      <button
        ref={plate}
        type="button"
        data-look="plate"
        data-size="compact"
        data-action="tr-cases"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {`${words.cases} ${count === total ? words.all : `${count}/${total}`}`}
      </button>
      {open && (
        <PickerSheet
          groups={groups}
          chosen={chosen}
          states={states}
          words={words}
          back={back}
          title={title}
          count={count}
          total={total}
          onChange={onChange}
          onClose={close}
        />
      )}
    </>
  );
}

export function editCards(
  chosen: ReadonlySet<string>,
  ids: readonly string[],
  on: boolean,
) {
  const next = new Set(chosen);
  for (const id of ids) on ? next.add(id) : next.delete(id);
  return next;
}

const keyOf = (text: string) => text.toLowerCase().replace(/\s+/g, "");
// A search changes the visible rows only. A matching pair always keeps all four slots.
export function filterGroups(
  groups: readonly PickGroup[],
  query: string,
): readonly PickGroup[] {
  const needle = keyOf(query);
  if (!needle) return groups;
  const matches = (value: string) => keyOf(value).includes(needle);
  return groups.flatMap<PickGroup>((group) => {
    if (matches(group.name)) return [group];
    if (!group.rows) {
      const cases = group.cases.filter((c) => matches(c.label));
      return cases.length ? [{ ...group, cases }] : [];
    }
    let heading: string | undefined;
    let pending: string | undefined;
    const rows = group.rows.flatMap((row) => {
      if (row.heading) {
        heading = row.heading;
        pending = heading;
      }
      const number = /^F2L (\d+)$/.exec(row.label)?.[1];
      if (
        !(number ? matchPair(Number(number), query) : matches(row.label)) &&
        !matches(heading ?? "")
      )
        return [];
      const visible = {
        ...row,
        label:
          number && /\d/.test(query)
            ? `${row.label} · SCDB ${speedNumber(Number(number))}`
            : row.label,
        heading: pending,
      };
      pending = undefined;
      return [visible];
    });
    return rows.length
      ? [{ ...group, rows, cases: rows.flatMap((row) => row.cards) }]
      : [];
  });
}
const CardPicture = memo(function CardPicture({
  draw,
}: {
  draw: () => ReactNode;
}) {
  return (
    <span data-part="case-picker-picture" aria-hidden="true">
      {draw()}
    </span>
  );
});

export function PickerSheet({
  groups,
  chosen: stored,
  states,
  words,
  back,
  title,
  count: savedCount,
  total,
  onChange: commit,
  onClose,
}: {
  groups: readonly PickGroup[];
  chosen: ReadonlySet<string>;
  states: ReadonlyMap<string, CaseState>;
  words: PickerWords;
  back: string;
  title: string;
  count: number;
  total: number;
  onChange: (next: Set<string>) => void;
  onClose: () => void;
}) {
  // Zero is a valid draft, but not a playable drill. Closing an empty
  // picker keeps the last playable choice, including the user's original ids.
  const [query, setQuery] = useState("");
  const visible = filterGroups(groups, query);
  const searching = !!query.trim();
  const [cleared, setCleared] = useState(false);
  const chosen = cleared ? new Set<string>() : stored;
  const count = cleared ? 0 : savedCount;
  const onChange = (next: Set<string>) => {
    setCleared(next.size === 0);
    if (next.size) commit(next);
  };
  const titleId = useId();
  const sheet = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState<ReadonlySet<string>>(
    // A short list shows its cases at once; a long one a group at a time.
    () => new Set(total <= 60 ? groups.map((g) => g.id) : []),
  );
  useLayoutEffect(() => {
    sheet.current?.focus({ preventScroll: true });
  }, []);
  const every = groups.flatMap((g) => g.cases.map((c) => c.id));
  const stateOf = (id: string) => states.get(id) ?? "new";
  // The states count and choose within the groups in the drill (the slots or sets with
  // a case chosen), not across every group listed.
  const scope = groups
    .filter((g) => g.cases.some((c) => stored.has(c.id)))
    .flatMap((g) => g.cases.map((c) => c.id));
  const toggleAll = (ids: readonly string[], on: boolean) => {
    onChange(editCards(chosen, ids, on));
  };
  const card = (c: PickCase, prefix = "") => (
    <button
      key={c.id}
      type="button"
      data-look="toggle"
      data-size="compact"
      data-action="pick-case"
      data-case={c.id}
      data-state={stateOf(c.id)}
      aria-pressed={chosen.has(c.id)}
      aria-label={`${prefix}${c.label}, ${words.states[stateOf(c.id)]}`}
      data-picture={c.picture ? "" : undefined}
      onClick={() => toggleAll([c.id], !chosen.has(c.id))}
    >
      {c.picture && <CardPicture draw={c.picture} />}
      <span data-part="case-picker-label">{c.label}</span>
    </button>
  );
  return (
    <dialog
      ref={sheet}
      data-part="case-picker"
      tabIndex={-1}
      data-no-timer
      open
      aria-labelledby={titleId}
      onBlur={keepFocusInside}
      onKeyUp={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        // Typing, tabbing or pressing a card must never drive the timer behind the sheet.
        event.stopPropagation();
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          if (query) setQuery("");
          else onClose();
        }
      }}
    >
      <Back data-action="dialog-close" onClick={onClose}>
        {back}
      </Back>
      <h1 id={titleId}>{title}</h1>
      <p data-part="case-picker-count" role="status">
        {cleared ? words.emptyHint : words.count(count, total)}
      </p>
      {total > 20 && (
        <input
          type="search"
          data-part="case-search"
          value={query}
          aria-label={words.search}
          placeholder={words.search}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      )}
      {visible.length === 0 && <p role="status">{words.noMatches}</p>}
      {!searching && (
        <div data-part="case-picker-quick">
          <button
            type="button"
            data-look="plate"
            data-size="compact"
            data-action="pick-all"
            onClick={() => onChange(new Set(every))}
          >
            {words.all}
          </button>
          <button
            type="button"
            data-look="plate"
            data-size="compact"
            data-action="pick-none"
            onClick={() => onChange(new Set())}
          >
            {words.none}
          </button>
          {CASE_STATES.map((state) => {
            const ids = scope.filter((id) => stateOf(id) === state);
            return (
              <button
                key={state}
                type="button"
                data-look="plate"
                data-size="compact"
                data-action="pick-state"
                data-state={state}
                disabled={ids.length === 0}
                onClick={() => onChange(new Set(ids))}
              >
                {words.states[state]} {ids.length}
              </button>
            );
          })}
        </div>
      )}
      {visible.map((group) => {
        const ids = group.cases.map((c) => c.id);
        const on = ids.filter((id) => chosen.has(id)).length;
        const open = searching || shown.has(group.id);
        const rowCount = group.rows?.filter((row) =>
          row.cards.some((card) => chosen.has(card.id)),
        ).length;
        return (
          <section key={group.id} data-part="case-picker-group">
            <div data-part="case-picker-head">
              <button
                type="button"
                data-look="toggle"
                data-size="compact"
                data-action="pick-group"
                data-group={group.id}
                aria-pressed={
                  on === ids.length ? true : on === 0 ? false : "mixed"
                }
                onClick={() => toggleAll(ids, on < ids.length)}
              >
                {`${group.name} ${rowCount ?? on}/${group.rows?.length ?? ids.length}`}
              </button>
              {!searching && groups.length > 1 && (
                <button
                  type="button"
                  data-look="plate"
                  data-size="compact"
                  data-action="pick-show"
                  data-group={group.id}
                  aria-expanded={open}
                  onClick={() =>
                    setShown((was) => {
                      const next = new Set(was);
                      open ? next.delete(group.id) : next.add(group.id);
                      return next;
                    })
                  }
                >
                  {open
                    ? words.hide
                    : words.show(group.rows?.length ?? ids.length)}
                </button>
              )}
            </div>
            {(open || groups.length === 1) &&
              (group.rows ? (
                <>
                  <div data-part="pair-columns">
                    {group.rows[0]?.cards.map((first, index) => {
                      const column =
                        group.rows?.flatMap(
                          (row) => row.cards[index]?.id ?? [],
                        ) ?? [];
                      const n = column.filter((id) => chosen.has(id)).length;
                      return (
                        <button
                          key={first.label}
                          type="button"
                          data-look="toggle"
                          data-action="pick-slot"
                          aria-pressed={
                            n === column.length
                              ? true
                              : n === 0
                                ? false
                                : "mixed"
                          }
                          onClick={() => toggleAll(column, n < column.length)}
                        >
                          {first.label}
                        </button>
                      );
                    })}
                  </div>
                  {group.rows.map(({ label, cards, heading }) => {
                    const keys = cards.map((c) => c.id);
                    const picked = keys.filter((id) => chosen.has(id)).length;
                    return (
                      <Fragment key={label}>
                        {heading && <h3 data-part="pair-heading">{heading}</h3>}
                        <fieldset data-part="pair-row" aria-label={label}>
                          <button
                            type="button"
                            data-action="pick-pair"
                            data-look="toggle"
                            data-size="compact"
                            aria-pressed={
                              picked === cards.length
                                ? true
                                : picked === 0
                                  ? false
                                  : "mixed"
                            }
                            onClick={() =>
                              toggleAll(keys, picked < keys.length)
                            }
                          >
                            {label}
                          </button>
                          <button
                            type="button"
                            data-action="pick-only"
                            data-look="plate"
                            data-size="compact"
                            aria-label={`${words.only} · ${label}`}
                            onClick={() => {
                              onChange(new Set(keys));
                              onClose();
                            }}
                          >
                            {words.only}
                          </button>
                          <div data-part="case-picker-cases">
                            {cards.map((c) => card(c, `${label}, `))}
                          </div>
                        </fieldset>
                      </Fragment>
                    );
                  })}
                </>
              ) : (
                <div data-part="case-picker-cases">
                  {group.cases.map((c) => card(c))}
                </div>
              ))}
          </section>
        );
      })}
    </dialog>
  );
}
