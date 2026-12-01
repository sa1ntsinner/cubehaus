/**
 * A profile's handle and name: what they may be. The same rules run on the device (to
 * say what is wrong while typing) and on the server (which decides).
 */

/** Lowercase a–z, 0–9 and _, 3 to 20 characters. */
export const handlePattern = /^[a-z0-9_]{3,20}$/;

/** Addresses, roles and words a person must not be able to pass as. */
const reserved = new Set([
  "about",
  "account",
  "accounts",
  "admin",
  "administrator",
  "algorithms",
  "anonymous",
  "api",
  "app",
  "apple",
  "assets",
  "auth",
  "billing",
  "blog",
  "contact",
  "cubehaus",
  "delete",
  "deleted",
  "dev",
  "docs",
  "edit",
  "everyone",
  "follow",
  "followers",
  "following",
  "github",
  "google",
  "guest",
  "help",
  "home",
  "info",
  "legal",
  "licenses",
  "login",
  "logout",
  "mail",
  "me",
  "mod",
  "moderator",
  "new",
  "news",
  "nobody",
  "none",
  "null",
  "official",
  "owner",
  "pad",
  "people",
  "privacy",
  "profile",
  "progress",
  "public",
  "register",
  "report",
  "root",
  "security",
  "settings",
  "signin",
  "signup",
  "staff",
  "static",
  "status",
  "support",
  "system",
  "team",
  "terms",
  "test",
  "timer",
  "train",
  "undefined",
  "user",
  "users",
  "wca",
  "www",
  "you",
]);

/**
 * Words no handle or name may carry: slurs and plain abuse, in English and Russian. It is
 * a net for the obvious, not a judge; the rest is what reports are for. The first list is
 * refused anywhere in the text; the second only as a word of its own, because it also
 * lives inside ordinary names (Dickson, Asuka, Yoshito).
 */
const fold = (text: string) =>
  text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const abuseAnywhere = [
  "nigger",
  "nigga",
  "faggot",
  "fuck",
  "whore",
  "hitler",
  "pedophil",
  "rapist",
  "пизд",
  "бляд",
  "блят",
  "хуй",
  "хуё",
  "ебан",
  "ёбан",
  "еблан",
  "пидор",
  "пидар",
  "гандон",
  "шлюх",
  "гитлер",
  "залуп",
  "мудак",
  "blyad",
  "blyat",
  "pizd",
  "pidor",
  "pidar",
  "gandon",
  "mudak",
].map(fold);
const abuseWhole = new Set(
  [
    "cunt",
    "kike",
    "spic",
    "chink",
    "tranny",
    "retard",
    "slut",
    "shit",
    "bitch",
    "asshole",
    "dick",
    "cock",
    "pussy",
    "penis",
    "vagina",
    "porn",
    "rape",
    "nazi",
    "heil",
    "kkk",
    "isis",
    "pedo",
    "ass",
    "cum",
    "fag",
    "sex",
    "tit",
    "tits",
    "сука",
    "суки",
    "педик",
    "жид",
    "хохол",
    "чурка",
    "нигер",
    "нацист",
    "хач",
    "даун",
    "говно",
    "хер",
    "лох",
    "ебать",
    "huy",
    "hui",
    "suka",
    "govno",
    "ebat",
  ].map(fold),
);

const look: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
  "@": "a",
  $: "s",
  "!": "i",
};

/** Lower case, accents gone, everything that is not a letter a break. */
function words(text: string, digits: boolean) {
  const lower = fold(text.toLowerCase());
  return (digits ? lower.replace(/[0134578@$!]/g, (c) => look[c] ?? "") : lower)
    .replace(/[^a-zа-яё]+/g, " ")
    .trim()
    .split(" ");
}

/** Whether a handle or a name carries a word the filter knows. */
export function objectionable(text: string): boolean {
  // Read twice: with look-alike digits as letters ("sh1t"), and with them as breaks.
  for (const list of [words(text, true), words(text, false)]) {
    const joined = list.join("");
    if (abuseAnywhere.some((word) => joined.includes(word))) return true;
    if (list.some((word) => abuseWhole.has(word))) return true;
  }
  return false;
}

export type HandleProblem =
  | "handle_form"
  | "handle_reserved"
  | "handle_refused";

/** As typed, made a handle: no @, lower case. */
export function normalizeHandle(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

export function handleProblem(handle: string): HandleProblem | null {
  if (!handlePattern.test(handle)) return "handle_form";
  if (reserved.has(handle) || handle.startsWith("cubehaus"))
    return "handle_reserved";
  if (objectionable(handle.replace(/_/g, " "))) return "handle_refused";
  return null;
}

export const NAME_MAX = 40;

/** A name as kept: one line, single spaces, no control or direction marks. */
export function cleanName(value: string): string {
  return value
    .normalize("NFC")
    .replace(/\s/g, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export type NameProblem = "name_form" | "name_refused";

/** An empty name is allowed: the handle stands in for it. */
export function nameProblem(name: string): NameProblem | null {
  if ([...name].length > NAME_MAX || name !== cleanName(name))
    return "name_form";
  if (/https?:|www\.|[<>]/i.test(name)) return "name_form";
  if (objectionable(name)) return "name_refused";
  return null;
}

/** The letter a profile without a photo shows. */
export function monogram(name: string, handle: string | null): string {
  const from = name || handle || "";
  return (from.match(/\p{L}|\p{N}/u)?.[0] ?? "").toUpperCase();
}
