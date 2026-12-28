import {
  CUBES,
  compared,
  cubeNamed,
  cubeOf,
  datedOf,
  GOALS,
  type Goal,
  isTop,
  type OwnCube,
  openedSource,
  people,
  picksFor,
  plan,
  SHELVES,
  type Shelf,
  type Source,
  setupsOf,
} from "@cubehaus/gear";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AppView } from "../app-state";
import { Help } from "../keys/Help";
import { Glyph } from "../learn/Glyph";
import { goBack, replaceRoute } from "../navigation";
import { Choice } from "../screens/Choice";
import { Segmented } from "../screens/Segmented";
import { Tabs } from "../screens/Tabs";
import { WayBack } from "../screens/WayBack";
import { isWide, watchWide } from "../screens/wide";
import type { Text } from "../text";
import { Mine } from "./Mine";
import { useOwn } from "./own-store";
import { gearRoute, MINE, PAGES, type Page, pageRoute } from "./routes";
import { isMagnet, lubeName, PlanSteps, SetupSteps } from "./Steps";
import { type GearWords, gearWords } from "./words";
import "./gear.css";

type Language = "en" | "ru";
type Shared = { own: OwnCube; t: GearWords; language: Language };

/**
 * The gear guide: what to buy, how to set it up, how the fast ones set theirs. Everything
 * it says comes with the app (packages/gear): nothing is asked of any server.
 */
export function Gear({
  view,
  words,
  route,
}: {
  view: AppView;
  words: Text;
  route: string;
}) {
  const language: Language = view.settings.language === "ru" ? "ru" : "en";
  const t = gearWords[language];
  const { mine, page: named, person } = gearRoute(route);
  const { own, change, failed, unread, busy } = useOwn(view);
  const [keysOpen, setKeysOpen] = useState(false);
  // Chosen once: a cube named meanwhile does not turn the page under the person.
  const [first, setFirst] = useState<Page | null>(null);
  if (own && first === null) setFirst(cubeNamed(own) ? "setup" : "buy");
  const page = named ?? first;
  const choose = (next: Page) => {
    replaceRoute(pageRoute(next));
    window.scrollTo({ top: 0 });
  };
  const now = useRef({ mine, page, choose });
  now.current = { mine, page, choose };
  useLayoutEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.repeat ||
        document.querySelector("dialog[open]")
      )
        return;
      const at = now.current;
      if (event.key === "?") {
        event.preventDefault();
        setKeysOpen(true);
      } else if (event.key === "Escape") goBack();
      else if (at.mine || event.shiftKey) return;
      else if (event.code === "KeyC") {
        event.preventDefault();
        location.hash = MINE;
      } else {
        const digit = /^Digit([1-3])$/.exec(event.code)?.[1];
        const next = digit && PAGES[Number(digit) - 1];
        if (!next) return;
        event.preventDefault();
        if (next !== at.page) at.choose(next);
      }
    };
    // The guide hears ? before the window's shortcut for Find on the same key.
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  const name = own && cubeNamed(own);
  return (
    <main data-part="gear" data-look="page" data-no-timer="">
      <header data-part="part-way">
        <WayBack data-action="gear-close" />
        <button
          type="button"
          data-look="icon"
          data-action="keys-open"
          aria-label={t.keysOpen}
          title={t.keysOpen}
          onClick={() => setKeysOpen(true)}
        >
          <Glyph name="keys" />
        </button>
      </header>
      {mine ? (
        <>
          <h1>{t.mine}</h1>
          {own && <Mine own={own} t={t} change={change} busy={busy} />}
          {(failed || unread) && (
            <p role="alert">{failed ? t.notKept : t.notRead}</p>
          )}
        </>
      ) : (
        <>
          <div data-part="gear-heading">
            <h1>{t.title}</h1>
            <a
              href={MINE}
              data-look="plate"
              data-size="compact"
              data-action="gear-mine"
              aria-label={name ? `${t.mine}: ${name}` : undefined}
              aria-keyshortcuts="C"
            >
              <span>{name ?? t.mine}</span>
            </a>
          </div>
          {page && (
            <Tabs
              part="gear-pages"
              ids={PAGES}
              selected={page}
              label={t.title}
              name={(each) => t.page[each]}
              href={(each) => pageRoute(each)}
              panel="gear-page"
              choose={choose}
              item={(each) => ({ "data-page": each })}
            />
          )}
          {own && page && (
            <div
              id="gear-page"
              role="tabpanel"
              aria-label={t.page[page]}
              data-page={page}
            >
              {page === "buy" ? (
                <Buy own={own} t={t} language={language} />
              ) : page === "setup" ? (
                <SetUp own={own} t={t} language={language} />
              ) : (
                <Pros own={own} t={t} language={language} person={person} />
              )}
            </div>
          )}
        </>
      )}
      {keysOpen && (
        <GearKeys
          mine={mine}
          title={words.keysTitle}
          back={mine ? t.mine : t.title}
          t={t}
          language={language}
          onClose={() => setKeysOpen(false)}
        />
      )}
    </main>
  );
}

