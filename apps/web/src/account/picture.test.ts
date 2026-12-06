import { expect, it } from "vitest";
import { testPicture } from "../../server/fake-provider";
import { pictureUrl, sniff, wcaAvatar } from "../../server/picture";
import type { Env } from "../../server/platform";

const env = { OAUTH_TEST_BASE: "http://127.0.0.1:9" } as Env;
const live = new Request("https://cubehaus.app/api/auth/google/callback");

it("keeps only addresses on each service's own picture host, over HTTPS, at the size shown", () => {
  expect(
    pictureUrl(
      env,
      live,
      "google",
      "https://lh3.googleusercontent.com/a/ACg8ocK=s96-c",
    ),
  ).toBe("https://lh3.googleusercontent.com/a/ACg8ocK=s256-c");
  expect(
    pictureUrl(
      env,
      live,
      "github",
      "https://avatars.githubusercontent.com/u/77459575?v=4",
    ),
  ).toBe("https://avatars.githubusercontent.com/u/77459575?v=4&s=256");
  expect(
    pictureUrl(
      env,
      live,
      "wca",
      "https://avatars.worldcubeassociation.org/uploads/user/avatar/2015ABCD01/1.jpg",
    ),
  ).toMatch(/^https:\/\/avatars\.worldcubeassociation\.org\//);
  for (const [provider, value] of [
    ["google", "http://lh3.googleusercontent.com/a/x"],
    ["google", "https://lh3.googleusercontent.com.evil.example/a/x"],
    ["google", "https://lh3.googleusercontent.com:8443/a/x"],
    // A name before the host, written apart so no address stands in the file.
    ["google", `https://${"user"}@lh3.googleusercontent.com/a/x`],
    ["google", "https://avatars.githubusercontent.com/u/1"],
    ["github", "https://example.com/u/1"],
    ["github", "javascript:alert(1)"],
    ["wca", "https://worldcubeassociation.org.evil.example/a.jpg"],
    ["github", 42],
    ["github", `https://avatars.githubusercontent.com/${"a".repeat(1100)}`],
  ] as const)
    expect(pictureUrl(env, live, provider, value)).toBeNull();
  // The fake provider stands in for the hosts only for a local request.
  const local = new Request("http://127.0.0.1:8787/api/auth/github/callback");
  expect(
    pictureUrl(env, local, "github", "http://127.0.0.1:9/github/avatar/1"),
  ).toBe("http://127.0.0.1:9/github/avatar/1?s=256");
  expect(
    pictureUrl(
      env,
      local,
      "github",
      "https://avatars.githubusercontent.com/u/1",
    ),
  ).toBeNull();
  expect(
    pictureUrl(env, live, "github", "http://127.0.0.1:9/github/avatar/1"),
  ).toBeNull();
});

it("takes the WCA's thumbnail, and nothing for its stand-in picture", () => {
  const thumb =
    "https://avatars.worldcubeassociation.org/uploads/user/avatar/2015ABCD01/1_thumb.jpg";
  expect(
    wcaAvatar(env, live, {
      url: thumb.replace("_thumb", ""),
      thumb_url: thumb,
      is_default: false,
    }),
  ).toBe(thumb);
  expect(
    wcaAvatar(env, live, { thumb_url: thumb, is_default: true }),
  ).toBeNull();
  expect(wcaAvatar(env, live, null)).toBeNull();
});

it("knows a picture by its first bytes only", () => {
  const png = new Uint8Array(testPicture("#336699"));
  expect(sniff(png)).toBe("image/png");
  const jpeg = new Uint8Array(32);
  jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
  expect(sniff(jpeg)).toBe("image/jpeg");
  const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 \0\0\0\0");
  expect(sniff(webp)).toBe("image/webp");
  for (const other of [
    new TextEncoder().encode("<!doctype html><script>alert(1)</script>"),
    new TextEncoder().encode("GIF89a................"),
    new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"),
    png.subarray(0, 8),
  ])
    expect(sniff(other)).toBeNull();
});
