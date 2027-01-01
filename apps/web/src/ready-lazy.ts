import {
  type ComponentType,
  createElement,
  type LazyExoticComponent,
  lazy,
  useCallback,
  useState,
} from "react";
import { codeArrived } from "./waits";

/**
 * When the network last came back. Heard here, as a screen on its way for the first time
 * is not on the page yet and hears nothing itself.
 */
let networkBack = Number.NEGATIVE_INFINITY;
if (typeof window !== "undefined")
  window.addEventListener("online", () => {
    networkBack = performance.now();
  });

/** A file of the app that did not come: the network, not a fault of the screen. */
export class NotLoaded extends Error {
  /** Still on its way: resolves if it comes after all. */
  readonly coming: Promise<unknown> | undefined;
  private readonly since: number;
  constructor(
    cause: unknown,
    coming?: Promise<unknown>,
    since = Number.POSITIVE_INFINITY,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "NotLoaded";
    this.coming = coming;
    this.since = since;
  }
  /**
   * The return of the network (its moment) it was asked for before, or in the first
   * moments after, when a request may still fail: the next one need not. Read when it is
   * dealt with: the network may come back between the failure and then.
   */
  get back(): number | undefined {
    return this.since <= networkBack + loadMs() ? networkBack : undefined;
  }
}

/**
 * For a screen drawn from a file it asks for itself (a list of cases): handed the refusal,
 * the screen has not opened, and that is said at once (screens/Unloaded.tsx). A fault of
 * another kind stays one.
 */
export function useRefusal(): (error: unknown) => void {
  const [, fail] = useState(0);
  const [since] = useState(() => performance.now());
  return useCallback(
    (error: unknown) => {
      // What the engines call a module that was refused, or answered with a page.
      if (
        !(error instanceof TypeError && /module|MIME type/i.test(error.message))
      )
        throw error;
      fail(() => {
        throw new NotLoaded(error, undefined, since);
      });
    },
    [since],
  );
}

/** What the engines and the loader say of a file that did not come, also as a page is left. */
const missing = (error: unknown) =>
  error instanceof Error &&
  /imported module|module script|MIME type|preload CSS/i.test(error.message);

/** The screens whose file did not come, each with what gives it another chance. */
const refused = new Set<() => void>();
/**
 * What did not open is off the page: the next opening asks for its file again. React keeps
 * a refusal with the component for good, so each gets a new one.
 */
export function forgetRefused(): void {
  for (const renew of refused) renew();
  refused.clear();
}

/** One of the app's own sheets that is not here, or came with nothing in it. */
function isMissing(link: HTMLLinkElement, own: string): boolean {
  // An extension's or a proxy's sheet is none of ours: it never holds a screen back.
  if (!link.href.startsWith(own)) return false;
  try {
    return !link.sheet?.cssRules.length;
  } catch {
    return false;
  }
}

/** How long a sheet may give no sign before it is asked for once more. */
const ASK_AGAIN_MS = 2000;

/** A sheet on its way: `here` once it, or another asked for in its place, has come. */
interface Coming {
  here: Promise<void>;
  /** Where it is still on its way, it no longer holds back a frame. */
  letPaint: () => void;
}

/**
 * For print a sheet holds no frame back while it is on its way; here, it counts for all.
 * By its own list of media: a change of the link's has WebKit fetch it anew.
 */
const forAll = (link: HTMLLinkElement) => {
  if (link.sheet) link.sheet.media.mediaText = "";
};

function comes(link: HTMLLinkElement): Coming {
  let here = false;
  const coming = new Promise<void>((resolve) => {
    // A later sheet refines the one before it, so each new one stands in the same place,
    // whether the link itself is still there or not.
    const place = document.createComment("");
    link.after(place);
    const arrives = (each: HTMLLinkElement) =>
      each.addEventListener("load", () => {
        forAll(each);
        here = true;
        resolve();
      });
    const askAgain = () => {
      if (here) return;
      const next = link.cloneNode() as HTMLLinkElement;
      next.media = "print";
      arrives(next);
      next.addEventListener("error", () => {
        next.remove();
        setTimeout(askAgain, ASK_AGAIN_MS);
      });
      if (place.isConnected) place.after(next);
      else document.head.append(next);
    };
    // It may be on its way still. One that failed, or was taken off the page, says nothing.
    arrives(link);
    if (link.sheet) askAgain();
    else setTimeout(askAgain, ASK_AGAIN_MS);
  });
  return {
    here: coming,
    letPaint: () => {
      if (!here && !link.sheet) link.media = "print";
    },
  };
}

