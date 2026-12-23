/**
 * Test hooks only: a signed-in account as full as a real person's, answered in the page
 * instead of by the Worker, so the account screens can be looked at on any build with
 * test hooks (the preview, the screenshot checks, the iPhone app in the Simulator) without a
 * server or a sign-in anywhere.
 *
 * `?account-fixture=rich`: every way in linked (Apple, Google, GitHub, the WCA, a passkey;
 * email and password not), addresses of a real length, three services' pictures and an
 * uploaded photo, five devices with long names. `account-broken=google,wca` makes those
 * pictures fail to load, as an expired or refused copy would.
 *
 * Requests go through `apiFetch` (account/transport.ts), so the account and social clients
 * run their own code against these answers: nothing in them knows of the fixture.
 */
import type { Account, Method } from "../account/client";
import { setTestApi } from "../account/transport";
import type { OwnProfile } from "../social/client";

type Picture = { from: "upload" | "google" | "github" | "wca"; id: string };

const DAY = 86_400;
const ids = {
  upload: "a1".repeat(16),
  google: "b2".repeat(16),
  github: "c3".repeat(16),
  wca: "d4".repeat(16),
} as const;

/** The richest account the screen can show; addresses about as long as real ones. */
function richAccount(now: number): Account {
  const methods: Method[] = [
    {
      provider: "apple",
      email: "q7k2xf9mz@example.invalid",
      name: null,
      wcaId: null,
    },
    {
      provider: "google",
      email: "annacube@example.invalid",
      name: "Anna Petrova",
      wcaId: null,
    },
    {
      provider: "github",
      email: "petrova.a@example.invalid",
      name: "apetrova",
      wcaId: null,
    },
    {
      provider: "wca",
      email: "annacube@example.invalid",
      name: "Anna Petrova",
      wcaId: "2019PETR03",
    },
    { provider: "passkey", id: "passkey-1", created: now - 40 * DAY },
  ];
  return {
    id: "fixture-account",
    email: "annacube@example.invalid",
    methods,
    device: "fixture-device-1",
    devices: [
      { id: "fixture-device-1", name: "iPhone", current: true, named: true },
      {
        id: "fixture-device-2",
        name: "MacBook Pro · Safari",
        current: false,
      },
      {
        id: "fixture-device-3",
        name: "Anna's iPad Pro at the cubing club",
        current: false,
        named: true,
      },
      { id: "fixture-device-4", name: "Windows PC · Chrome", current: false },
      {
        id: "fixture-device-5",
        name: "Pixel 9 Pro XL · Chrome",
        current: false,
      },
    ],
  };
}

/** A portrait as a service would give one: a coloured ground, a head and shoulders. */
function portrait(ground: string, figure: string, size = 128): string {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) return "";
  g.fillStyle = ground;
  g.fillRect(0, 0, size, size);
  g.fillStyle = figure;
  g.beginPath();
  g.arc(size / 2, size * 0.4, size * 0.2, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.ellipse(size / 2, size * 1.02, size * 0.38, size * 0.36, 0, 0, Math.PI * 2);
  g.fill();
  return canvas.toDataURL("image/png").slice("data:image/png;base64,".length);
}

