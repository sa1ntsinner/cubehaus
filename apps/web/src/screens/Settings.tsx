import {
  CROSS_COLOURS,
  type CrossColour,
  eventInfo,
  faceOfCrossColour,
} from "@cubehaus/core";
import { type FaceLetter, frontsFor } from "@cubehaus/cube/holding";
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  lazy,
  type ReactNode,
  type Ref,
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
import { ActivityRows } from "../activity/ActivityRows";
import type { AppState, AppView } from "../app-state";
import type { BackupMeta, NativeBackups } from "../db/native";
import { HardwareRows } from "../hardware/HardwareRows";
import { setTimerButton, useTimerButton } from "../input/activation";
import {
  type MenuId,
  optionalTrainers,
  shortcuts,
  standardSets,
  validHiddenMenus,
} from "../menu-visibility";
import { backToTimer, replaceRoute } from "../navigation";
import type { HostPad } from "../pad/host";
import { PairingRows } from "../pad/PairingRows";
import type { SocialClient } from "../social/client";
import { PHONE_APP_BETA, PHONE_APP_URL, supportLinks } from "../support-config";
import { BackupStamp } from "./BackupStamp";
import { Choice } from "./Choice";
import { Group } from "./SettingsGroup";
import { findSettings } from "./settings-find";
import "../design/settings.css";

import { ACCENTS } from "../accent";
import { keysShown, watchKeys } from "../input/hardware-keys";
import {
  isTouchPhone,
  isTouchScreen,
  watchTouchPhone,
} from "../input/touch-screen";
import { ACTIONS } from "../keys/actions";
import { groupOf, KEY_GROUPS, shortTitle } from "../keys/groups";
import { capsText, Keycaps } from "../keys/Keycaps";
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
import { isThemeChoice, type ThemeChoice } from "../theme";
import { BASE_TOKENS, resolvedTokens } from "../theme-editor";
import { tourWords } from "../tour-words";
import { UsageRow } from "../usage/UsageRow";
import { appVersion } from "../version";
import {
  DEFAULT_SIZES,
  SIZE_MAX,
  SIZE_MIN,
  stepSize,
  VIEW_PARTS,
} from "../view-size";
import { Back } from "./Back";
import { type DataControl, useDataFiles } from "./data-files";
import { ImportPreviewPanel, UndoImport } from "./Import";
import { Segmented } from "./Segmented";
import { Stepper, Switch } from "./Switch";
import { Tabs } from "./Tabs";
import { ThemeEditor } from "./ThemeEditor";
import { isWide, watchWide } from "./wide";

const GestureHelp = lazy(() =>
  import("../keys/Help").then(({ Help }) => ({ default: Help })),
);
const Welcome = lazy(() =>
  import("./Welcome").then(({ Welcome }) => ({ default: Welcome })),
);
// Every 0.10 s, and 0.55 s, the plan's third named hold.
const holdChoices = [0, 100, 200, 300, 400, 500, 550, 600, 700, 800, 900, 1000];

/*
 * The grammar of every row (DESIGN.md section 17c, *The group*): a list is a rounded
 * group (`ul[data-look="group"]`) of rows, each `li[data-setting]` with its name at the
 * left and its control at the right; a group may have a heading over it and one quiet
 * line under it. Controls are the shared ones: a switch for on and off, the segmented
 * choice for two to four values, the menu plate for more, a stepper for a number, a
 * compact plate for an action, a whole row as a link for a page.
 */