/**
 * The first screen's own sheets come with the page, but Safari runs the app before they
 * are here, and one may be lost: that one is asked for again until it comes. Undefined:
 * all are here. Whoever waits for it says so in the meantime, and lets that be painted
 * (main.tsx).
 */
export function firstStyles(
  doc: Document,
): { here: Promise<unknown>; letPaint: () => void } | undefined {
  const own = new URL("assets/", doc.baseURI).href;
  const missing = [
    ...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
  ].filter((link) => isMissing(link, own));
  if (missing.length === 0) return undefined;
  const coming = missing.map(comes);
  return {
    here: Promise.all(coming.map(({ here }) => here)),
    letPaint: () => {
      for (const { letPaint } of coming) letPaint();
    },
  };
}

/**
 * How long a screen asked for may be on its way before the page says it did not come. Its
 * style sheets count: the bundler's loader hands it over only with them (vite.config.ts,
 * `stylesBeforeScreens`). A test build can shorten it with `?test-load=500`.
 */
export function loadMs(): number {
  const given =
    import.meta.env.VITE_TEST_HOOKS === "1"
      ? new URLSearchParams(location.search).get("test-load")
      : null;
  return given ? Number(given) : 8000;
}

/**
 * A lazily loaded screen that, once its code is here, renders on the first try. A plain
 * `lazy` suspends on its first render even when the module was loaded long before, and
 * React then holds the revealed screen back for its 300 ms reveal throttle: Settings took
 * a third of a second to open with its code already loaded. Here the module's thenable
 * answers at once when it can, so the screen mounts in the same render. One whose file did
 * not come may be opened again (`forgetRefused`).
 */
export function readyLazy<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): {
  Component: ComponentType<Props>;
  warm: () => void;
  preload: () => Promise<ComponentType<Props>>;
  /** Its code is here: it is drawn on the first try. */
  here: () => boolean;
} {
  let loaded: ComponentType<Props> | undefined;
  let pending: Promise<ComponentType<Props>> | undefined;
  const ask = () => {
    const since = performance.now();
    pending ??= load().then(
      (component) => {
        loaded = component;
        // Refused while it was slow: the next opening has it at once.
        forget();
        codeArrived();
        return component;
      },
      (error: unknown) => {
        // A failed fetch (offline, a new build) may be tried again by the next intent.
        pending = undefined;
        // One that came and broke as it started ends here too: its reason must not be lost.
        if (!missing(error)) console.error(error);
        refused.add(renew);
        throw new NotLoaded(error, undefined, since);
      },
    );
    return pending;
  };
  const preload = () => {
    // Asked for once more, what it said before counts no longer: opened while this one is
    // on its way, it waits.
    if (!pending) forget();
    return ask();
  };
  const make = (): LazyExoticComponent<ComponentType<Props>> =>
    lazy(() => {
      type Module = { default: ComponentType<Props> };
      const module = {
        // biome-ignore lint/suspicious/noThenProperty: a thenable React reads at once when loaded
        then(
          resolve: (value: Module) => void,
          reject: (error: unknown) => void,
        ) {
          const refuse = (error: unknown) => {
            refused.add(renew);
            reject(error);
            // Left before it was refused, nobody is told and nobody forgets it: opened
            // again, it would fail at once with the old answer.
            setTimeout(forget, 1000);
          };
          if (loaded) resolve({ default: loaded });
          else {
            // A refusal from before, read ahead for one, was not this one's. Renewed here,
            // the next drawing would find another in its place, which asks and is replaced
            // in its turn: a thousand requests a second, and "Try again" held meanwhile.
            refused.delete(renew);
            const coming = ask();
            // The wait is counted from here, where the screen is asked for: read ahead,
            // it may take as long as it takes.
            const late = setTimeout(
              () => refuse(new NotLoaded("Too slow", coming)),
              loadMs(),
            );
            coming
              .finally(() => clearTimeout(late))
              .then((component) => resolve({ default: component }), refuse);
          }
        },
      };
      return module as unknown as Promise<Module>;
    });
  let Later = make();
  const renew = () => {
    Later = make();
  };
  const forget = () => {
    if (refused.delete(renew)) renew();
  };
  // biome-ignore lint/correctness/noComponentHookFactories: called once per screen at module level, never during a render.
  const Component = (props: Props) =>
    createElement(Later as unknown as ComponentType<Props>, props);
  // Intent is speculative. A later navigation can retry a failed request.
  const warm = () => {
    void preload().catch(() => {});
  };
  return { Component, preload, warm, here: () => loaded !== undefined };
}

/** A part whose code is only ever asked for when it is opened. */
export const later = <Props extends object>(
  load: () => Promise<ComponentType<Props>>,
) => readyLazy(load).Component;
