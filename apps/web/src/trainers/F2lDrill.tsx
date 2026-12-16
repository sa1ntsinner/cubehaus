import {
  type Entry,
  type LayerSet,
  loadBase,
  loadLayer,
  pairSets,
  ranked,
  type Style,
} from "@cubehaus/algs/base";
import type { Face } from "@cubehaus/cube";
import { cubeState } from "@cubehaus/cube";
import { holdingFaces, holdingWithBottom } from "@cubehaus/cube/holding";
import { type Slot, slotCorner, slotEdge } from "@cubehaus/cube/pieces";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SlotDiagram } from "../scramble/TrainingDiagrams";
import { Choice } from "../screens/Choice";
import {
  CasePicker,
  caseStates,
  type PickGroup,
  readPick,
  writePick,
} from "./CasePicker";
import {
  casePosition,
  HANDS,
  type Hand,
  inverse,
  isHand,
  type Position,
  SLOT_ORDER,
  secondsText,
  styleOf,
} from "./f2l-base";
import { f2lAttempt, LOG } from "./log";
import { Player } from "./Player";
import { pairPicture } from "./pair-picture";
import { chance, type TrainerProps, useAttempts, useStored } from "./shared";
import "./f2l.css";

/**
 * F2L › Cases on the algorithm base (DESIGN.md section 14c, 2026-12-16): one case at a
 * time from every group chosen in the case picker, slots mixed (FR, FL, BR, BL), last
 * slot's inserts (LS) and the last slot sets that also orient the top (WV, VLS) or its
 * edges (VHLS, ZBLS). The case stands on the cube, seen from the front and the back, with
 * its scramble to set it up on the person's own cube; Space shows the base's best ways
 * for the hand chosen, then 1 (again) or 2 (got it) grades it and brings the next. A case
 * graded again comes back one time in three until it is got right.
 */
const PICK_KEY = "trainers.pick.f2l-cases";
const SLOT_GROUPS = "g:FR g:FL g:BR g:BL";
const LAYERS: readonly LayerSet[] = ["wv", "vhls", "vls", "zbls"];
const GROUP_NAMES: Record<string, string> = {
  ls: "LS",
  wv: "WV",
  vhls: "VHLS",
  vls: "VLS",
  zbls: "ZBLS",
};

type Item = {
  id: string;
  group: string;
  label: string;
  /** The slot the pair goes into: the group's own, FR for the last slot sets. */
  slot: Slot;
  /**
   * Its ways for a hand, best first. A pair that stands in another slot (the base's
   * open positions) has ways only through the slots its variants need free: with no
   * way while every other slot is closed, those slots count as open.
   */
  ways: (style: Style) => {
    moves: string;
    cost: number;
    variant: { requires: readonly Slot[] };
  }[];
};
type Task = Position & { item: Item; shownAt: number };

let itemsLoad: Promise<{
  groups: PickGroup[];
  items: Map<string, Item>;
}> | null = null;
/** Every case of every group, read once: the four slots, LS and the layer sets. */
function loadItems() {
  itemsLoad ??= (async () => {
    const groups: PickGroup[] = [];
    const items = new Map<string, Item>();
    const add = (group: string, name: string, list: Item[]) => {
      groups.push({
        id: group,
        name,
        cases: list.map((i) => ({ id: i.id, label: i.label })),
      });
      for (const item of list) items.set(item.id, item);
    };
    for (const slot of SLOT_ORDER) {
      const set = pairSets[slot];
      const base = await loadBase(set);
      add(
        slot,
        slot,
        base.cases.map((entry: Entry) => ({
          id: entry.id,
          group: slot,
          label: entry.label,
          slot,
          ways: (style) => {
            const closed = ranked(set, entry, style);
            return closed.length > 0
              ? closed
              : ranked(
                  set,
                  entry,
                  style,
                  SLOT_ORDER.filter((s) => s !== slot),
                );
          },
        })),
      );
    }
    const ls: Item[] = [];
    for (const set of ["ls-right", "ls-front"] as const) {
      const base = await loadBase(set);
      for (const entry of base.cases)
        ls.push({
          id: entry.id,
          group: "ls",
          label: entry.label,
          slot: "FR",
          ways: (style) => ranked(set, entry, style),
        });
    }
    add("ls", GROUP_NAMES.ls as string, ls);
    for (const set of LAYERS) {
      const layer = await loadLayer(set);
      add(
        set,
        GROUP_NAMES[set] as string,
        layer.cases.map((entry: Entry) => ({
          id: entry.id,
          group: set,
          label: entry.label,
          slot: "FR",
          ways: (style) => layer.ranked(entry, style),
        })),
      );
    }
    return { groups, items };
  })().catch((error: unknown) => {
    itemsLoad = null;
    throw error;
  });
  return itemsLoad;
}

