import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { clientKey, keyHash } from "../../server/auth";
import { storedHash } from "../../server/password";

afterEach(() => {
  vi.restoreAllMocks();
});

const key = "pe4tmPusR2-bAzUJkcGxiNbHKMsV1-Xs_ftWDGa7fcw";
const salt = "00112233445566778899aabbccddeeff";

it("keeps one HMAC-SHA-256 of the client key under the account's salt, and no stretching", async () => {
  const derive = vi.spyOn(crypto.subtle, "deriveBits");
  const hash = await storedHash(key, salt);
  expect(derive).not.toHaveBeenCalled();
  expect(hash).toBe(
    createHmac("sha256", Buffer.from(salt, "hex"))
      .update(Buffer.from(key, "base64url"))
      .digest("hex"),
  );
  expect(await storedHash(key, "ffeeddccbbaa99887766554433221100")).not.toBe(
    hash,
  );
});

it("checks an unknown account and a provider-only one with a stand-in salt", async () => {
  expect(await keyHash(key, "")).toBe(await storedHash(key, "0".repeat(32)));
});

it("refuses anything but a client key in place of a password", () => {
  expect(clientKey(key)).toBe(key);
  for (const value of ["correct horse battery staple", `${key}=`, "", null])
    expect(() => clientKey(value)).toThrow("invalid_key");
});