/** A row that is a way to a page or a sheet: the whole row is the link, a chevron at its end. */
function LinkRow({
  setting,
  label,
  value,
  href,
  action,
  external,
  onClick,
  buttonRef,
}: {
  setting?: string;
  label: string;
  /** A word at the row's end, before its mark, quiet. */
  value?: string;
  href?: string;
  action?: string;
  external?: boolean;
  onClick?: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const inner = (
    <>
      <span>{label}</span>
      {value && <span data-part="row-value">{value}</span>}
      <span
        data-part="row-mark"
        data-kind={external ? "out" : "in"}
        aria-hidden="true"
      />
    </>
  );
  return (
    <li data-setting={setting} data-row="link">
      {href ? (
        <a
          href={href}
          data-action={action}
          {...(external
            ? { target: "_blank", rel: "noopener noreferrer" }
            : {})}
          onClick={onClick}
        >
          {inner}
        </a>
      ) : (
        <button
          ref={buttonRef}
          type="button"
          data-action={action}
          onClick={onClick}
        >
          {inner}
        </button>
      )}
    </li>
  );
}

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
  const bindingRow = (spec: (typeof ACTIONS)[number]) => {
    const bound = keysFor(view.keymap, spec.id);
    const active = capture === spec.id;
    const title = spec.title[language];
    const shown = bound.length
      ? bound.map((binding) => capsText(binding, language)).join(" · ")
      : t.keysUnbound;
    return (
      <li
        key={spec.id}
        data-binding={spec.id}
        data-capturing={active || undefined}
      >
        <span data-part="binding-name">
          {shortTitle(spec.id, spec.title)[language]}
        </span>
        <button
          type="button"
          data-action="binding-remove"
          disabled={!enabled || bound.length === 0}
          aria-disabled={saving || undefined}
          aria-label={`${t.keysRemove} · ${title}`}
          onClick={(event) => {
            if (saving) return;
            // Unbound, the word is off: the keyboard goes to the keys beside it.
            (
              event.currentTarget.nextElementSibling as HTMLElement | null
            )?.focus();
            void save({ ...view.keymap, [spec.id]: [] }, spec.id);
          }}
        >
          {t.keysRemove}
        </button>
        <button
          type="button"
          data-action="binding-change"
          data-unbound={bound.length === 0 || undefined}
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
            setCapture((current) => (current === spec.id ? null : current))
          }
          onKeyDown={(event) => {
            if (!active || event.code === "Tab" || event.repeat) return;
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
            void save({ ...view.keymap, [spec.id]: [binding] }, spec.id);
          }}
        >
          <span data-part="binding-keys">
            {active ? (
              t.keysPress
            ) : bound.length ? (
              <Keycaps bindings={bound} language={language} />
            ) : (
              t.keysUnbound
            )}
          </span>
        </button>
        {noticeLine(spec.id)}
      </li>
    );
  };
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
        <Group id="keys-ways">
          {keys && (
            <LinkRow
              setting="commands"
              label={words.paletteTitle}
              href="#/commands"
              action="commands-open"
            />
          )}
          {isTouchScreen() && (
            <LinkRow
              setting="gestures"
              label={words.gestures.guide}
              action="settings-gestures"
              buttonRef={gestureButton}
              onClick={() => setGuideOpen(true)}
            />
          )}
          <LinkRow
            setting="tour"
            label={tourWords[language].open}
            href="#/tour"
            action="tour-open"
          />
        </Group>
        {keys &&
          KEY_GROUPS.map((group) => {
            const specs = ACTIONS.filter(
              (spec) => groupOf(spec.id) === group.id,
            );
            return specs.length === 0 ? null : (
              <Group
                key={group.id}
                id={`keys-${group.id}`}
                title={group.title[language]}
                part="bindings"
              >
                {specs.map(bindingRow)}
              </Group>
            );
          })}
        {keys && (
          <Group id="keys-reset">
            <li data-setting="keyboard-reset">
              <span>{t.keysAll}</span>
              <span data-part="row-actions">
                {resetFrom && (
                  <button
                    type="button"
                    data-action="keyboard-reset-undo"
                    data-look="plate"
                    data-size="compact"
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
                <button
                  type="button"
                  data-action="keyboard-reset"
                  data-look="plate"
                  data-size="compact"
                  data-tone="quiet"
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
              </span>
              {noticeLine(null)}
            </li>
          </Group>
        )}
      </div>
    </section>
  );
}

/** The six colours, white and yellow first, then round the sides. */
const COLOUR_ORDER: readonly FaceLetter[] = ["U", "D", "F", "R", "B", "L"];

/**
 * Settings is five short lists, one on screen at a time, picked from a row of words (a
 * sidebar on a wide window). A phone has no keys: its fifth is More, the rows of second
 * rank folded together.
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
          data-look="menu"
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
                data-look="plate"
                data-size="compact"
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
            data-look="plate"
            data-size="compact"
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

/**
 * The theme as small pictures of the timer in it (DESIGN.md section 5, *Appearance*): the
 * ground, a line of scramble in the theme's turn colours, the time and a column of the
 * file. System is the dark and the light halves; Custom is the saved theme's own colours.
 * A radio group: one Tab stop, ← → walk it, a press chooses.
 */
