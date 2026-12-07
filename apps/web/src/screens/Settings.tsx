import {
  CROSS_COLOURS,
  type CrossColour,
  eventInfo,
  faceOfCrossColour,
} from "@cubehaus/core";
import { type FaceLetter, frontsFor } from "@cubehaus/cube/holding";
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { AccountPill } from "../account/AccountPill";
import { AccountRow } from "../account/AccountRow";
import { AccountSettings } from "../account/AccountSettings";
import type { AccountClient } from "../account/client";
import { accountWords } from "../account/words";
import type { AppState, AppView } from "../app-state";
import type { BackupMeta, NativeBackups } from "../db/native";
import { HardwareRows } from "../hardware/HardwareRows";
import { backToTimer, replaceRoute } from "../navigation";
import type { HostPad } from "../pad/host";
import { PairingRows } from "../pad/PairingRows";
import type { SocialClient } from "../social/client";
import { supportLinks } from "../support-config";
import { Choice } from "./Choice";
import "../design/settings.css";

import { keysShown, watchKeys } from "../input/hardware-keys";
import {
  isTouchPhone,
  isTouchScreen,
  watchTouchPhone,
} from "../input/touch-screen";
import { ACTIONS } from "../keys/actions";
import {
  actionKey,
  captureKey,
  clashFor,
  type Keymap,
  keysFor,
  validateBindings,
} from "../keys/keymap";
import { isMacPlatform, keyLabel } from "../keys/label";
import { canKeepAwake, inPhoneApp } from "../phone-app";
import { drillName } from "../scramble/training-client";
import { slotKey } from "../session-stats";
import {
  allowsSplits,
  coloursInPlay,
  hasSplitPresets,
  isLayout,
  type SplitSetting,
  splitNameLimit,
  splitPresets,
  type Settings as Values,
} from "../settings";
import type { Text } from "../text";
import { isThemeChoice } from "../theme";
import { tourWords } from "../tour-words";
import { appVersion } from "../version";
import {
  DEFAULT_SIZES,
  SIZE_MAX,
  SIZE_MIN,
  SIZE_STEP,
  VIEW_PARTS,
} from "../view-size";
import { type DataControl, useDataFiles } from "./data-files";
import { ImportPreviewPanel } from "./Import";
import { Tabs } from "./Tabs";
import { ThemeEditor } from "./ThemeEditor";

const sizeChoices = Array.from(
  { length: (SIZE_MAX - SIZE_MIN) / SIZE_STEP + 1 },
  (_, i) => SIZE_MIN + i * SIZE_STEP,
);
const GestureHelp = lazy(() =>
  import("../keys/Help").then(({ Help }) => ({ default: Help })),
);
const Welcome = lazy(() =>
  import("./Welcome").then(({ Welcome }) => ({ default: Welcome })),
);
// Every 0.10 s, and 0.55 s, the plan's third named hold.
const holdChoices = [0, 100, 200, 300, 400, 500, 550, 600, 700, 800, 900, 1000];

