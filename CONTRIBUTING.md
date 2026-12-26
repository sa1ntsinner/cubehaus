# Contributing

Thank you for helping. Small pull requests are the easiest to take: one fix or one idea each.

## Set up

Use Node 26 and pnpm 12.18.0.

```sh
pnpm install
pnpm --filter @cubehaus/web dev
```

## Before a pull request

```sh
pnpm typecheck && pnpm lint && pnpm test
```

For changes to the desktop app, also `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml` (after `pnpm build`).

For changes to a screen or to the timer, also run the quick browser tests: the timer's rules, saving a solve and the main screens, in Chromium and WebKit. Add the spec files of what you changed.

```sh
pnpm --filter @cubehaus/web exec playwright install chromium webkit
pnpm e2e:quick
pnpm --filter @cubehaus/web e2e e2e/rooms.spec.ts
```

`pnpm e2e` runs everything: every width and language, accounts, rooms and competitions, then the speed budgets. It takes one worker for every two cores, six at most; `PW_WORKERS=2 pnpm e2e` takes two. The budgets are set for one Mac and may fail on another machine.

A browser test waits for what it needs (`expect`, `expect.poll`), never for a number of milliseconds, unless the time itself is what it checks. Each Playwright worker has the app at an address of its own (`apps/web/e2e/ports.ts`): take `page` and `baseURL` from `e2e/fixtures.ts`.

## Where things are

- `apps/web` is the app: every screen, in the browser.
- `apps/desktop` is the desktop app (Tauri, Rust): the window around the web app, the solve file on disk, backups and updates.
- `apps/mobile` is the iPhone and iPad app (Capacitor, Swift): the Xcode project around the web app.
- `packages/` holds the logic: solve rules (`core`), statistics (`stats`), timing (`timer`), scrambles (`scramble`), the cube model and solvers (`cube`), algorithms (`algs`), importers and storage. Packages know nothing of the DOM.
- `scripts/` holds the licence checks and the release scripts; `.github/workflows` runs the checks on every pull request and builds the releases.
- [BUILDING.md](BUILDING.md) has the commands to build each app.

## Rules

- Logic comes with a test.
- Interface text is in English and Russian.
- Do not copy code from GPL, AGPL or unlicensed projects (csTimer, CubeTime, Twisty Timer, CubeDesk and others). New dependencies must be MIT, BSD, ISC, Apache-2.0 or MPL-2.0.
- For a bigger change, open an issue first so we can agree on it before you write the code.
