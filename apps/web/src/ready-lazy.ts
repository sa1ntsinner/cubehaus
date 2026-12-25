import {
  type ComponentType,
  createElement,
  type LazyExoticComponent,
  lazy,
} from "react";

/** A file of the app that did not come: the network, not a fault of the screen. */
export class NotLoaded extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "NotLoaded";
  }
}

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

/**
 * The style sheets that did not come are asked for again. The bundler's loader asks for
 * each once a visit, so without this the screen would open bare the next time.
 */
async function mendStyles(): Promise<void> {
  if (typeof document === "undefined") return;
  const lost = [
    ...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
  ].filter((link) => !link.sheet);
  await Promise.all(
    lost.map(
      (link) =>
        new Promise<void>((resolve, reject) => {
          const again = link.cloneNode() as HTMLLinkElement;
          again.addEventListener("load", () => resolve());
          again.addEventListener("error", () =>
            reject(new Error(`No style sheet: ${link.href}`)),
          );
          link.replaceWith(again);
        }),
    ),
  );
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
} {
  let loaded: ComponentType<Props> | undefined;
  let pending: Promise<ComponentType<Props>> | undefined;
  let failed = false;
  const preload = () => {
    pending ??= (failed ? mendStyles().then(load) : load()).then(
      (component) => {
        loaded = component;
        return component;
      },
      (error: unknown) => {
        // A failed fetch (offline, a new build) may be tried again by the next intent.
        pending = undefined;
        failed = true;
        refused.add(renew);
        throw new NotLoaded(error);
      },
    );
    return pending;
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
          if (loaded) resolve({ default: loaded });
          else
            preload().then(
              (component) => resolve({ default: component }),
              reject,
            );
        },
      };
      return module as unknown as Promise<Module>;
    });
  let Later = make();
  const renew = () => {
    Later = make();
  };
  // biome-ignore lint/correctness/noComponentHookFactories: called once per screen at module level, never during a render.
  const Component = (props: Props) =>
    createElement(Later as unknown as ComponentType<Props>, props);
  // Intent is speculative. A later navigation can retry a failed request.
  const warm = () => {
    void preload().catch(() => {});
  };
  return { Component, preload, warm };
}