const U_AFTER = ["", "U", "U2", "U'"] as const;
const pickOf = <T,>(list: readonly T[]) =>
  list[Math.floor(chance() * list.length) % list.length] as T;

/** The case set up from solved: a slot's case as the pair trainer builds it, a last slot one as its best way undone, turned on U. */
function setUp(item: Item, style: Style): Position | null {
  const best = item.ways(style)[0] ?? item.ways("fast")[0];
  if (!best) return null;
  // Turned on U after it, so a case met again is met from another side.
  const turn = pickOf(U_AFTER);
  if (SLOT_ORDER.includes(item.group as Slot)) {
    // The slots the way goes through stand open, as the case has them.
    const at = casePosition(item.slot, best.moves, [], chance);
    const open = [...new Set([item.slot, ...best.variant.requires])];
    const setup = [at.setup, turn].filter(Boolean).join(" ");
    return { ...at, setup, state: cubeState(3, setup), open };
  }
  const setup = [inverse(best.moves), turn]
    .join(" ")
    .split(" ")
    .filter(Boolean)
    .join(" ");
  return { setup, state: cubeState(3, setup), open: [item.slot] };
}

export function F2lDrill({ app, view, t }: TrainerProps) {
  const w = t.f2l;
  const [hand, setHand] = useStored<Hand>(
    app,
    view,
    "trainers.f2l.hand",
    "fast",
    isHand,
  );
  const [pickText, setPickText] = useStored(
    app,
    view,
    PICK_KEY,
    SLOT_GROUPS,
    (value): value is string => value.length > 0,
  );
  const { attempts, add } = useAttempts(app, view, LOG.f2lParts);
  const [loaded, setLoaded] = useState<Awaited<
    ReturnType<typeof loadItems>
  > | null>(null);
  const [task, setTask] = useState<Task | null>(null);
  const [shown, setShown] = useState(false);
  const [round, setRound] = useState(0);
  const style = styleOf(hand ?? "fast");
  const holding = holdingWithBottom(
    view.settings.holding,
    holdingFaces(view.settings.holding).D as Face,
  );
  const faces = holdingFaces(holding) as Record<Face, Face>;

  useEffect(() => {
    let stale = false;
    void loadItems().then((found) => {
      if (!stale) setLoaded(found);
    });
    return () => {
      stale = true;
    };
  }, []);

  // Each case's picture as Algorithms draws a pair: the slot's own, a last slot set's
  // with its top's colour; made when its group is opened.
  const groups = useMemo(
    () =>
      (loaded?.groups ?? []).map((group) => ({
        ...group,
        cases: group.cases.map((c) => ({
          ...c,
          picture: () => {
            const item = loaded?.items.get(c.id);
            const way = item?.ways("fast")[0];
            if (!item || !way) return null;
            const slotGroup = SLOT_ORDER.includes(item.group as Slot);
            return (
              <SlotDiagram
                stickers={pairPicture(
                  inverse(way.moves),
                  item.slot,
                  !slotGroup,
                )}
                faces={faces}
                mirrored={item.slot === "FL" || item.slot === "BL"}
              />
            );
          },
        })),
      })),
    [loaded, faces],
  );
  const chosen = useMemo(
    () => readPick(pickText ?? SLOT_GROUPS, groups),
    [pickText, groups],
  );
  // This part's own attempts, by the case's id.
  const own = useMemo(
    () =>
      (attempts ?? [])
        .filter((a) => a.caseId.startsWith("cases:"))
        .map((a) => ({ ...a, caseId: a.caseId.slice("cases:".length) })),
    [attempts],
  );
  const states = useMemo(() => caseStates(own), [own]);
  const statesRef = useRef(states);
  statesRef.current = states;
  const lastId = useRef<string | null>(null);
  const chosenRef = useRef(chosen);
  chosenRef.current = chosen;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` asks for the next case; a new choice of cases does too.
  useEffect(() => {
    if (!loaded || !hand) return;
    const ids = [...chosenRef.current].filter((id) => loaded.items.has(id));
    if (ids.length === 0) return;
    // Never the case just met, while there is another.
    const last = lastId.current;
    const fresh = ids.length > 1 ? ids.filter((id) => id !== last) : ids;
    const weak = fresh.filter((id) => statesRef.current.get(id) === "weak");
    for (let tries = 0; tries < 10; tries++) {
      const id =
        weak.length > 0 && chance() < 0.33 ? pickOf(weak) : pickOf(fresh);
      const item = loaded.items.get(id) as Item;
      const position = setUp(item, style);
      if (!position) continue;
      lastId.current = id;
      setTask({ ...position, item, shownAt: performance.now() });
      setShown(false);
      return;
    }
  }, [loaded, hand, style, round, pickText]);

  const ways = useMemo(
    () => (task ? task.item.ways(style).slice(0, 3) : []),
    [task, style],
  );
  const reveal = useCallback(() => {
    if (task && !shown) setShown(true);
  }, [task, shown]);
  const grade = useCallback(
    (result: "again" | "good") => {
      if (!task || !shown) return;
      add(
        f2lAttempt(
          {
            part: "cases",
            asked: task.item.id,
            setup: task.setup,
            open: task.open,
            ms: performance.now() - task.shownAt,
            grade: result,
          },
          Date.now(),
        ),
      );
      setRound((r) => r + 1);
    },
    [task, shown, add],
  );

  // Keys: Space or Enter shows the ways; then 1 is again and 2 got it (Space too).
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
      const target = event.target as Element | null;
      if (
        target?.closest("input, textarea, dialog, [data-part='choice-layer']")
      )
        return;
      if (shown && (event.key === "1" || event.key === "2")) {
        event.preventDefault();
        grade(event.key === "1" ? "again" : "good");
        return;
      }
      if (event.key === " " || event.key === "Enter") {
        if (target?.closest("button, a, select")) return;
        event.preventDefault();
        if (shown) grade("good");
        else reveal();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [shown, grade, reveal]);

  const settings = (
    <div data-part="f2l-settings">
      {loaded && (
        <CasePicker
          groups={groups}
          chosen={chosen}
          states={states}
          words={t.picker}
          back={t.tabs.f2l}
          title={t.tabs.f2l}
          onChange={(next) => setPickText(writePick(next, groups))}
        />
      )}
      {hand && (
        <Choice
          value={hand}
          data-look="menu"
          data-action="f2l-hand"
          aria-label={w.hand}
          onChange={(value) => {
            if (isHand(value)) setHand(value);
          }}
        >
          {HANDS.map((each) => (
            <option key={each} value={each}>
              {w.hands[each]}
            </option>
          ))}
        </Choice>
      )}
    </div>
  );

  if (!task)
    return (
      <section data-part="tr-task" data-phase="loading" data-f2l="cases">
        {settings}
      </section>
    );
  const slot = task.item.slot;
  const group = GROUP_NAMES[task.item.group] ?? task.item.group;
  return (
    <section
      data-part="tr-task"
      data-f2l="cases"
      data-phase={shown ? "shown" : "asking"}
    >
      <div data-part="f2l-stage">
        <div data-part="f2l-picture">
          <Player
            key={task.setup}
            held={task.setup}
            moves={[]}
            faces={faces}
            marked={[slotCorner(slot), slotEdge(slot)]}
            label={w.picture(slot)}
            words={t.player}
            back={{ front: w.front, back: w.back, label: w.pictureBack }}
            controls={false}
          />
        </div>
        <div data-part="f2l-side">
          <h2 data-part="f2l-ask">{w.askKey}</h2>
          <p data-part="f2l-scramble">{task.setup}</p>
          {shown ? (
            <div data-part="f2l-answer">
              <p data-part="f2l-case">
                {group === task.item.label
                  ? group
                  : `${group} · ${task.item.label}`}
              </p>
              <ol data-part="f2l-order">
                {ways.map((way, index) => (
                  <li key={way.moves}>
                    <span data-part="f2l-order-slot">{index + 1}</span>
                    <span data-part="f2l-moves">{way.moves}</span>
                    <span data-part="f2l-cost">
                      {w.seconds(secondsText(way.cost))}
                    </span>
                  </li>
                ))}
              </ol>
              <p data-part="f2l-grades">
                <button
                  type="button"
                  data-look="plate"
                  data-action="f2l-again"
                  aria-keyshortcuts="1"
                  onClick={() => grade("again")}
                >
                  {w.again}
                </button>
                <button
                  type="button"
                  data-look="plate"
                  data-weight="primary"
                  data-action="f2l-good"
                  aria-keyshortcuts="2"
                  onClick={() => grade("good")}
                >
                  {w.good}
                </button>
              </p>
            </div>
          ) : (
            <p>
              <button
                type="button"
                data-look="plate"
                data-weight="primary"
                data-action="f2l-show"
                onClick={reveal}
              >
                {w.show}
              </button>
            </p>
          )}
        </div>
      </div>
      {settings}
    </section>
  );
}
