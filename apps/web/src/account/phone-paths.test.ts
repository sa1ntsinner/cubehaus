import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/**
 * The iPhone app's native code sends only the paths its pattern allows
 * (AccountBridge.swift). A path the page asks for that the pattern refuses fails in the
 * app alone, never on the web: the pictures to choose from on Settings › Account did, and
 * showed as empty rounds (2026-12-08).
 */
const swift = readFileSync(
  new URL("../../../mobile/ios/App/App/AccountBridge.swift", import.meta.url),
  "utf8",
);
const literal = /pathPattern =\s*((?:"(?:[^"\\]|\\.)*"\s*\+?\s*)+)/.exec(swift);
const pattern = new RegExp(
  [...(literal?.[1] ?? "").matchAll(/"((?:[^"\\]|\\.)*)"/g)]
    .map(([, part]) => (part ?? "").replace(/\\\\/g, "\\"))
    .join(""),
);
const id = "0123456789abcdef0123456789abcdef";

it("lets through every path the page asks the app for", () => {
  for (const path of [
    "/api/auth/account",
    "/api/auth/passkey/remove",
    "/api/sync/pull?cursor=42",
    "/api/sync/push",
    "/api/wca/records",
    "/api/rooms",
    "/api/social/me",
    "/api/social/myphoto",
    `/api/social/myphoto?id=${id}`,
    `/api/social/photo/${id}`,
    "/api/social/user?h=ann_lee9",
  ])
    expect(pattern.test(path), path).toBe(true);
});

it("refuses anything else", () => {
  for (const path of [
    "/api/social/myphoto?id=../me",
    `/api/social/myphoto?id=${id}&x=1`,
    "/api/rooms/other",
    "/api/rooms?key=x",
    "/api/social/me/x",
    "/api/admin/profile",
    "/api/auth/a/b/c",
    "https://evil.example/api/auth/login",
  ])
    expect(pattern.test(path), path).toBe(false);
});
