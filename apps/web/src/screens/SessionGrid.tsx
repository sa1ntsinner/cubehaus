import { EVENTS, type EventId, eventInfo, type Session } from "@cubehaus/core";
import { holdingFaces } from "@cubehaus/cube/holding";
import type { TrashEntry } from "@cubehaus/storage";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { AppState, AppView } from "../app-state";
import { haptic } from "../feel/haptics";
import { anchorPopover, growPopover, popoverScreen } from "../feel/popover";
import { sheetVeil } from "../feel/sheet";
import { holdToAnchor } from "../input/anchored";
import { titleField } from "../input/fields";
import { keepPressOnMovingControl } from "../input/moving-press";
import { isTouchPhone } from "../input/touch-screen";
import { LEVEL_KEPT } from "../input/window-levels";
import { actionKey } from "../keys/keymap";
import { Glyph } from "../learn/Glyph";
import {
  amongIds,
  cleanName,
  type GridKey,
  gridMove,
  layoutRows,
  moveTo,
  NAME_LIMIT,
  parentOf,
  placeAt,
  rowStep,
  sessionIdsIn,
} from "../session-grid";
import { type LayoutItem, listed, type TopNode, tree } from "../session-order";
import {
  findMoveRows,
  findSwitchRows,
  type Mark,
  nextEvent,
  normalizeQuery,
  officialName,
} from "../session-switch";
import type { Text } from "../text";
import { Chevron } from "./Chevron";
import { formatFileResult } from "./file-result";
import { NavIcon } from "./NavIcon";
import { officialNote } from "./official-note";
import { FolderGlyph, PuzzleGlyph } from "./PuzzleGlyph";
import "../design/sheet.css";
import "../design/switch.css";
import "../design/grid.css";
import { numberFormat } from "../intl";
import { Back } from "./Back";

/** What the screen shows: the sessions, the archive, the trash, the puzzle picker for a
 * new session, or the sessions picked ones can merge into, or solves can move to. */
type Place = "list" | "archive" | "trash" | "new" | "merge" | "move";

type Tile =
  | { kind: "add"; key: "add"; name: string }
  | {
      kind: "session";
      key: string;
      id: string;
      name: string;
      event: EventId;
      parent: string | null;
      archived: boolean;
      marks: Mark[];
    }
  | {
      kind: "folder";
      key: string;
      id: string;
      name: string;
      events: EventId[];
      count: number;
      marks: Mark[];
    }
  | {
      kind: "event";
      key: string;
      event: EventId;
      name: string;
      note: string | null;
      marks: Mark[];
    }
  | { kind: "create"; key: "create"; name: string; event: EventId }
  | {
      kind: "trashed";
      key: string;
      event: EventId;
      name: string;
      note: string;
      left: string;
      entry: TrashEntry;
    };

/** A group as it stands: its title over its sessions. */
type Block = { title: Extract<Tile, { kind: "folder" }>; tiles: Tile[] };

type Movable = Extract<Tile, { kind: "session" | "folder" }>;
const movable = (tile: Tile | undefined): tile is Movable =>
  tile?.kind === "session" || tile?.kind === "folder";
const itemOf = (tile: Movable): LayoutItem => ({
  kind: tile.kind,
  id: tile.id,
});
const mod = (event: { metaKey: boolean; ctrlKey: boolean }) =>
  /Mac|iPhone|iPad/.test(navigator.platform) ? event.metaKey : event.ctrlKey;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const hasKeys = () => matchMedia("(hover: hover)").matches;
const ranked = [...EVENTS].sort((x, y) => x.rank - y.rank);
/** Up to this many sessions a touch screen's grid shows no `Find`: three phone rows. */
const FIND_FROM = 12;
/** How long the hand rests over a place before the sessions make room for it there. */
const SETTLE_MS = 90;
/** The popover's width over the dock: two cards a row. */
const POPOVER_WIDTH = 600;
/** The session plate in the dock, when it is on screen to hang the switch from. */
function sessionPlate(): HTMLElement | null {
  const plate = document.querySelector<HTMLElement>(
    '[data-action="session-switch"]',
  );
  return plate && plate.getBoundingClientRect().width > 0 ? plate : null;
}
/** The WCA's name of a puzzle in the language in use. */
const eventOfficialName = (event: EventId, language: "en" | "ru") =>
  officialName(eventInfo(event), language);

function marked(label: string, marks: readonly Mark[]): ReactNode {
  const [mark] = marks;
  if (!mark) return label;
  const [start, end] = mark;
  return (
    <>
      {label.slice(0, start)}
      <mark>{label.slice(start, end)}</mark>
      {label.slice(end)}
    </>
  );
}

/** How long until the trash lets go: whole days, or hours on the last day. */
function timeLeft(ms: number, language: "en" | "ru"): string {
  const hours = Math.max(1, Math.ceil(ms / 3_600_000));
  const [value, unit] =
    hours < 24 ? [hours, "hour"] : [Math.ceil(hours / 24), "day"];
  return numberFormat(language, {
    style: "unit",
    unit,
    unitDisplay: "long",
  }).format(value);
}

/** Where a dragged tile would land: a place in a container, onto a tile, or the trash. */
type Target =
  | { kind: "place"; parent: string | null; index: number }
  | { kind: "on"; key: string }
  | { kind: "trash" };

interface Drag {
  key: string;
  item: LayoutItem;
  /** Where it was taken from: its place, and the room it left, against the grid. */
  home: {
    place: { parent: string | null; index: number };
    box: { left: number; top: number; right: number; bottom: number } | null;
  };
  /** The place the tiles make room at; kept while the pointer is over a tile's middle. */
  place: { parent: string | null; index: number } | null;
  target: Target | null;
}

