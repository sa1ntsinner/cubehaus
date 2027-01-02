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
  type ReactNode,
  type Ref,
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
import { DesktopEndRow } from "../DesktopEnd";
import {
  type BackupMeta,
  inDesktopApp,
  type NativeBackups,
} from "../db/native";
import { useOwn } from "../gear/own-store";
import { GEAR, gearTitles } from "../gear/routes";
import { HardwareRows } from "../hardware/HardwareRows";
import { setTimerButton, useTimerButton } from "../input/activation";
import {
  type MenuId,
  optionalTrainers,
  shortcuts,
  standardSets,
  validHiddenMenus,
  withMenu,
} from "../menu-visibility";
import { goBack, replaceRoute } from "../navigation";
import type { HostPad } from "../pad/host";
import { PairingRows } from "../pad/PairingRows";
import { readyLazy } from "../ready-lazy";
import type { SocialClient } from "../social/client";
import { PHONE_APP_BETA, PHONE_APP_URL, supportLinks } from "../support-config";
import { BackupStamp } from "./BackupStamp";
import { Choice } from "./Choice";
import { Group } from "./SettingsGroup";
import { findSettings, type SettingsPage } from "./settings-find";
import "../design/settings.css";

import { ACCENTS } from "../accent";
import { keysShown, watchKeys } from "../input/hardware-keys";
import {
  isTouchPhone,
  isTouchScreen,
  watchTouchPhone,
} from "../input/touch-screen";
import { dayAndTime } from "../intl";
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
import { Glyph } from "../learn/Glyph";
import { canKeepAwake, inPhoneApp } from "../phone-app";
import { later } from "../ready-lazy";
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
import { Waits } from "../waits";
import { Back } from "./Back";
import { type DataControl, useDataFiles } from "./data-files";
import { ImportPreviewPanel, UndoImport } from "./Import";
import { Segmented } from "./Segmented";
import { Stepper, Switch } from "./Switch";
import { Tabs } from "./Tabs";
import { ThemeEditor } from "./ThemeEditor";
import { WayBack } from "./WayBack";
import { isWide, watchWide } from "./wide";

const GestureHelp = readyLazy(() =>
  import("../keys/Help").then((m) => m.Help),
).Component;
const Welcome = readyLazy(() =>
  import("./Welcome").then((m) => m.Welcome),
).Component;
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

/** The saved name is kept with the id, so Settings needs no catalogue. */
function MyCubeRow({ view }: { view: AppView }) {
  const { own } = useOwn(view);
  return (
    <LinkRow
      setting="myCube"
      label={gearTitles[view.settings.language === "ru" ? "ru" : "en"].title}
      value={own?.name ?? ""}
      href={GEAR}
    />
  );
}

