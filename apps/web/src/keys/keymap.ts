import { ACTIONS, type ActionSpec } from "./actions";
import {
  createKeyEngine,
  type KeyEvent,
  type KeyState,
  matchesBinding,
} from "./engine";
import { isMacPlatform } from "./label";

export type Keymap = Record<string, readonly string[]>;
type Platform = "mac" | "other";

export interface BindingConflict {
  state: KeyState;
  key: string;
  ids: string[];
  reason?: "reserved" | "invalid";
}

export const keymapKey = "keymap.v1";
const physicalCode = /^[A-Za-z][A-Za-z0-9]*$/;
const modifier = /^(?:Alt|Control|Meta|Shift)(?:Left|Right)$/;
const chord = /^(?:(?:Mod|Meta|Ctrl|Alt|Shift)\+)*[A-Za-z][A-Za-z0-9]*$/;
const reservedMod =
  /^(?:Mod|Meta|Ctrl)\+(?:Shift\+)?(?:KeyL|KeyN|KeyQ|KeyR|KeyT|KeyW|Tab)$/;

export function resolveBindings(
  specs: readonly ActionSpec[],
  map: Keymap,
): ActionSpec[] {
  return specs.map((spec) => ({ ...spec, keys: map[spec.id] ?? spec.keys }));
}

function errorFor(spec: ActionSpec, key: string) {
  if (key.length > 60 || !chord.test(key)) return "invalid";
  const [state] = spec.when;
  if (
    (state === "palette-view" ||
      state === "sheet-rename" ||
      state === "entry") &&
    /^(?:(?:Alt|Shift)\+)*(?:Key[A-Z]|Digit\d|Space|Comma|Period|Minus|Equal|Slash)$/.test(
      key,
    )
  )
    return "invalid";
  if (
    (state === "palette-view" ||
      state === "sheet" ||
      state === "sheet-rename" ||
      state === "entry") &&
    /^(?:Mod|Ctrl|Meta)\+(?:Shift\+)?(?:KeyA|KeyC|KeyV|KeyX|KeyZ)$/.test(key)
  )
    return "reserved";
  if (spec.input && key.includes("+")) return "invalid";
  if (spec.input !== "hand" && modifier.test(key)) return "invalid";
  if (
    reservedMod.test(key) ||
    /^(?:(?:Alt|Meta|Ctrl|Shift|Mod)\+)*(?:Tab|F5|F11|F12)$/.test(key) ||
    key === "Alt+F4"
  )
    return "reserved";
  return undefined;
}

export function validateBindings(
  map: Keymap,
  platform: Platform,
): BindingConflict[] {
  const specs = resolveBindings(ACTIONS, map);
  const invalid = specs.flatMap((spec) =>
    (map[spec.id] ?? []).flatMap((key) => {
      if (byId.get(spec.id)?.keys.includes(key)) return [];
      const reason = errorFor(spec, key);
      const state = spec.when[0];
      return reason && state ? [{ state, key, ids: [spec.id], reason }] : [];
    }),
  );
  const engine = createKeyEngine({
    state: () => "idle",
    actions: () => specs.map((spec) => ({ ...spec, run: () => {} })),
    isMac: platform === "mac",
  });
  return [
    ...invalid,
    ...engine.conflicts().map(({ ids, ...rest }) => ({
      ...rest,
      ids: ids.sort(),
    })),
  ];
}

/**
 * The clash to tell about when `id` was just bound: the first one it is part of, with the
 * other actions holding that key in any state. The action being changed is never named
 * as a holder of its own new key.
 */
export function clashFor(
  conflicts: readonly BindingConflict[],
  id: string | null,
): { conflict: BindingConflict; others: string[] } | null {
  const mine = id ? conflicts.filter(({ ids }) => ids.includes(id)) : [];
  const conflict = mine[0] ?? conflicts[0];
  if (!conflict) return null;
  const same = mine.length
    ? mine.filter(({ key }) => key === conflict.key)
    : [conflict];
  const others = [
    ...new Set(same.flatMap(({ ids }) => ids.filter((other) => other !== id))),
  ];
  return { conflict, others };
}

/**
 * "Group in a folder" had the browser's private window key, and Alt+G since 2026-12-26.
 * Another key given to it stays, and so does Alt+G given to something else in the sheet:
 * the folder has no key then, until one is chosen.
 */
function withFolderKey(fields: Record<string, unknown>) {
  const own = fields["sheet.group"];
  if (Array.isArray(own)) {
    const kept = own.filter((key) => key !== "Mod+Shift+KeyN");
    if (kept.length > 0 || own.length === 0)
      return { ...fields, "sheet.group": kept };
  }
  const { "sheet.group": _, ...others } = fields;
  const taken = Object.entries(others).some(
    ([id, keys]) =>
      id.startsWith("sheet.") &&
      Array.isArray(keys) &&
      keys.includes("Alt+KeyG"),
  );
  return taken ? { ...others, "sheet.group": [] } : others;
}

export function parseKeymap(raw: string | null): Keymap {
  if (raw === null) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const fields = withFolderKey(parsed as Record<string, unknown>);
  const map: Keymap = {};
  for (const spec of ACTIONS) {
    const keys = fields[spec.id];
    if (Array.isArray(keys) && keys.every((key) => typeof key === "string"))
      map[spec.id] = [...new Set<string>(keys)].slice(0, spec.input ? 1 : 12);
  }
  const platform = isMacPlatform() ? "mac" : "other";
  for (;;) {
    const conflicts = validateBindings(map, platform);
    if (conflicts.length === 0) return map;
    const overridden = conflicts.flatMap(({ ids }) =>
      ids.filter((id) => Object.hasOwn(map, id)),
    );
    if (overridden.length === 0) return {};
    for (const id of overridden) delete map[id];
  }
}

const byId = new Map(ACTIONS.map((action) => [action.id, action]));

export function keysFor(map: Keymap, id: string): readonly string[] {
  return map[id] ?? byId.get(id)?.keys ?? [];
}

export function actionKey(map: Keymap, id: string, event: KeyEvent): boolean {
  return keysFor(map, id).some((key) =>
    matchesBinding(key, event, isMacPlatform()),
  );
}

export function captureKey(event: KeyEvent, physical: boolean): string | null {
  if (
    event.repeat ||
    event.code === "Unidentified" ||
    !physicalCode.test(event.code)
  )
    return null;
  if (physical) return event.code;
  if (modifier.test(event.code)) return null;
  const mac = isMacPlatform();
  return [
    event.metaKey ? (mac ? "Mod" : "Meta") : "",
    event.ctrlKey ? (mac ? "Ctrl" : "Mod") : "",
    event.altKey ? "Alt" : "",
    event.shiftKey ? "Shift" : "",
    event.code,
  ]
    .filter(Boolean)
    .join("+");
}