/** Kept while the app is open: the page is found again as it was left. */
let shelfLeft: Shelf | null = null;
let goalLeft: Goal | null = null;

function Buy({ own, t, language }: Shared) {
  const price = cubeOf(own)?.price;
  const [shelf, setShelf] = useState<Shelf>(shelfLeft ?? price ?? "middle");
  const name = cubeNamed(own);
  const picks = picksFor(shelf, own);
  const pages = picks.flatMap(({ cube }) => openedSource(cube) ?? []);
  return (
    <>
      {isTop(own) && shelf !== "smart" && (
        <div data-part="gear-top">
          <p>{t.top}</p>
          <button
            type="button"
            data-look="plate"
            data-size="compact"
            data-action="gear-set-up"
            onClick={() => replaceRoute(pageRoute("setup"))}
          >
            {t.setUp}
          </button>
        </div>
      )}
      <Segmented
        part="gear-shelf"
        options={SHELVES}
        value={shelf}
        label={t.shelves}
        name={(each) => t.shelf[each]}
        onChange={(next) => {
          shelfLeft = next;
          setShelf(next);
        }}
      />
      <ul data-part="gear-picks">
        {picks.map(({ cube: id, why }) => {
          const cube = CUBES.find((each) => each.id === id);
          if (!cube) return null;
          const than = name && compared(own, id);
          return (
            <li key={id} data-cube={id}>
              <h2>{cube.model}</h2>
              <p>
                {why[language]}
                {than && ` ${t.than[than](name)}`}
              </p>
              <Out source={openedSource(id)} />
            </li>
          );
        })}
      </ul>
      {pages.length > 0 && (
        <p data-part="gear-after">
          {t.prices}{" "}
          {t.checked(
            monthOf(
              pages.map(({ seen }) => seen),
              language,
            ),
          )}
        </p>
      )}
    </>
  );
}

/** The month of the oldest of these days: `December 2026`, `декабрь 2026`. */
function monthOf(days: readonly string[], language: Language): string {
  const [year = "", month = "1"] = ([...days].sort()[0] ?? "").split("-");
  const name = new Intl.DateTimeFormat(language, {
    month: "long",
    timeZone: "UTC",
  }).format(Date.UTC(Number(year), Number(month) - 1));
  return `${name} ${year}`;
}

function SetUp({ own, t, language }: Shared) {
  const [goal, setGoal] = useState<Goal>(goalLeft ?? "balance");
  const { steps, sources, factory, house } = plan(goal, own);
  return (
    <>
      <Segmented
        part="gear-goal"
        options={GOALS}
        value={goal}
        label={t.goals}
        name={(each) => t.goal[each]}
        onChange={(next) => {
          goalLeft = next;
          setGoal(next);
        }}
      />
      <PlanSteps steps={steps} own={own} t={t} language={language} />
      <p data-part="gear-after">{t.after}</p>
      <div data-part="gear-from">
        <Outs sources={sources} from={t.lubesFrom} />
        {factory.length > 0 && <Outs sources={factory} from={t.numbersFrom} />}
      </div>
      {house.length > 0 && (
        <p data-part="gear-after">
          {t.house} {house.map(lubeName).join(", ")}.
        </p>
      )}
    </>
  );
}

