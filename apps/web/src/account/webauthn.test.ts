import { describe, expect, it } from "vitest";
import { fromBase64url } from "../../server/jwt";
import { softAuthenticator } from "../../server/test-authenticator";
import {
  derToRaw,
  readCbor,
  verifyAssertion,
  verifyRegistration,
} from "../../server/webauthn";
// Recorded from Chromium's virtual authenticator (CTAP2, internal, UV) on a local page.
import recorded from "./webauthn-vectors.json";

const origin = recorded.origin;
const rpId = "localhost";

function decoded<T extends Record<string, string>>(value: T) {
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === "id" || key === "challenge" ? item : fromBase64url(item),
    ]),
  ) as unknown as Record<keyof T, Uint8Array> & { id: string };
}

describe.each(["-7", "-257"] as const)("recorded vector %s", (alg) => {
  const vector = recorded.res[alg];
  const registration = decoded(vector.registration);
  const assertion = decoded(vector.assertion);
  const expectRegistration = {
    challenge: vector.registration.challenge,
    origin,
    rpId,
  };
  const expectAssertion = {
    challenge: vector.assertion.challenge,
    origin,
    rpId,
  };

  it("registers and then signs in", async () => {
    const credential = await verifyRegistration(
      registration,
      expectRegistration,
    );
    expect(credential.id).toBe(vector.registration.id);
    expect(credential.key.algorithm).toBe(Number(alg));
    const counter = await verifyAssertion(assertion, expectAssertion, {
      ...credential.key,
      counter: credential.counter,
    });
    expect(counter).toBeGreaterThanOrEqual(credential.counter);
  });

  it("refuses another origin, challenge, relying party or credential ID", async () => {
    for (const expected of [
      { ...expectRegistration, origin: "https://cubehaus.app" },
      { ...expectRegistration, challenge: vector.assertion.challenge },
      { ...expectRegistration, rpId: "cubehaus.app" },
    ])
      await expect(
        verifyRegistration(registration, expected),
      ).rejects.toThrow();
    await expect(
      verifyRegistration(
        { ...registration, id: vector.registration.id.replace(/^./, "A") },
        expectRegistration,
      ),
    ).rejects.toThrow();
    // A sign-in's client data is not a registration's.
    await expect(
      verifyRegistration(
        { ...registration, clientDataJSON: assertion.clientDataJSON },
        { ...expectRegistration, challenge: vector.assertion.challenge },
      ),
    ).rejects.toThrow("Wrong ceremony");
  });

  it("refuses a changed signature, changed data and a counter that does not move", async () => {
    const credential = await verifyRegistration(
      registration,
      expectRegistration,
    );
    const stored = { ...credential.key, counter: credential.counter };
    const signature = assertion.signature.slice();
    signature[signature.length - 1] = (signature.at(-1) ?? 0) ^ 1;
    await expect(
      verifyAssertion({ ...assertion, signature }, expectAssertion, stored),
    ).rejects.toThrow();
    const data = assertion.authenticatorData.slice();
    data[36] = (data[36] ?? 0) ^ 1;
    await expect(
      verifyAssertion(
        { ...assertion, authenticatorData: data },
        expectAssertion,
        stored,
      ),
    ).rejects.toThrow();
    const used = await verifyAssertion(assertion, expectAssertion, stored);
    if (used > 0)
      await expect(
        verifyAssertion(assertion, expectAssertion, {
          ...stored,
          counter: used,
        }),
      ).rejects.toThrow("Counter went back");
  });
});

describe("software authenticator", () => {
  const site = { origin: "https://cubehaus.app", rpId: "cubehaus.app" };
  const challenge = "Y2hhbGxlbmdlLWZvci1hLXNvZnR3YXJlLWtleS0wMDE";

  it("requires user verification", async () => {
    const key = await softAuthenticator({ ...site, noUv: true });
    const made = await key.create({ challenge, user: { id: "dQ" } });
    await expect(
      verifyRegistration(
        {
          id: made.id,
          clientDataJSON: fromBase64url(made.clientDataJSON),
          attestationObject: fromBase64url(made.attestationObject),
        },
        { ...site, challenge },
      ),
    ).rejects.toThrow("User not verified");
  });

  it("refuses an old counter from an authenticator that keeps one", async () => {
    const key = await softAuthenticator(site);
    const made = await key.create({ challenge, user: { id: "dQ" } });
    const credential = await verifyRegistration(
      {
        id: made.id,
        clientDataJSON: fromBase64url(made.clientDataJSON),
        attestationObject: fromBase64url(made.attestationObject),
      },
      { ...site, challenge },
    );
    const use = async (counter?: number) => {
      const got = await key.get(
        { challenge },
        counter === undefined ? {} : { counter },
      );
      return {
        clientDataJSON: fromBase64url(got.clientDataJSON),
        authenticatorData: fromBase64url(got.authenticatorData),
        signature: fromBase64url(got.signature),
      };
    };
    const first = await verifyAssertion(
      await use(),
      { ...site, challenge },
      { ...credential.key, counter: 0 },
    );
    expect(first).toBe(1);
    await expect(
      verifyAssertion(
        await use(1),
        { ...site, challenge },
        { ...credential.key, counter: first },
      ),
    ).rejects.toThrow("Counter went back");
  });
});

describe("CBOR and signatures", () => {
  it("reads the subset authenticators send and refuses the rest", () => {
    expect(readCbor(Uint8Array.from([0xa1, 0x01, 0x22]))[0]).toEqual(
      new Map([[1, -3]]),
    );
    // Indefinite length, a tag, a float, and a key given twice.
    for (const bytes of [
      [0x5f, 0xff],
      [0xc0, 0x00],
      [0xf9, 0x3c, 0x00],
      [0xa2, 0x01, 0x00, 0x01, 0x00],
      [0x43, 0x01],
    ])
      expect(() => readCbor(Uint8Array.from(bytes))).toThrow();
    let deep = Uint8Array.from([0x00]);
    for (let i = 0; i < 20; i++) deep = Uint8Array.from([0x81, ...deep]);
    expect(() => readCbor(deep)).toThrow("too deep");
  });

  it("turns a DER signature into r || s and refuses trailing bytes", () => {
    const der = Uint8Array.from([
      0x30, 0x08, 0x02, 0x02, 0x00, 0x80, 0x02, 0x02, 0x01, 0x02,
    ]);
    const raw = derToRaw(der);
    expect(raw[31]).toBe(0x80);
    expect(raw[62]).toBe(0x01);
    expect(raw[63]).toBe(0x02);
    expect(() => derToRaw(Uint8Array.from([...der, 0]))).toThrow();
  });
});
