<p align="center">
  <img src=".github/icon.svg" width="96" height="96" alt="">
</p>

<h1 align="center">cubehaus</h1>

<p align="center">
  A speedcubing timer for the browser.<br>
  <a href="https://cubehaus.app"><b>Open the timer</b></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/timer-dark.png">
  <img src=".github/timer-light.png" alt="The timer after a solve: the scramble on top, the time in the middle, the session's times on the right">
</picture>

I wanted a timer that just gets out of the way: fast, clean, zero setup. Never found one I'd happily keep open all day, so I'm building it. It's for my own solves first, but grab it, it's yours too.

It is free and always will be. Use it if you like it. If something is missing or gets in your way, [tell me](https://github.com/sa1ntsinner/cubehaus/issues/new/choose): I read every idea and will try to build the good ones.

[Training with a smart cube, timer compatibility and restoring data](PRACTICE.md)

## What is in it

- Every WCA event, with official scrambles, inspection, +2 and DNF.
- Sessions, averages from ao5 to ao10000, and a progress view.
- Your history from csTimer, CubeTime, Twisty Timer and CubeDesk, imported without duplicates.
- Algorithm sets with drill scrambles, and training for starting on any cross colour.
- Trainers for the cross, X-cross, first pair, PLL and OLL, and a metronome for slow turning.
- Works offline, needs no account, keeps your solves on your device.
- An account is optional and sync is free.
- Keyboard first. Dark, light and custom themes. English and Russian.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/progress-dark.png">
  <img src=".github/progress-light.png" alt="Progress: the average of twelve over the last sixty solves">
</picture>

## Apps

- **Web:** [cubehaus.app](https://cubehaus.app). Nothing to install.
- **macOS, Windows, Linux:** installers are attached to each release on the [releases page](https://github.com/sa1ntsinner/cubehaus/releases). If the page is empty, the first release is not out yet.
- **iPhone and iPad:** not in the App Store yet. It can be built from this repository and run in the simulator.

All three are built from this repository.

## Run it

Node 26 and pnpm 12.18.0.

```sh
pnpm install
pnpm --filter @cubehaus/web dev
```

The desktop and iPhone apps, and everything else about building: [BUILDING.md](BUILDING.md).

## Help

- **An idea or a bug:** [open an issue](https://github.com/sa1ntsinner/cubehaus/issues/new/choose). A sentence is enough.
- **Code:** see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MPL-2.0](LICENSE). Scrambles come from [cubing.js](https://github.com/cubing/cubing.js).