function Pros({
  own,
  t,
  language,
  person,
}: Shared & { person: string | null }) {
  const wide = useSyncExternalStore(watchWide, isWide);
  const all = people(own);
  const at = all.find(({ slug }) => slug === person) ?? all[0];
  const setups = at ? setupsOf(at.slug, own) : [];
  const [picked, setPicked] = useState<string | null>(null);
  // An address with nobody's name in it is put right, not left over another's set-up.
  const lost = person !== null && at?.slug !== person;
  useEffect(() => {
    if (lost) replaceRoute(pageRoute("pros"));
  }, [lost]);
  const shown = setups.find(({ setup }) => setup.id === picked) ?? setups[0];
  if (!at || !shown) return null;
  const { setup } = shown;
  const slugs = all.map(({ slug }) => slug);
  const nameOf = (slug: string) =>
    all.find((each) => each.slug === slug)?.name ?? "";
  const go = (slug: string) => replaceRoute(pageRoute("pros", slug));
  const cube = CUBES.find(({ id }) => id === setup.cube);
  const { published, of } = datedOf(setup);
  const lubes = setup.lubes.length > 0;
  const magnets = setup.settings.some(({ name }) => isMagnet(name));
  const missing = lubes
    ? magnets
      ? null
      : t.noMagnets
    : magnets
      ? t.noLubes
      : t.neither;
  return (
    <div data-part="gear-pros" data-wide={wide ? "" : undefined}>
      {wide ? (
        <Tabs
          part="gear-people"
          orientation="vertical"
          ids={slugs}
          selected={at.slug}
          label={t.page.pros}
          name={nameOf}
          href={(slug) => pageRoute("pros", slug)}
          panel="gear-setup"
          choose={go}
          item={(slug) => ({ "data-person": slug })}
        />
      ) : (
        <Choice
          data-look="menu"
          data-action="gear-person"
          aria-label={t.solver}
          value={at.slug}
          onChange={go}
        >
          {all.map(({ slug, name }) => (
            <option key={slug} value={slug}>
              {name}
            </option>
          ))}
        </Choice>
      )}
      <div
        id="gear-setup"
        {...(wide && { role: "tabpanel", "aria-label": at.name })}
      >
        {setups.length > 1 ? (
          <Segmented
            part="gear-cube"
            options={setups.map((each) => each.setup.id)}
            value={setup.id}
            label={t.itsCube}
            name={(id) =>
              setups.find((each) => each.setup.id === id)?.label[language] ?? ""
            }
            onChange={setPicked}
          />
        ) : (
          <h2 data-part="gear-only">{shown.label[language]}</h2>
        )}
        <SetupSteps
          setup={setup}
          adjust={cube?.adjust}
          t={t}
          language={language}
        />
        {missing && <p data-part="gear-after">{missing}</p>}
        <Outs sources={setup.sources} />
        <p data-part="gear-after">
          {setup.basis === "sponsor" && `${t.sponsors} `}
          {of
            ? of[language]
            : published
              ? t.published(monthOf([published], language))
              : t.noDate}{" "}
          {setup.verified && t.checked(monthOf([setup.verified], language))}
        </p>
      </div>
    </div>
  );
}

function watchOnline(change: () => void) {
  addEventListener("online", change);
  addEventListener("offline", change);
  return () => {
    removeEventListener("online", change);
    removeEventListener("offline", change);
  };
}
const isOnline = () => navigator.onLine !== false;

/** The page a fact comes from, by the name of its site; not to be pressed with no network. */
function Out({ source }: { source: Source | undefined }) {
  const online = useSyncExternalStore(watchOnline, isOnline);
  if (!source) return null;
  const host = new URL(source.url).hostname.replace(/^www\./, "");
  return (
    <a
      data-look="plate"
      data-size="compact"
      data-part="gear-source"
      href={online ? source.url : undefined}
      aria-disabled={online ? undefined : true}
      target="_blank"
      rel="noopener noreferrer"
      title={source.title}
      // Several links of one site are told apart by their page.
      aria-label={`${host}, ${source.title}`}
    >
      {host}
      <svg
        width="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M8 16 16.5 7.5M9.5 7.5h7v7" />
      </svg>
    </a>
  );
}

/** One plate for a site, whatever number of its pages were read. */
const Outs = ({
  sources,
  from,
}: {
  sources: readonly Source[];
  /** What was taken from there, where not everything on the page was. */
  from?: string;
}) => (
  <div data-part="gear-sources">
    {from && <span>{from}</span>}
    {sources
      .filter(
        ({ url }, i) =>
          sources.findIndex(
            (each) => new URL(each.url).host === new URL(url).host,
          ) === i,
      )
      .map((source) => (
        <Out key={source.url} source={source} />
      ))}
  </div>
);

function GearKeys({
  mine,
  title,
  back,
  t,
  language,
  onClose,
}: {
  mine: boolean;
  title: string;
  back: string;
  t: GearWords;
  language: Language;
  onClose(): void;
}) {
  useLayoutEffect(() => {
    // Esc and ? close the list first, before the screen hears them.
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "?") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", key, { capture: true });
    return () => window.removeEventListener("keydown", key, { capture: true });
  }, [onClose]);
  const lines: [string, string, string[]][] = [
    ...(mine
      ? []
      : ([
          ["pages", t.keys.pages, ["Digit1", "Digit2", "Digit3"]],
          ["mine", t.keys.mine, ["KeyC"]],
        ] satisfies [string, string, string[]][])),
    ["list", t.keys.list, ["?"]],
    ["back", t.keys.back, ["Escape"]],
  ];
  return (
    <Help
      bindings={lines.map(([id, name, keys]) => ({
        action: {
          id: `gear.${id}`,
          title: { en: name, ru: name },
          keys,
          when: [],
          run() {},
        },
        keys,
      }))}
      language={language}
      title={title}
      closeLabel={back}
      onClose={onClose}
    />
  );
}
