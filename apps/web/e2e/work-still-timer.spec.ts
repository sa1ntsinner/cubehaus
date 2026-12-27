import { expect, test } from "./fixtures";

test.use({
  bypassCSP: true,
  hasTouch: true,
  viewport: { width: 390, height: 844 },
});

/** Every place a part of the timer was drawn at, a frame each, from its first one. */
type Places = Record<string, number[]>;

test("nothing on the timer moves once it is drawn: not when the scramble arrives, nor the session", async ({
  page,
}) => {
  await page.addInitScript(() => {
    // Skipped the tour before, so its line waits on the timer.
    localStorage.setItem("cubehaus.welcome", "seen");
    localStorage.setItem("cubehaus.tour-entry", "waiting");
    const places: Record<string, number[]> = {};
    Object.assign(window, { places });
    const parts = {
      time: 'main > output[data-part="time"]',
      links: 'main [data-part="status-line"] > nav [data-action="settings"]',
      tour: '[data-part="tour-entry"]',
    };
    // Read as the last thing before each frame is painted: an observer made in that frame
    // reports after the page's own. A place taken back before that was never seen.
    const look = () => {
      for (const [name, selector] of Object.entries(parts)) {
        // Its place in the layout: a part may still glide in.
        let part = document.querySelector<HTMLElement>(selector);
        if (!part?.offsetWidth) continue;
        places[name] ??= [];
        let at = 0;
        for (; part; part = part.offsetParent as HTMLElement | null)
          at += part.offsetTop;
        if (places[name].at(-1) !== at) places[name].push(at);
      }
    };
    const frame = () => {
      const last = new ResizeObserver(() => {
        last.disconnect();
        look();
      });
      last.observe(document.documentElement);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  // Several first loads: what arrives first differs.
  for (let load = 0; load < 3; load++) {
    await page.goto("/");
    await expect(
      page.locator('[data-part="scramble"] [data-move]').first(),
    ).toBeVisible();
    await expect(page.locator('[data-action="session-switch"]')).toBeVisible();
    await expect(page.locator('[data-part="tour-entry"]')).toBeVisible();
    await page.waitForTimeout(600);
    const places = await page.evaluate(
      () => (window as unknown as { places: Places }).places,
    );
    expect(Object.keys(places).sort()).toEqual(["links", "time", "tour"]);
    for (const [name, tops] of Object.entries(places))
      expect(tops, `${name}: ${tops}`).toHaveLength(1);
  }
});

test("a scramble a line too long is fitted before the time makes room for it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/?seed=1000&history=heavy");
  const scramble = page.locator('main > [data-part="scramble"]');
  await expect(scramble).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  // One scramble in some hundreds is a line too long: wider letters make it many.
  await page.addStyleTag({
    content: '[data-part="scramble-moves"] { letter-spacing: 0.06em; }',
  });
  await page.waitForTimeout(800);
  // Each next scramble, drawn: the letters' size and where the time stands.
  const seen = await page.evaluate(async () => {
    const line = document.querySelector<HTMLElement>(
      'main > [data-part="scramble"]',
    );
    const time = document.querySelector<HTMLElement>(
      'main > output[data-part="time"]',
    );
    const fits = new Set<string>();
    const tops = new Set<number>();
    // As above: just before the frame is painted.
    const drawn = () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => {
          const last = new ResizeObserver(() => {
            last.disconnect();
            done();
          });
          last.observe(document.documentElement);
        }),
      );
    for (let turn = 0; turn < 40; turn++) {
      const was = line?.textContent;
      document
        .querySelector<HTMLElement>('[data-action="scramble-next"]')
        ?.click();
      // Every frame until the next one has stood there for a few.
      for (let after = 0, frame = 0; after < 5 && frame < 200; frame++) {
        await drawn();
        if (line?.textContent !== was) after++;
        fits.add(line?.style.getPropertyValue("--fit") ?? "");
        if (time) tops.add(time.offsetTop);
      }
    }
    return { fits: [...fits], tops: [...tops] };
  });
  // Some of them were too long, or this says nothing.
  expect(seen.fits.length, JSON.stringify(seen)).toBeGreaterThan(1);
  expect(seen.tops, JSON.stringify(seen)).toHaveLength(1);
});
