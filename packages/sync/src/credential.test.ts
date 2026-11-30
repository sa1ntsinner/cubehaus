import { createHash, pbkdf2Sync } from "node:crypto";
import { expect, it } from "vitest";
import {
  clientKeySalt,
  deriveClientKey,
  isClientKey,
  normalizeEmail,
  passwordProblem,
} from "./credential";

/** Fixed vectors: a native client's port must produce exactly these keys. */
const vectors = [
  [
    "correct horse battery staple",
    "demo@example.invalid",
    "pe4tmPusR2-bAzUJkcGxiNbHKMsV1-Xs_ftWDGa7fcw",
  ],
  [
    "pässwörd 🔑 long enough",
    "  Mixed.Case@Example.Invalid ",
    "c7-lGZA2-pxntGGviFZhDgjcZ6n7OXqL6Y0mlqSBPm4",
  ],
  ["x", "a@b.co", "XoOYeU01kXqkF8zzzGV-MZ6V1DC5sYTVjVv2BX6vp04"],
] as const;

it.each(vectors)(
  "derives the client key of %j",
  async (password, email, key) => {
    expect(await deriveClientKey(password, email)).toBe(key);
    // The same derivation through Node's own PBKDF2, not WebCrypto.
    const salt = createHash("sha256")
      .update(`cubehaus-v2:${email.trim().toLowerCase()}`)
      .digest();
    expect(
      pbkdf2Sync(
        Buffer.from(password, "utf8"),
        salt,
        600_000,
        32,
        "sha256",
      ).toString("base64url"),
    ).toBe(key);
    expect(Buffer.from(await clientKeySalt(email))).toEqual(salt);
    expect(isClientKey(key)).toBe(true);
  },
);

it("normalizes an email the way the server does", () => {
  expect(normalizeEmail("  Someone@Example.COM\n")).toBe("someone@example.com");
});

it("accepts only a canonical 32-byte base64url key", () => {
  expect(isClientKey("A".repeat(43))).toBe(true);
  expect(isClientKey("A".repeat(42))).toBe(false);
  expect(isClientKey("A".repeat(44))).toBe(false);
  expect(isClientKey(`${"A".repeat(42)}B`)).toBe(false);
  expect(isClientKey(`${"A".repeat(42)}=`)).toBe(false);
  expect(isClientKey(`${"A".repeat(42)}+`)).toBe(false);
  expect(isClientKey(42)).toBe(false);
});

it("keeps the password rules the server used to check", () => {
  expect(passwordProblem("x".repeat(11), "new")).toBe("invalid_password");
  expect(passwordProblem("x".repeat(12), "new")).toBeNull();
  expect(passwordProblem("x".repeat(1024), "new")).toBeNull();
  expect(passwordProblem("x".repeat(1025), "new")).toBe("invalid_password");
  expect(passwordProblem("x", "current")).toBeNull();
  expect(passwordProblem("", "current")).toBe("invalid_password");
  expect(passwordProblem("x".repeat(1025), "current")).toBe("invalid_password");
});
