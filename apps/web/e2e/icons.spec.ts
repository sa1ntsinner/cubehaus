import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

// Pixels of the mark fitted to each size's grid (scripts/icons.mjs, small sizes): ink on a
// sticker, the one-pixel gaps between stickers clear, and at 32 px the window and the door.
const ink = 255;
const clear = 0;
const probes: Record<number, Record<string, [number, number, number]>> = {
  16: {
    corner: [0, 0, clear],
    sticker: [4, 9, ink],
    gapAcross: [6, 9, clear],
    gapDown: [4, 11, clear],
    rightSticker: [11, 9, ink],
  },
  32: {
    corner: [0, 0, clear],
    sticker: [15, 19, ink],
    gap: [13, 19, clear],
    window: [19, 19, clear],
    jamb: [14, 25, ink],
    door: [16, 25, clear],
  },
};
const cases = [
  { format: "png", size: 16 },
  { format: "png", size: 32 },
  { format: "svg+xml", size: 32 },
];

for (const { format, size } of cases) {
  test(`the ${size} px ${format} favicon keeps its gaps open`, async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const icon = page.locator(
      `link[rel="icon"][type="image/${format}"]${format === "png" ? `[sizes="${size}x${size}"]` : ""}`,
    );
    const href = await icon.evaluate((link: HTMLLinkElement) => link.href);
    const response = await request.get(href);
    expect(response.ok()).toBe(true);
    const hash = createHash("sha256")
      .update(await response.body())
      .digest("hex")
      .slice(0, 8);
    expect(new URL(href).searchParams.get("v")).toBe(hash);

    const points = probes[size] ?? {};
    const pixels = await page.evaluate(
      async ({ href, size, points }) => {
        const image = new Image();
        image.src = href;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        context.drawImage(image, 0, 0, size, size);
        return Object.fromEntries(
          Object.entries(points).map(([part, [x, y]]) => {
            const [red, , , alpha] = context.getImageData(x, y, 1, 1).data;
            // The corner is outside the plate: its alpha; inside, the red channel.
            return [part, part === "corner" ? alpha : red];
          }),
        );
      },
      { href, size, points },
    );
    // Within 16 of full ink or none: a rasterizer may soften an edge by a few levels.
    const level = (value: number) =>
      value < 16 ? clear : value > 239 ? ink : value;
    expect(
      Object.fromEntries(
        Object.entries(pixels).map(([part, value]) => [
          part,
          level(value ?? -1),
        ]),
      ),
    ).toEqual(
      Object.fromEntries(
        Object.entries(points).map(([part, [, , want]]) => [part, want]),
      ),
    );
  });
}