function ShortcutSettings({
  app,
  view,
  words,
  enabled,
  keys,
  extra,
}: {
  app: AppState;
  view: AppView;
  words: Text;
  enabled: boolean;
  /** Keys at hand: the commands and their bindings; otherwise only the gestures. */
  keys: boolean;
  /** A row that stands with them, last. */
  extra?: ReactNode;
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
  const resetKeys = useRef<HTMLButtonElement>(null);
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
        <Waits>
          <Welcome
            words={words}
            practice
            closeLabel={words.gestures.welcome.done}
            onClose={closeGestures}
          />
        </Waits>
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
          <Waits>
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
          </Waits>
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
          {extra}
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
                {specs.map((spec) => (
                  <Fragment key={spec.id}>{bindingRow(spec)}</Fragment>
                ))}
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
                      resetKeys.current?.focus({ preventScroll: true });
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
                  ref={resetKeys}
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
 * Settings is four short lists, one on screen at a time, picked from a row of words (a
 * sidebar on a wide window). What is set once and left has a page of its own behind a
 * named row.
 */
export const SETTINGS_SECTIONS = ["timer", "look", "data", "keys"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** The pages behind a row, each in its section: `#/settings/look/shown`. */
const PAGES: Record<SettingsPage, SettingsSection> = {
  device: "timer",
  shown: "look",
  sizes: "look",
  about: "data",
};
/** Sections by the names they had: an old link or a remembered one still opens. */
const RENAMED: Record<string, SettingsSection> = {
  session: "timer",
  more: "keys",
};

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
  const names = value && typeof value === "object" ? value.names : [];
  // A blur immediately before an add/remove uses the latest names, even while the
  // preceding write is still queued.
  const latest = useRef(names);
  const update = (next: string[]) => {
    if (next.length < 2 || next.length > 6) return;
    latest.current = next;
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
          // biome-ignore lint/suspicious/noArrayIndexKey: The row stays in its slot so saving on blur leaves its remove button in place.
          <li data-setting="split-name" key={index}>
            <label htmlFor={`setting-split-${index}`}>
              {words.part(index + 1)}
            </label>
            <span data-part="split-setting-control">
              <input
                key={name}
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
  label,
  names,
  custom,
  disabled,
  onChange,
}: {
  value: ThemeChoice;
  label: string;
  names: Record<ThemeChoice, string>;
  custom: ReturnType<typeof resolvedTokens> | null;
  disabled: boolean;
  onChange: (theme: ThemeChoice) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // A name too long for its column (a wide face: Linux, Verdana) draws smaller, down to
  // 11 px, so it stands whole under its picture, and the others with it: the row has one
  // size. Measured again on every change of room.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the names are what is measured.
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const fit = () => {
      const all = [
        ...box.querySelectorAll<HTMLElement>('[data-part="theme-name"]'),
      ];
      for (const name of all) {
        name.style.removeProperty("font-size");
        name.style.removeProperty("line-height");
      }
      const long = all.filter(
        (name) => name.scrollWidth > name.clientWidth + 1,
      );
      if (!long[0]) return;
      const sizes = long.map((name) => {
        const size = Number.parseFloat(getComputedStyle(name).fontSize);
        return (
          Math.floor(((size * name.clientWidth) / name.scrollWidth) * 2) / 2
        );
      });
      const next = Math.max(11, Math.min(...sizes));
      if (!isTouchPhone()) {
        for (const name of all) name.style.fontSize = `${next}px`;
        return;
      }
      // The measured pixels already include the system text scale. Express
      // the fit relative to the original type so it is not scaled twice.
      const base = Number.parseFloat(getComputedStyle(long[0]).fontSize);
      // Keep the line box of the absolute fit. Some browsers enlarge an
      // inline pixel size and others only enlarge the inherited type.
      long[0].style.fontSize = `${next}px`;
      const line = Number.parseFloat(getComputedStyle(long[0]).lineHeight);
      for (const name of all) {
        name.style.fontSize = `${next / base}em`;
        name.style.lineHeight = String(line / next);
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
      aria-label={label}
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
  // Opened without a section, Settings shows the one the person left it on.
  const [named = "", sub] = route.slice("#/settings/".length).split("/");
  const wanted = named || lastSection();
  const asked = RENAMED[wanted] ?? wanted;
  // Without keys at hand there is nothing to bind: the way to the controls' guide stands
  // at the foot of the timer's list instead of on a tab of its own.
  const bindings = keys && !phone;
  const sections = SETTINGS_SECTIONS.filter((id) => id !== "keys" || bindings);
  const section: SettingsSection =
    sections.find((id) => id === asked) ?? "timer";
  const accountRoute =
    route === "#/settings/account" || route.startsWith("#/settings/account/");
  const page = (Object.keys(PAGES) as SettingsPage[]).find(
    (id) => id === sub && PAGES[id] === section,
  );
  useEffect(() => {
    try {
      localStorage.setItem(SECTION_KEY, section);
    } catch {
      // Private windows: the first section each time.
    }
  }, [section]);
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
      goBack();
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
  const showStart = timed || (keys && values.timerInput === "keys");
  // One setting named by the command search (`#/settings/find/<key>`): its list or page
  // opens with the keyboard on its row.
  const [jump, setJump] = useState<string | null>(null);
  const requested = /^#\/settings\/find\/([a-zA-Z0-9.-]+)$/.exec(route)?.[1];
  const target = requested
    ? findSettings(words, requested, { phone, bindings: keys }).find(
        ({ key }) => key === requested,
      )
    : undefined;
  const targetRoute =
    requested &&
    `#/settings/${target?.section ?? section}${target?.page ? `/${target.page}` : ""}`;
  useLayoutEffect(() => {
    if (!targetRoute) return;
    setJump(requested);
    replaceRoute(targetRoute);
  }, [requested, targetRoute]);
  useLayoutEffect(() => {
    if (!jump || requested) return;
    // Without inspection its alerts have no row. Lead to the switch that reveals them.
    const setting =
      jump === "calls" && values.inspection === "off" ? "inspection" : jump;
    const row = document.querySelector<HTMLElement>(
      jump.startsWith("binding-")
        ? `#settings-panel [data-binding="${jump.slice(8)}"]`
        : jump === "support"
          ? "#settings-support"
          : `#settings-panel [data-setting="${setting}"]`,
    );
    if (row) {
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "center", behavior: "instant" });
    }
    setJump(null);
  }, [jump, requested, values.inspection]);
  const picker = useRef<HTMLInputElement>(null);
  // The control a preview or a refused file came from takes the keyboard back once the
  // controls are enabled again.
  const refocus = useRef(false);
  const files = useDataFiles(app, words, () => {
    refocus.current = true;
  });
  const { busy } = files;
  useEffect(() => {
    if (busy || files.pending || !refocus.current) return;
    picker.current?.focus();
    refocus.current = false;
  }, [busy, files.pending]);

  const dataEnabled = enabled && !!database.exportBackup;
  const importEnabled =
    enabled && !!database.previewImport && !!database.importFile;
  const exportEnabled = enabled && !!database.exportFile;
  const earlier =
    view.dbState?.kind === "persistent" && !!view.dbState.mergeEarlier;
  // Which export row was pressed: both say what happened as `export`.
  const [exportedFrom, setExportedFrom] = useState<"cstimer" | "csv">("csv");
  // The backup saved from About, beside the computer app's last words.
  const [endSaved, setEndSaved] = useState(false);
  /**
   * What a row's file action came to, and the chosen file's preview, as a line of the
   * list directly under that row (`data-from`), not at the list's foot.
   */
  const under = (control: DataControl, own = true) => (
    <>
      {/* While a chosen file is written, its own button says so, where the finger is. */}
      {own &&
        files.message?.from === control &&
        files.message.text &&
        !(files.pending && busy) && (
          <li data-part="data-under">
            <p data-part="data-result" data-from={control} role="status">
              {files.message.text}
            </p>
          </li>
        )}
      {control === "import" && !files.pending && files.lastImport && (
        <li data-part="data-under">
          <UndoImport
            words={words}
            disabled={busy || !importEnabled}
            onUndo={() => void files.undoImport(files.lastImport?.token)}
          />
        </li>
      )}
      {control === "import" && files.pending && (
        <li data-part="data-under">
          <ImportPreviewPanel
            preview={files.pending.preview}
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
    value: Values[K] | ((current: Values[K]) => Values[K]),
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
    set(
      "crossColours",
      (crossColours) => {
        const { holding } = values;
        const active = coloursInPlay({ holding, crossColours });
        const on = active.includes(colour);
        if (on && active.length === 1) return crossColours;
        const next = CROSS_COLOURS.filter((each) =>
          each === colour ? !on : active.includes(each),
        );
        const own = coloursInPlay({ holding, crossColours: null });
        return next.length === own.length &&
          own.every((each) => next.includes(each))
          ? null
          : next;
      },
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
  // Another press can arrive while the previous change is still being saved.
  const flip = (current: boolean) => !current;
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
            onChange={() =>
              void app.setSetting("hiddenMenus", (current) => {
                const next = withMenu(current, id, current.includes(id));
                return validHiddenMenus(next) ? next : current;
              })
            }
          />
        ))}
      </Fragment>
    );
  };
  /** One of a few values, on a menu plate: every choice in the list has one shape. */
  const menuRow = <Id extends string>(
    key: string,
    label: string,
    options: readonly Id[],
    value: Id,
    name: (id: Id) => string,
    onChange: (id: Id) => void,
  ) =>
    row(key, label, (id) => (
      <Choice
        id={id}
        data-look="menu"
        value={value}
        disabled={!enabled}
        onChange={(picked) => onChange(picked as Id)}
      >
        {options.map((each) => (
          <option key={each} value={each}>
            {name(each)}
          </option>
        ))}
      </Choice>
    ));
  // The two keys of a two-hand start, as Settings › Shortcuts binds them.
  const handBindings = (["timer.handLeft", "timer.handRight"] as const)
    .map((id) => keysFor(view.keymap, id)[0])
    .filter((binding): binding is string => !!binding);
  const accentRow = groupRow("accent", t.accent, (id, labelId) => (
    <Segmented
      id={id}
      part="setting-accent-choice"
      size="compact"
      labelledBy={labelId}
      label={t.accent}
      options={ACCENTS}
      value={values.accent}
      disabled={!enabled}
      name={(each) => t.accentChoices[each]}
      onChange={(picked) => set("accent", picked)}
      item={(each) => ({ "aria-label": t.accentChoices[each] })}
    />
  ));
  // The phone app's haptics: a row only where there are any (section 15a).
  const timerButton = useTimerButton();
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
                resetButton.current?.focus({ preventScroll: true });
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
  const sizesPage = (
    <Group id="sizes" part="sizes">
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
      {VIEW_PARTS.some((part) => values.sizes[part] !== 100) && (
        <li data-setting="reset-sizes">
          <span>{words.sizes.reset}</span>
          <button
            type="button"
            data-action="reset-sizes"
            data-look="plate"
            data-size="compact"
            disabled={!enabled}
            onClick={(event) => {
              // Reset leaves the list. Keep the keyboard on the adjacent step.
              event.currentTarget
                .closest("li")
                ?.previousElementSibling?.querySelector<HTMLElement>(
                  "[data-step]:enabled",
                )
                ?.focus();
              set("sizes", DEFAULT_SIZES);
            }}
          >
            {t.resetAllAction}
          </button>
        </li>
      )}
    </Group>
  );
  const devicePage = (
    <Group id="device">
      {inPhoneApp() &&
        switchRow("vibration", t.vibration, values.vibration, () =>
          set("vibration", flip),
        )}
      {canKeepAwake() &&
        switchRow("awake", t.awake, values.awake, () => set("awake", flip))}
      {switchRow("timer-button", t.timerButton, timerButton, setTimerButton)}
    </Group>
  );
  // What stands on the screens: the parts of the timer, then the sets and trainers.
  const shownPage = (
    <>
      <Group id="marks" title={t.shownGroups.timer}>
        {switchRow(
          "minimalToolbar",
          t.minimalToolbar,
          values.minimalToolbar,
          () => set("minimalToolbar", flip),
        )}
        {switchRow("recordCue", t.recordCue, values.recordCue, () =>
          set("recordCue", flip),
        )}
        {switchRow("today", t.today, values.today, () => set("today", flip))}
        {switchRow("advice", t.advice, values.advice, () =>
          set("advice", flip),
        )}
        {resetAveragesRow}
      </Group>
      <Group id="set-menus" title={t.shownGroups.practice}>
        {standardSets.map((id) =>
          menuSwitch(
            id,
            {
              pll: "PLL",
              oll: "OLL / OLLCP",
              coll: "COLL / CMLL",
              f2l: "F2L",
              ls: "WV",
            }[id],
          ),
        )}
        {optionalTrainers.map((id) => menuSwitch(id, t.trainerMenus[id]))}
      </Group>
    </>
  );
  const aboutPage = (
    <>
      <Group id="about" part="data">
        <AboutRows words={t} />
        {inDesktopApp() && (
          <DesktopEndRow
            app={app}
            words={words}
            onSaved={() => setEndSaved(true)}
          />
        )}
        {endSaved && (
          <li data-part="data-under">
            <p data-part="data-result" role="status">
              {t.savedToDownloads}
            </p>
          </li>
        )}
      </Group>
      <SupportRows words={t} />
    </>
  );
  const pageRow = (id: SettingsPage) => (
    <LinkRow
      setting={id}
      label={t.pages[id]}
      href={`#/settings/${PAGES[id]}/${id}`}
      action="settings-page"
    />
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
  const sectionName = (id: SettingsSection) => t.sections[id];
  // The web keeps a cookie; the apps keep a token in the Keychain or the OS keyring.
  if (accountRoute) {
    return (
      <main
        data-look="page"
        data-part="settings"
        data-screen="account"
        data-no-timer
      >
        <WayBack data-action="settings-close" />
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
  if (page)
    return (
      <main
        data-look="page"
        data-part="settings"
        data-screen="page"
        data-no-timer
      >
        <WayBack data-action="settings-back" />
        <h1>{t.pages[page]}</h1>
        <div id="settings-panel" data-part="settings-section" data-page={page}>
          {
            {
              device: devicePage,
              shown: shownPage,
              sizes: sizesPage,
              about: aboutPage,
            }[page]
          }
        </div>
      </main>
    );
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
      <WayBack data-action="settings-close" />
      <header data-part="settings-heading" data-title-row="">
        <h1>{t.title}</h1>
        <span data-part="settings-tools">
          <AccountPill
            client={account}
            social={social}
            language={words.language}
          />
          <a
            href="#/commands"
            data-look="icon"
            data-action="settings-search"
            aria-label={words.paletteTitle}
            title={words.paletteTitle}
          >
            <Glyph name="find" />
          </a>
        </span>
      </header>
      {view.dbState?.kind === "busy" && (
        // The rows below are off while another tab holds the database: say why, in the
        // timer's own db-state line.
        <p data-part="db-state" data-kind="busy">
          {view.dbState.older ? t.busyOlder : t.busy}
        </p>
      )}
      <div data-part="settings-body">
        <nav data-part="settings-nav" aria-label={t.title}>
          <Tabs
            part="settings-sections"
            ids={sections}
            selected={section}
            label={t.title}
            panel="settings-panel"
            orientation={wide ? "vertical" : undefined}
            href={(id) => `#/settings/${id}`}
            item={(id) => ({ id: `settings-tab-${id}`, "data-section": id })}
            name={sectionName}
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
          {section === "timer" && (
            <>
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
                  menuRow(
                    "entry",
                    t.entry,
                    ["timer", "typing"] as const,
                    values.entry === "typing" ? "typing" : "timer",
                    (id) => (id === "timer" ? words.timer : words.entry.typing),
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
                {showStart && !phone && (
                  <PairingRows
                    host={hostPad}
                    enabled={enabled}
                    language={values.language}
                  />
                )}
                <MyCubeRow view={view} />
                {timed && import.meta.env.VITE_SMART_CUBE !== "0" && (
                  <LinkRow
                    setting="smartCube"
                    label={t.smartCube}
                    href="#/rooms/practice"
                  />
                )}
                {keys &&
                  values.timerInput === "keys" &&
                  menuRow(
                    "startMode",
                    t.startMode,
                    ["space", "two-hand"] as const,
                    values.startMode,
                    (id) => (id === "space" ? t.startSpace : t.startTwoHand),
                    (picked) => set("startMode", picked),
                  )}
                {showStart &&
                  row("holdMs", t.holdMs, (id) => (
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
              <Group id="inspection">
                {/* Blindfolded and Fewest Moves have no inspection to switch. */}
                {session &&
                  eventInfo(session.event).inspectionMs !== null &&
                  switchRow(
                    "inspection",
                    t.inspection,
                    values.inspection !== "off",
                    () =>
                      set(
                        "inspection",
                        (current) => (current === "off" ? "official" : "off"),
                        true,
                      ),
                    ["official", "off"],
                  )}
                {/* Its calls are heard only while there is an inspection. */}
                {values.inspection !== "off" &&
                  menuRow(
                    "calls",
                    t.calls,
                    ["off", "tick", "voice"] as const,
                    values.calls,
                    (id) => t.callChoices[id],
                    (picked) => set("calls", picked),
                  )}
                {menuRow(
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
                )}
                {menuRow(
                  "precision",
                  t.precision,
                  ["2", "3"] as const,
                  values.precision === 3 ? "3" : "2",
                  (id) => (id === "3" ? "12.345" : "12.34"),
                  (picked) => set("precision", picked === "3" ? 3 : 2),
                )}
              </Group>
              {session &&
                (allowsSplits(session.event, values.entry) ||
                  session.event === "333") && (
                  <Group id="solving" part="settings-session-rows">
                    {session.event === "333" && (
                      <li data-setting="training">
                        <span>{words.drill.setting}</span>
                        <a
                          href="#/drills"
                          data-action="training-open"
                          data-part="choice"
                          data-look="menu"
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
                    {allowsSplits(session.event, values.entry) && (
                      <SplitSettings
                        key={`${session.id}:${view.apart}`}
                        value={values.splits}
                        presets={hasSplitPresets(session.event)}
                        enabled={enabled}
                        words={words.splits}
                        save={(value) => set("splits", value, true)}
                      />
                    )}
                    {session.event === "333" &&
                      menuRow(
                        "cross",
                        t.cross,
                        ["any", "assigned"] as const,
                        values.cross === "assigned" ? "assigned" : "any",
                        (id) => t.crossChoices[id],
                        (picked) => set("cross", picked, true),
                      )}
                    {session.event === "333" && values.cross === "assigned" && (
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
                              aria-label={words.cross.name[colour]}
                              disabled={!enabled}
                              onClick={() => toggleColour(colour)}
                            >
                              <span
                                data-part="cross-swatch"
                                data-face={faceOfCrossColour(colour)}
                                aria-hidden="true"
                              />
                            </button>
                          ))}
                        </fieldset>
                      </li>
                    )}
                  </Group>
                )}
              {apartRow && <Group id="apart">{apartRow}</Group>}
              {bindings ? (
                <Group id="ways">{pageRow("device")}</Group>
              ) : (
                <ShortcutSettings
                  app={app}
                  view={view}
                  words={words}
                  enabled={enabled}
                  keys={false}
                  extra={pageRow("device")}
                />
              )}
            </>
          )}
          {section === "look" && (
            <>
              <Group id="theme" part="theme">
                <li data-setting="theme">
                  <ThemePicker
                    value={values.theme}
                    label={t.groups.theme}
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
                {menuRow(
                  "layout",
                  t.layout,
                  ["lift", "times", "focus"] as const,
                  isLayout(values.layout) ? values.layout : "lift",
                  (id) => t.layouts[id],
                  (picked) => set("layout", picked),
                )}
                {pageRow("shown")}
                {pageRow("sizes")}
              </Group>
              <Group id="hand">
                {holdingTopRow}
                {holdingFrontRow}
                {menuRow(
                  "language",
                  t.language,
                  ["en", "ru"] as const,
                  values.language === "ru" ? "ru" : "en",
                  (id) => t.languages[id],
                  (picked) => set("language", picked),
                )}
              </Group>
            </>
          )}
          {section === "keys" && (
            <ShortcutSettings
              app={app}
              view={view}
              words={words}
              enabled={enabled}
              keys
            />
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
                    preview={(file) => files.choose(file)}
                  />
                )}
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
                    if (file && importEnabled && !busy) void files.choose(file);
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
                        if (file) void files.choose(file);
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
              </Group>
              {backupsHere && (
                <BackupSettings app={app} backups={backupsHere} words={words} />
              )}
              <Group id="privacy" part="data">
                <ActivityRows
                  recorder={app.activity}
                  language={words.language}
                  disabled={!dataEnabled}
                />
                <UsageRow language={words.language} />
                {pageRow("about")}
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
  const when = (copy: BackupMeta) =>
    dayAndTime(new Date(copy.createdAt).getTime(), words.locale);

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
        // What cannot be written goes into the restored history: a full device or a damaged
        // history is no reason to refuse its way out.
        await app.flushPending().catch(() => {});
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
