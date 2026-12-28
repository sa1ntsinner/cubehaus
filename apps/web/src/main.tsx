import { createRoot } from "react-dom/client";
import { App } from "./App";
import { inDesktopApp } from "./db/native";
import { nativeDatabase, openDatabase } from "./db/open";
import { installFeel } from "./feel/install";
import { installPageReturn } from "./feel/page-return";
import { installScreens } from "./feel/screens";
import { followTextSize, forcedType } from "./feel/type-size";
import { FIRST_LATEST_MS, scrambleShown } from "./first-scramble";
import { closeOnBack } from "./input/back-field";
import { installFocusIntent } from "./input/focus-intent";
import { startHardwareKeys } from "./input/hardware-keys";
import { trackKeyboardInset } from "./input/keyboard-inset";
import { installWindowLevels } from "./input/window-levels";
import { followTrail } from "./navigation";
import { watchOffline } from "./offline";
import {
  followAppRoute,
  followReducedTransparency,
  followThemeColor,
  inPhoneApp,
} from "./phone-app";
import { firstStyles, loadMs, readyLazy } from "./ready-lazy";
import { Loaded, PageUnloaded, Standing } from "./screens/Unloaded";
import { type LoadedSeed, loadSeed } from "./testing/load";
import { Waits } from "./waits";
import "./design/index.css";
// The base of every solve's window, before the sheets that refine it: as a file of its own,
// shared by lazy screens, it came after them and undid the phone's layout.
import "./design/solve-window.css";

// The trials are over (hairline chosen 2026-12-14, the flat main action kept 2026-12-15):
// a device that tried one forgets it.
try {
  localStorage.removeItem("cubehaus.looks-try");
  localStorage.removeItem("cubehaus.buttons-try");
} catch {
  // No storage: nothing kept.
}

// Test hooks: a build for the Simulator carries the address it opens with (the app's page
// has no address bar to type a state into).
if (
  import.meta.env.VITE_TEST_HOOKS === "1" &&
  import.meta.env.VITE_FIXTURE_URL &&
  !location.search
)
  history.replaceState(null, "", import.meta.env.VITE_FIXTURE_URL);

// Test hooks: thousands of scrambles through the timer's own scramble box
// (e2e/scramble-lines.spec.ts).
if (
  import.meta.env.VITE_TEST_HOOKS === "1" &&
  new URLSearchParams(location.search).has("test-lines")
)
  void import("./testing/scramble-lines").then(({ installScrambleLines }) =>
    installScrambleLines(window),
  );

trackKeyboardInset(window);
installFeel(document);
installFocusIntent(document);
// The left edge takes a screen back off the timer where no browser claims it first: the
// app and a Home Screen web app (feel/screens.ts).
const ownsEdge =
  inPhoneApp() ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia("(display-mode: standalone)").matches;
followTrail(window);
installScreens(document, { ownsEdge });
// Back, its swipe and that edge close the window on top before they leave the page.
installWindowLevels(window, { ownsEdge });
// A screen come back to stands where it was left.
installPageReturn();
startHardwareKeys();
// Android: Back closes the comment line or a panel instead of leaving the app.
if (!inPhoneApp() && window.matchMedia("(pointer: coarse)").matches)
  closeOnBack(window);
