import {
  type ComponentPropsWithRef,
  type ReactNode,
  useSyncExternalStore,
} from "react";
import { FindLink } from "../nav/FindLink";
import { replaceRoute } from "../navigation";
import { Tabs } from "../screens/Tabs";
import { WayBack } from "../screens/WayBack";
import { isWide, watchWide } from "../screens/wide";
import "../design/settings.css";
import {
  COMPETE_SECTIONS,
  type CompeteSection,
  sectionRoute,
} from "./sections";
import { competitionWords } from "./words";
import "./compete.css";

const shown = COMPETE_SECTIONS.filter(
  (id) => id !== "room" || import.meta.env.VITE_ROOMS !== "0",
);

/**
 * Compete's first screen (DESIGN.md section 17h): its name, its sections as Settings has
 * its own, a row on a phone and a column on a wide window, and the open one's content.
 */
export function Compete({
  section,
  language,
  tool,
  children,
  ...main
}: {
  section: CompeteSection;
  language: "en" | "ru";
  /** One tool at the end of the title's row (the keys). */
  tool?: ReactNode;
} & ComponentPropsWithRef<"main">) {
  const wide = useSyncExternalStore(watchWide, isWide);
  const c = competitionWords[language];
  return (
    <main
      data-look="page"
      data-no-timer=""
      {...main}
      data-compete={section}
      data-layout={wide ? "sidebar" : "tabs"}
    >
      <WayBack data-action="competition-close" />
      <header data-part="compete-head" data-title-row="">
        <h1>{c.title}</h1>
        <span data-part="settings-tools">
          {tool}
          <FindLink name={language === "ru" ? "Найти" : "Find"} />
        </span>
      </header>
      <div data-part="settings-body">
        <nav data-part="settings-nav" aria-label={c.title}>
          <Tabs
            part="settings-sections"
            ids={shown}
            selected={section}
            label={c.title}
            panel="compete-panel"
            orientation={wide ? "vertical" : undefined}
            href={(id) => sectionRoute[id]}
            item={(id) => ({ id: `compete-tab-${id}`, "data-section": id })}
            name={(id) => c.sections[id]}
            // One screen: Back leaves Compete, it does not walk the sections.
            choose={(id) => replaceRoute(sectionRoute[id])}
          />
        </nav>
        <div
          id="compete-panel"
          role="tabpanel"
          aria-labelledby={`compete-tab-${section}`}
          data-part="compete-section"
        >
          {children}
        </div>
      </div>
    </main>
  );
}