function ShortcutSettings({
  app,
  view,
  words,
  enabled,
  keys,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  enabled: boolean;
  /** Keys at hand: the commands and their bindings; otherwise only the gestures. */
  keys: boolean;
}) {
  const t = words.settings;
  const language = view.settings.language;
  // The guide: the first run's pictures, or the key list where there are keys.
  const [guideOpen, setGuideOpen] = useState(false);
  const gestureButton = useRef<HTMLButtonElement>(null);
  const closeGestures = () => {
    flushSync(() => setGuideOpen(false));
    gestureButton.current?.focus({ preventScroll: true });
  };
  const [capture, setCapture] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  // The shortcuts a reset replaced, while its Undo stands.
  const [resetFrom, setResetFrom] = useState<Keymap | null>(null);
  const mac = isMacPlatform();
  const label = (binding: string) => keyLabel(binding, mac, language);
  async function save(next: Keymap, id: string | null): Promise<boolean> {
    const clash = clashFor(validateBindings(next, mac ? "mac" : "other"), id);
    setCapture(null);
    setResetFrom(null);
    if (clash) {
      const { conflict, others } = clash;
      setNoticeFor(id);
      setNoticeKind("error");
      const names = ACTIONS.filter((spec) => others.includes(spec.id))
        .map((spec) => spec.title[language])
        .join(" · ");
      setNotice(
        conflict.reason === "reserved"
          ? t.keysReserved
          : conflict.reason === "invalid"
            ? t.keysInvalid
            : t.keysConflict(label(conflict.key), names),
      );
      return false;
    }
    setNotice("");
    setSaving(true);
    const saved = await app.setKeymap(next);
    setSaving(false);
    if (!saved) say(id, t.keysFailed, "error");
    return saved;
  }
  // The line under the row it is about: a clash or a refusal in `error`, a cancel in `dim`.
  const [noticeFor, setNoticeFor] = useState<string | null>(null);
  const [noticeKind, setNoticeKind] = useState<"error" | "note">("error");
  const say = (id: string | null, text: string, kind: "error" | "note") => {
    setNoticeFor(id);
    setNoticeKind(kind);
    setNotice(text);
  };
  const noticeLine = (id: string | null) =>
    notice && noticeFor === id ? (
      <p data-part="binding-notice" data-kind={noticeKind} aria-hidden="true">
        {notice}
      </p>
    ) : null;
  return (
    <section data-part="keymap" data-open>
      {/* Read once, wherever the line under a row shows it. */}
      <p data-part="keymap-notice" role="status">
        {notice}
      </p>
      {guideOpen && !keys && (
        <Suspense fallback={null}>
          <Welcome
            words={words}
            closeLabel={words.gestures.welcome.done}
            onClose={closeGestures}
          />
        </Suspense>
      )}
      {guideOpen && keys && (
        // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the open dialog.
        <div
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            closeGestures();
          }}
        >
          <Suspense fallback={null}>
            <GestureHelp
              bindings={ACTIONS.map((spec) => ({
                action: { ...spec, run: () => {} },
                keys: keysFor(view.keymap, spec.id),
              })).filter((binding) => binding.keys.length > 0)}
              language={language}
              title={words.keysTitle}
              closeLabel={t.title}
              onClose={closeGestures}
            />
          </Suspense>
        </div>
      )}
      <div id="keymap-list" data-part="keymap-list">
        <ul>
          <li data-setting="tour">
            <span>{tourWords[language].open}</span>{" "}
            <a href="#/tour" data-action="tour-open">
              {t.keysOpen}
            </a>
          </li>
          {isTouchScreen() && (
            <li data-setting="gestures">
              <span>{words.gestures.guide}</span>{" "}
              <button
                ref={gestureButton}
                type="button"
                data-action="settings-gestures"
                onClick={() => setGuideOpen(true)}
              >
                {t.keysOpen}
              </button>
            </li>
          )}
          {keys && (
            <>
              <li data-setting="commands">
                <span>{words.paletteTitle}</span>{" "}
                <a href="#/commands" data-action="commands-open">
                  {t.keysOpen}
                </a>
              </li>
              <li data-setting="keyboard-reset">
                <span>{t.keysAll}</span>{" "}
                <button
                  type="button"
                  data-action="keyboard-reset"
                  // Not disabled while saving: a disabled control drops the keyboard's focus.
                  disabled={!enabled}
                  aria-disabled={saving || undefined}
                  onClick={() => {
                    if (saving) return;
                    // Pressed again while its Undo stands, the keys are already the
                    // defaults: the Undo keeps the keys from before the first press.
                    const before = Object.keys(view.keymap).length
                      ? view.keymap
                      : (resetFrom ?? view.keymap);
                    void save({}, null).then((saved) => {
                      if (saved && Object.keys(before).length) {
                        setResetFrom(before);
                        say(null, t.keysResetDone, "note");
                      }
                    });
                  }}
                >
                  {t.keysReset}
                </button>
                {resetFrom && (
                  <button
                    type="button"
                    data-action="keyboard-reset-undo"
                    onClick={() => {
                      const before = resetFrom;
                      setResetFrom(null);
                      setNotice("");
                      void save(before, null);
                    }}
                  >
                    {words.undo}
                  </button>
                )}
                {noticeLine(null)}
              </li>
            </>
          )}
        </ul>
        {keys && (
          <ul data-part="bindings">
            {ACTIONS.map((spec) => {
              const keys = keysFor(view.keymap, spec.id);
              const active = capture === spec.id;
              const title = spec.title[language];
              const shown = keys.length
                ? keys.map(label).join(" · ")
                : t.keysUnbound;
              return (
                <li
                  key={spec.id}
                  data-binding={spec.id}
                  data-capturing={active || undefined}
                >
                  <span data-part="binding-name">{title}</span>
                  <button
                    type="button"
                    data-action="binding-remove"
                    disabled={!enabled || keys.length === 0}
                    aria-disabled={saving || undefined}
                    aria-label={`${t.keysRemove} · ${title}`}
                    onClick={(event) => {
                      if (saving) return;
                      // Unbound, the word is off: the keyboard goes to the keys beside it.
                      (
                        event.currentTarget
                          .nextElementSibling as HTMLElement | null
                      )?.focus();
                      void save({ ...view.keymap, [spec.id]: [] }, spec.id);
                    }}
                  >
                    {t.keysRemove}
                  </button>
                  <button
                    type="button"
                    data-action="binding-change"
                    data-unbound={keys.length === 0 || undefined}
                    disabled={!enabled}
                    aria-disabled={saving || undefined}
                    aria-label={`${title}: ${active ? t.keysPress : shown}. ${t.keysChange}`}
                    onClick={(event) => {
                      if (saving) return;
                      event.currentTarget.focus();
                      setNotice("");
                      setCapture(active ? null : spec.id);
                    }}
                    onBlur={() =>
                      setCapture((current) =>
                        current === spec.id ? null : current,
                      )
                    }
                    onKeyDown={(event) => {
                      if (!active || event.code === "Tab" || event.repeat)
                        return;
                      if (event.code === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        setCapture(null);
                        say(spec.id, t.keysCancel, "note");
                        return;
                      }
                      const binding = captureKey(event, !!spec.input);
                      if (!binding) return;
                      event.preventDefault();
                      event.stopPropagation();
                      void save(
                        { ...view.keymap, [spec.id]: [binding] },
                        spec.id,
                      );
                    }}
                  >
                    <span data-part="binding-keys">
                      {active ? t.keysPress : shown}
                    </span>
                  </button>
                  {noticeLine(spec.id)}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

// A plain list: the label, then its control. Language, calls, hold, the
// running display and decimals hold for every session; inspection and entry
// belong to the session on screen, as the I and E keys change them.
/** The six colours, white and yellow first, then round the sides. */
const COLOUR_ORDER: readonly FaceLetter[] = ["U", "D", "F", "R", "B", "L"];

/**
 * Settings is five short lists, one on screen at a time, picked from a row of words. A
 * phone has no keys: its fifth is More, the rows of second rank folded together.
 */
export const SETTINGS_SECTIONS = [
  "session",
  "timer",
  "look",
  "keys",
  "data",
  "more",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

const SECTION_KEY = "cubehaus.settings.section";
function lastSection() {
  try {
    return localStorage.getItem(SECTION_KEY) ?? "";
  } catch {
    return "";
  }
}

function SplitSettings({
  value,
  presets,
  enabled,
  words,
  save,
}: {
  value: SplitSetting;
  presets: boolean;
  enabled: boolean;
  words: Text["splits"];
  save: (value: SplitSetting) => void;
}) {
  const [names, setNames] = useState<string[]>(
    value && typeof value === "object" ? value.names : [],
  );
  // A blur immediately before an add/remove uses the latest names, even while the
  // preceding write is still queued.
  const latest = useRef(names);
  const update = (next: string[]) => {
    latest.current = next;
    setNames(next);
    save({ names: next });
  };
  const choice =
    value && typeof value === "object" ? "custom" : (value ?? "off");
  return (
    <>
      <li data-setting="splits">
        <label htmlFor="setting-splits">{words.title}</label>
        <Choice
          id="setting-splits"
          value={choice}
          disabled={!enabled}
          onChange={(picked) => {
            const next = picked;
            if (next === "custom")
              update(
                latest.current.length
                  ? latest.current
                  : presets
                    ? [...splitPresets.three]
                    : ["1", "2"],
              );
            else save(next === "three" || next === "four" ? next : null);
          }}
        >
          <option value="off">{words.off}</option>
          {presets && (
            <option value="three">{splitPresets.three.join(" · ")}</option>
          )}
          {presets && (
            <option value="four">{splitPresets.four.join(" · ")}</option>
          )}
          <option value="custom">{words.custom}</option>
        </Choice>
      </li>
      {choice === "custom" &&
        names.map((name, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Each uncontrolled field belongs to the saved name in this slot.
          <li data-setting="split-name" key={`${index}:${name}`}>
            <label htmlFor={`setting-split-${index}`}>
              {words.part(index + 1)}
            </label>
            <span data-part="split-setting-control">
              <input
                id={`setting-split-${index}`}
                type="text"
                defaultValue={name}
                maxLength={splitNameLimit}
                autoComplete="off"
                disabled={!enabled}
                onBlur={({ currentTarget }) => {
                  const edited = currentTarget.value.trim() || name;
                  currentTarget.value = edited;
                  if (edited === name) return;
                  update(
                    latest.current.map((old, part) =>
                      part === index ? edited : old,
                    ),
                  );
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === "Escape") {
                    event.preventDefault();
                    if (event.key === "Escape")
                      event.currentTarget.value = name;
                    event.currentTarget.blur();
                  }
                }}
              />
              <button
                type="button"
                aria-label={words.remove(index + 1)}
                disabled={!enabled || names.length <= 2}
                onClick={() =>
                  update(latest.current.filter((_, part) => part !== index))
                }
              >
                −
              </button>
            </span>
          </li>
        ))}
      {choice === "custom" && names.length < 6 && (
        <li data-setting="split-add">
          <button
            type="button"
            disabled={!enabled}
            onClick={() => {
              const part = latest.current.length + 1;
              update([...latest.current, String(part)]);
            }}
          >
            {words.add}
          </button>
        </li>
      )}
    </>
  );
}

export function Settings({
  app,
  view,
  words,
  route,
  hostPad,
  account,
  social,
}: {
  social: SocialClient;
  app: AppState;
  view: AppView;
  words: Text;
  route: string;
  hostPad: HostPad;
  account: AccountClient;
}) {
  const phone = useSyncExternalStore(watchTouchPhone, isTouchPhone);
  const keys = useSyncExternalStore(watchKeys, keysShown);
  const [hardwareSheet, setHardwareSheet] = useState(false);
  const [resetAsking, setResetAsking] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  // What the reset replaced, while its Undo stands.
  const [resetUndo, setResetUndo] = useState<Record<string, string> | null>(
    null,
  );
  const connectRoute = route === "#/settings/timer/connect";
  // The settings of solving that the open session's puzzle has; the row that sets a
  // session apart only where there is more than one session, or this one already is.
  const offersApart =
    !!view.current && (view.apart || view.sessions.length > 1);
  const sections = SETTINGS_SECTIONS.filter((id) =>
    id === "session"
      ? !!view.current &&
        (offersApart ||
          eventInfo(view.current.event).inspectionMs !== null ||
          allowsSplits(view.current.event, view.settings.entry) ||
          view.current.event === "333")
      : id === "keys"
        ? !phone
        : id === "more"
          ? phone
          : true,
  );
  // Opened without a section, Settings shows the one the person left it on.
  const asked = connectRoute
    ? "timer"
    : route.slice("#/settings/".length) || lastSection();
  const section: SettingsSection =
    sections.find((id) => id === asked) ?? sections[0] ?? "timer";
  useEffect(() => {
    try {
      localStorage.setItem(SECTION_KEY, section);
    } catch {
      // Private windows: the first section each time.
    }
  }, [section]);
  // Opened at its Data (the first visit's "Solves from another timer"): the keyboard is
  // on the import.
  useLayoutEffect(() => {
    if (location.hash !== "#/settings/data") return;
    document
      .querySelector<HTMLInputElement>('[data-action="import-file"] input')
      ?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        !actionKey(view.keymap, "settings.close", event)
      )
        return;
      event.preventDefault();
      backToTimer();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [view.keymap]);

  const t = words.settings;
  const values = view.settings;
  const session = view.current;
  const enabled =
    view.dbState?.kind === "persistent" || view.dbState?.kind === "memory";
  const timed = eventInfo(session?.event ?? "333").kind === "time";
  const picker = useRef<HTMLInputElement>(null);
  const restorePicker = useRef<HTMLInputElement>(null);
  // The control a preview or a refused file came from takes the keyboard back once the
  // controls are enabled again.
  const returnFocus = useRef<"import" | "restore" | null>(null);
  const files = useDataFiles(app, words, (control) => {
    returnFocus.current = control;
  });
  const { busy } = files;
  useEffect(() => {
    if (busy || files.pending || !returnFocus.current) return;
    (returnFocus.current === "import"
      ? picker
      : restorePicker
    ).current?.focus();
    returnFocus.current = null;
  }, [busy, files.pending]);

  const dataEnabled =
    enabled && !!(view.dbState as { exportBackup?: unknown }).exportBackup;
  const importEnabled =
    enabled && !!(view.dbState as { importFile?: unknown }).importFile;
  const exportEnabled =
    enabled && !!(view.dbState as { exportFile?: unknown }).exportFile;
  const earlier =
    view.dbState?.kind === "persistent" && !!view.dbState.mergeEarlier;
  // Which export row was pressed: both say what happened as `export`.
  const [exportedFrom, setExportedFrom] = useState<"cstimer" | "csv">("csv");
  /**
   * What a row's file action came to, and the chosen file's preview, as a line of the
   * list directly under that row (`data-from`), not at the list's foot.
   */
  const under = (control: DataControl, own = true) => (
    <>
      {own && files.message?.from === control && files.message.text && (
        <li data-part="data-under">
          <p data-part="data-result" data-from={control} role="status">
            {files.message.text}
          </p>
        </li>
      )}
      {files.pending?.via === control && (
        <li data-part="data-under">
          <ImportPreviewPanel
            preview={files.pending.preview}
            via={files.pending.via}
            words={words}
            busy={busy}
            onConfirm={() => void files.confirm()}
            onCancel={files.cancel}
          />
        </li>
      )}
    </>
  );
  const set = <K extends keyof Values>(
    key: K,
    value: Values[K],
    own?: boolean,
  ) => {
    void app.setSetting(key, value, own ? session?.id : undefined);
  };
  /** Custom: the stored theme, or a new one on the theme in view, then the choice. */
  async function chooseCustom() {
    if (!view.customTheme) {
      const base =
        values.theme === "light" || values.theme === "dark"
          ? values.theme
          : document.documentElement.dataset.theme === "light"
            ? "light"
            : "dark";
      if (
        !(await app.setCustomTheme({
          version: 1,
          base,
          tokens: {},
          image: null,
        }))
      )
        return;
    }
    set("theme", "custom");
  }
  const colourName = (face: FaceLetter) => {
    const name = words.drill.colour[face];
    return name.charAt(0).toUpperCase() + name.slice(1);
  };
  // The colours in play: at least one; the colour held at the bottom and its opposite
  // are stored as none chosen, so they follow the colours held.
  const inPlay = coloursInPlay(values);
  const toggleColour = (colour: CrossColour) => {
    const on = inPlay.includes(colour);
    if (on && inPlay.length === 1) return;
    const next = CROSS_COLOURS.filter((each) =>
      each === colour ? !on : inPlay.includes(each),
    );
    const own = coloursInPlay({ holding: values.holding, crossColours: null });
    set(
      "crossColours",
      next.length === own.length && own.every((each) => next.includes(each))
        ? null
        : next,
      true,
    );
  };
  const row = (
    key: string,
    label: string,
    control: (id: string) => ReactNode,
  ) => (
    <li data-setting={key}>
      <label htmlFor={`setting-${key}`}>{label}</label>{" "}
      {control(`setting-${key}`)}
    </li>
  );
  // The two keys of a two-hand start, as Settings › Shortcuts binds them.
  const handKey = (id: "timer.handLeft" | "timer.handRight") => {
    const [binding] = keysFor(view.keymap, id);
    return binding
      ? keyLabel(binding, isMacPlatform(), values.language)
      : t.keysUnbound;
  };
  const startModeRow = row("startMode", t.startMode, (id) => (
    <Choice
      id={id}
      value={values.startMode}
      disabled={!enabled}
      onChange={(picked) =>
        set("startMode", picked === "two-hand" ? "two-hand" : "space")
      }
    >
      <option value="space">{t.startSpace}</option>
      <option value="two-hand">
        {t.startTwoHandKeys(
          handKey("timer.handLeft"),
          handKey("timer.handRight"),
        )}
      </option>
    </Choice>
  ));
  const precisionRow = row("precision", t.precision, (id) => (
    <Choice
      id={id}
      value={values.precision}
      disabled={!enabled}
      onChange={(picked) => set("precision", picked === "3" ? 3 : 2)}
    >
      <option value="2">2</option>
      <option value="3">3</option>
    </Choice>
  ));
  const algorithmsRow = row("algorithms", t.algorithmsRow, (id) => (
    <Choice
      id={id}
      value={values.algorithms ? "on" : "off"}
      disabled={!enabled}
      onChange={(picked) => set("algorithms", picked === "on")}
    >
      <option value="off">{t.onOff.off}</option>
      <option value="on">{t.onOff.on}</option>
    </Choice>
  ));
  const awakeRow =
    canKeepAwake() &&
    row("awake", t.awake, (id) => (
      <Choice
        id={id}
        value={values.awake ? "on" : "off"}
        disabled={!enabled}
        onChange={(picked) => set("awake", picked === "on")}
      >
        <option value="on">{t.onOff.on}</option>
        <option value="off">{t.onOff.off}</option>
      </Choice>
    ));
  // The phone app's haptics: a row only where there are any (section 15a).
  const vibrationRow =
    inPhoneApp() &&
    row("vibration", t.vibration, (id) => (
      <Choice
        id={id}
        value={values.vibration ? "on" : "off"}
        disabled={!enabled}
        onChange={(picked) => set("vibration", picked === "on")}
      >
        <option value="on">{t.onOff.on}</option>
        <option value="off">{t.onOff.off}</option>
      </Choice>
    ));
  // The one row that sets the open session apart: off, the rows above are every
  // session's; on, they are this session's own.
  const apartRow =
    session &&
    offersApart &&
    row("apart", t.apart, (id) => (
      <Choice
        id={id}
        value={view.apart ? "on" : "off"}
        disabled={!enabled}
        onChange={(picked) => void app.setApart(session.id, picked === "on")}
      >
        <option value="off">{t.onOff.off}</option>
        <option value="on">{t.onOff.on}</option>
      </Choice>
    ));
  // The last row of the list, as `All shortcuts` / `Reset`: one question in a line under
  // it, then every setting goes back to its default. Solves are not settings.
  const resetRow = (
    <li data-setting="reset-all">
      <span>{t.resetAll}</span>{" "}
      <button
        type="button"
        data-action="reset-all"
        disabled={!enabled}
        aria-expanded={resetAsking}
        onClick={() => {
          setResetDone(false);
          setResetUndo(null);
          setResetAsking(true);
        }}
      >
        {t.resetAllAction}
      </button>
      {resetAsking && (
        <p data-part="backup-confirm" data-for="reset-all">
          {t.resetAllAsk}{" "}
          <button
            type="button"
            data-action="reset-all-confirm"
            onClick={() => {
              setResetAsking(false);
              void app.resetSettings().then((before) => {
                setResetUndo(before);
                setResetDone(true);
              });
            }}
          >
            {t.resetAllAction}
          </button>{" "}
          <button
            type="button"
            data-action="reset-all-cancel"
            onClick={() => setResetAsking(false)}
          >
            {t.resetAllCancel}
          </button>
        </p>
      )}
      <p data-part="reset-result" role="status">
        {resetDone ? t.resetAllDone : ""}
        {resetDone && resetUndo && (
          <>
            {" "}
            <button
              type="button"
              data-action="reset-all-undo"
              onClick={() => {
                const before = resetUndo;
                setResetUndo(null);
                setResetDone(false);
                void app.restoreSettings(before);
              }}
            >
              {words.undo}
            </button>
          </>
        )}
      </p>
    </li>
  );
  const recordCueRow = row("recordCue", t.recordCue, (id) => (
    <Choice
      id={id}
      value={values.recordCue ? "on" : "off"}
      disabled={!enabled}
      onChange={(picked) => set("recordCue", picked === "on")}
    >
      <option value="on">{t.onOff.on}</option>
      <option value="off">{t.onOff.off}</option>
    </Choice>
  ));
  const todayRow = row("today", t.today, (id) => (
    <Choice
      id={id}
      value={values.today ? "on" : "off"}
      disabled={!enabled}
      onChange={(picked) => set("today", picked === "on")}
    >
      <option value="on">{t.onOff.on}</option>
      <option value="off">{t.onOff.off}</option>
    </Choice>
  ));
  const holdingTopRow = row("holdingTop", t.holdingTop, (id) => (
    <Choice
      id={id}
      value={values.holding[0]}
      disabled={!enabled}
      onChange={(picked) => {
        const top = picked as FaceLetter;
        const front = values.holding[1] as FaceLetter;
        const fronts = frontsFor(top);
        set("holding", `${top}${fronts.includes(front) ? front : fronts[0]}`);
      }}
    >
      {COLOUR_ORDER.map((face) => (
        <option key={face} value={face}>
          {colourName(face)}
        </option>
      ))}
    </Choice>
  ));
  const holdingFrontRow = row("holdingFront", t.holdingFront, (id) => (
    <Choice
      id={id}
      value={values.holding[1]}
      disabled={!enabled}
      onChange={(picked) => set("holding", `${values.holding[0]}${picked}`)}
    >
      {frontsFor(values.holding[0] as FaceLetter).map((face) => (
        <option key={face} value={face}>
          {colourName(face)}
        </option>
      ))}
    </Choice>
  ));
  const resetAveragesButton = Object.hasOwn(
    values.statSlots,
    slotKey(session?.event ?? "333", values.layout),
  ) && (
    <button
      type="button"
      data-action="reset-averages"
      onClick={() => void app.resetStatSlots()}
    >
      {words.resetAverages}
    </button>
  );
  const sizeRows = (
    <>
      <h2>{words.sizes.title}</h2>
      <ul data-part="sizes">
        {VIEW_PARTS.map((part) =>
          row(`size-${part}`, words.sizes.part[part], (id) => (
            <Choice
              id={id}
              data-size-control={part}
              value={values.sizes[part]}
              disabled={!enabled}
              onChange={(picked) =>
                set("sizes", {
                  ...values.sizes,
                  [part]: Number(picked),
                })
              }
            >
              {sizeChoices.map((percent) => (
                <option key={percent} value={percent}>
                  {percent} %
                </option>
              ))}
            </Choice>
          )),
        )}
      </ul>
      {VIEW_PARTS.some((part) => values.sizes[part] !== 100) && (
        <button
          type="button"
          data-action="reset-sizes"
          disabled={!enabled}
          onClick={() => set("sizes", DEFAULT_SIZES)}
        >
          {words.sizes.reset}
        </button>
      )}
    </>
  );
  const exportRows = (
    <>
      <li data-setting="export-cstimer">
        <span id="data-export-cstimer">{t.exportCsTimer}</span>{" "}
        <span data-part="export-choice">
          <button
            type="button"
            data-action="export-cstimer-session"
            aria-describedby="data-export-cstimer"
            disabled={!exportEnabled || busy || !view.current}
            onClick={() => {
              setExportedFrom("cstimer");
              void files.saveExport("cstimer", view.current ?? undefined);
            }}
          >
            {t.exportSession}
          </button>
          <button
            type="button"
            data-action="export-cstimer"
            aria-describedby="data-export-cstimer"
            disabled={!exportEnabled || busy}
            onClick={() => {
              setExportedFrom("cstimer");
              void files.saveExport("cstimer");
            }}
          >
            {t.exportAll}
          </button>
        </span>
      </li>
      {under("export", exportedFrom === "cstimer")}
      <li data-setting="export-csv">
        <span id="data-export-csv">{t.exportCsv}</span>{" "}
        <span data-part="export-choice">
          <button
            type="button"
            data-action="export-csv-session"
            aria-describedby="data-export-csv"
            disabled={!exportEnabled || busy || !view.current}
            onClick={() => {
              setExportedFrom("csv");
              void files.saveExport("csv", view.current ?? undefined);
            }}
          >
            {t.exportSession}
          </button>
          <button
            type="button"
            data-action="export-csv"
            aria-describedby="data-export-csv"
            disabled={!exportEnabled || busy}
            onClick={() => {
              setExportedFrom("csv");
              void files.saveExport("csv");
            }}
          >
            {t.exportAll}
          </button>
        </span>
      </li>
      {under("export", exportedFrom === "csv")}
    </>
  );
  const accountTitle = accountWords(words.language).title;
  const accountRoute =
    route === "#/settings/account" || route.startsWith("#/settings/account/");
  // The web keeps a cookie; the apps keep a token in the Keychain or the OS keyring.
  if (accountRoute) {
    return (
      <main
        data-look="page"
        data-part="settings"
        data-screen="account"
        data-no-timer
      >
        <a
          href="#/settings"
          data-action="settings-close"
          data-look="back"
          data-back
        >
          {t.title}
        </a>
        <h1>{accountTitle}</h1>
        <AccountSettings
          key={route}
          client={account}
          social={social}
          language={words.language}
          route={route}
        />
      </main>
    );
  }
  return (
    <main data-look="page" data-part="settings" data-no-timer>
      <a href="#/" data-action="settings-close" data-look="back" data-back>
        {words.backToTimer}
      </a>
      <header data-part="settings-heading">
        <h1>{t.title}</h1>
        <AccountPill
          client={account}
          social={social}
          language={words.language}
        />
      </header>
      {view.dbState?.kind === "busy" && (
        // The rows below are off while another tab holds the database: say why, in the
        // timer's own db-state line.
        <p data-part="db-state" data-kind="busy">
          {t.busy}
        </p>
      )}
      <Tabs
        part="settings-sections"
        ids={sections}
        selected={section}
        label={t.title}
        panel="settings-panel"
        href={(id) => `#/settings/${id}`}
        item={(id) => ({ id: `settings-tab-${id}`, "data-section": id })}
        name={(id) =>
          id === "keys" && !keys ? words.gestures.title : t.sections[id]
        }
        // One screen: Back leaves Settings, it does not walk the sections.
        choose={(id) => replaceRoute(`#/settings/${id}`)}
      />
      <div
        key={section}
        id="settings-panel"
        role="tabpanel"
        aria-labelledby={`settings-tab-${section}`}
        data-part="settings-section"
      >
        {section === "session" && session && (
          // The settings of solving: every session's, or this one's own when it is
          // set apart (the last row; settings.ts `scopedSettings`).
          <>
            <ul data-part="settings-session-rows">
              {/* Blindfolded and Fewest Moves have no inspection to switch. */}
              {session &&
                eventInfo(session.event).inspectionMs !== null &&
                row("inspection", t.inspection, (id) => (
                  <Choice
                    id={id}
                    value={values.inspection}
                    disabled={!enabled}
                    onChange={(picked) =>
                      set(
                        "inspection",
                        picked === "off" ? "off" : "official",
                        true,
                      )
                    }
                  >
                    <option value="official">
                      {t.inspectionChoices.official}
                    </option>
                    <option value="off">{t.inspectionChoices.off}</option>
                  </Choice>
                ))}
              {allowsSplits(session.event, values.entry) && (
                <SplitSettings
                  key={session.id}
                  value={values.splits}
                  presets={hasSplitPresets(session.event)}
                  enabled={enabled}
                  words={words.splits}
                  save={(value) => set("splits", value, true)}
                />
              )}
              {session?.event === "333" && (
                <li data-setting="training">
                  <span>{words.drill.setting}</span>{" "}
                  <span data-part="training-choice">
                    <span data-part="training-current">
                      {drillName(values.training, words) ??
                        words.drill.official}
                    </span>{" "}
                    <a
                      href="#/drills"
                      data-action="training-open"
                      // Heard alone, "Change" says nothing of what it changes.
                      aria-label={`${words.drill.setting}: ${drillName(values.training, words) ?? words.drill.official}. ${words.drill.change}`}
                    >
                      {words.drill.change}
                    </a>
                  </span>
                </li>
              )}
              {session?.event === "333" &&
                row("cross", t.cross, (id) => (
                  <Choice
                    id={id}
                    value={values.cross}
                    disabled={!enabled}
                    onChange={(picked) =>
                      set(
                        "cross",
                        picked === "assigned" ? "assigned" : "any",
                        true,
                      )
                    }
                  >
                    <option value="any">{t.crossChoices.any}</option>
                    <option value="assigned">{t.crossChoices.assigned}</option>
                  </Choice>
                ))}
              {session?.event === "333" && values.cross === "assigned" && (
                <li data-setting="crossColours">
                  <span id="setting-crossColours">{t.crossColours}</span>{" "}
                  <fieldset
                    data-part="cross-colours"
                    aria-labelledby="setting-crossColours"
                  >
                    {CROSS_COLOURS.map((colour) => (
                      <button
                        key={colour}
                        type="button"
                        data-action="cross-colour"
                        data-colour={colour}
                        aria-pressed={inPlay.includes(colour)}
                        disabled={!enabled}
                        onClick={() => toggleColour(colour)}
                      >
                        <span
                          data-part="cross-swatch"
                          data-face={faceOfCrossColour(colour)}
                          aria-hidden="true"
                        />
                        {words.cross.name[colour]}
                      </button>
                    ))}
                  </fieldset>
                </li>
              )}
              {apartRow}
            </ul>
          </>
        )}
        {section === "timer" && (
          <ul>
            {session &&
              timed &&
              row("entry", t.entry, (id) => (
                <Choice
                  id={id}
                  value={values.entry}
                  disabled={!enabled}
                  onChange={(picked) =>
                    set("entry", picked === "typing" ? "typing" : "timer", true)
                  }
                >
                  <option value="timer">{words.timer}</option>
                  <option value="typing">{words.entry.typing}</option>
                </Choice>
              ))}
            {timed && (
              <HardwareRows
                values={values}
                enabled={enabled}
                set={(value) => set("timerInput", value)}
                sheet={hardwareSheet || connectRoute}
                onSheet={(open) => {
                  setHardwareSheet(open);
                  if (!open && connectRoute) replaceRoute("#/settings/timer");
                }}
              />
            )}
            {keys && values.timerInput === "keys" && startModeRow}
            {row("holdMs", t.holdMs, (id) => (
              <Choice
                id={id}
                value={values.holdMs}
                disabled={!enabled}
                onChange={(picked) => set("holdMs", Number(picked))}
              >
                {(holdChoices.includes(values.holdMs)
                  ? holdChoices
                  : [...holdChoices, values.holdMs].sort((a, b) => a - b)
                ).map((ms) => (
                  <option key={ms} value={ms}>
                    {t.holdValue(ms)}
                  </option>
                ))}
              </Choice>
            ))}
            {row("running", t.running, (id) => (
              <Choice
                id={id}
                value={values.running}
                disabled={!enabled}
                onChange={(picked) => {
                  const value = picked;
                  set(
                    "running",
                    value === "hundredths" ||
                      value === "tenths" ||
                      value === "hidden"
                      ? value
                      : "seconds",
                  );
                }}
              >
                <option value="tenths">{t.runningChoices.tenths}</option>
                <option value="hundredths">
                  {t.runningChoices.hundredths}
                </option>
                <option value="seconds">{t.runningChoices.seconds}</option>
                <option value="hidden">{t.runningChoices.hidden}</option>
              </Choice>
            ))}
            {row("calls", t.calls, (id) => (
              <Choice
                id={id}
                value={values.calls}
                disabled={!enabled}
                onChange={(picked) => {
                  const value = picked;
                  set(
                    "calls",
                    value === "voice"
                      ? "voice"
                      : value === "off"
                        ? "off"
                        : "tick",
                  );
                }}
              >
                <option value="tick">{t.callChoices.tick}</option>
                <option value="voice">{t.callChoices.voice}</option>
                <option value="off">{t.callChoices.off}</option>
              </Choice>
            ))}
            {vibrationRow}
            {precisionRow}
            {awakeRow}
            {algorithmsRow}
            {!phone && (
              <PairingRows
                host={hostPad}
                enabled={enabled}
                language={values.language}
              />
            )}
          </ul>
        )}
        {section === "look" && (
          <>
            <ul>
              {row("language", t.language, (id) => (
                <Choice
                  id={id}
                  value={values.language}
                  disabled={!enabled}
                  onChange={(picked) =>
                    set("language", picked === "ru" ? "ru" : "en")
                  }
                >
                  {/* Each language's name is written in that language, and read in it. */}
                  <option value="en" lang="en">
                    {t.languages.en}
                  </option>
                  <option value="ru" lang="ru">
                    {t.languages.ru}
                  </option>
                </Choice>
              ))}
              {row("theme", t.theme, (id) => (
                <Choice
                  id={id}
                  value={values.theme}
                  disabled={!enabled}
                  onChange={(picked) => {
                    const value = picked;
                    if (value === "custom") void chooseCustom();
                    else if (isThemeChoice(value)) set("theme", value);
                  }}
                >
                  <option value="system">{t.themeChoices.system}</option>
                  <option value="dark">{t.themeChoices.dark}</option>
                  <option value="light">{t.themeChoices.light}</option>
                  <option value="custom">{t.themeChoices.custom}</option>
                </Choice>
              ))}
              {row("layout", t.layout, (id) => (
                <Choice
                  id={id}
                  value={values.layout}
                  disabled={!enabled}
                  onChange={(picked) => {
                    const next = picked;
                    if (isLayout(next)) set("layout", next);
                  }}
                >
                  <option value="lift">{t.layouts.lift}</option>
                  <option value="times">{t.layouts.times}</option>
                  <option value="focus">{t.layouts.focus}</option>
                </Choice>
              ))}
              {recordCueRow}
              {todayRow}
              {holdingTopRow}
              {holdingFrontRow}
            </ul>
            {resetAveragesButton}
            {values.theme === "custom" && view.customTheme && (
              <ThemeEditor
                app={app}
                saved={view.customTheme}
                enabled={enabled}
                words={words}
              />
            )}
            {sizeRows}
          </>
        )}
        {section === "keys" && (
          <ShortcutSettings
            app={app}
            view={view}
            words={words}
            enabled={enabled}
            keys={keys}
          />
        )}
        {section === "more" && (
          // A phone's second rank: the gestures, then what is set once and left.
          <>
            <ShortcutSettings
              app={app}
              view={view}
              words={words}
              enabled={enabled}
              keys={false}
            />
            <ul data-part="data" data-group="about">
              <AboutRows words={t} />
            </ul>
          </>
        )}
        {section === "data" && (
          <>
            <ul data-part="data">
              <AccountRow
                client={account}
                language={words.language}
                from="#/settings/data"
                text="everywhere"
              />
              <li
                data-setting="import"
                onDragOver={(event) => {
                  if (
                    importEnabled &&
                    !busy &&
                    event.dataTransfer.types.includes("Files")
                  )
                    event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const file = event.dataTransfer.files[0];
                  if (file && importEnabled && !busy)
                    void files.choose(file, "import");
                }}
              >
                <span id="data-import">{t.importFrom}</span>{" "}
                <label data-action="import-file">
                  {t.restoreChoose}
                  <input
                    type="file"
                    accept=".json,.txt,.csv,.tsv,application/json,text/plain,text/csv"
                    aria-describedby="data-import"
                    ref={picker}
                    disabled={!importEnabled || busy}
                    onChange={({ currentTarget }) => {
                      const file = currentTarget.files?.[0];
                      currentTarget.value = "";
                      if (file) void files.choose(file, "import");
                    }}
                  />
                </label>
              </li>
              {under("import")}
              <li data-setting="backup">
                <span id="data-backup">{t.backup}</span>{" "}
                <button
                  type="button"
                  data-action="backup-save"
                  aria-describedby="data-backup"
                  disabled={!dataEnabled || busy}
                  onClick={() => void files.saveBackup()}
                >
                  {t.backupSave}
                </button>
              </li>
              {under("backup")}
              <li data-setting="restore">
                <span id="data-restore">{t.restore}</span>{" "}
                <label data-action="backup-restore">
                  {t.restoreChoose}
                  <input
                    type="file"
                    accept=".json,.txt,.csv,.tsv,application/json,text/plain,text/csv"
                    aria-describedby="data-restore"
                    ref={restorePicker}
                    disabled={!dataEnabled || busy}
                    onChange={({ currentTarget }) => {
                      const file = currentTarget.files?.[0];
                      currentTarget.value = "";
                      if (file) void files.choose(file, "restore");
                    }}
                  />
                </label>
              </li>
              {under("restore")}
              {earlier && (
                <li data-setting="earlier">
                  <span id="data-earlier">{t.earlier}</span>{" "}
                  <button
                    type="button"
                    data-action="earlier-add"
                    aria-describedby="data-earlier"
                    disabled={busy}
                    onClick={() => void files.addEarlier()}
                  >
                    {t.earlierAdd}
                  </button>
                </li>
              )}
              {earlier && under("earlier")}
              {exportRows}
              {resetRow}
              {!phone &&
                !(
                  view.dbState?.kind === "persistent" && view.dbState.backups
                ) && <AboutRows words={t} />}
            </ul>
            {view.dbState?.kind === "persistent" && view.dbState.backups && (
              <BackupSettings
                app={app}
                backups={view.dbState.backups}
                words={words}
              />
            )}
            {!phone &&
              view.dbState?.kind === "persistent" &&
              view.dbState.backups && (
                <ul data-part="data">
                  <AboutRows words={t} />
                </ul>
              )}
            <SupportRows words={t} />
          </>
        )}
      </div>
    </main>
  );
}

/**
 * The privacy, rules and licences pages and the version, ahead of Support.
 */
function AboutRows({
  words,
}: {
  words: {
    privacy: string;
    rules: string;
    licences: string;
    keysOpen: string;
    version: string;
  };
}) {
  return (
    <>
      <li data-setting="privacy">
        <span id="data-privacy">{words.privacy}</span>{" "}
        <a
          href="privacy.html"
          data-action="page-open"
          aria-describedby="data-privacy"
        >
          {words.keysOpen}
        </a>
      </li>
      <li data-setting="rules">
        <span id="data-rules">{words.rules}</span>{" "}
        <a
          href="terms.html"
          data-action="page-open"
          aria-describedby="data-rules"
        >
          {words.keysOpen}
        </a>
      </li>
      <li data-setting="licences">
        <span id="data-licences">{words.licences}</span>{" "}
        <a
          href="licenses.html"
          data-action="page-open"
          aria-describedby="data-licences"
        >
          {words.keysOpen}
        </a>
      </li>
      <VersionRow label={words.version} />
    </>
  );
}

function SupportRows({ words }: { words: Text["settings"] }) {
  const links = supportLinks(words, inPhoneApp());
  return (
    <section aria-labelledby="settings-support" data-part="settings-support">
      {/* The heading is the way to the support page; the lines under it go out. */}
      <h2 id="settings-support">
        <a href="support.html" data-action="support-page">
          {words.support}
        </a>
      </h2>
      <ul>
        {links.map(
          ([label, url]) =>
            url && (
              <li key={url}>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {label}
                </a>
              </li>
            ),
        )}
      </ul>
    </section>
  );
}

function VersionRow({ label }: { label: string }) {
  return (
    <li data-setting="version">
      <span>{label}</span> <span data-part="version-value">{appVersion()}</span>
    </li>
  );
}

/**
 * Desktop: the automatic copies. Where they go, the newest, a copy now, and the week of
 * copies, each restorable after a confirmation (the current history is copied first).
 */
function BackupSettings({
  app,
  backups,
  words,
}: {
  app: AppState;
  backups: NativeBackups;
  words: Text;
}) {
  const t = words.settings;
  const [folder, setFolder] = useState("");
  const [copies, setCopies] = useState<BackupMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(backups.lastError);
  const [asking, setAsking] = useState<BackupMeta | null>(null);
  // The year only when it is not this one, as under a past solve: the newest copy's time
  // and its Copy now share one line on a 320 px phone.
  const when = (copy: BackupMeta) => {
    const at = new Date(copy.createdAt);
    return at.toLocaleString(words.locale, {
      day: "numeric",
      month: "short",
      ...(at.getFullYear() !== new Date().getFullYear() && {
        year: "numeric",
      }),
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  useEffect(() => {
    let live = true;
    void Promise.all([backups.folder(), backups.list()])
      .then(([where, list]) => {
        if (!live) return;
        setFolder(where);
        setCopies(list);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [backups]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    try {
      await work();
    } finally {
      setError(backups.lastError);
      setBusy(false);
    }
  }
  const copyNow = () =>
    act(async () => {
      try {
        await backups.now();
        setCopies(await backups.list());
        setStatus(t.backupDone);
      } catch {
        /* Shown from lastError. */
      }
    });
  const choose = () =>
    act(async () => {
      try {
        const picked = await backups.choose();
        if (picked === null) return;
        setFolder(picked);
        setCopies(await backups.list());
      } catch {
        setStatus(t.backupFolderFailed);
      }
    });
  const restore = (copy: BackupMeta) =>
    act(async () => {
      try {
        await app.flushPending();
        await backups.restore(copy.id);
        location.reload();
      } catch (error) {
        setAsking(null);
        setStatus(
          error === "newer_backup_schema"
            ? t.restoreProblem.newer
            : t.restoreFailed,
        );
      }
    });

  const newest = copies[0];
  return (
    <>
      <h2>{t.backups}</h2>
      <ul data-part="backups">
        <li data-setting="backup-folder">
          <span>{t.backupFolder}</span>{" "}
          <span data-part="backup-value">
            <output title={folder}>
              <span>{folder}</span>
            </output>
            <button
              type="button"
              data-action="backup-folder"
              disabled={busy}
              onClick={() => void choose()}
            >
              {t.backupFolderChange}
            </button>
          </span>
        </li>
        <li data-setting="backup-last">
          <span>{t.backupLast}</span>{" "}
          <span data-part="backup-value">
            <output>{newest ? when(newest) : t.backupNone}</output>
            <button
              type="button"
              data-action="backup-now"
              disabled={busy}
              onClick={() => void copyNow()}
            >
              {error ? t.backupRetry : t.backupNow}
            </button>
          </span>
        </li>
        {copies.map((copy) => (
          <li key={copy.id} data-backup={copy.id}>
            <span>{when(copy)}</span>{" "}
            <button
              type="button"
              data-action="backup-restore-copy"
              disabled={busy}
              onClick={() => setAsking(copy)}
            >
              {t.backupRestore}
            </button>
          </li>
        ))}
      </ul>
      {asking && (
        <p data-part="backup-confirm">
          {t.backupConfirm(when(asking))}{" "}
          <button
            type="button"
            data-action="backup-confirm"
            disabled={busy}
            onClick={() => void restore(asking)}
          >
            {t.backupRestore}
          </button>{" "}
          <button
            type="button"
            data-action="backup-cancel"
            disabled={busy}
            onClick={() => setAsking(null)}
          >
            {t.backupCancel}
          </button>
        </p>
      )}
      <p
        data-part="data-result"
        data-kind={error ? "error" : undefined}
        role="status"
      >
        {error ? t.backupError(error) : status}
      </p>
    </>
  );
}