const THEMES: readonly ThemeChoice[] = ["system", "dark", "light", "custom"];
function ThemePreview({
  colours,
}: {
  colours: {
    ground: string;
    ink: string;
    dim: string;
    line: string;
    prime: string;
    double: string;
  };
}) {
  return (
    <span
      data-part="theme-picture"
      style={
        {
          "--pv-ground": colours.ground,
          "--pv-ink": colours.ink,
          "--pv-dim": colours.dim,
          "--pv-line": colours.line,
          "--pv-prime": colours.prime,
          "--pv-double": colours.double,
        } as CSSProperties
      }
    >
      <span data-part="pv-scramble">
        <i />
        <i data-c="prime" />
        <i />
        <i data-c="double" />
        <i />
        <i data-c="prime" />
        <i />
      </span>
      <span data-part="pv-time">12.34</span>
      <span data-part="pv-file">
        <i />
        <i />
        <i data-on="" />
        <i />
      </span>
    </span>
  );
}
function ThemePicker({
  value,
  names,
  custom,
  disabled,
  onChange,
}: {
  value: ThemeChoice;
  names: Record<ThemeChoice, string>;
  custom: ReturnType<typeof resolvedTokens> | null;
  disabled: boolean;
  onChange: (theme: ThemeChoice) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // A name too long for its column (a wide face: Linux, Verdana) draws smaller, down to
  // 11 px, so it stands whole under its picture; measured again on every change of room.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the names are what is measured.
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const fit = () => {
      for (const name of box.querySelectorAll<HTMLElement>(
        '[data-part="theme-name"]',
      )) {
        name.style.removeProperty("font-size");
        if (name.scrollWidth <= name.clientWidth + 1) continue;
        const size = Number.parseFloat(getComputedStyle(name).fontSize);
        const next = Math.max(
          11,
          Math.floor(((size * name.clientWidth) / name.scrollWidth) * 2) / 2,
        );
        name.style.fontSize = `${next}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    void document.fonts?.ready.then(fit);
    return () => observer.disconnect();
  }, [names]);
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = THEMES.indexOf(value);
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? THEMES[Math.min(at + 1, THEMES.length - 1)]
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? THEMES[Math.max(at - 1, 0)]
          : event.key === "Home"
            ? THEMES[0]
            : event.key === "End"
              ? THEMES[THEMES.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    if (next !== value) onChange(next);
    list.current
      ?.querySelector<HTMLElement>(`[role="radio"][data-value="${next}"]`)
      ?.focus({ preventScroll: true });
  };
  const dark = BASE_TOKENS.dark;
  const light = BASE_TOKENS.light;
  return (
    <div
      ref={list}
      id="setting-theme"
      role="radiogroup"
      aria-labelledby="settings-group-theme"
      data-part="theme-choices"
      data-value={value}
      onKeyDown={keys}
    >
      {THEMES.map((theme) => {
        const on = theme === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a picture that presses as every control does; a native radio cannot hold it.
          <button
            key={theme}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-value={theme}
            data-on={on ? "" : undefined}
            disabled={disabled}
            onClick={() => {
              if (!on) onChange(theme);
            }}
          >
            <span data-part="theme-frame" data-theme-choice={theme}>
              {theme === "system" ? (
                <>
                  <ThemePreview colours={dark} />
                  <ThemePreview colours={light} />
                </>
              ) : (
                <ThemePreview
                  colours={
                    theme === "dark"
                      ? dark
                      : theme === "light"
                        ? light
                        : (custom ?? dark)
                  }
                />
              )}
            </span>
            <span data-part="theme-name" data-label={names[theme]}>
              {names[theme]}
            </span>
          </button>
        );
      })}
    </div>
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
  const wide = useSyncExternalStore(watchWide, isWide);
  const [menusOpen, setMenusOpen] = useState(false);
  const [hardwareSheet, setHardwareSheet] = useState(false);
  const [resetAsking, setResetAsking] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const resetButton = useRef<HTMLButtonElement>(null);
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
    const close = (event: globalThis.KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        document.querySelector("dialog[open]") ||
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
  const database = view.dbState;
  const enabled =
    database?.kind === "persistent" || database?.kind === "memory";
  const timed = eventInfo(session?.event ?? "333").kind === "time";
  const [query, setQuery] = useState("");
  const [jump, setJump] = useState<{
    key: string;
    section: SettingsSection;
  } | null>(null);
  const searchLabel =
    words.language === "ru" ? "Поиск по настройкам" : "Search settings";
  const requested = /^#\/settings\/find\/([a-zA-Z0-9.-]+)$/.exec(route)?.[1];
  const results = findSettings(words, requested ?? query, {
    phone,
    bindings: keys,
  }).filter(({ key, section }) => {
    if (requested && key !== requested) return false;
    if (
      key.startsWith("theme-") &&
      (values.theme !== "custom" || !view.customTheme)
    )
      return false;
    if (
      key.startsWith("menu-") &&
      values.minimalToolbar &&
      shortcuts.some((id) => key === `menu-${id}`)
    )
      return false;
    if (!sections.includes(section)) return false;
    switch (key) {
      case "gestures":
        return isTouchScreen();
      case "commands":
      case "keyboard-reset":
        return keys && !phone;
      case "phone-app":
        return !inPhoneApp();
      case "theme-strength":
        return !!view.customTheme?.image;
      case "reset-averages":
        return Object.hasOwn(
          values.statSlots,
          slotKey(session?.event ?? "333", values.layout),
        );
      case "backup-folder":
      case "backup-last":
        return view.dbState?.kind === "persistent" && !!view.dbState.backups;
      case "earlier":
        return (
          view.dbState?.kind === "persistent" && !!view.dbState.mergeEarlier
        );
      case "apart":
        return offersApart;
      case "crossColours":
        return session?.event === "333" && values.cross === "assigned";
      case "startMode":
        return keys && values.timerInput === "keys";
      case "awake":
        return canKeepAwake();
      case "vibration":
        return inPhoneApp();
      case "hardware":
        return timed && values.timerInput !== "keys";
      case "phone-pad":
        return !phone;
      case "training":
      case "cross":
        return session?.event === "333";
      case "splits":
        return session && allowsSplits(session.event, values.entry);
      case "entry":
        return session && timed;
      case "smartCube":
      case "timerInput":
        return timed;
      case "inspection":
        return session && eventInfo(session.event).inspectionMs !== null;
      default:
        return true;
    }
  });
  const openSetting = (item: (typeof results)[number]) => {
    setQuery("");
    if (item.key === "account") {
      location.hash = "#/settings/account";
      return;
    }
    setJump(item);
    if (item.key === "menus" || item.key.startsWith("menu-"))
      setMenusOpen(true);
    if (section !== item.section) replaceRoute(`#/settings/${item.section}`);
  };
  const targetSection = requested ? results[0]?.section : undefined;
  useLayoutEffect(() => {
    if (!requested) return;
    if (targetSection) {
      setJump({ key: requested, section: targetSection });
      if (requested === "menus" || requested.startsWith("menu-"))
        setMenusOpen(true);
    }
    replaceRoute(`#/settings/${targetSection ?? section}`);
  }, [requested, targetSection, section]);
  useLayoutEffect(() => {
    if (!jump || jump.section !== section || requested) return;
    const row = document.querySelector<HTMLElement>(
      jump.key.startsWith("binding-")
        ? `#settings-panel [data-binding="${jump.key.slice(8)}"]`
        : jump.key === "support"
          ? "#settings-support"
          : `#settings-panel [data-setting="${jump.key}"]`,
    );
    if (row) {
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "center", behavior: "instant" });
    }
    setJump(null);
  }, [jump, section, requested]);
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

  const dataEnabled = enabled && !!database.exportBackup;
  const importEnabled =
    enabled && !!database.previewImport && !!database.importFile;
  const exportEnabled = enabled && !!database.exportFile;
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
      {control === "import" && !files.pending && files.lastImport && (
        <li data-part="data-under">
          <UndoImport
            key={files.lastImport.token}
            name={files.lastImport.name}
            words={words}
            disabled={busy || !importEnabled}
            onUndo={() => void files.undoImport(files.lastImport?.token)}
          />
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
  function chooseCustom() {
    const base =
      values.theme === "light" || values.theme === "dark"
        ? values.theme
        : document.documentElement.dataset.theme === "light"
          ? "light"
          : "dark";
    void app.selectCustomTheme(base);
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
  /** A row whose control a `<label>` can name (a switch, a menu, a field). */
  const row = (
    key: string,
    label: string,
    control: (id: string) => ReactNode,
  ) => (
    <li data-setting={key}>
      <label htmlFor={`setting-${key}`}>{label}</label>
      {control(`setting-${key}`)}
    </li>
  );
  /** A row whose control is a group (segmented, stepper): the name labels it by id. */
  const groupRow = (
    key: string,
    label: string,
    control: (id: string, labelId: string) => ReactNode,
  ) => (
    <li data-setting={key}>
      <span id={`setting-${key}-label`}>{label}</span>
      {control(`setting-${key}`, `setting-${key}-label`)}
    </li>
  );
  const switchRow = (
    key: string,
    label: string,
    checked: boolean,
    onChange: (on: boolean) => void,
    value?: readonly [string, string],
  ) =>
    row(key, label, (id) => (
      <Switch
        id={id}
        checked={checked}
        disabled={!enabled}
        value={value}
        onChange={onChange}
      />
    ));
  const menuSwitch = (id: MenuId, label: string) => {
    const hidden = values.hiddenMenus;
    const visible = !hidden.includes(id);
    const last =
      visible &&
      standardSets.every((each) => each === id || hidden.includes(each));
    return (
      <Fragment key={id}>
        {row(`menu-${id}`, label, (control) => (
          <Switch
            id={control}
            disabled={!enabled || last}
            checked={visible}
            onChange={(on) =>
              void app.setSetting("hiddenMenus", (current) => {
                const next = on
                  ? current.filter((each) => each !== id)
                  : [...current, id];
                return validHiddenMenus(next) ? next : current;
              })
            }
          />
        ))}
      </Fragment>
    );
  };
  const segmentedRow = <Id extends string>(
    key: string,
    label: string,
    options: readonly Id[],
    value: Id,
    name: (id: Id) => string,
    onChange: (id: Id) => void,
    heard?: (id: Id) => string,
  ) =>
    groupRow(key, label, (id, labelId) => (
      <Segmented
        id={id}
        part={`setting-${key}-choice`}
        size="compact"
        labelledBy={labelId}
        label={label}
        options={options}
        value={value}
        disabled={!enabled}
        name={name}
        onChange={onChange}
        item={heard ? (each) => ({ "aria-label": heard(each) }) : undefined}
      />
    ));
  // The two keys of a two-hand start, as Settings › Shortcuts binds them.
  const handBindings = (["timer.handLeft", "timer.handRight"] as const)
    .map((id) => keysFor(view.keymap, id)[0])
    .filter((binding): binding is string => !!binding);
  const startModeRow = segmentedRow(
    "startMode",
    t.startMode,
    ["space", "two-hand"] as const,
    values.startMode,
    (id) => (id === "space" ? t.startSpace : t.startTwoHand),
    (picked) => set("startMode", picked),
  );
  const accentRow = segmentedRow(
    "accent",
    t.accent,
    ACCENTS,
    values.accent,
    (id) => t.accentChoices[id],
    (picked) => set("accent", picked),
    (id) => t.accentChoices[id],
  );
  const precisionRow = segmentedRow(
    "precision",
    t.precision,
    ["2", "3"] as const,
    values.precision === 3 ? "3" : "2",
    (id) => (id === "3" ? "12.345" : "12.34"),
    (picked) => set("precision", picked === "3" ? 3 : 2),
    (id) => id,
  );
  const algorithmsRow = switchRow(
    "algorithms",
    t.algorithmsRow,
    values.algorithms,
    (on) => set("algorithms", on),
  );
  const awakeRow =
    canKeepAwake() &&
    switchRow("awake", t.awake, values.awake, (on) => set("awake", on));
  // The phone app's haptics: a row only where there are any (section 15a).
  const timerButton = useTimerButton();
  const vibrationRow =
    inPhoneApp() &&
    switchRow("vibration", t.vibration, values.vibration, (on) =>
      set("vibration", on),
    );
  // The one row that sets the open session apart: off, the rows above are every
  // session's; on, they are this session's own.
  const apartRow =
    session &&
    offersApart &&
    switchRow(
      "apart",
      t.apart,
      view.apart,
      (on) => void app.setApart(session.id, on),
    );
  // The last row of Data: one question in a line under it, then every setting goes back
  // to its default. Solves are not settings.
  const resetRow = (
    <li data-setting="reset-all">
      <span>{t.resetAll}</span>
      <button
        ref={resetButton}
        type="button"
        data-action="reset-all"
        data-look="plate"
        data-size="compact"
        data-tone="quiet"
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
          <span>{t.resetAllAsk}</span>
          <span data-part="row-actions">
            <button
              type="button"
              data-action="reset-all-cancel"
              data-look="plate"
              data-size="compact"
              onClick={() => {
                // The question goes: the keyboard goes back to the reset.
                flushSync(() => setResetAsking(false));
                resetButton.current?.focus({ preventScroll: true });
              }}
            >
              {t.resetAllCancel}
            </button>
            <button
              type="button"
              data-action="reset-all-confirm"
              data-look="plate"
              data-size="compact"
              data-tone="danger"
              onClick={() => {
                flushSync(() => setResetAsking(false));
                resetButton.current?.focus({ preventScroll: true });
                void app.resetSettings().then((before) => {
                  setResetUndo(before);
                  setResetDone(true);
                });
              }}
            >
              {t.resetAllAction}
            </button>
          </span>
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
              data-look="plate"
              data-size="compact"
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
  const recordCueRow = switchRow(
    "recordCue",
    t.recordCue,
    values.recordCue,
    (on) => set("recordCue", on),
  );
  const todayRow = switchRow("today", t.today, values.today, (on) =>
    set("today", on),
  );
  const adviceRow = switchRow("advice", t.advice, values.advice, (on) =>
    set("advice", on),
  );
  const holdingTopRow = row("holdingTop", t.holdingTop, (id) => (
    <Choice
      id={id}
      data-look="menu"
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
      data-look="menu"
      value={values.front === "any" ? "any" : values.holding[1]}
      disabled={!enabled}
      onChange={(picked) => {
        if (picked === "any") {
          set("front", "any");
          return;
        }
        // One after the other: both are in the one stored row of settings.
        void app
          .setSetting("holding", `${values.holding[0]}${picked}`)
          .then(() => app.setSetting("front", "fixed"));
      }}
    >
      <option value="any">{t.holdingAny}</option>
      {frontsFor(values.holding[0] as FaceLetter).map((face) => (
        <option key={face} value={face}>
          {colourName(face)}
        </option>
      ))}
    </Choice>
  ));
  const resetAveragesRow = Object.hasOwn(
    values.statSlots,
    slotKey(session?.event ?? "333", values.layout),
  ) && (
    <li data-setting="reset-averages">
      <span>{t.statsLabel}</span>
      <button
        type="button"
        data-action="reset-averages"
        data-look="plate"
        data-size="compact"
        aria-label={words.resetAverages}
        onClick={() => void app.resetStatSlots()}
      >
        {t.statsReset}
      </button>
    </li>
  );
  const sizeGroup = (
    <Group
      id="sizes"
      title={words.sizes.title}
      part="sizes"
      action={
        VIEW_PARTS.some((part) => values.sizes[part] !== 100) && (
          <button
            type="button"
            data-action="reset-sizes"
            data-look="plate"
            data-size="compact"
            disabled={!enabled}
            onClick={() => set("sizes", DEFAULT_SIZES)}
          >
            {words.sizes.reset}
          </button>
        )
      }
    >
      {VIEW_PARTS.map((part) =>
        groupRow(`size-${part}`, words.sizes.part[part], (id, labelId) => (
          <Stepper
            id={id}
            aria-labelledby={labelId}
            data-size-control={part}
            label={words.sizes.part[part]}
            less={t.sizeLess}
            more={t.sizeMore}
            value={values.sizes[part]}
            min={SIZE_MIN}
            max={SIZE_MAX}
            format={(percent) => `${percent} %`}
            disabled={!enabled}
            onStep={(direction) =>
              void app.setSetting("sizes", (sizes) =>
                stepSize(part, direction, sizes),
              )
            }
          />
        )),
      )}
    </Group>
  );
  const exportRow = (
    format: "cstimer" | "csv",
    setting: string,
    label: string,
    sessionAction: string,
    allAction: string,
  ) => (
    <li data-setting={setting}>
      <span id={`data-${setting}`}>{label}</span>
      <span data-part="export-choice">
        <button
          type="button"
          data-action={sessionAction}
          data-look="plate"
          data-size="compact"
          aria-describedby={`data-${setting}`}
          disabled={!exportEnabled || busy || !view.current}
          onClick={() => {
            setExportedFrom(format);
            void files.saveExport(format, view.current ?? undefined);
          }}
        >
          {t.exportSession}
        </button>
        <button
          type="button"
          data-action={allAction}
          data-look="plate"
          data-size="compact"
          aria-describedby={`data-${setting}`}
          disabled={!exportEnabled || busy}
          onClick={() => {
            setExportedFrom(format);
            void files.saveExport(format);
          }}
        >
          {t.exportAll}
        </button>
      </span>
    </li>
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
        <Back href="#/settings" data-action="settings-close">
          {t.title}
        </Back>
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
  const backupsHere =
    view.dbState?.kind === "persistent" && view.dbState.backups
      ? view.dbState.backups
      : null;
  return (
    <main
      data-look="page"
      data-part="settings"
      data-layout={wide ? "sidebar" : "tabs"}
      data-no-timer
    >
      <Back href="#/" data-action="settings-close">
        {words.backToTimer}
      </Back>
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
      <div
        data-part="settings-body"
        data-searching={query.trim() ? true : undefined}
      >
        <nav data-part="settings-nav" aria-label={t.title}>
          <input
            type="search"
            data-action="find-setting"
            placeholder={searchLabel}
            aria-label={searchLabel}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape" && query) {
                event.preventDefault();
                setQuery("");
              }
              if (event.key === "Enter" && results[0]) {
                event.preventDefault();
                openSetting(results[0]);
              }
            }}
          />
          {query.trim() &&
            (results.length ? (
              <ul data-part="settings-results">
                {results.map((item) => (
                  <li key={item.key}>
                    <button type="button" onClick={() => openSetting(item)}>
                      <span>{item.label}</span>
                      <small>{t.sections[item.section]}</small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status">
                {words.language === "ru" ? "Ничего не найдено" : "No results"}
              </p>
            ))}
          <Tabs
            part="settings-sections"
            ids={sections}
            selected={section}
            label={t.title}
            panel="settings-panel"
            orientation={wide ? "vertical" : undefined}
            href={(id) => `#/settings/${id}`}
            item={(id) => ({ id: `settings-tab-${id}`, "data-section": id })}
            name={(id) =>
              id === "keys" && !keys ? words.gestures.title : t.sections[id]
            }
            // One screen: Back leaves Settings, it does not walk the sections.
            choose={(id) => replaceRoute(`#/settings/${id}`)}
          />
        </nav>
        <div
          key={section}
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={`settings-tab-${section}`}
          data-part="settings-section"
          data-section={section}
        >
          {section === "session" && session && (
            // The settings of solving: every session's, or this one's own when it is
            // set apart (the last row; settings.ts `scopedSettings`).
            <>
              {(allowsSplits(session.event, values.entry) ||
                session.event === "333") && (
                <Group id="solving" part="settings-session-rows">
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
                  {session.event === "333" && (
                    <li data-setting="training">
                      <span>{words.drill.setting}</span>
                      <a
                        href="#/drills"
                        data-action="training-open"
                        data-look="plate"
                        data-size="compact"
                        // Heard alone, the drill's name says nothing of what it changes.
                        aria-label={`${words.drill.setting}: ${drillName(values.training, words) ?? words.drill.official}. ${words.drill.change}`}
                      >
                        <span data-part="training-current">
                          {drillName(values.training, words) ??
                            words.drill.official}
                        </span>
                      </a>
                    </li>
                  )}
                </Group>
              )}
              {session.event === "333" && (
                <Group id="cross" title={t.groups.cross}>
                  {segmentedRow(
                    "cross",
                    t.cross,
                    ["any", "assigned"] as const,
                    values.cross === "assigned" ? "assigned" : "any",
                    (id) => t.crossChoices[id],
                    (picked) => set("cross", picked, true),
                  )}
                  {values.cross === "assigned" && (
                    <li data-setting="crossColours">
                      <span id="setting-crossColours">{t.crossColours}</span>
                      <fieldset
                        data-part="cross-colours"
                        aria-labelledby="setting-crossColours"
                      >
                        {CROSS_COLOURS.map((colour) => (
                          <button
                            key={colour}
                            type="button"
                            data-action="cross-colour"
                            data-look="toggle"
                            data-size="compact"
                            data-colour={colour}
                            aria-pressed={inPlay.includes(colour)}
                            disabled={!enabled}
                            onClick={() => toggleColour(colour)}
                          >
                            <span data-part="cross-chip">
                              <span
                                data-part="cross-swatch"
                                data-face={faceOfCrossColour(colour)}
                                aria-hidden="true"
                              />
                              {words.cross.name[colour]}
                            </span>
                          </button>
                        ))}
                      </fieldset>
                    </li>
                  )}
                </Group>
              )}
              {apartRow && <Group id="apart">{apartRow}</Group>}
            </>
          )}
          {section === "timer" && (
            <>
              {(timed || (keys && values.timerInput === "keys")) && (
                <Group
                  id="start"
                  note={
                    keys &&
                    values.timerInput === "keys" &&
                    values.startMode === "two-hand" &&
                    handBindings.length > 0 && (
                      <span data-part="hand-note">
                        <Keycaps
                          bindings={handBindings}
                          language={values.language}
                        />
                        <span>{t.startHandsNote}</span>
                      </span>
                    )
                  }
                >
                  {session &&
                    timed &&
                    segmentedRow(
                      "entry",
                      t.entry,
                      ["timer", "typing"] as const,
                      values.entry === "typing" ? "typing" : "timer",
                      (id) =>
                        id === "timer" ? words.timer : words.entry.typing,
                      (picked) => set("entry", picked, true),
                    )}
                  {timed && (
                    <HardwareRows
                      values={values}
                      enabled={enabled}
                      set={(value) => set("timerInput", value)}
                      sheet={hardwareSheet || connectRoute}
                      phone={phone}
                      onSheet={(open) => {
                        setHardwareSheet(open);
                        if (!open && connectRoute)
                          replaceRoute("#/settings/timer");
                      }}
                    />
                  )}
                  {keys && values.timerInput === "keys" && startModeRow}
                </Group>
              )}
              {/* Inspection, its calls and the hold before the start: what a person sets
                  before a competition, in one place (inspection stays a setting of solving,
                  so a session set apart keeps its own, as time entry does). */}
              <Group id="inspection" title={t.groups.start}>
                {/* Blindfolded and Fewest Moves have no inspection to switch. */}
                {session &&
                  eventInfo(session.event).inspectionMs !== null &&
                  switchRow(
                    "inspection",
                    t.inspection,
                    values.inspection !== "off",
                    (on) => set("inspection", on ? "official" : "off", true),
                    ["official", "off"],
                  )}
                {segmentedRow(
                  "calls",
                  t.calls,
                  ["off", "tick", "voice"] as const,
                  values.calls,
                  (id) => t.callChoices[id],
                  (picked) => set("calls", picked),
                )}
                {row("holdMs", t.holdMs, (id) => (
                  <Choice
                    id={id}
                    data-look="menu"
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
              </Group>
              <Group id="running" title={t.groups.solving}>
                {segmentedRow(
                  "running",
                  t.running,
                  ["hundredths", "tenths", "seconds", "hidden"] as const,
                  values.running,
                  (id) =>
                    id === "hundredths"
                      ? "12.34"
                      : id === "tenths"
                        ? "12.3"
                        : id === "seconds"
                          ? "12"
                          : t.runningChoices.hidden,
                  (picked) => set("running", picked),
                  (id) => t.runningChoices[id],
                )}
                {precisionRow}
                {adviceRow}
              </Group>
              {(vibrationRow || awakeRow || algorithmsRow) && (
                <Group id="device">
                  {switchRow(
                    "timer-button",
                    words.language === "ru"
                      ? "Кнопка таймера без удержания"
                      : "Timer button without holding",
                    timerButton,
                    setTimerButton,
                  )}
                  {vibrationRow}
                  {awakeRow}
                  {algorithmsRow}
                </Group>
              )}
              {!phone && (
                <Group id="pad">
                  <PairingRows
                    host={hostPad}
                    enabled={enabled}
                    language={values.language}
                  />
                </Group>
              )}
            </>
          )}
          {section === "look" && (
            <>
              <Group id="theme" title={t.groups.theme} part="theme">
                <li data-setting="theme">
                  <ThemePicker
                    value={values.theme}
                    names={t.themeChoices}
                    custom={
                      view.customTheme ? resolvedTokens(view.customTheme) : null
                    }
                    disabled={!enabled}
                    onChange={(value) => {
                      if (value === "custom") chooseCustom();
                      else if (isThemeChoice(value)) set("theme", value);
                    }}
                  />
                </li>
              </Group>
              <Group id="accent" part="accent">
                {accentRow}
              </Group>
              {values.theme === "custom" && view.customTheme && (
                <ThemeEditor
                  app={app}
                  saved={view.customTheme}
                  enabled={enabled}
                  words={words}
                />
              )}
              <Group id="view">
                {segmentedRow(
                  "layout",
                  t.layout,
                  ["lift", "times", "focus"] as const,
                  isLayout(values.layout) ? values.layout : "lift",
                  (id) => t.layouts[id],
                  (picked) => set("layout", picked),
                )}
                {switchRow(
                  "minimalToolbar",
                  t.minimalToolbar,
                  values.minimalToolbar,
                  (on) => set("minimalToolbar", on),
                )}
                {recordCueRow}
                {todayRow}
                {resetAveragesRow}
                {segmentedRow(
                  "language",
                  t.language,
                  ["en", "ru"] as const,
                  values.language === "ru" ? "ru" : "en",
                  (id) => t.languages[id],
                  (picked) => set("language", picked),
                )}
                <li data-setting="menus" data-row="link">
                  <button
                    type="button"
                    data-action="customize-menus"
                    aria-expanded={menusOpen}
                    onClick={() => setMenusOpen(!menusOpen)}
                  >
                    <span>{t.menus}</span>
                    <span
                      data-part="row-mark"
                      data-kind="in"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              </Group>
              {menusOpen && (
                <>
                  {!values.minimalToolbar && (
                    <Group id="timer-menus" title={t.timerMenus}>
                      {shortcuts.map((id) =>
                        menuSwitch(
                          id,
                          {
                            train: words.train.title,
                            trainers: words.train.trainers,
                            today: words.mark.today,
                            progress: words.progress.title,
                          }[id],
                        ),
                      )}
                    </Group>
                  )}
                  <Group id="set-menus" title={t.setMenus}>
                    {standardSets.map((id) =>
                      menuSwitch(
                        id,
                        {
                          pll: "PLL",
                          oll: "OLL / OLLCP",
                          coll: "COLL / CMLL",
                          f2l: "F2L",
                          ls: "LS",
                        }[id],
                      ),
                    )}
                  </Group>
                  <Group id="trainer-menus" title={words.train.trainers}>
                    {optionalTrainers.map((id) =>
                      menuSwitch(id, t.trainerMenus[id]),
                    )}
                  </Group>
                </>
              )}
              <Group id="hand" title={t.groups.hand}>
                {holdingTopRow}
                {holdingFrontRow}
              </Group>
              {sizeGroup}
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
              <Group id="about" title={t.about} part="data">
                <AboutRows words={t} />
              </Group>
            </>
          )}
          {section === "data" && (
            <>
              <AccountOffer client={account} language={words.language} />
              <Group id="backup" part="data">
                <li data-setting="backup">
                  <span id="data-backup">{t.backup}</span>
                  <button
                    type="button"
                    data-action="backup-save"
                    data-look="plate"
                    data-size="compact"
                    aria-describedby="data-backup"
                    disabled={!dataEnabled || busy}
                    onClick={() => void files.saveBackup()}
                  >
                    {t.backupSave}
                  </button>
                </li>
                {under("backup")}
                {!backupsHere && (
                  <BackupStamp
                    words={words}
                    importEnabled={importEnabled}
                    busy={busy}
                    preview={(file) => files.choose(file, "restore")}
                  />
                )}
                <li data-setting="restore">
                  <span id="data-restore">{t.restore}</span>
                  <label
                    data-action="backup-restore"
                    data-look="plate"
                    data-size="compact"
                  >
                    {t.restoreChoose}
                    <input
                      type="file"
                      accept=".json,.txt,.csv,.tsv,application/json,text/plain,text/csv"
                      aria-describedby="data-restore"
                      ref={restorePicker}
                      disabled={!importEnabled || busy}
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
                    <span id="data-earlier">{t.earlier}</span>
                    <button
                      type="button"
                      data-action="earlier-add"
                      data-look="plate"
                      data-size="compact"
                      aria-describedby="data-earlier"
                      disabled={busy}
                      onClick={() => void files.addEarlier()}
                    >
                      {t.earlierAdd}
                    </button>
                  </li>
                )}
                {earlier && under("earlier")}
                <ActivityRows
                  recorder={app.activity}
                  language={words.language}
                  disabled={!dataEnabled}
                />
                <UsageRow language={words.language} />
              </Group>
              <Group id="files" title={t.importExport} part="data">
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
                  <span id="data-import">{t.importFrom}</span>
                  <label
                    data-action="import-file"
                    data-look="plate"
                    data-size="compact"
                  >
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
                {exportRow(
                  "cstimer",
                  "export-cstimer",
                  t.exportCsTimer,
                  "export-cstimer-session",
                  "export-cstimer",
                )}
                {under("export", exportedFrom === "cstimer")}
                {exportRow(
                  "csv",
                  "export-csv",
                  t.exportCsv,
                  "export-csv-session",
                  "export-csv",
                )}
                {under("export", exportedFrom === "csv")}
              </Group>
              {backupsHere && (
                <BackupSettings app={app} backups={backupsHere} words={words} />
              )}
              {!phone && (
                <Group id="about" title={t.about} part="data">
                  <AboutRows words={t} />
                </Group>
              )}
              <SupportRows words={t} />
              <Group id="reset" part="data">
                {resetRow}
              </Group>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/** Signed out: the one row that offers an account, in a group of its own. */
function AccountOffer({
  client,
  language,
}: {
  client: AccountClient;
  language: "en" | "ru";
}) {
  const { account, available } = useSyncExternalStore(
    client.subscribe,
    client.snapshot,
  );
  if (account || !available) return null;
  return (
    <Group id="account" part="data">
      <AccountRow
        client={client}
        language={language}
        from="#/settings/data"
        text="everywhere"
      />
    </Group>
  );
}

/**
 * The iPhone app (website and desktop only), the privacy, rules and licences pages and
 * the version, ahead of Support.
 */
function AboutRows({
  words,
}: {
  words: {
    phoneApp: string;
    phoneAppBeta: string;
    privacy: string;
    rules: string;
    licences: string;
    version: string;
  };
}) {
  return (
    <>
      {/* Where a person on the web or a computer looks for the phone app. Inside it, the
          row would offer the app to itself, so it is not there (nor in the store shots,
          which are taken in it). */}
      {!inPhoneApp() && (
        <LinkRow
          setting="phone-app"
          label={words.phoneApp}
          {...(PHONE_APP_BETA && { value: words.phoneAppBeta })}
          href={PHONE_APP_URL}
          action="phone-app"
          external
        />
      )}
      <LinkRow
        setting="privacy"
        label={words.privacy}
        href="privacy.html"
        action="page-open"
      />
      <LinkRow
        setting="rules"
        label={words.rules}
        href="terms.html"
        action="page-open"
      />
      <LinkRow
        setting="licences"
        label={words.licences}
        href="licenses.html"
        action="page-open"
      />
      <VersionRow label={words.version} />
    </>
  );
}

function SupportRows({ words }: { words: Text["settings"] }) {
  const links = supportLinks(words, inPhoneApp());
  return (
    <section
      aria-labelledby="settings-support"
      data-part="settings-group"
      data-group="support"
    >
      {/* The heading is the way to the support page; the lines under it go out. */}
      <header data-part="group-head">
        <h2 id="settings-support">
          <a href="support.html" data-action="support-page">
            {words.support}
          </a>
        </h2>
      </header>
      <ul data-look="group" data-part="settings-support">
        {links.map(
          ([label, url]) =>
            url && <LinkRow key={url} label={label} href={url} external />,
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
    <Group
      id="backups"
      title={t.backups}
      part="backups"
      note={
        <>
          {asking && (
            <span data-part="backup-confirm">
              <span>{t.backupConfirm(when(asking))}</span>
              <span data-part="row-actions">
                <button
                  type="button"
                  data-action="backup-cancel"
                  data-look="plate"
                  data-size="compact"
                  disabled={busy}
                  onClick={() => setAsking(null)}
                >
                  {t.backupCancel}
                </button>
                <button
                  type="button"
                  data-action="backup-confirm"
                  data-look="plate"
                  data-size="compact"
                  data-tone="danger"
                  disabled={busy}
                  onClick={() => void restore(asking)}
                >
                  {t.backupRestore}
                </button>
              </span>
            </span>
          )}
          <span
            data-part="data-result"
            data-kind={error ? "error" : undefined}
            role="status"
          >
            {error ? t.backupError(error) : status}
          </span>
        </>
      }
    >
      <li data-setting="backup-folder">
        <span>{t.backupFolder}</span>
        <span data-part="backup-value">
          <output title={folder}>
            <span>{folder}</span>
          </output>
          <button
            type="button"
            data-action="backup-folder"
            data-look="plate"
            data-size="compact"
            disabled={busy}
            onClick={() => void choose()}
          >
            {t.backupFolderChange}
          </button>
        </span>
      </li>
      <li data-setting="backup-last">
        <span>{t.backupLast}</span>
        <span data-part="backup-value">
          <output>{newest ? when(newest) : t.backupNone}</output>
          <button
            type="button"
            data-action="backup-now"
            data-look="plate"
            data-size="compact"
            disabled={busy}
            onClick={() => void copyNow()}
          >
            {error ? t.backupRetry : t.backupNow}
          </button>
        </span>
      </li>
      {copies.map((copy) => (
        <li key={copy.id} data-backup={copy.id}>
          <span>{when(copy)}</span>
          <button
            type="button"
            data-action="backup-restore-copy"
            data-look="plate"
            data-size="compact"
            disabled={busy}
            onClick={() => setAsking(copy)}
          >
            {t.backupRestore}
          </button>
        </li>
      ))}
    </Group>
  );
}