/** A press on a tile, from the pointer's first contact. */
interface Gesture {
  pointerId: number;
  touch: boolean;
  x: number;
  y: number;
  /** Where in the tile the pointer took it, so the tile hangs from that point. */
  dx: number;
  dy: number;
  /** The tile's width, which the hanging copy keeps. */
  width: number;
  tile: Movable;
  /** The pointer now. */
  px: number;
  py: number;
  lifted: boolean;
  moved: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

const sessionTile = (
  session: Session,
  parent: string | null,
  marks: Mark[] = [],
): Tile => ({
  kind: "session",
  key: `session:${session.id}`,
  id: session.id,
  name: session.name,
  event: session.event,
  parent,
  archived: session.archived,
  marks,
});

/** The tiles with one item moved to a place: what the grid shows while it is dragged. */
function preview(
  nodes: readonly TopNode[],
  item: LayoutItem,
  place: { parent: string | null; index: number } | null,
  mixed: boolean,
): TopNode[] {
  if (!place) return [...nodes];
  let lifted: TopNode | Session | undefined;
  const without = nodes.flatMap((node): TopNode[] => {
    if (node.kind === "session" && node.session.id === item.id) {
      lifted = node;
      return [];
    }
    if (node.kind === "folder") {
      if (node.folder.id === item.id) {
        lifted = node;
        return [];
      }
      const at = node.sessions.findIndex(({ id }) => id === item.id);
      if (at >= 0) {
        lifted = node.sessions[at];
        return [
          {
            ...node,
            sessions: node.sessions.filter(({ id }) => id !== item.id),
          },
        ];
      }
    }
    return [node];
  });
  if (!lifted) return [...nodes];
  const session =
    "kind" in lifted
      ? lifted.kind === "session"
        ? lifted.session
        : null
      : lifted;
  if (place.parent === null) {
    // Sessions outside any group stand first, the groups after them.
    const loose = without.filter(({ kind }) => kind === "session").length;
    const node: TopNode = session
      ? { kind: "session", session }
      : (lifted as TopNode);
    if (mixed) {
      // A folded group uses one card. A move among the other cards of its kind
      // must leave the intervening ones in their stored order.
      const siblings = without.filter((other) => other.kind === node.kind);
      const next = siblings[place.index];
      without.splice(next ? without.indexOf(next) : without.length, 0, node);
      return without;
    }
    without.splice(
      session
        ? Math.min(place.index, loose)
        : loose + Math.min(place.index, without.length - loose),
      0,
      node,
    );
    return without;
  }
  if (!session) return [...nodes];
  return without.map((node) =>
    node.kind === "folder" && node.folder.id === place.parent
      ? {
          ...node,
          sessions: [
            ...node.sessions.slice(0, place.index),
            session,
            ...node.sessions.slice(place.index),
          ],
        }
      : node,
  );
}

/**
 * The session switch as a grid of tiles (DESIGN.md section 10, the grid): each session is
 * its puzzle's picture with its name under it, handled directly. A click, a tap or Enter
 * opens it; F2 or the tile's menu (right click, long press, the menu key) renames it in
 * place; a drag (a long press on a touch screen) or Alt with an arrow moves it, dropped on
 * another session it makes a group; Backspace or a drop on the trash deletes it, with an
 * undo. On phones a group opens below its row. Elsewhere groups stay open and a title
 * is its group's handle: pressed it is its name's field, dragged it takes the group among
 * the others. New session opens a picker of puzzles. Typing anywhere finds. The archive
 * and the trash open the same grid. A modal dialog: the page behind takes no input.
 */
export function SessionGrid({
  app,
  view,
  words,
  renameCurrent = false,
  startIn = "list",
  moving,
  onScrambles,
  onClose,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  /** Opened by F2: the open session's name is ready to edit. */
  renameCurrent?: boolean;
  startIn?: "list" | "archive" | "trash";
  /** Solves are going to another session (M): the sheet asks which, and only that. */
  moving?:
    | {
        count: number;
        event: EventId;
        onPick(to: string | { name: string }): void;
      }
    | undefined;
  /** The kind of scrambles of one session was asked for: the caller opens its sheet. */
  onScrambles?: ((id: string) => void) | undefined;
  /** `picked`: a session was chosen, so the keyboard goes to the timer, not the opener. */
  onClose(picked?: "pointer" | "keyboard"): void;
}) {
  const t = words.switcher;
  const language = view.settings.language;
  const current = view.current;
  const currentId = current?.id ?? null;
  // The pictures take the colours the person holds on top and in front (Settings).
  const holding = view.settings.holding;
  const faces = useMemo(() => holdingFaces(holding), [holding]);
  const [place, setPlace] = useState<Place>(moving ? "move" : startIn);
  // Set when a delete or a restore done in the archive takes its last session out.
  const archiveEmptied = useRef(false);
  const [query, setQuery] = useState("");
  // On a touch screen the find line shows only after `Find`; with keys, once typed into.
  const [finding, setFinding] = useState(false);
  const [createEvent, setCreateEvent] = useState<EventId>(
    current?.event ?? "333",
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{
    kind: "session" | "folder";
    id: string;
    name: string;
  } | null>(
    renameCurrent && current
      ? { kind: "session", id: current.id, name: current.name }
      : null,
  );
  const [menu, setMenu] = useState<{
    key: string;
    page: "main" | "move" | "entry" | "forever";
  } | null>(null);
  // How the session whose menu is open takes its times.
  const [entered, setEntered] = useState<{
    id: string;
    entry: "timer" | "typing";
  } | null>(null);
  // Empty trash asked for: its question and answers stand in the trash's foot.
  const [emptying, setEmptying] = useState(false);
  // A long touch on a trashed tile opens its menu (it is never dragged).
  const trashPress = useRef<{
    pointerId: number;
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const menuByKeys = useRef(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  const [merging, setMerging] = useState<{
    ids: readonly string[];
    names: readonly string[];
    event: EventId;
  } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [trash, setTrash] = useState<TrashEntry[] | null>(null);
  const [trashRead, setTrashRead] = useState(0);
  const [notice, setNotice] = useState<{ text: string; undo: boolean } | null>(
    null,
  );
  const [phone] = useState(isTouchPhone);
  const [addAway, setAddAway] = useState(false);
  const folderScroll = useRef(0);
  const [columns, setColumns] = useState(5);
  // With a pointer on a wide screen the switch hangs over the dock from the session plate
  // (feel/popover.ts). A session is a card with its figures everywhere.
  // Settled as the sheet opens (the plate may not be in the page before then).
  const [anchored, setAnchored] = useState(false);
  const [counts, setCounts] = useState<Map<string, number> | null>(null);
  const busy = useRef(false);
  const gesture = useRef<Gesture | null>(null);
  const swallowClick = useRef(false);
  const editing = useRef(renaming !== null);
  const closeAfterRename = useRef(renameCurrent);
  const focusTile = useRef(false);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** What the held tile would do if it were let go now, as it is shown. */
  const aimed = useRef<Target | null>(null);
  /** How far the sheet was scrolled when the hand's place was last read. */
  const scrolledTo = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const trashTarget = useRef<HTMLParagraphElement>(null);
  const queryInput = useRef<HTMLInputElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  // Where each tile stood at the last layout, in the sheet's content coordinates.
  const laidOut = useRef(new Map<string, { x: number; y: number }>());
  // A tile let go of: it flies from where the hand left it into its new place.
  const landing = useRef<{ key: string; x: number; y: number } | null>(null);
  // While a tile is held near the sheet's top or the trash, the grid scrolls on its own.
  const autoScroll = useRef(0);
  // The tile a delete took the selection from, for Undo to give it back.
  const restoreKey = useRef<string | null>(null);
  // The tile selected before typing started a find, for Esc to go back to.
  const beforeFind = useRef<string | null>(null);

  const sessionsKey = view.sessions
    .map(({ id, archived, folderId }) => `${id}:${archived}:${folderId}`)
    .join("|");
  // The cards' solve counts: read once the sheet is up, again when the sessions change.
  const solvedKey = view.rows.length;
  useEffect(() => {
    let live = true;
    void sessionsKey;
    void solvedKey;
    void app.sessionCounts().then((next) => {
      if (live) setCounts(next);
    });
    return () => {
      live = false;
    };
  }, [app, sessionsKey, solvedKey]);
  useEffect(() => {
    let live = true;
    void sessionsKey;
    void trashRead;
    void app
      .trash()
      .then((entries) => {
        if (live) setTrash(entries);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [app, sessionsKey, trashRead]);

  const nodes = useMemo(
    () => tree(listed(view.sessions, currentId), view.folders, phone),
    [view.sessions, view.folders, currentId, phone],
  );
  const shownNodes = useMemo(
    () => (drag ? preview(nodes, drag.item, drag.place, phone) : nodes),
    [nodes, drag, phone],
  );

  // The folder open in place: the one holding the session S, Enter goes back to, else the
  // open one's, until it is closed or another is opened.
  const [openFolder, setOpenFolder] = useState<string | null>(() => {
    const by = (id: string | null) =>
      view.sessions.find((session) => session.id === id)?.folderId ?? null;
    return by(view.previousId) ?? by(currentId);
  });

  const searching = place === "list" && normalizeQuery(query) !== "";
  /** A session is being chosen to take others or solves: nothing is arranged or edited. */
  const choosing = place === "merge" || place === "move";
  /** The tiles outside any group, and each group's title with its own. */
  const { top: loose, blocks } = useMemo((): {
    top: Tile[];
    blocks: Block[];
  } => {
    if (place === "list" && !searching) {
      return {
        top: shownNodes.flatMap((node) =>
          node.kind === "session" ? [sessionTile(node.session, null)] : [],
        ),
        blocks: shownNodes.flatMap((node): Block[] =>
          node.kind === "folder"
            ? [
                {
                  title: {
                    kind: "folder",
                    key: `folder:${node.folder.id}`,
                    id: node.folder.id,
                    name: node.folder.name,
                    events: node.sessions.slice(0, 4).map(({ event }) => event),
                    count: node.sessions.length,
                    marks: [],
                  },
                  tiles: node.sessions.map((session) =>
                    sessionTile(session, node.folder.id),
                  ),
                },
              ]
            : [],
        ),
      };
    }
    if (place === "list" || (place === "move" && moving)) {
      const rows =
        place === "move" && moving
          ? findMoveRows(
              query,
              view.sessions,
              currentId,
              moving.event,
              view.folders,
            )
          : findSwitchRows(
              query,
              view.sessions,
              currentId,
              language,
              createEvent,
              view.folders,
            );
      const byId = new Map(view.sessions.map((s) => [s.id, s]));
      return {
        top: rows.flatMap((row): Tile[] => {
          if (row.kind === "session") {
            const session = byId.get(row.id);
            return session ? [sessionTile(session, null, row.marks)] : [];
          }
          if (row.kind === "event")
            return [
              {
                kind: "event",
                key: `event:${row.id}`,
                event: row.id,
                // Found by name: the WCA's own, with what matched marked.
                name: row.label,
                note: null,
                marks: row.marks,
              },
            ];
          if (row.kind === "create")
            return [
              {
                kind: "create",
                key: "create",
                name: row.label,
                event: row.event,
              },
            ];
          return [];
        }),
        blocks: [],
      };
    }
    if (place === "new")
      return {
        top: ranked.map(
          ({ id, label }): Tile => ({
            kind: "event",
            key: `event:${id}`,
            event: id,
            name: label,
            note: officialNote(eventInfo(id), words),
            marks: [],
          }),
        ),
        blocks: [],
      };
    if (place === "merge" && merging)
      return {
        top: nodes
          .flatMap((node) =>
            node.kind === "folder" ? node.sessions : [node.session],
          )
          .filter(
            (session) =>
              session.event === merging.event &&
              !session.archived &&
              !merging.ids.includes(session.id),
          )
          .map((session) => sessionTile(session, null)),
        blocks: [],
      };
    if (place === "archive")
      return {
        top: view.sessions
          .filter(({ archived }) => archived)
          .map((session) => sessionTile(session, null)),
        blocks: [],
      };
    return {
      top: (trash ?? []).map(
        (entry): Tile => ({
          kind: "trashed",
          key: `trashed:${entry.kind}:${entry.id}`,
          event:
            entry.kind === "session" ? entry.session.event : entry.solve.event,
          name:
            entry.kind === "session"
              ? entry.session.name
              : formatFileResult(entry.solve),
          note:
            entry.kind === "session"
              ? t.solves(entry.count)
              : entry.sessionName,
          left: t.left(timeLeft(entry.expiresAt - Date.now(), language)),
          entry,
        }),
      ),
      blocks: [],
    };
  }, [
    place,
    searching,
    shownNodes,
    query,
    view.sessions,
    view.folders,
    currentId,
    language,
    createEvent,
    words,
    merging,
    moving,
    nodes,
    trash,
    t,
  ]);

  // The phone's folder cards keep their stored places among the other cards.
  const folded = phone && blocks.length > 0;
  const expanded = folded
    ? blocks.find(({ title }) => title.id === openFolder)
    : undefined;
  const folderOpen = expanded?.title.id ?? null;
  const inside = useMemo(() => expanded?.tiles ?? [], [expanded]);
  const top = useMemo((): Tile[] => {
    if (!folded) return loose;
    const cards = new Map(
      [...loose, ...blocks.map(({ title }) => title)].map((tile) => [
        tile.key,
        tile,
      ]),
    );
    const ordered = shownNodes.flatMap((node) => {
      const item = node.kind === "session" ? node.session : node.folder;
      const tile = cards.get(`${node.kind}:${item.id}`);
      return tile ? [tile] : [];
    });
    return [...ordered, { kind: "add", key: "add", name: t.newSession }];
  }, [loose, folded, blocks, shownNodes, t.newSession]);
  const tiles = useMemo(
    () =>
      folded
        ? [...top, ...inside]
        : [...top, ...blocks.flatMap(({ title, tiles }) => [title, ...tiles])],
    [top, blocks, folded, inside],
  );
  const rows = useMemo(() => {
    if (folded) {
      const rows = layoutRows([{ keys: top.map(({ key }) => key) }], columns);
      const at = rows.findIndex((row) => row.includes(`folder:${folderOpen}`));
      if (at >= 0)
        rows.splice(
          at + 1,
          0,
          ...layoutRows([{ keys: inside.map(({ key }) => key) }], columns),
        );
      return rows;
    }
    return layoutRows(
      [
        { keys: top.map(({ key }) => key) },
        ...blocks.map(({ title, tiles }) => ({
          title: title.key,
          keys: tiles.map(({ key }) => key),
        })),
      ],
      columns,
    );
  }, [top, blocks, columns, folded, folderOpen, inside]);
  const order = useMemo(() => rows.flat(), [rows]);
  const byKey = useMemo(
    () => new Map(tiles.map((tile) => [tile.key, tile])),
    [tiles],
  );

  /** Enter's tile before any arrow: the session open before this one (S, Enter goes
   * back), else the open one; in a search, the first. */
  const defaultKey = (): string | undefined => {
    if (place === "list" && !searching)
      for (const id of [view.previousId, currentId])
        if (id && byKey.has(`session:${id}`)) return `session:${id}`;
    return order[0];
  };
  const selected =
    selectedKey !== null && byKey.has(selectedKey) ? selectedKey : defaultKey();
  const selectedTile = selected ? byKey.get(selected) : undefined;

  // ---- the sheet opens: modal, focus on the tile Enter takes ----
  const [, setShown] = useState(0);
  useLayoutEffect(() => {
    const sheet = dialog.current;
    if (!sheet || sheet.open) return;
    const open = (plate: HTMLElement | null) => {
      if (plate) {
        anchorPopover(sheet, plate, POPOVER_WIDTH);
        setAnchored(true);
      }
      if (typeof sheet.showModal === "function") sheet.showModal();
      else sheet.setAttribute("open", "");
      if (plate) growPopover(sheet);
      if (editing.current) return;
      // A keyboard is at hand: it starts on the tile Enter takes. A touch screen shows
      // no ring; the sheet itself holds focus.
      if (hasKeys()) focusTile.current = true;
      else sheet.focus({ preventScroll: true });
    };
    const wanted = popoverScreen();
    const plate = wanted ? sessionPlate() : null;
    if (plate || !wanted) {
      open(plate);
      return;
    }
    // Opened as the page starts (a link, a test state), before the dock is there: it
    // waits for the plate, unseen, rather than open whole and then jump: the dock comes
    // with the history, which on a busy device takes a second and more.
    let frames = 0;
    let frame = requestAnimationFrame(function wait() {
      const found = sessionPlate();
      if (found || ++frames > 300) {
        open(found);
        setShown((n) => n + 1);
      } else frame = requestAnimationFrame(wait);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  // The window resized: the popover follows its plate.
  useEffect(() => {
    if (!anchored) return;
    const follow = () => {
      const plate = sessionPlate();
      if (plate && dialog.current)
        anchorPopover(dialog.current, plate, POPOVER_WIDTH);
    };
    window.addEventListener("resize", follow);
    return () => window.removeEventListener("resize", follow);
  }, [anchored]);
  // On a phone the timer stays in view behind the sheet, out of focus under a veil.
  useLayoutEffect(() => {
    const sheet = dialog.current;
    if (!sheet || !isTouchPhone()) return;
    return sheetVeil(sheet);
  }, []);
  // Columns follow the grid's width: any list of tiles there says how many.
  useLayoutEffect(() => {
    const whole = grid.current;
    if (!whole) return;
    const measure = () => {
      const list = whole.querySelector(
        '[data-part="switch-tiles"]:not(:empty)',
      );
      if (!list) return;
      const count = getComputedStyle(list)
        .gridTemplateColumns.split(" ")
        .filter(Boolean).length;
      if (count > 0) setColumns(count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(whole);
    return () => observer.disconnect();
  }, []);
  // Keep the pressed card in place when closing would clamp the scroll.
  // Give the space back once the closed grid can hold the scroll on its own.
  useLayoutEffect(() => {
    const sheet = dialog.current;
    const foot = sheet?.querySelector<HTMLElement>(
      '[data-part="switch-places"]',
    );
    if (!phone || !sheet || !foot) return;
    const scroll = folderScroll.current;
    folderScroll.current = 0;
    if (!scroll) return;
    const end = sheet.scrollHeight - sheet.clientHeight;
    if (inside.length || scroll <= end) {
      sheet.scrollTop = scroll;
      return;
    }
    const margin = Number.parseFloat(getComputedStyle(foot).marginBottom);
    foot.style.marginBottom = `${margin + scroll - end}px`;
    sheet.scrollTop = scroll;
    const clear = () => {
      sheet.removeEventListener("scroll", release);
      foot.style.removeProperty("margin-bottom");
    };
    const release = () => {
      if (sheet.scrollTop <= end) clear();
    };
    sheet.addEventListener("scroll", release);
    return clear;
  }, [phone, inside]);
  // Leave the start of the following row in view. Measure in layout coordinates:
  // the sheet can still be rising and the following cards gliding into place.
  useLayoutEffect(() => {
    const sheet = dialog.current;
    const list = grid.current;
    const tiles = list?.querySelector<HTMLElement>(
      '[data-part="switch-band-tiles"]',
    );
    const next = tiles?.parentElement?.nextElementSibling;
    if (!phone || !sheet || !list || !tiles) return;
    if (!(next instanceof HTMLElement)) {
      setAddAway(true);
      return;
    }
    const fit = () => {
      const rows = Math.ceil(inside.length / columns);
      const gap = Number.parseFloat(getComputedStyle(tiles).rowGap);
      const foot = Number.parseFloat(getComputedStyle(sheet).paddingBottom);
      // Keep at least a menu target visible, and a glimpse above the safe area.
      const edge = sheet.clientHeight - Math.max(48, foot + 16);
      const room = tiles.offsetHeight + edge - list.offsetTop - next.offsetTop;
      const shortcut = tiles.querySelector<HTMLElement>(
        '[data-part="switch-add"]',
      );
      const extra =
        addAway && shortcut && inside.length % columns === 0
          ? shortcut.offsetHeight + gap
          : 0;
      const height = Math.floor((room - extra + gap) / rows - gap);
      tiles.style.setProperty("--folder-row", `${Math.max(52, height)}px`);
      if (height < 112) tiles.dataset.fit = height < 76 ? "inline" : "stack";
      else delete tiles.dataset.fit;
      // Base the shortcut on the resting layout. Taking a row away mid-scroll
      // would move every card below it, especially in folders with a full last row.
      const add = list.querySelector<HTMLElement>('li[data-tile="add"]');
      setAddAway(!!add && list.offsetTop + add.offsetTop >= sheet.clientHeight);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [phone, columns, inside, addAway]);
  useEffect(() => {
    const sheet = dialog.current;
    if (phone && inside.length) return;
    const add = grid.current?.querySelector('li[data-tile="add"]');
    if (!sheet || !add || typeof IntersectionObserver === "undefined") {
      setAddAway(false);
      return;
    }
    // Keep the shortcut until the entire New session card is in reach.
    const watch = new IntersectionObserver(
      ([entry]) => setAddAway(entry ? entry.intersectionRatio < 1 : false),
      { root: sheet, threshold: 1 },
    );
    watch.observe(add);
    return () => watch.disconnect();
  });
  const renamingKey = renaming ? `${renaming.kind}:${renaming.id}` : null;
  useLayoutEffect(() => {
    if (renamingKey !== null) renameInput.current?.focus();
  }, [renamingKey]);
  // The keyboard follows the selected tile when the keys moved it.
  useEffect(() => {
    if (renaming) return;
    // Focus left on a tile the selection moved off (the sessions arrived after it), or
    // dropped when its tile went or moved into or out of a folder.
    const active = document.activeElement;
    const stale =
      active?.matches('[data-action="switch-pick"]') &&
      active.closest("[data-key]:not([data-selected])");
    const lost =
      hasKeys() &&
      !menu &&
      !showFind &&
      (active === null ||
        active === document.body ||
        active === dialog.current);
    if (!focusTile.current && !stale && !lost) return;
    focusTile.current = false;
    const button = dialog.current?.querySelector<HTMLElement>(
      '[data-selected] > [data-action="switch-pick"]',
    );
    if (button) {
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: "nearest" });
    } else dialog.current?.focus({ preventScroll: true });
  });
  const showFind =
    place === "move" || (place === "list" && (finding || query !== ""));
  useLayoutEffect(() => {
    // Asked where solves go, a touch screen shows the sessions first, not its keyboard.
    if (moving && !hasKeys()) return;
    if (showFind && document.activeElement !== queryInput.current) {
      const input = queryInput.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      const end = input.value.length;
      input.setSelectionRange(end, end);
    }
    // Only when the find line appears.
  }, [showFind, moving]);
  // A menu stays on screen: moved in from a side, or above its tile near the foot.
  useLayoutEffect(() => {
    if (!menu) return;
    // Its own node, too, is made anew when its card goes to another group.
    const own = () =>
      dialog.current?.querySelector<HTMLElement>('[data-part="switch-menu"]');
    // The card it hangs from; its node may be made anew while the menu is open.
    const host = () =>
      dialog.current?.querySelector<HTMLElement>(
        `[data-key="${CSS.escape(menu.key)}"]`,
      );
    const margin = 8;
    // It lies beside the cards, not in its own: WebKit lays out a grid's item again when
    // something is put into it, and drew the card as wide as the whole grid. In the popover
    // it stands over everything, fixed to the window, so the popover's scrolling edge never
    // cuts it; on the whole sheet it scrolls with the cards. It hangs from its card's `…` and keeps
    // inside the popover's visible box where it can (inside the window always): under
    // the card, else over it, else beside the card on the side with more room, moved
    // up or down as little as it takes. A scroll of the popover moves it with its card;
    // a card scrolled out of sight closes it.
    const sheet = dialog.current;
    const place = () => {
      const [card, element] = [host(), own()];
      if (!sheet || !card || !element) return;
      const at = card.getBoundingClientRect();
      const more =
        card
          .querySelector('[data-action="switch-more"]')
          ?.getBoundingClientRect() ?? at;
      const frame = sheet.getBoundingClientRect();
      if (at.bottom <= frame.top || at.top >= frame.bottom) {
        setMenu(null);
        return;
      }
      // Where the menu's frame begins: the window or the grid.
      element.style.setProperty("--menu-left", "0px");
      element.style.setProperty("--menu-top", "0px");
      // menu-in scales around the centre. Its painted edges move during the
      // entrance, but its centre and full layout size already tell us where
      // it will finish. Reserve that space even on the first frame.
      const painted = element.getBoundingClientRect();
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const size = {
        width,
        height,
        left: painted.left + (painted.width - width) / 2,
        top: painted.top + (painted.height - height) / 2,
      };
      const room = {
        top: Math.max(margin, frame.top + margin),
        bottom: Math.min(innerHeight - margin, frame.bottom - margin),
        left: Math.max(margin, frame.left + margin),
        right: Math.min(innerWidth - margin, frame.right - margin),
      };
      // A popover too small for the menu lends it the window over it, and under it, where
      // the session button stands, only if that is not enough.
      if (room.bottom - room.top < size.height) {
        room.top = margin;
        if (room.bottom - margin < size.height)
          room.bottom = innerHeight - margin;
      }
      const clampX = (x: number) =>
        Math.max(room.left, Math.min(x, room.right - size.width));
      const clampY = (y: number) =>
        Math.max(room.top, Math.min(y, room.bottom - size.height));
      let left = clampX(more.right - size.width);
      let top: number;
      let side: "below" | "above" | "start" | "end" = "below";
      if (at.bottom + 4 + size.height <= room.bottom) top = at.bottom + 4;
      else if (at.top - 4 - size.height >= room.top) {
        top = at.top - 4 - size.height;
        side = "above";
      } else {
        // Beside the card, over its neighbour, so the card's name stays in view;
        // beside the `…` when neither side has the room.
        const before = at.left - 4 - room.left;
        const after = room.right - (at.right + 4);
        side = before >= after ? "start" : "end";
        const fits = Math.max(before, after) >= size.width;
        const from = fits ? at : more;
        left =
          side === "start"
            ? Math.max(room.left, from.left - 4 - size.width)
            : Math.min(from.right + 4, room.right - size.width);
        top = clampY(more.top - 8);
      }
      element.dataset.side = side;
      element.style.setProperty(
        "--menu-left",
        `${Math.round(left - size.left)}px`,
      );
      element.style.setProperty(
        "--menu-top",
        `${Math.round(top - size.top)}px`,
      );
      // Placed again once the card stands.
      const gliding = card.getAnimations();
      if (gliding.length)
        void Promise.all(
          gliding.map((each) => each.finished.catch(() => {})),
        ).then(() => {
          if (live) place();
        });
    };
    let live = true;
    place();
    // The tiles' glide starts in a layout effect after this one, in the same commit:
    // placed again once it has, before anything is painted.
    queueMicrotask(() => {
      if (live) place();
    });
    window.addEventListener("resize", place);
    // On the whole sheet it scrolls with the cards by itself, and is placed again only when
    // its card has moved among them.
    const among = () => {
      const [own, all] = [host(), grid.current].map((each) =>
        each?.getBoundingClientRect(),
      );
      return own && all ? `${own.left - all.left},${own.top - all.top}` : "";
    };
    let stood = among();
    const letGo = holdToAnchor(host, {
      moved: () => {
        const stands = among();
        if (!anchored && stands === stood) return;
        stood = stands;
        place();
      },
      gone: () => setMenu(null),
    });
    return () => {
      live = false;
      letGo();
      window.removeEventListener("resize", place);
    };
  }, [menu, anchored]);
  useEffect(() => {
    if (menu?.page !== "entry") return;
    const id = menu.key.slice("session:".length);
    void app.sessionOptions(id).then((options) => {
      if (options) setEntered({ id, entry: options.entry });
    });
  }, [app, menu]);
  useLayoutEffect(() => {
    if (!menu || !menuByKeys.current) return;
    menuByKeys.current = false;
    // A question for good starts on its Cancel: Enter twice deletes nothing.
    dialog.current
      ?.querySelector<HTMLButtonElement>(
        menu.page === "forever"
          ? '[data-action="switch-forever-cancel"]'
          : '[data-part="switch-menu"] button',
      )
      ?.focus();
  }, [menu]);
  useEffect(() => {
    if (emptying)
      dialog.current
        ?.querySelector<HTMLButtonElement>(
          '[data-action="switch-empty-cancel"]',
        )
        ?.focus();
  }, [emptying]);
  // Once a tile is lifted the finger drags it; the sheet does not scroll under it.
  useEffect(() => {
    const sheet = dialog.current;
    if (!sheet) return;
    const hold = (event: TouchEvent) => {
      if (gesture.current?.lifted) event.preventDefault();
    };
    sheet.addEventListener("touchmove", hold, { passive: false });
    return () => sheet.removeEventListener("touchmove", hold);
  }, []);
  useEffect(
    () => () => {
      if (gesture.current?.timer) clearTimeout(gesture.current.timer);
      cancelAnimationFrame(autoScroll.current);
      clearTimeout(settling.current);
      clearTimeout(noticeTimer.current);
    },
    [],
  );

  // The lifted tile hangs from the pointer from its first frame.
  const lifting = drag !== null;
  useLayoutEffect(() => {
    const press = gesture.current;
    const element = ghost.current;
    if (lifting && press && element) {
      // `translate`, not `transform`: the lift's `scale` would scale a transform's offset
      // too, and the tile would drift from the hand the further it is from the corner.
      element.style.translate = `${press.px - press.dx}px ${press.py - press.dy}px`;
      element.style.width = `${press.width}px`;
    }
  }, [lifting]);

  // ---- motion: tiles that change place glide there from where they were seen ----
  useLayoutEffect(() => {
    const sheet = dialog.current;
    if (!sheet) return;
    const scroll = sheet.scrollTop;
    // Places are read against the sheet, so a sheet still rising or pulled by a finger
    // (feel/sheet.ts) does not read as every tile moving.
    const frame = sheet.getBoundingClientRect();
    const next = new Map<string, { x: number; y: number }>();
    const moving = !reduced();
    for (const li of sheet.querySelectorAll<HTMLElement>(
      '[data-key], [data-part="switch-places"]',
    )) {
      const parent = li.offsetParent;
      if (!(parent instanceof HTMLElement)) continue;
      const box = parent === sheet ? frame : parent.getBoundingClientRect();
      // The footer is offset from the sheet itself. Unlike the grid, the
      // sheet's bounding box does not move when its content scrolls.
      const parentTop = box.top - (parent === sheet ? scroll : 0);
      const at = {
        x: box.left - frame.left + li.offsetLeft,
        y: parentTop - frame.top + li.offsetTop + scroll,
      };
      const key = li.dataset.key ?? "places";
      next.set(key, at);
      if (!moving) continue;
      // The tile let go of flies home once it shows again (while the hand's copy is up
      // it is hidden in its place).
      const land =
        !drag && landing.current?.key === key ? landing.current : null;
      const before = land ?? laidOut.current.get(key);
      if (!before) continue;
      // Its place did not change (a notice, a selection): a glide under way goes on as
      // it was, rather than starting again from where it is seen.
      if (
        !land &&
        Math.abs(before.x - at.x) < 0.5 &&
        Math.abs(before.y - at.y) < 0.5
      )
        continue;
      // Interrupted on its way: start from where it is seen now.
      const seen = li.getBoundingClientRect();
      const drift = land
        ? { x: 0, y: 0 }
        : {
            x: seen.left - box.left - li.offsetLeft,
            y: seen.top - parentTop - li.offsetTop,
          };
      const dx = before.x + drift.x - at.x;
      const dy = before.y + drift.y - at.y;
      // Ended even when it is already home: a glide to the place it was called back from
      // would carry it past this one.
      for (const animation of li.getAnimations()) animation.cancel();
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      // The tile let go of flies over its neighbours: the tiles after it in the page
      // would paint their grounds over it on the way.
      li.animate(
        [
          { transform: `translate(${dx}px, ${dy}px)`, zIndex: land ? 2 : 1 },
          { transform: "translate(0, 0)", zIndex: land ? 2 : 1 },
        ],
        {
          duration: land ? 220 : 200,
          easing: "cubic-bezier(0.23, 1, 0.32, 1)",
        },
      );
    }
    if (!drag) landing.current = null;
    laidOut.current = next;
  });

  // ---- motion: the popover's height follows its cards in one move ----
  const height = useRef<{
    /** What its cards ask for. */
    at: number;
    move?: { from: number; motion: Animation };
  }>({ at: 0 });
  useLayoutEffect(() => {
    const sheet = dialog.current;
    if (!sheet || !anchored) return;
    const { at: before, move } = height.current;
    const seen = move ? sheet.offsetHeight : before;
    const reached = move?.motion.currentTime ?? 0;
    // Read without the move under way: the height asked for now.
    move?.motion.cancel();
    const at = sheet.offsetHeight;
    height.current = { at };
    if (!seen || drag || reduced()) return;
    // Nothing new was asked for: the move under way goes on from where it was.
    const same = move !== undefined && Math.abs(at - before) < 1;
    const from = same ? move.from : seen;
    if (Math.abs(from - at) < 1) return;
    // Its foot stays on the plate, so its top edge is what moves. No scrollbar comes
    // and goes on the way.
    const motion = sheet.animate(
      [
        { height: `${from}px`, overflowY: "hidden" },
        { height: `${at}px`, overflowY: "hidden" },
      ],
      { duration: 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
    if (same) motion.currentTime = reached;
    height.current = { at, move: { from, motion } };
    motion.onfinish = () => {
      if (height.current.move?.motion === motion) height.current = { at };
    };
  });

  // ---- actions ----

  function say(text: string, undo = true) {
    restoreKey.current = null;
    setNotice({ text, undo });
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 6000);
  }
  function changed(work: Promise<unknown>, text = t.moved) {
    void work.then(() => say(text));
  }
  function undo() {
    setNotice(null);
    clearTimeout(noticeTimer.current);
    const back = restoreKey.current;
    restoreKey.current = null;
    void app.undo().then(() => {
      // A delete undone: the tile that came back has the selection again.
      if (back) select(back);
    });
  }
  /** In the popover an undo stands over the find line: what is typed is seen. */
  function seeFind() {
    if (anchored) setNotice(null);
  }
  function clearPicks() {
    anchor.current = null;
    setPicked((now) => (now.size ? new Set() : now));
  }
  function select(key: string | undefined, byKeys = true) {
    if (!key) return;
    setSelectedKey(key);
    if (byKeys) focusTile.current = true;
  }

  function goTo(next: Place) {
    setPlace(next);
    // Another view starts at its top, whatever the cards were scrolled to.
    if (next !== "list" && dialog.current) dialog.current.scrollTop = 0;
    archiveEmptied.current = false;
    setMenu(null);
    setEmptying(false);
    setNotice(null);
    clearPicks();
    setQuery("");
    setFinding(false);
    if (next !== "merge") setMerging(null);
    setSelectedKey(null);
    focusTile.current = true;
  }

  function startRename(kind: "session" | "folder", id: string, name: string) {
    editing.current = true;
    setMenu(null);
    setRenaming({ kind, id, name });
  }
  function endRename() {
    editing.current = false;
    setRenaming(null);
    if (closeAfterRename.current) onClose();
    else focusTile.current = true;
    closeAfterRename.current = false;
  }
  function saveRename(name: string) {
    if (!editing.current || !renaming) return;
    if (renaming.kind === "folder") {
      const before = view.folders.find(({ id }) => id === renaming.id)?.name;
      const clean = cleanName(name, before);
      if (clean) void app.renameFolder(renaming.id, clean);
    } else {
      const before = view.sessions.find(({ id }) => id === renaming.id)?.name;
      const clean = cleanName(name, before);
      if (clean) void app.renameSession(renaming.id, clean);
    }
    endRename();
  }

  async function makeFolder(sessionIds: readonly string[]) {
    const id = await app.groupSessions(sessionIds, t.folder);
    if (id === null) return;
    say(t.folderMade);
    if (phone) setOpenFolder(id);
    setSelectedKey(`folder:${id}`);
    startRename("folder", id, t.folder);
  }

  /** Whether taking these sessions out of the archive, while in it, leaves it empty. */
  function emptyingArchive(ids: readonly string[]) {
    return (
      place === "archive" &&
      view.sessions.every(({ id, archived }) => !archived || ids.includes(id))
    );
  }

  /** The tile after the last of those that go takes the selection, else one before. */
  function selectBeside(ids: readonly string[]) {
    const keys = ids.map((id) => `session:${id}`);
    const after = order.slice(order.indexOf(keys.at(-1) ?? "") + 1);
    const before = order.slice(0, order.indexOf(keys[0] ?? ""));
    const next =
      after.find((key) => key.startsWith("session:") && !keys.includes(key)) ??
      before
        .reverse()
        .find((key) => key.startsWith("session:") && !keys.includes(key));
    if (next) select(next);
  }

  /** What an action on a session is done to: all that are picked when it is one of them,
   * in the order they stand in. */
  function going(id: string): string[] {
    if (!picked.has(id)) return [id];
    const seen = order.flatMap((key) => {
      const tile = byKey.get(key);
      return tile?.kind === "session" && picked.has(tile.id) ? [tile.id] : [];
    });
    // Those a search leaves out of sight are picked all the same: the menu counts them.
    return [...new Set([...seen, ...picked])];
  }
  /** Whether a session's menu acts on others picked with it, and says on how many. */
  const many = (id: string) => picked.size > 1 && picked.has(id);
  const sessionItems = (ids: readonly string[]): LayoutItem[] =>
    ids.map((id) => ({ kind: "session", id }));

  function remove(ids: readonly string[]) {
    if (!ids.length) return;
    if (emptyingArchive(ids)) archiveEmptied.current = true;
    selectBeside(ids);
    clearPicks();
    setMenu(null);
    void app.deleteSessions(ids).then(() => {
      say(t.trashed);
      restoreKey.current = `session:${ids[0]}`;
    });
  }

  function archive(tile: Extract<Tile, { kind: "session" }>) {
    setMenu(null);
    const ids = going(tile.id);
    if (tile.archived && emptyingArchive(ids)) archiveEmptied.current = true;
    selectBeside(ids);
    clearPicks();
    void app.archiveSession(ids, !tile.archived).then(() => {
      say(tile.archived ? t.unarchived : t.archived);
      restoreKey.current = `session:${ids[0]}`;
    });
  }

  function startMerge(tile: { id: string; event: EventId }) {
    setMenu(null);
    const going = picked.has(tile.id) ? picked : new Set([tile.id]);
    const chosen = view.sessions.filter(({ id }) => going.has(id));
    if (chosen.some(({ event }) => event !== tile.event)) {
      say(t.notMerged.event, false);
      return;
    }
    setMerging({
      ids: chosen.map(({ id }) => id),
      names: chosen.map(({ name }) => name),
      event: tile.event,
    });
    goTo("merge");
  }
  function mergeable(tile: { id: string; event: EventId }) {
    const going = picked.has(tile.id) ? picked : new Set([tile.id]);
    return view.sessions.some(
      ({ id, event, archived }) =>
        event === tile.event && !archived && !going.has(id),
    );
  }

  /** Removes trashed entries for good, after their confirm; no undo. */
  function deleteForever(entries: readonly TrashEntry[] | "all") {
    setMenu(null);
    setEmptying(false);
    setTrash((now) =>
      entries === "all"
        ? []
        : (now?.filter((item) => !entries.includes(item)) ?? null),
    );
    void app.purgeTrash(entries).then(() => {
      setTrashRead((n) => n + 1);
      say(t.deletedForever, false);
    });
  }

  function renderTrashMenu(tile: Extract<Tile, { kind: "trashed" }>) {
    if (menu?.key !== tile.key) return null;
    if (menu.page === "forever")
      return (
        <div data-part="switch-menu" role="menu" aria-label={t.deleteForever}>
          <p data-part="switch-menu-question">
            {t.deleteForeverQuestion(tile.name)}
          </p>
          <button
            type="button"
            role="menuitem"
            data-action="switch-forever-confirm"
            onClick={() => deleteForever([tile.entry])}
          >
            {t.deleteForever}
          </button>
          <button
            type="button"
            role="menuitem"
            data-action="switch-forever-cancel"
            onClick={() => {
              setMenu(null);
              focusTile.current = true;
            }}
          >
            {words.cancel}
          </button>
        </div>
      );
    return (
      <div data-part="switch-menu" role="menu">
        <button
          type="button"
          role="menuitem"
          data-action="switch-restore"
          onClick={() => {
            setMenu(null);
            restore(tile);
          }}
        >
          {t.restore}
        </button>
        <button
          type="button"
          role="menuitem"
          data-action="switch-forever"
          onClick={() => {
            menuByKeys.current = true;
            setMenu({ key: tile.key, page: "forever" });
          }}
        >
          {t.deleteForever}
        </button>
      </div>
    );
  }

  function restore(tile: Extract<Tile, { kind: "trashed" }>) {
    const { entry } = tile;
    setTrash((now) => now?.filter((item) => item !== entry) ?? null);
    void app.restoreFromTrash(entry).then(() => {
      setTrashRead((n) => n + 1);
      say(t.restored(tile.name), false);
    });
  }

  function pick(
    tile: Tile | undefined,
    source: "pointer" | "keyboard" = "pointer",
  ) {
    if (!tile || busy.current) return;
    if (place === "merge" && merging) {
      if (tile.kind !== "session") return;
      const { ids } = merging;
      goTo("list");
      setSelectedKey(tile.key);
      void app.mergeSessions(ids, tile.id).then((result) => {
        if ("into" in result) say(t.merged(result.into.name));
        else say(t.notMerged[result.error], false);
      });
      return;
    }
    if (place === "move" && moving) {
      if (tile.kind !== "session" && tile.kind !== "create") return;
      busy.current = true;
      onClose(source);
      moving.onPick(tile.kind === "session" ? tile.id : { name: tile.name });
      return;
    }
    switch (tile.kind) {
      case "folder":
        if (phone) {
          toggleFolder(tile.id);
          return;
        }
        // A title has one thing to press for: its name.
        setSelectedKey(tile.key);
        startRename("folder", tile.id, tile.name);
        return;
      case "add":
        goTo("new");
        return;
      case "trashed":
        restore(tile);
        return;
      case "event":
        if (place === "new") {
          // A puzzle picked for a new session: the session is made, last, and opened at
          // once, back on the timer; it is renamed later from its tile like any other.
          busy.current = true;
          onClose(source);
          void app.createSession(tile.name, tile.event).then((id) => {
            if (id) return app.selectSession(id);
          });
          return;
        }
        busy.current = true;
        onClose(source);
        void app.openEvent(tile.event, eventInfo(tile.event).label);
        return;
      case "create":
        busy.current = true;
        onClose(source);
        void app.newSession(tile.name, tile.event);
        return;
      case "session":
        busy.current = true;
        onClose(source);
        if (tile.id !== currentId) void app.selectSession(tile.id);
        return;
    }
  }

  function toggleFolder(id: string) {
    // Keep the free space above a short grid when it grows, and vice versa.
    if (grid.current) {
      folderScroll.current = dialog.current?.scrollTop ?? 0;
      if (folderOpen === id) setAddAway(false);
      grid.current.style.setProperty(
        "--folder-start",
        getComputedStyle(grid.current).marginTop,
      );
    }
    setOpenFolder((now) => (now === id ? null : id));
    select(`folder:${id}`, false);
  }

  /** Whether Back leaves the sheet: nothing stands over its cards, and they are all. */
  const leaves = () =>
    !drag &&
    !menu &&
    picked.size === 0 &&
    !query &&
    !finding &&
    !folderOpen &&
    (place === "list" || place === "move");
  function back() {
    if (drag) {
      swallowClick.current = true;
      endGesture();
    } else if (menu) {
      setMenu(null);
      focusTile.current = true;
    } else if (picked.size && !query) clearPicks();
    else if (query || finding) {
      setQuery("");
      setFinding(false);
      if (beforeFind.current) setSelectedKey(beforeFind.current);
      beforeFind.current = null;
      focusTile.current = true;
    } else if (place !== "list" && place !== "move") goTo("list");
    else if (folderOpen) toggleFolder(folderOpen);
    else onClose();
  }

  /** The session tiles from one key to another as laid out, both in. */
  function span(from: string, to: string): string[] {
    const a = order.indexOf(from);
    const b = order.indexOf(to);
    if (a < 0 || b < 0) return [];
    return order.slice(Math.min(a, b), Math.max(a, b) + 1).flatMap((key) => {
      const tile = byKey.get(key);
      return tile?.kind === "session" ? [tile.id] : [];
    });
  }
  function extendPick(direction: GridKey) {
    if (!selected) return;
    const next = rowStep(rows, selected, direction);
    if (!next) return;
    select(next);
    const from =
      anchor.current ?? (selectedTile?.kind === "session" ? selected : null);
    if (from === null) return;
    anchor.current = from;
    setPicked(new Set(span(from, next)));
  }
  function pickByClick(
    tile: Extract<Tile, { kind: "session" }>,
    range: boolean,
  ) {
    setSelectedKey(tile.key);
    setMenu(null);
    if (range && anchor.current) {
      setPicked(new Set(span(anchor.current, tile.key)));
      return;
    }
    anchor.current = tile.key;
    setPicked((now) => {
      const next = new Set(now);
      if (next.has(tile.id)) next.delete(tile.id);
      else next.add(tile.id);
      return next;
    });
  }

  // ---- dragging: a mouse lifts a tile once it moves, a finger after a long press ----

  const arranging = place === "list" && !searching;

  function endGesture() {
    clearTimeout(settling.current);
    if (gesture.current?.timer) clearTimeout(gesture.current.timer);
    gesture.current = null;
    cancelAnimationFrame(autoScroll.current);
    autoScroll.current = 0;
    setDrag(null);
  }
  // Let go: the popover takes the height its cards ask for again.
  useLayoutEffect(() => {
    if (!lifting) dialog.current?.style.removeProperty("height");
  }, [lifting]);

  /** The room a tile stands in, against the grid, so a scroll does not move it. */
  function homeBox(key: string): Drag["home"]["box"] {
    const whole = grid.current;
    const li = whole?.querySelector<HTMLElement>(
      `[data-key="${CSS.escape(key)}"]`,
    );
    if (!whole || !li) return null;
    const box = li.getBoundingClientRect();
    const frame = whole.getBoundingClientRect();
    return {
      left: box.left - frame.left,
      top: box.top - frame.top,
      right: box.right - frame.left,
      bottom: box.bottom - frame.top,
    };
  }

  function lift(press: Gesture) {
    press.lifted = true;
    aimed.current = null;
    scrolledTo.current = dialog.current?.scrollTop ?? 0;
    setMenu(null);
    setSelectedKey(press.tile.key);
    const parent = parentOf(nodes, itemOf(press.tile)) ?? null;
    const item = itemOf(press.tile);
    const index = amongIds(nodes, item, parent).indexOf(item.id);
    // Held still in height while something is carried: a row that goes or comes scrolls
    // inside, where the popover would otherwise move everything under the hand.
    const sheet = dialog.current;
    if (sheet && anchored) sheet.style.height = `${sheet.offsetHeight}px`;
    setDrag({
      key: press.tile.key,
      item: itemOf(press.tile),
      home: { place: { parent, index }, box: homeBox(press.tile.key) },
      place: { parent, index },
      target: null,
    });
    haptic("lift");
    cancelAnimationFrame(autoScroll.current);
    autoScroll.current = requestAnimationFrame(() => handlers.current.scroll());
  }

  /**
   * Near the sheet's top, or just above the trash at its foot, the grid scrolls under the
   * held tile, faster the deeper the pointer goes into that edge, while the hand stays
   * still; what lies under the pointer is read again as the tiles pass.
   */
  function scrollStep() {
    const press = gesture.current;
    const sheet = dialog.current;
    if (!press?.lifted || !sheet) {
      autoScroll.current = 0;
      return;
    }
    // The cards moved under a hand at rest: a row that went took the scroll with it.
    if (sheet.scrollTop !== scrolledTo.current) {
      scrolledTo.current = sheet.scrollTop;
      retarget(press.px, press.py);
    }
    const zone = 72;
    const edge = sheet.getBoundingClientRect();
    const floor =
      trashTarget.current?.getBoundingClientRect().top ?? edge.bottom;
    const up = edge.top + zone - press.py;
    const down = press.py - (floor - zone);
    const speed = (depth: number) => Math.ceil(Math.min(1, depth / zone) * 14);
    const step =
      up > 0 ? -speed(up) : down > 0 && press.py < floor ? speed(down) : 0;
    if (step) {
      const before = sheet.scrollTop;
      sheet.scrollTop += step;
      if (sheet.scrollTop !== before) retarget(press.px, press.py);
    }
    autoScroll.current = requestAnimationFrame(() => handlers.current.scroll());
  }

  /** What lies under the pointer, read again: the place the tiles make room at. */
  function retarget(x: number, y: number) {
    if (!drag) return;
    const target = targetAt(x, y, drag);
    aimed.current = target;
    setDrag((now) => {
      if (!now) return now;
      const place = placeOf(target, x, y, now);
      const same =
        JSON.stringify(target) === JSON.stringify(now.target) &&
        JSON.stringify(place) === JSON.stringify(now.place);
      return same ? now : { ...now, target, place };
    });
  }

  /** Where the tiles make room for what lies under the pointer: its own place again once
   * it is out of the sheet, where a drop changes nothing. */
  function placeOf(target: Target | null, x: number, y: number, now: Drag) {
    if (target?.kind === "place")
      return { parent: target.parent, index: target.index };
    const edge = dialog.current?.getBoundingClientRect();
    const out =
      target === null &&
      edge !== undefined &&
      (x < edge.left || x > edge.right || y < edge.top || y > edge.bottom);
    return out ? now.home.place : now.place;
  }

  function moveGhost(x: number, y: number) {
    const press = gesture.current;
    const element = ghost.current;
    if (!press || !element) return;
    element.style.translate = `${x - press.dx}px ${y - press.dy}px`;
  }

  /** What lies under the pointer: a tile's middle, one of its sides, the trash. */
  function targetAt(x: number, y: number, current: Drag): Target | null {
    const bin = trashTarget.current?.getBoundingClientRect();
    if (
      bin &&
      current.item.kind === "session" &&
      x >= bin.left &&
      x <= bin.right &&
      y >= bin.top &&
      y <= bin.bottom
    )
      return { kind: "trash" };
    const whole = grid.current;
    if (!whole) return null;
    const { item } = current;
    // Where a part stands at rest: a glide under way moves only what is seen of it.
    const restOf = (element: HTMLElement) => {
      const box = element.offsetParent?.getBoundingClientRect();
      const top = (box?.top ?? 0) + element.offsetTop;
      const left = (box?.left ?? 0) + element.offsetLeft;
      return {
        left,
        top,
        right: left + element.offsetWidth,
        bottom: top + element.offsetHeight,
        height: element.offsetHeight,
        width: element.offsetWidth,
      };
    };
    const holds = (box: ReturnType<typeof restOf>) =>
      x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    const groups = [
      ...whole.querySelectorAll<HTMLElement>(
        folded ? 'li[data-tile="folder"]' : '[data-part="switch-block"]',
      ),
    ].map((block) => ({ id: block.dataset.id ?? "", box: restOf(block) }));

    if (item.kind === "folder") {
      if (folded) {
        const over = groups.find(({ box }) => holds(box));
        if (!over) return null;
        return { kind: "place", parent: null, index: groups.indexOf(over) };
      }
      // Among the other groups, by their middles as they would stand without this one: a
      // place then does not depend on where the held one is shown, tall or short.
      const from = groups[0]?.box.top ?? 0;
      const gap =
        groups[0] && groups[1] ? groups[1].box.top - groups[0].box.bottom : 0;
      let top = from;
      let index = 0;
      for (const { id, box } of groups) {
        if (id === item.id) continue;
        if (y > top + box.height / 2) index++;
        top += box.height + gap;
      }
      return { kind: "place", parent: null, index };
    }

    // Back over the room it left: it is put back, whichever card has moved there meanwhile.
    const { box: left, place: home } = current.home;
    if (left) {
      const frame = whole.getBoundingClientRect();
      if (
        x >= frame.left + left.left &&
        x <= frame.left + left.right &&
        y >= frame.top + left.top &&
        y <= frame.top + left.bottom
      )
        return { kind: "place", ...home };
    }

    const others = (home: string | null) =>
      sessionIdsIn(shownNodes, home).filter((id) => id !== item.id);
    for (const element of whole.querySelectorAll<HTMLElement>(
      '[data-tile="session"]',
    )) {
      const box = restOf(element);
      if (!holds(box)) continue;
      const key = element.dataset.key ?? "";
      if (key === current.key) return placeTarget(current);
      const tile = byKey.get(key);
      if (tile?.kind !== "session") return null;
      const across = (x - box.left) / box.width;
      const down = (y - box.top) / box.height;
      // Onto a session outside any group: its picture and words, short of its edges. In a
      // group there is no group to make: every place on a card is before or after it.
      const onto =
        tile.parent === null &&
        x > box.left + 6 &&
        across < 0.7 &&
        down > 0.2 &&
        down < 0.8;
      if (onto) return { kind: "on", key };
      const after =
        tile.parent === null ? across > 0.7 || down >= 0.8 : across > 0.5;
      return {
        kind: "place",
        parent: tile.parent,
        index: others(tile.parent).indexOf(tile.id) + (after ? 1 : 0),
      };
    }
    // Between the cards: a group's own ground takes it, first by the title, else last;
    // above the groups, or where there are none, it stands outside them.
    const over = groups.find(({ box }) => holds(box));
    if (over) {
      const title = whole.querySelector<HTMLElement>(
        `[data-key="folder:${CSS.escape(over.id)}"]`,
      );
      const first = title !== null && y <= restOf(title).bottom;
      return {
        kind: "place",
        parent: over.id,
        index: first ? 0 : others(over.id).length,
      };
    }
    const band = whole.querySelector<HTMLElement>('[data-part="switch-band"]');
    if (folderOpen && band && holds(restOf(band)))
      return {
        kind: "place",
        parent: folderOpen,
        index: others(folderOpen).length,
      };
    const area = restOf(whole);
    if (x < area.left || x > area.right) return null;
    const [first] = groups;
    if (first ? y < first.box.top : y > area.top)
      return { kind: "place", parent: null, index: others(null).length };
    return null;
  }
  const placeTarget = (current: Drag): Target | null =>
    current.place ? { kind: "place", ...current.place } : null;

  function onPointerDown(tile: Movable, down: PointerEvent<HTMLButtonElement>) {
    if (down.button !== 0 || renaming) return;
    // Where tiles do not move (the archive), a long touch still opens the tile's menu:
    // it is the only way to Unarchive by touch.
    const menuOnly = !arranging;
    if (menuOnly && (down.pointerType === "mouse" || choosing || searching))
      return;
    if (down.shiftKey || mod(down)) return;
    swallowClick.current = false;
    endGesture();
    const box = down.currentTarget.getBoundingClientRect();
    const press: Gesture = {
      pointerId: down.pointerId,
      touch: down.pointerType !== "mouse",
      x: down.clientX,
      y: down.clientY,
      dx: down.clientX - box.left,
      dy: down.clientY - box.top,
      width: box.width,
      tile,
      px: down.clientX,
      py: down.clientY,
      lifted: false,
      moved: false,
    };
    gesture.current = press;
    // The page follows the pointer: the tile's own node may move while others make room.
    const move = (event: globalThis.PointerEvent) =>
      handlers.current.move(event);
    const up = (event: globalThis.PointerEvent) => {
      handlers.current.up(event);
      stop();
    };
    const cancel = () => {
      handlers.current.cancel();
      stop();
    };
    // A finger's own events come to the node it came down on, wherever that is; carried
    // into another list the card is made anew there and its old node leaves the page. So
    // they are heard on the node itself: the drag goes on, and the browser is still told
    // not to scroll with it.
    const node = down.currentTarget;
    /** The pointer given up: with its node gone from the page the touch itself decides. */
    const lost = () => {
      if (press.touch && press.lifted && !node.isConnected) return;
      cancel();
    };
    const held = (event: TouchEvent) => {
      if (!press.lifted || gesture.current !== press) return;
      event.preventDefault();
      if (node.isConnected) return;
      const [finger] = event.changedTouches;
      if (event.type === "touchmove" && finger)
        handlers.current.move({
          pointerId: press.pointerId,
          clientX: finger.clientX,
          clientY: finger.clientY,
        });
      else if (event.type === "touchend") {
        handlers.current.up(press);
        stop();
      } else if (event.type === "touchcancel") cancel();
    };
    if (press.touch)
      for (const type of ["touchmove", "touchend", "touchcancel"] as const)
        node.addEventListener(type, held, { passive: false });
    const stop = () => {
      for (const type of ["touchmove", "touchend", "touchcancel"] as const)
        node.removeEventListener(type, held);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", lost);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", lost);
    if (press.touch)
      press.timer = setTimeout(() => {
        if (gesture.current !== press || press.moved) return;
        if (!menuOnly) {
          lift(press);
          return;
        }
        // The release that follows must not open the session.
        gesture.current = null;
        swallowClick.current = true;
        setSelectedKey(tile.key);
        setMenu({ key: tile.key, page: "main" });
        haptic("lift");
      }, 450);
  }

  function onPointerMove(move: {
    pointerId: number;
    clientX: number;
    clientY: number;
  }) {
    const press = gesture.current;
    if (!press || press.pointerId !== move.pointerId) return;
    const far = Math.hypot(move.clientX - press.x, move.clientY - press.y);
    if (!press.lifted) {
      if (far > (press.touch ? 8 : 4)) {
        press.moved = true;
        if (press.touch) {
          if (press.timer) clearTimeout(press.timer);
          gesture.current = null;
        } else lift(press);
      }
      if (!press.lifted) return;
    }
    press.moved = press.moved || far > 4;
    press.px = move.clientX;
    press.py = move.clientY;
    moveGhost(move.clientX, move.clientY);
    // What the hand only passes over makes no room: the card it is going to would run from
    // it. Room is made once the hand rests for a moment.
    clearTimeout(settling.current);
    settling.current = undefined;
    const now = drag;
    const next = now && targetAt(move.clientX, move.clientY, now);
    if (
      now &&
      next?.kind === "place" &&
      now.item.kind === "session" &&
      (next.parent !== now.place?.parent || next.index !== now.place.index)
    ) {
      settling.current = setTimeout(() => {
        settling.current = undefined;
        handlers.current.settle(press.px, press.py);
      }, SETTLE_MS);
      return;
    }
    retarget(move.clientX, move.clientY);
  }

  function onPointerUp(up: { pointerId: number }) {
    const press = gesture.current;
    if (!press || press.pointerId !== up.pointerId) return;
    if (press.timer) clearTimeout(press.timer);
    const waits = settling.current !== undefined;
    clearTimeout(settling.current);
    settling.current = undefined;
    if (!press.lifted) {
      gesture.current = null;
      return;
    }
    swallowClick.current = true;
    // Where the hand is, though no room is made there yet; once it is, what is shown: a
    // card that made room may have come under the hand, and nobody aimed at it.
    const target =
      drag && ((!waits && aimed.current) || targetAt(press.px, press.py, drag));
    const now = drag && {
      ...drag,
      target,
      place: placeOf(target, press.px, press.py, drag),
    };
    const seen = ghost.current?.getBoundingClientRect();
    gesture.current = null;
    cancelAnimationFrame(autoScroll.current);
    autoScroll.current = 0;
    if (!press.moved || !now) {
      // A long press without a drag: the tile's menu.
      setDrag(null);
      setMenu({ key: press.tile.key, page: "main" });
      return;
    }
    const item = now.item;
    const ids = item.kind === "session" ? going(item.id) : [];
    const finish = () => setDrag(null);
    if (target?.kind === "trash") {
      finish();
      remove(ids);
      return;
    }
    if (target?.kind === "on") {
      const onto = byKey.get(target.key);
      finish();
      if (onto?.kind === "session") {
        clearPicks();
        void makeFolder([onto.id, ...ids.filter((id) => id !== onto.id)]);
      }
      return;
    }
    // Several picked go together, before the first card after the place that stays.
    const together =
      now.place && ids.length > 1
        ? {
            parent: now.place.parent,
            before:
              sessionIdsIn(nodes, now.place.parent)
                .filter((id) => id !== item.id)
                .slice(now.place.index)
                .find((id) => !ids.includes(id)) ?? null,
          }
        : null;
    const goal =
      together ??
      (now.place
        ? placeAt(nodes, item, now.place.parent, now.place.index)
        : null);
    if (seen) {
      const sheet = dialog.current;
      const frame = sheet?.getBoundingClientRect();
      landing.current = {
        key: now.key,
        x: seen.left - (frame?.left ?? 0),
        y: seen.top - (frame?.top ?? 0) + (sheet?.scrollTop ?? 0),
      };
    }
    if (!goal) {
      finish();
      return;
    }
    if (phone && goal.parent) setOpenFolder(goal.parent);
    // The tiles keep the new order until the stored one arrives.
    if (ids.length > 1) clearPicks();
    void app.placeItem(ids.length ? sessionItems(ids) : item, goal).then(() => {
      finish();
      say(t.moved);
    });
  }

  const handlers = useRef({
    move: onPointerMove,
    up: onPointerUp,
    cancel: endGesture,
    // The auto-scroll's frames read this render's tiles, not those of the lift.
    scroll: scrollStep,
    settle: retarget,
  });
  handlers.current = {
    move: onPointerMove,
    up: onPointerUp,
    cancel: endGesture,
    scroll: scrollStep,
    settle: retarget,
  };

  // ---- keys ----

  function onKeys(event: KeyboardEvent) {
    // Tab stays in the sheet: past its last control it comes round to `Timer`, the first,
    // instead of dropping out behind it.
    // Option-Tab includes buttons in Safari.
    if (event.key === "Tab" && !event.ctrlKey && !event.metaKey) {
      const sheet = dialog.current;
      const stops = sheet
        ? [
            ...sheet.querySelectorAll<HTMLElement>(
              'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
            ),
          ].filter(
            (element) =>
              element.tabIndex >= 0 &&
              !(element as HTMLButtonElement).disabled &&
              element.getClientRects().length > 0 &&
              element !== sheet,
          )
        : [];
      const first = stops[0];
      const last = stops.at(-1);
      const at = document.activeElement;
      if (first && last) {
        if (
          !event.shiftKey &&
          (at === last || !stops.includes(at as HTMLElement))
        ) {
          event.preventDefault();
          first.focus();
          return;
        }
        if (event.shiftKey && (at === first || at === sheet)) {
          event.preventDefault();
          last.focus();
          return;
        }
      }
      // Otherwise Tab goes on: on the New session tile it steps the event.
    }
    if (renaming || event.defaultPrevented || event.nativeEvent.isComposing)
      return;
    const inQuery = event.target === queryInput.current;
    const typingText =
      inQuery && event.key.length === 1 && !event.metaKey && !event.ctrlKey;
    const editingQuery = inQuery && query !== "";
    const key = (id: string) =>
      !typingText && actionKey(view.keymap, id, event);
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    // WebKit otherwise goes back in history from a button, closing the sheet.
    // Outside a field only the card action below may use Backspace.
    if (!inQuery && event.key === "Backspace") handled();
    if (key("sheet.close")) {
      handled();
      if (!event.repeat) back();
      return;
    }
    const actions =
      event.target instanceof Element
        ? event.target.closest('[data-part="switch-menu"]')
        : null;
    if (actions) {
      const step = key("sheet-menu.previous")
        ? -1
        : key("sheet-menu.next")
          ? 1
          : undefined;
      if (step !== undefined) {
        handled();
        const buttons = [...actions.querySelectorAll("button")];
        const at = buttons.indexOf(event.target as HTMLButtonElement);
        buttons[(at + step + buttons.length) % buttons.length]?.focus();
        return;
      }
      return;
    }
    const tile = selectedTile;
    // Delete reaches the highlighted session only from a session card or the grid
    // itself, never from Close, a footer control, the find line or a menu.
    const onCard = (target: EventTarget) =>
      target instanceof Element &&
      (target.matches('[data-part="switch-grid"]') ||
        (target.closest('[data-part="switch-grid"]') !== null &&
          target.closest('li[data-tile="session"]') !== null));
    const go = (direction: GridKey) => {
      handled();
      if (!selected) return select(order[0]);
      select(rowStep(rows, selected, direction));
    };
    const moveBy = (step: "left" | "right" | "up" | "down") => {
      handled();
      if (!movable(tile)) return;
      const place = gridMove(nodes, itemOf(tile), step, columns);
      focusTile.current = true;
      if (phone && place?.parent) setOpenFolder(place.parent);
      if (place) changed(app.placeItem(itemOf(tile), place));
    };
    if (
      key("sheet.menu") &&
      (movable(tile) || tile?.kind === "trashed") &&
      !choosing
    ) {
      handled();
      menuByKeys.current = true;
      setMenu({ key: tile.key, page: "main" });
    } else if (arranging && !editingQuery && key("sheet.moveUp")) moveBy("up");
    else if (arranging && !editingQuery && key("sheet.moveDown"))
      moveBy("down");
    else if (arranging && !editingQuery && key("sheet.moveLeft"))
      moveBy("left");
    else if (arranging && !editingQuery && key("sheet.moveRight"))
      moveBy("right");
    else if (
      (place === "list" || place === "archive") &&
      (key("sheet.selectPrevious") ||
        key("sheet.selectNext") ||
        (!editingQuery &&
          (key("sheet.selectLeft") || key("sheet.selectRight"))))
    ) {
      handled();
      extendPick(
        key("sheet.selectPrevious")
          ? "up"
          : key("sheet.selectNext")
            ? "down"
            : key("sheet.selectLeft")
              ? "left"
              : "right",
      );
    } else if (key("sheet.previous")) go("up");
    else if (key("sheet.next")) go("down");
    else if (!editingQuery && key("sheet.collapse")) go("left");
    else if (!editingQuery && key("sheet.expand")) go("right");
    else if (key("sheet.pick")) {
      // The focused close, footer or folder control takes its own activation.
      if (
        event.target instanceof HTMLButtonElement &&
        !event.target.matches('[data-action="switch-pick"]')
      )
        return;
      handled();
      pick(tile, "keyboard");
    } else if (
      (key("sheet.eventNext") || key("sheet.eventPrevious")) &&
      tile?.kind === "create"
    ) {
      handled();
      setCreateEvent((now) =>
        nextEvent(now, key("sheet.eventPrevious") ? -1 : 1),
      );
    } else if (
      key("sheet.archive") &&
      !editingQuery &&
      tile?.kind === "session" &&
      !choosing
    ) {
      handled();
      archive(tile);
    } else if (
      key("sheet.delete") &&
      onCard(event.target) &&
      (place === "list" || place === "archive") &&
      tile?.kind === "session"
    ) {
      handled();
      remove(going(tile.id));
    } else if (key("sheet.rename") && movable(tile) && !choosing) {
      handled();
      startRename(tile.kind, tile.id, tile.name);
    } else if (key("sheet.group") && arranging && tile?.kind === "session") {
      handled();
      void makeFolder(picked.size ? [...picked] : [tile.id]);
    } else if (key("sheet.undo") && !editingQuery && !choosing) {
      handled();
      undo();
    } else if (
      !inQuery &&
      place === "list" &&
      event.key.length === 1 &&
      event.key !== " " &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      // Typing anywhere finds: the letter starts the find line.
      handled();
      beforeFind.current = selected ?? null;
      seeFind();
      setQuery(event.key);
      setSelectedKey(null);
      setMenu(null);
    }
  }

  // ---- drawing ----

  const liveCount = view.sessions.filter(({ archived }) => !archived).length;
  const archivedCount = view.sessions.filter(
    ({ id, archived }) => archived && id !== currentId,
  ).length;
  // The archive's last session deleted or brought back there: an empty archive is no
  // place to stay. The list comes back with the notice (and its Undo) still standing.
  // Only then: an archive that is empty because the history has not loaded yet (a sheet
  // opened in it at once) waits for it.
  const archiveEmpty =
    place === "archive" && !view.sessions.some(({ archived }) => archived);
  useEffect(() => {
    if (!archiveEmpty || !archiveEmptied.current) return;
    archiveEmptied.current = false;
    setPlace("list");
    setMenu(null);
    setSelectedKey(null);
    focusTile.current = true;
  }, [archiveEmpty]);
  const dragged = drag ? byKey.get(drag.key) : undefined;

  function tileLabel(tile: Tile): string {
    switch (tile.kind) {
      case "add":
        return t.newSession;
      case "folder":
        return t.folderTile(tile.name, tile.count);
      case "create":
        return `${t.create(tile.name)}, ${eventInfo(tile.event).label}`;
      case "trashed":
      case "session": {
        const name = tile.name;
        if (tile.kind === "trashed")
          return `${name}, ${tile.note}, ${tile.left}. ${t.restore}`;
        const archived =
          tile.archived && place === "list" ? t.archivedMark : null;
        // A session named after its puzzle says it once, not "3×3, 3×3".
        const puzzle = eventInfo(tile.event).label;
        // A card says its count of solves, after the name.
        const count = solveCount(tile);
        const said = count !== null ? [count] : [];
        return [name, archived, ...said, puzzle === tile.name ? null : puzzle]
          .filter(Boolean)
          .join(", ");
      }
      case "event":
        return place === "new"
          ? [
              tile.name,
              // `Clock, Clock` says the name twice: the WCA's name only where it differs.
              eventOfficialName(tile.event, language) === tile.name
                ? null
                : eventOfficialName(tile.event, language),
              tile.note,
            ]
              .filter(Boolean)
              .join(", ")
          : `${t.create(tile.name)}`;
    }
  }

  function picture(tile: Tile): ReactNode {
    if (tile.kind === "folder")
      return <FolderGlyph events={tile.events} faces={faces} />;
    if (tile.kind === "add")
      return (
        <svg
          width="24"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    if (tile.kind === "create") return <span data-part="tile-plus">+</span>;
    return <PuzzleGlyph event={tile.event} faces={faces} />;
  }

  /** A card's menu, put into the grid beside the cards; its keys and presses are the card's. */
  const beside = (menu: ReactNode) =>
    menu && grid.current ? createPortal(menu, grid.current) : null;
  function renderMenu(tile: Movable) {
    if (menu?.key !== tile.key) return null;
    if (menu.page === "move" && tile.kind === "session") {
      const choices = moveTo(nodes, itemOf(tile));
      return (
        <div data-part="switch-menu" role="menu">
          {choices.map((choice) => (
            <button
              key={choice.kind === "folder" ? choice.id : choice.kind}
              type="button"
              role="menuitem"
              data-action={
                choice.kind === "new"
                  ? "switch-group"
                  : choice.kind === "out"
                    ? "switch-out"
                    : "switch-join"
              }
              onClick={() => {
                const ids = going(tile.id);
                setMenu(null);
                clearPicks();
                focusTile.current = true;
                if (phone && choice.kind === "folder") setOpenFolder(choice.id);
                if (choice.kind === "new") void makeFolder(ids);
                else
                  changed(
                    app.placeItem(
                      sessionItems(ids),
                      choice.kind === "out"
                        ? choice.place
                        : { parent: choice.id, before: null },
                    ),
                  );
              }}
            >
              {choice.kind === "new"
                ? t.newFolder
                : choice.kind === "out"
                  ? t.moveOut
                  : choice.name}
            </button>
          ))}
        </div>
      );
    }
    if (menu.page === "entry" && tile.kind === "session")
      return (
        <div data-part="switch-menu" role="menu" aria-label={t.entry}>
          {(["timer", "typing"] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              role="menuitemradio"
              aria-checked={entered?.id === tile.id && entered.entry === entry}
              data-action="switch-entry-choice"
              data-entry={entry}
              onClick={() => {
                setEntered({ id: tile.id, entry });
                void app.setSessionOption(tile.id, "entry", entry);
              }}
            >
              {entry === "timer" ? words.timer : words.entry.typing}
            </button>
          ))}
        </div>
      );
    // The menu of several picked sessions has what is done to all of them, and nothing that
    // would be done to the one card it was opened on.
    const several = many(tile.id);
    return (
      <div data-part="switch-menu" role="menu">
        {!several && (
          <button
            type="button"
            role="menuitem"
            data-action="switch-rename"
            onClick={() => startRename(tile.kind, tile.id, tile.name)}
          >
            {t.rename}
          </button>
        )}
        {tile.kind === "session" && place === "list" && (
          <button
            type="button"
            role="menuitem"
            data-action="switch-move"
            onClick={() => {
              menuByKeys.current = true;
              setMenu({ key: tile.key, page: "move" });
            }}
          >
            {several ? t.movePicked(picked.size) : t.moveTo}
          </button>
        )}
        {tile.kind === "session" && mergeable(tile) && (
          <button
            type="button"
            role="menuitem"
            data-action="switch-merge"
            onClick={() => startMerge(tile)}
          >
            {several ? t.mergePicked(picked.size) : t.merge}
          </button>
        )}
        {tile.kind === "session" && !several && <hr />}
        {tile.kind === "session" &&
          !several &&
          place === "list" &&
          tile.event === "333" &&
          onScrambles && (
            <button
              type="button"
              role="menuitem"
              data-action="switch-scrambles"
              onClick={() => {
                onScrambles(tile.id);
              }}
            >
              {t.scrambles}
            </button>
          )}
        {tile.kind === "session" &&
          !several &&
          place === "list" &&
          eventInfo(tile.event).kind === "time" && (
            <button
              type="button"
              role="menuitem"
              data-action="switch-entry"
              onClick={() => {
                menuByKeys.current = true;
                setMenu({ key: tile.key, page: "entry" });
              }}
            >
              {t.entry}
            </button>
          )}
        {tile.kind === "session" && !several && (
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={!view.keptOut.has(tile.id)}
            data-action="switch-records"
            onClick={() => void app.setCountsForRecords(tile.id)}
          >
            {t.records}
          </button>
        )}
        {tile.kind === "folder" && (
          <button
            type="button"
            role="menuitem"
            data-action="switch-ungroup"
            onClick={() => {
              setMenu(null);
              focusTile.current = true;
              changed(app.ungroupFolder(tile.id));
            }}
          >
            {t.ungroup}
          </button>
        )}
        {tile.kind === "session" &&
          (!several || place === "list" || mergeable(tile)) && <hr />}
        {tile.kind === "session" && (
          <button
            type="button"
            role="menuitem"
            data-action={tile.archived ? "switch-unarchive" : "switch-archive"}
            onClick={() => archive(tile)}
          >
            {several
              ? t.archivePicked(picked.size, tile.archived)
              : tile.archived
                ? t.unarchive
                : t.archive}
          </button>
        )}
        {tile.kind === "session" && (
          <button
            type="button"
            role="menuitem"
            data-action="switch-delete"
            onClick={() => remove(going(tile.id))}
          >
            {several ? t.deletePicked(picked.size) : t.delete}
          </button>
        )}
      </div>
    );
  }

  /** A session card's count of solves (owner, 2026-12-12: nothing else on a card). The
   * line stands empty while it is read, so the cards keep their height. */
  function solveCount(tile: Extract<Tile, { kind: "session" }>) {
    return counts ? t.solves(counts.get(tile.id) ?? 0) : null;
  }
  function cardFigures(tile: Extract<Tile, { kind: "session" }>) {
    const count = solveCount(tile);
    return (
      <span data-part="switch-figures">
        {count !== null ? (
          <span data-part="switch-figure">{count}</span>
        ) : (
          "\u00a0"
        )}
      </span>
    );
  }

  function renderTile(tile: Tile) {
    const isSelected = tile.key === selected;
    const isCurrent = tile.kind === "session" && tile.id === currentId;
    const holdsCurrent =
      phone && tile.kind === "folder" && current?.folderId === tile.id;
    const common = {
      "data-key": tile.key,
      "data-tile": tile.kind,
      "data-id":
        tile.kind === "session" || tile.kind === "folder" ? tile.id : undefined,
      "data-event":
        "event" in tile ? (tile as { event: EventId }).event : undefined,
      "data-selected": isSelected || undefined,
      "data-current": isCurrent || holdsCurrent || undefined,
    };
    // A group's title heads its sessions' list; every other tile is a line of one.
    const Place = !phone && tile.kind === "folder" ? "div" : "li";
    if (
      movable(tile) &&
      renaming?.id === tile.id &&
      renaming.kind === tile.kind
    )
      return (
        <Place key={tile.key} {...common} data-renaming>
          {tile.kind === "session" && (
            <span data-part="tile-picture">{picture(tile)}</span>
          )}
          <input
            ref={renameInput}
            data-part="switch-rename"
            aria-label={tile.kind === "folder" ? t.folder : words.sessionName}
            {...titleField(
              tile.kind === "folder" ? "folder-title" : "session-title",
            )}
            maxLength={NAME_LIMIT}
            value={renaming.name}
            onFocus={(focus) => focus.currentTarget.select()}
            onChange={(change) =>
              setRenaming({ ...renaming, name: change.target.value })
            }
            onKeyDown={(key) => {
              if (key.nativeEvent.isComposing) return;
              if (actionKey(view.keymap, "sheet-rename.save", key)) {
                key.preventDefault();
                saveRename(renaming.name);
              } else if (actionKey(view.keymap, "sheet-rename.cancel", key)) {
                key.preventDefault();
                key.stopPropagation();
                endRename();
              }
            }}
            onBlur={() => saveRename(renaming.name)}
          />
        </Place>
      );
    const name =
      tile.kind === "create"
        ? t.create(tile.name)
        : "marks" in tile
          ? marked(tile.name, tile.marks)
          : tile.name;
    return (
      <Place
        key={tile.key}
        {...common}
        data-picked={
          (tile.kind === "session" && picked.has(tile.id)) || undefined
        }
        data-archived={
          (tile.kind === "session" && tile.archived && place === "list") ||
          undefined
        }
        data-open={
          (tile.kind === "folder" && tile.id === folderOpen) || undefined
        }
        data-lifted={drag?.key === tile.key || undefined}
        data-drop={
          drag?.target?.kind === "on" && drag.target.key === tile.key
            ? "on"
            : undefined
        }
        data-menu={menu?.key === tile.key || undefined}
      >
        <button
          type="button"
          data-action="switch-pick"
          // One tile of the grid takes Tab; the arrows move between them.
          tabIndex={isSelected ? 0 : -1}
          aria-label={
            tile.kind === "session" && picked.has(tile.id)
              ? `${tileLabel(tile)}, ${words.spokenPicked}`
              : tileLabel(tile)
          }
          aria-expanded={
            phone && tile.kind === "folder" ? tile.id === folderOpen : undefined
          }
          aria-current={isCurrent || undefined}
          // From when, or until when, the puzzle is a WCA event: no line of its own under
          // the name, which made its row of cards taller than the others.
          title={(tile.kind === "event" && tile.note) || undefined}
          onFocus={() => {
            if (!isSelected) setSelectedKey(tile.key);
          }}
          onPointerDown={
            movable(tile)
              ? (down) => onPointerDown(tile, down)
              : tile.kind === "trashed"
                ? (down) => {
                    if (down.pointerType === "mouse" || down.button !== 0)
                      return;
                    swallowClick.current = false;
                    if (trashPress.current)
                      clearTimeout(trashPress.current.timer);
                    trashPress.current = {
                      pointerId: down.pointerId,
                      x: down.clientX,
                      y: down.clientY,
                      timer: setTimeout(() => {
                        trashPress.current = null;
                        // The release that follows must not restore it.
                        swallowClick.current = true;
                        setSelectedKey(tile.key);
                        setMenu({ key: tile.key, page: "main" });
                        haptic("lift");
                      }, 450),
                    };
                  }
                : undefined
          }
          onPointerMove={
            tile.kind === "trashed"
              ? (move) => {
                  const press = trashPress.current;
                  if (
                    press?.pointerId === move.pointerId &&
                    Math.hypot(move.clientX - press.x, move.clientY - press.y) >
                      8
                  ) {
                    clearTimeout(press.timer);
                    trashPress.current = null;
                  }
                }
              : undefined
          }
          onPointerUp={
            tile.kind === "trashed"
              ? () => {
                  if (trashPress.current)
                    clearTimeout(trashPress.current.timer);
                  trashPress.current = null;
                }
              : undefined
          }
          onPointerCancel={
            tile.kind === "trashed"
              ? () => {
                  if (trashPress.current)
                    clearTimeout(trashPress.current.timer);
                  trashPress.current = null;
                }
              : undefined
          }
          onContextMenu={(event) => {
            if (tile.kind === "trashed") {
              event.preventDefault();
              setSelectedKey(tile.key);
              setMenu({ key: tile.key, page: "main" });
              return;
            }
            if (!movable(tile) || choosing || searching) return;
            event.preventDefault();
            if (gesture.current?.touch) return;
            setSelectedKey(tile.key);
            setMenu({ key: tile.key, page: "main" });
          }}
          onClick={(click) => {
            if (swallowClick.current) {
              swallowClick.current = false;
              return;
            }
            if (
              tile.kind === "session" &&
              (place === "list" || place === "archive") &&
              (click.shiftKey || mod(click))
            ) {
              pickByClick(tile, click.shiftKey);
              return;
            }
            pick(tile);
          }}
        >
          {(phone || tile.kind !== "folder") && (
            <span data-part="tile-picture">{picture(tile)}</span>
          )}
          <span data-part="switch-text">
            <span data-part="switch-label">{name}</span>
            {tile.kind === "trashed" && (
              <span data-part="switch-note">{tile.note}</span>
            )}
            {tile.kind === "trashed" && (
              <span data-part="switch-left">{tile.left}</span>
            )}
            {tile.kind === "session" && tile.archived && place === "list" && (
              <span data-part="switch-note">{t.archivedMark}</span>
            )}{" "}
            {tile.kind === "session" && cardFigures(tile)}
            {phone && tile.kind === "folder" && (
              <span data-part="switch-figures">
                <span data-part="switch-figure">{t.sessions(tile.count)}</span>
                {/* Opens in place: the chevron turns over while it is open. */}
                <span data-part="switch-fold">
                  <Chevron down />
                </span>
              </span>
            )}
          </span>
        </button>
        {movable(tile) &&
          !searching &&
          (place === "list" || place === "archive") && (
            // Its menu without a right click or a long press: `…` at its end.
            <button
              type="button"
              data-action="switch-more"
              tabIndex={-1}
              aria-label={t.more(tile.name)}
              aria-haspopup="menu"
              aria-expanded={menu?.key === tile.key}
              onClick={() => {
                setSelectedKey(tile.key);
                setMenu((now) =>
                  now?.key === tile.key
                    ? null
                    : { key: tile.key, page: "main" },
                );
              }}
            >
              <svg
                width="24"
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <circle cx="6" cy="12" r="1.6" />
                <circle cx="12" cy="12" r="1.6" />
                <circle cx="18" cy="12" r="1.6" />
              </svg>
            </button>
          )}
        {tile.kind === "create" && (
          <button
            type="button"
            data-action="switch-event"
            aria-label={t.event(eventInfo(tile.event).label)}
            onClick={() => setCreateEvent((now) => nextEvent(now))}
          >
            {eventInfo(tile.event).label}
          </button>
        )}
        {movable(tile) && beside(renderMenu(tile))}
        {tile.kind === "trashed" && beside(renderTrashMenu(tile))}
      </Place>
    );
  }

  const openName = folderOpen
    ? view.folders.find(({ id }) => id === folderOpen)?.name
    : undefined;
  const heading =
    place === "archive"
      ? t.archiveView
      : place === "trash"
        ? t.trashView
        : place === "new"
          ? t.newSession
          : place === "merge" && merging
            ? t.mergeQuery(merging.names)
            : null;

  const shortcut = addAway && place === "list" && !showFind && (
    <button
      type="button"
      data-action="switch-new-foot"
      data-look="plate"
      data-size="compact"
      aria-haspopup="dialog"
      onClick={() => goTo("new")}
    >
      <svg width="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M12 5v14M5 12h14" />
      </svg>
      {t.newSession}
    </button>
  );
  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      data-part="switch"
      data-level=""
      // Back leaves the name before it closes the sheet.
      data-inner={renaming ? "" : undefined}
      data-layout="grid"
      data-folders={folded ? "" : undefined}
      data-undo={notice ? "" : undefined}
      data-cards=""
      data-no-timer
      data-dragging={drag ? "" : undefined}
      data-onto={drag?.target?.kind === "on" || undefined}
      data-searching={showFind || undefined}
      data-view={place === "list" ? undefined : place}
      data-purpose={choosing ? place : undefined}
      aria-label={
        place === "merge"
          ? t.mergeTitle
          : place === "move"
            ? t.moveTitle
            : words.sessions
      }
      onPointerDownCapture={anchored ? keepPressOnMovingControl : undefined}
      onKeyDown={onKeys}
      onCancel={(cancel) => {
        cancel.preventDefault();
        // Only what stood over the cards goes: the sheet stays a level of the history.
        if (renaming ? !closeAfterRename.current : !leaves())
          cancel.currentTarget.dispatchEvent(
            new Event(LEVEL_KEPT, { bubbles: true }),
          );
        if (renaming) endRename();
        else back();
      }}
      onClick={(click) => {
        if (renaming) return;
        // The popover: a click beside it (on the timer, through its clear backdrop)
        // closes it; one on its own margin does not.
        if (anchored && click.target === click.currentTarget) {
          const box = click.currentTarget.getBoundingClientRect();
          const inside =
            click.clientX >= box.left &&
            click.clientX <= box.right &&
            click.clientY >= box.top &&
            click.clientY <= box.bottom;
          if (inside && click.detail > 0) {
            if (menu) setMenu(null);
            return;
          }
          if (menu) setMenu(null);
          onClose();
          return;
        }
        // Between its cards: a menu closes, the popover stays.
        if (anchored && click.target === grid.current) {
          if (menu) setMenu(null);
          return;
        }
        if (
          click.target === click.currentTarget ||
          click.target === grid.current
        ) {
          if (menu) setMenu(null);
          else back();
        }
      }}
    >
      {anchored ? (
        // The popover's way back: a small round plate in its corner.
        <button
          type="button"
          data-action="dialog-close"
          data-look="icon"
          aria-label={words.backToTimer}
          title={words.backToTimer}
          onClick={() => onClose()}
        >
          <svg
            width="24"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M7 7l10 10M17 7L7 17" />
          </svg>
        </button>
      ) : (
        // One way back, to the level above: from the archive, the trash, a new session or
        // a merge to the sessions; from the sessions to the timer.
        <Back
          data-action="dialog-close"
          data-to={heading !== null ? "sessions" : undefined}
          onClick={() => (heading !== null ? goTo("list") : onClose())}
        >
          {heading !== null ? words.sessions : words.backToTimer}
        </Back>
      )}
      {heading !== null ? (
        <p data-part="switch-find">
          {/* In the popover the corner's plate closes it: the way back to the sessions
              stands before the view's name. */}
          {anchored && (
            <Back data-action="switch-back" onClick={() => goTo("list")}>
              {words.sessions}
            </Back>
          )}
          <span data-part="switch-view">{heading}</span>
        </p>
      ) : (
        showFind && (
          <label data-part="switch-find" data-look="field">
            <span aria-hidden="true">›</span>
            <input
              ref={queryInput}
              type="search"
              data-part="switch-query"
              aria-controls="switch-grid"
              aria-label={moving ? t.moveQuery(moving.count) : t.query}
              placeholder={moving ? t.moveQuery(moving.count) : t.query}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              value={query}
              onChange={(change) => {
                const value = change.target.value;
                seeFind();
                setQuery(value);
                setSelectedKey(null);
                setMenu(null);
                // Emptied with keys at hand: the line goes and the tiles take the keys.
                if (!value && hasKeys() && place === "list") {
                  setFinding(false);
                  focusTile.current = true;
                }
              }}
            />
            {/* How the line goes, where it came from typing: Esc, said as the key and
                pressable, at the line's far end (DESIGN.md section 10, *Find*). */}
            {query && hasKeys() && (
              <button
                type="button"
                data-action="switch-find-clear"
                aria-label={t.clearFind}
                title={t.clearFind}
                onClick={(event) => {
                  event.preventDefault();
                  setQuery("");
                  setFinding(false);
                  if (beforeFind.current) setSelectedKey(beforeFind.current);
                  beforeFind.current = null;
                  if (place === "list") focusTile.current = true;
                }}
              >
                <kbd>esc</kbd>
              </button>
            )}
          </label>
        )
      )}
      <div ref={grid} id="switch-grid" data-part="switch-grid">
        <ul data-part="switch-tiles" aria-label={heading ?? words.sessions}>
          {top.map((tile) => {
            const tileNode = renderTile(tile);
            const row = rows.find((r) => r.includes(tile.key));
            const endsRow =
              folderOpen !== null &&
              inside.length > 0 &&
              row?.at(-1) === tile.key &&
              row.includes(`folder:${folderOpen}`);
            if (!endsRow) return tileNode;
            return [
              tileNode,
              <li key="band" data-part="switch-band">
                {renaming?.kind === "folder" &&
                renaming.id === folderOpen ? null : (
                  <button
                    type="button"
                    data-action="switch-folder-name"
                    aria-label={`${t.rename}: ${openName ?? ""}`}
                    onClick={() =>
                      folderOpen &&
                      startRename("folder", folderOpen, openName ?? t.folder)
                    }
                  >
                    {openName}
                  </button>
                )}
                <ul data-part="switch-band-tiles">
                  {inside.map(renderTile)}
                  {phone && shortcut && (
                    <li data-part="switch-add">{shortcut}</li>
                  )}
                </ul>
              </li>,
            ];
          })}
        </ul>
        {!folded &&
          blocks.map(({ title, tiles }) => (
            <section
              key={title.key}
              data-part="switch-block"
              data-id={title.id}
              aria-label={title.name}
              // Carried whole: its title hangs from the hand, its sessions wait here.
              data-held={drag?.key === title.key || undefined}
              data-taking={drag?.place?.parent === title.id || undefined}
            >
              {renderTile(title)}
              <ul data-part="switch-tiles" aria-label={title.name}>
                {tiles.map(renderTile)}
              </ul>
            </section>
          ))}
      </div>
      {!inside.length && shortcut}
      {/* What lies here says itself how long it stays (`30 days left`). */}
      {place === "trash" && top.length === 0 && (
        <p data-part="switch-foot">{t.trashEmpty}</p>
      )}
      {place === "trash" &&
        top.length > 0 &&
        (emptying ? (
          <fieldset data-part="switch-empty-trash">
            <legend>{t.emptyTrashQuestion}</legend>
            <button
              type="button"
              data-action="switch-empty-confirm"
              data-look="plate"
              data-tone="danger"
              data-size="compact"
              onClick={() => deleteForever("all")}
            >
              {t.emptyTrash}
            </button>
            <button
              type="button"
              data-action="switch-empty-cancel"
              data-look="plate"
              data-size="compact"
              onClick={() => setEmptying(false)}
            >
              {words.cancel}
            </button>
          </fieldset>
        ) : (
          <p data-part="switch-empty-trash">
            <button
              type="button"
              data-action="switch-empty-trash"
              data-look="plate"
              data-tone="quiet"
              data-size="compact"
              onClick={() => setEmptying(true)}
            >
              {t.emptyTrash}
            </button>
          </p>
        ))}
      {/* A session deleted from the archive goes to the trash: its way stands here too. */}
      {place === "archive" && (trash?.length ?? 0) > 0 && (
        <p data-part="switch-places">
          <button
            type="button"
            data-action="switch-view"
            data-look="plate"
            data-size="compact"
            data-id="trash"
            onClick={() => goTo("trash")}
          >
            {t.trashView}
          </button>
        </p>
      )}
      {place === "merge" && merging && top.length === 0 && (
        <p data-part="switch-foot">
          {t.mergeNone(eventInfo(merging.event).label)}
        </p>
      )}
      {place === "move" && moving && (
        <>
          {top.length === 0 && (
            <p data-part="switch-foot">
              {t.moveNone(eventInfo(moving.event).label)}
            </p>
          )}
          <p data-part="switch-places">
            <button
              type="button"
              data-action="switch-new"
              data-look="plate"
              data-size="compact"
              onClick={() => {
                onClose("pointer");
                moving.onPick({
                  name: cleanName(query) || eventInfo(moving.event).label,
                });
              }}
            >
              <svg
                width="24"
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              {t.newSession}
            </button>
          </p>
        </>
      )}
      {place === "list" && !showFind && (
        // While a tile is held the words keep their room, hidden: the grid stands at
        // the foot on a phone, and would drop under the finger if they went.
        <p data-part="switch-places" data-hidden={drag ? "" : undefined}>
          {!folded && (
            <button
              type="button"
              data-action="switch-new"
              data-look="plate"
              data-size="compact"
              aria-haspopup="dialog"
              onClick={() => goTo("new")}
            >
              <svg
                width="24"
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              {t.newSession}
            </button>
          )}
          {/* A touch screen has no typing to start a find; with a few rows the grid
              is seen whole, and `Find` would only be one more word. */}
          {liveCount > FIND_FROM && (
            <button
              type="button"
              data-action="switch-find"
              aria-label={t.find}
              data-look="plate"
              data-size="compact"
              onClick={() => {
                beforeFind.current = selected ?? null;
                setFinding(true);
              }}
            >
              <Glyph name="find" />
              <span>{t.find}</span>
            </button>
          )}
          {archivedCount > 0 && (
            <button
              type="button"
              data-action="switch-view"
              data-look="plate"
              data-size="compact"
              data-id="archive"
              aria-label={t.archiveView}
              title={t.archiveView}
              onClick={() => goTo("archive")}
            >
              <NavIcon name="archive" />
              <span>{t.archiveView}</span>
            </button>
          )}
          {(trash?.length ?? 0) > 0 && (
            <button
              type="button"
              data-action="switch-view"
              data-look="plate"
              data-size="compact"
              data-id="trash"
              aria-label={t.trashView}
              title={t.trashView}
              onClick={() => goTo("trash")}
            >
              <NavIcon name="delete" />
              <span>{t.trashView}</span>
            </button>
          )}
        </p>
      )}
      {drag && drag.item.kind === "session" && (
        <p
          ref={trashTarget}
          data-part="switch-drop-trash"
          data-over={drag.target?.kind === "trash" || undefined}
        >
          {t.trashView}
        </p>
      )}
      {drag && dragged && (
        <div ref={ghost} data-part="switch-ghost" aria-hidden="true">
          {dragged.kind !== "folder" && (
            <span data-part="tile-picture">{picture(dragged)}</span>
          )}
          <span data-part="switch-label">
            {drag.item.kind === "session" && picked.has(drag.item.id)
              ? t.sessions(picked.size)
              : "name" in dragged
                ? dragged.name
                : ""}
          </span>
        </div>
      )}
      <p data-heard role="status">
        {notice?.text}
      </p>
      {notice && (
        <p data-part="switch-undo">
          {/* Heard once, from the status line above. */}
          <span aria-hidden="true">{notice.text}</span>
          {notice.undo && (
            <button
              type="button"
              data-action="switch-undo"
              data-look="plate"
              data-size="compact"
              onClick={undo}
            >
              {t.undo}
            </button>
          )}
        </p>
      )}
    </dialog>
  );
}
