import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

const cases = [
  { format: "png", size: 16 },
  { format: "png", size: 32 },
  { format: "svg+xml", size: 16 },
  { format: "svg+xml", size: 32 },
];

for (const { format, size } of cases) {
  test(`the ${size} px ${format} favicon shows the window and door`, async ({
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

    const pixels = await page.evaluate(
      async ({ href, size }) => {
        const image = new Image();
        image.src = href;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        context.drawImage(image, 0, 0, size, size);
        const pixel = (x: number, y: number) =>
          Array.from(
            context.getImageData((x * size) / 16, (y * size) / 16, 1, 1).data,
          );
        return {
          corner: pixel(0, 0)[3],
          bridge: pixel(10, 8)[0],
          window: pixel(10, 10)[0],
          jamb: pixel(7, 14)[0],
          door: pixel(8, 14)[0],
        };
      },
      { href, size },
    );
    // Within 16 of full ink or none: a rasterizer may soften an edge by a few levels.
    const ink = (value: number) => (value < 16 ? 0 : value > 239 ? 255 : value);
    expect(
      Object.fromEntries(
        Object.entries(pixels).map(([part, value]) => [part, ink(value ?? -1)]),
      ),
    ).toEqual({
      corner: 0,
      bridge: 255,
      window: 0,
      jamb: 255,
      door: 0,
    });
  });
}
