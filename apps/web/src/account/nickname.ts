import type { Account } from "./client";

/**
 * The word that stands for the person wherever the app shows who is signed in: the
 * nickname they set (their profile's handle); until then the best of what there is: the
 * GitHub login, the name they typed on their profile, the name a sign-in service shared,
 * the part of the email address before the @. Never the whole address.
 */
export function nicknameOf(
  account: Pick<Account, "email" | "methods"> | null,
  profile: { handle: string | null; name: string } | null,
): string {
  if (!account) return "";
  const services = (account.methods ?? []).flatMap((method) =>
    method.provider === "email" || method.provider === "passkey"
      ? []
      : [method],
  );
  const github = services.find((method) => method.provider === "github");
  const email =
    account.email ?? services.find((method) => method.email)?.email ?? null;
  const candidates = [
    profile?.handle,
    github?.name,
    profile?.name,
    ...services
      .filter((method) => method.provider !== "github")
      .map((method) => method.name),
    email?.slice(0, email.indexOf("@")),
  ];
  for (const candidate of candidates) {
    const word = candidate?.replace(/\s+/g, " ").trim();
    if (word) return word;
  }
  return "";
}

/** The first letter or digit, for the round mark when there is no picture. */
export function initialOf(nickname: string, fallback: string) {
  return (
    nickname.match(/\p{L}|\p{N}/u)?.[0] ??
    fallback.charAt(0) ??
    ""
  ).toUpperCase();
}
