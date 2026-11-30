/**
 * What a device is called in the account: its platform, and on a computer's browser the
 * browser too (`Mac · Safari`, `Windows PC · Edge`). The apps and phones need no browser.
 */
export type DeviceKind = "phone" | "tablet" | "computer" | "browser";
export type Platform =
  | "iPhone"
  | "iPad"
  | "Android"
  | "Mac"
  | "Windows PC"
  | "Linux"
  | "Chromebook";

export type Agent = { userAgent: string; maxTouchPoints?: number };

export function platformOf({
  userAgent,
  maxTouchPoints = 0,
}: Agent): Platform | null {
  if (/iPhone|iPod/.test(userAgent)) return "iPhone";
  // iPadOS asks for the desktop site: a Mac with a touch screen is an iPad.
  if (
    /iPad/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  )
    return "iPad";
  if (/Android/.test(userAgent)) return "Android";
  if (/CrOS/.test(userAgent)) return "Chromebook";
  if (/Macintosh|Mac OS X/.test(userAgent)) return "Mac";
  if (/Windows/.test(userAgent)) return "Windows PC";
  if (/Linux|X11/.test(userAgent)) return "Linux";
  return null;
}

export function browserOf(userAgent: string) {
  if (/Edg\//.test(userAgent)) return "Edge";
  if (/Firefox\//.test(userAgent)) return "Firefox";
  if (/OPR\//.test(userAgent)) return "Opera";
  if (/Chrome\//.test(userAgent)) return "Chrome";
  if (/Safari\//.test(userAgent)) return "Safari";
  return null;
}

export function kindOf(agent: Agent): DeviceKind {
  const platform = platformOf(agent);
  if (platform === "iPhone") return "phone";
  if (platform === "iPad") return "tablet";
  if (platform === "Android")
    return /Mobile/.test(agent.userAgent) ? "phone" : "tablet";
  return platform ? "computer" : "browser";
}

export function nameOf(agent: Agent, app = false) {
  const platform = platformOf(agent);
  if (!platform) return "Web";
  if (app || kindOf(agent) !== "computer") return platform;
  const browser = browserOf(agent.userAgent);
  return browser ? `${platform} · ${browser}` : platform;
}

/**
 * A name the app gave (the server's `Web`, an older client's platform words, `PC`) is
 * corrected from the platform; a name the person typed is theirs and stays.
 */
export function givenByApp(name: string) {
  return /^(Web|PC|Mac|Windows|Windows PC|Linux|Chromebook|iPhone|iPad|Android( phone| tablet)?)( · (Safari|Chrome|Firefox|Edge|Opera))?$/.test(
    name,
  );
}