/** Followed people: long and short names, a newest best of each kind, streaks in each state. */
function people(now: number) {
  const day = (ago: number) =>
    new Date((now - ago * DAY) * 1000).toISOString().slice(0, 10);
  const at = now * 1000;
  const person = (
    handle: string,
    name: string,
    streak: number,
    ago: number,
    pb: { e: string; k: string; v: number } | null,
  ) => ({
    handle,
    name,
    photo: null,
    streak,
    last: day(ago),
    off: 60,
    pb: pb && { ...pb, at: at - ago * DAY * 1000 },
  });
  return [
    person("max_cubes", "Max", 412, 0, { e: "333", k: "s", v: 5_870 }),
    person("lena", "Lena Schwarzenberger-Hoffmann", 9, 1, {
      e: "333oh",
      k: "a5",
      v: 13_420,
    }),
    person("ivan_555", "Иван Кузнецов", 0, 12, {
      e: "555bf",
      k: "s",
      v: 638_000,
    }),
    person("quiet", "", 3, 0, null),
  ];
}

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function gzipJson(value: unknown) {
  const body = await new Response(
    new Blob([JSON.stringify(value)])
      .stream()
      .pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer();
  return new Response(body, { status: 200 });
}

export function installAccountFixture(params: URLSearchParams) {
  if (params.get("account-fixture") !== "rich") return;
  // The language a first run takes from the browser (browser-language.ts), for a web view
  // whose system language is not the one to look at.
  const lang = params.get("lang");
  if (lang === "en" || lang === "ru")
    Object.defineProperty(navigator, "languages", {
      configurable: true,
      get: () => [lang],
    });
  const now = Math.floor(Date.now() / 1000);
  let account: Account | null = richAccount(now);
  const broken = new Set((params.get("account-broken") ?? "").split(","));
  const pictures: Picture[] = [
    { from: "upload", id: ids.upload },
    { from: "google", id: ids.google },
    { from: "github", id: ids.github },
    { from: "wca", id: ids.wca },
  ];
  const art: Record<Picture["from"], [string, string]> = {
    upload: ["#c9a27e", "#5b3b2a"],
    google: ["#3d6b8f", "#d8e6f0"],
    github: ["#6e5494", "#e9e1f5"],
    wca: ["#2f7d4f", "#dff0e5"],
  };
  const bytes = new Map<string, string>();
  const picture = (id: string) => {
    const found = pictures.find((item) => item.id === id);
    if (!found || broken.has(found.from)) return null;
    let data = bytes.get(id);
    if (!data) {
      data = portrait(...art[found.from]);
      bytes.set(id, data);
    }
    return { id, type: "image/png", data };
  };
  let profile: OwnProfile = {
    handle: "anna_cubes",
    name: "Anna Petrova",
    public: true,
    times: true,
    accepted: true,
    hidden: false,
    photo: ids.upload,
    photoFrom: "upload",
    pictures,
    wcaId: "2019PETR03",
    handleFree: 0,
  };

  // `account-tour=<ms>`: the page scrolls a screen further every so often and starts over
  // at the end, so a device that can only be looked at (the Simulator) shows all of it,
  // and what stands under the status bar while scrolled.
  const tour = Number(params.get("account-tour"));
  if (tour > 0)
    setInterval(() => {
      const end = document.documentElement.scrollHeight - innerHeight;
      scrollTo(0, scrollY >= end - 2 ? 0 : scrollY + innerHeight * 0.7);
    }, tour);

  // Signed in from the first paint, as a returning person is.
  try {
    if (!localStorage.getItem("cubehaus.account.v1"))
      localStorage.setItem(
        "cubehaus.account.v1",
        JSON.stringify({ ...account, devices: [] }),
      );
  } catch {
    /* The first answer signs in all the same. */
  }

  setTestApi(async (path, init = {}) => {
    const url = new URL(path, location.origin);
    const route = url.pathname.replace(/^\/api\//, "");
    const post = (init.method ?? "GET") === "POST";
    const input: Record<string, unknown> =
      post && typeof init.body === "string" ? JSON.parse(init.body) : {};
    if (route === "auth/providers")
      return json({
        providers: ["google", "apple", "github", "wca"],
        email: true,
      });
    if (!account) return json({ error: "signed_out" }, 401);
    switch (route) {
      case "auth/account":
        return json(account);
      case "auth/logout":
      case "auth/delete":
        account = null;
        return json({});
      case "auth/unlink":
        account = {
          ...account,
          methods: (account.methods ?? []).filter(
            (method) => method.provider !== input.provider,
          ),
        };
        return json({});
      case "auth/passkey/remove":
        account = {
          ...account,
          methods: (account.methods ?? []).filter(
            (method) => !("id" in method) || method.id !== input.id,
          ),
        };
        return json({});
      case "auth/rename":
        account = {
          ...account,
          devices: account.devices.map((device) =>
            device.id === input.id
              ? { ...device, name: String(input.name), named: true }
              : device,
          ),
        };
        return json({});
      case "auth/revoke":
        account = {
          ...account,
          devices: account.devices.filter((device) => device.id !== input.id),
        };
        return json({});
      case "social/me":
        return json({ profile });
      case "social/profile": {
        const { public: shown, times, name, handle } = input;
        profile = {
          ...profile,
          ...(typeof shown === "boolean" ? { public: shown } : {}),
          ...(typeof times === "boolean" ? { times } : {}),
          ...(typeof name === "string" ? { name } : {}),
          ...(typeof handle === "string" ? { handle } : {}),
        };
        return json({ profile });
      }
      case "social/myphoto": {
        const found = picture(
          url.searchParams.get("id") ?? profile.photo ?? "",
        );
        return found ? json(found) : json({ error: "not_found" }, 404);
      }
      case "social/photo": {
        const from = input.choose as Picture["from"] | "none" | undefined;
        if (from) {
          const chosen = pictures.find((item) => item.from === from);
          profile = {
            ...profile,
            photo: chosen?.id ?? null,
            photoFrom: chosen?.from ?? null,
          };
        }
        return json({ profile });
      }
      case "social/people":
        return json({ people: people(now), blocked: ["old_rival"] });
      case "sync/pull":
        return gzipJson({ cursor: 0, more: false, changes: [] });
      case "sync/push":
        return json({});
      default:
        return json({ error: "not_found" }, 404);
    }
  });
}
