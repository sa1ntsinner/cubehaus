import { F2L_SETS, MORE_SETS, WAYS, waysFor } from "../src/trainers/cube-sets";
import { F2L_STAGES, isF2lPart } from "../src/trainers/route";
import { expect, test } from "./fixtures";

// An exercise's foot is its own on a phone. Opened by an address without its mode, as an
// old link has it, the bar of the app's places lay on its main button.

/** What an exercise is gone on with: its one button, or its answers. */
const MAIN = [
  "tr-start",
  "tr-primary",
  "tr-predict",
  "f2l-show",
  "f2l-pick",
  "rec-pick",
]
  .map((name) => `main[data-part="train"] [data-action="${name}"]`)
  .join();

const bare = [
  "cross",
  "xcross",
  "pair",
  "slow",
  "pll",
  "oll",
  "oh-pll",
  "oh-pll-right",
  "oh-oll",
  "oh-oll-right",
  ...F2L_SETS,
  ...MORE_SETS,
];
const named = [
  "cross/practice/cross",
  "cross/practice/pair",
  ...F2L_STAGES.filter(isF2lPart).map((part) => `f2l/practice/${part}`),
  ...WAYS.map((way) => `pll/practice/${way}`),
  ...waysFor("oll").map((way) => `oll/practice/${way}`),
];
const addresses = [
  ...bare.flatMap((id) => [id, `${id}/practice`]),
  ...named,
].map((address) => `#/trainers/${address}`);

for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const)
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    test.describe.configure({ timeout: 60_000 });
    for (let from = 0; from < addresses.length; from += 8)
      test(`the main button of an exercise opened by its address is clear of the bar, ${from + 1} on`, async ({
        page,
      }) => {
        for (const address of addresses.slice(from, from + 8))
          await test.step(address, async () => {
            await page.goto("about:blank");
            await page.goto(`/?state=learn-ten&algorithms=1${address}`);
            const buttons = page.locator(MAIN).filter({ visible: true });
            await expect(buttons.first(), address).toBeVisible({
              timeout: 15_000,
            });
            await expect
              .poll(() =>
                buttons.evaluateAll((all) =>
                  all.flatMap((button) => {
                    const box = button.getBoundingClientRect();
                    const at = document.elementFromPoint(
                      box.left + box.width / 2,
                      box.bottom - 4,
                    );
                    return box.bottom <= innerHeight && button.contains(at)
                      ? []
                      : [(button as HTMLElement).dataset.action];
                  }),
                ),
              )
              .toEqual([]);
          });
      });
  });
