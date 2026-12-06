import { expect, it } from "vitest";
import type { Method } from "./client";
import { initialOf, nicknameOf } from "./nickname";

const google = (name: string | null, email: string | null = null): Method => ({
  provider: "google",
  email,
  name,
  wcaId: null,
});
const github = (login: string): Method => ({
  provider: "github",
  email: null,
  name: login,
  wcaId: null,
});

it("shows the nickname set, then the GitHub login, the name typed, a service's name, the address's first part", () => {
  const methods: Method[] = [google("Ada Example"), github("sa1ntsinner")];
  const account = { email: "someone@example.invalid", methods };
  expect(nicknameOf(account, { handle: "ada", name: "Ada" })).toBe("ada");
  expect(nicknameOf(account, { handle: null, name: "Ada" })).toBe(
    "sa1ntsinner",
  );
  expect(
    nicknameOf(
      { ...account, methods: [google("Ada Example")] },
      { handle: null, name: " Ada  L " },
    ),
  ).toBe("Ada L");
  expect(
    nicknameOf({ ...account, methods: [google("Ada Example")] }, null),
  ).toBe("Ada Example");
  expect(
    nicknameOf(
      { email: "someone@example.invalid", methods: [{ provider: "email" }] },
      {
        handle: null,
        name: "",
      },
    ),
  ).toBe("someone");
  // An address only a service vouched for, on an account with none of its own.
  expect(
    nicknameOf(
      { email: null, methods: [google(null, "who@example.invalid")] },
      null,
    ),
  ).toBe("who");
  expect(nicknameOf({ email: null, methods: [] }, null)).toBe("");
  expect(nicknameOf(null, { handle: "x", name: "" })).toBe("");
});

it("never shows the whole address", () => {
  for (const account of [
    {
      email: "a.person@example.com",
      methods: [{ provider: "email" as const }],
    },
    { email: null, methods: [google(null, "a.person@example.com")] },
  ])
    expect(nicknameOf(account, null)).not.toContain("@");
});

it("takes the first letter or digit for the mark", () => {
  expect(initialOf("sa1ntsinner", "A")).toBe("S");
  expect(initialOf("_42", "A")).toBe("4");
  expect(initialOf("ёжик", "A")).toBe("Ё");
  expect(initialOf("", "Account")).toBe("A");
});