if (inPhoneApp()) {
  followThemeColor(document);
  followReducedTransparency(document);
  // Native links open their own screen in the app.
  void followAppRoute((hash) => {
    location.hash = hash;
  }).catch(() => {});
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");
const app = createRoot(root);
const { Component: PadScreen } = readyLazy(() =>
  import("./pad/PadScreen").then(({ PadScreen }) => PadScreen),
);
const padRoute = () =>
  location.pathname === "/pad"
    ? location.hash.slice(1).toUpperCase()
    : inPhoneApp() && /^#\/pad(?:\/([A-Z0-9]+))?$/.exec(location.hash)?.[0]
      ? (location.hash.split("/")[2] ?? "")
      : null;
let renderedPad: string | null = null;
window.addEventListener("hashchange", () => {
  if (renderedPad !== null || padRoute() !== null) renderApp?.();
});
let renderApp: (() => void) | undefined;
// Only the offline specs opt in so other specs can intercept network requests. The desktop
// app runs from its bundled files and has no updates any more, nor ever the service
// worker. The phone app runs from the files inside it and updates through the App
// Store; a WKWebView on a custom scheme has no service worker.
const offlineEnabled =
  import.meta.env.PROD &&
  !inDesktopApp() &&
  !inPhoneApp() &&
  (import.meta.env.VITE_TEST_HOOKS !== "1" ||
    new URLSearchParams(location.search).get("test-offline") === "1");
// Test hooks: an account answered in the page (testing/account-fixture.ts), before the
// app's first request.
const fixture =
  import.meta.env.VITE_TEST_HOOKS === "1" &&
  new URLSearchParams(location.search).has("account-fixture")
    ? import("./testing/account-fixture").then(({ installAccountFixture }) =>
        installAccountFixture(new URLSearchParams(location.search)),
      )
    : undefined;
const seed = loadSeed(location.search);
// The history starts to open before the first render: its worker and SQLite load on a
// thread of their own while the page is drawn, and the app then takes the same opening
// (App.tsx). A window sent over from the earlier site first says whether it wants it, and
// the scramble pad has none.
const opened =
  !seed &&
  !fixture &&
  !nativeDatabase() &&
  padRoute() === null &&
  !(location.hash === "#/move" && !window.opener)
    ? openDatabase()
    : undefined;
// The offline copy is every file of the app. It is fetched once the first scramble and
// the history are here, so it never competes with what the person waits for; neither holds
// it up for longer than its limit.
const settled = Promise.all([
  scrambleShown,
  opened &&
    Promise.race([
      opened.initial.catch(() => {}),
      new Promise((late) => setTimeout(late, FIRST_LATEST_MS)),
    ]),
]).then(() => {});
const offline = offlineEnabled
  ? watchOffline(
      (state) => {
        document.documentElement.dataset.offline = state;
        renderApp?.();
      },
      {
        ready: settled,
        protect: () =>
          document.documentElement.hasAttribute("data-protect-reload"),
        entry: import.meta.url,
        // The timer remains mounted behind other screens. Only the foreground
        // timer knows whether leaving is safe, including after worker activation.
        busy: () =>
          !document.querySelector("main[data-reload-safe]") ||
          !!document.querySelector("dialog[open], [data-entry-dirty]"),
      },
    )
  : undefined;
/** The pad stands behind the message that it did not open. */
const padWhole = () =>
  document.querySelector('main:not([data-part="unloaded"])') !== null;
const render = (seed?: LoadedSeed) => {
  // The styles are here, and the ground is theirs (index.html).
  document.documentElement.style.removeProperty("background");
  renderApp = () => {
    const code = padRoute();
    renderedPad = code;
    if (code !== null) {
      app.render(
        <Loaded
          at="pad"
          whole={padWhole}
          instead={(_, again, asked) => (
            <PageUnloaded again={again} asked={asked} />
          )}
        >
          <Waits>
            <PadScreen code={code} />
          </Waits>
        </Loaded>,
      );
      return;
    }
    app.render(
      <Standing key="app">
        <App
          seed={seed}
          applyUpdate={
            document.documentElement.dataset.offline === "update-waiting"
              ? offline?.applyUpdate
              : undefined
          }
          installFailed={
            document.documentElement.dataset.offline === "update-failed"
          }
        />
      </Standing>,
    );
  };
  renderApp();
};
const styles = firstStyles(document);
if (styles) {
  // It is asked for all the while, and the app opens as soon as it comes; but nobody is
  // left before an empty page.
  const late = setTimeout(
    () => {
      app.render(<PageUnloaded again={() => location.reload()} />);
      styles.letPaint();
    },
    // Counted from the page's start: this script may have been long on its way itself.
    Math.max(300, Math.min(5000, loadMs()) - performance.now()),
  );
  void styles.here.then(() => clearTimeout(late));
}
// Finish checking the required sheets before measuring the root and asking
// for the optional zoom sheet. Its absence must never block firstStyles.
// The iPhone's text size, for the parts made to be read (feel/type-size.ts); a test build
// can set it with `?type=1.35`.
const measure = () =>
  followTextSize(document, {
    native: inPhoneApp(),
    forced:
      import.meta.env.VITE_TEST_HOOKS === "1"
        ? forcedType(location.search)
        : null,
  });
const text = styles ? styles.here.then(measure) : measure();
if (seed || fixture || text)
  void Promise.all([seed, fixture, text]).then(([loaded]) => render(loaded));
else render();
