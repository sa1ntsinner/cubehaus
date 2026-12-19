import { type ComponentType, type LazyExoticComponent, lazy } from "react";

/**
 * A lazily loaded screen that, once its code is here, renders on the first try. A plain
 * `lazy` suspends on its first render even when the module was loaded long before, and
 * React then holds the revealed screen back for its 300 ms reveal throttle: Settings took
 * a third of a second to open with its code already loaded. Here the module's thenable
 * answers at once when it can, so the screen mounts in the same render.
 */
export function readyLazy<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): {
  Component: LazyExoticComponent<ComponentType<Props>>;
  warm: () => void;
  preload: () => Promise<ComponentType<Props>>;
} {
  let loaded: ComponentType<Props> | undefined;
  let pending: Promise<ComponentType<Props>> | undefined;
  const preload = () => {
    pending ??= load().then(
      (component) => {
        loaded = component;
        return component;
      },
      (error: unknown) => {
        // A failed fetch (offline, a new build) may be tried again by the next intent.
        pending = undefined;
        throw error;
      },
    );
    return pending;
  };
  const Component = lazy(() => {
    type Module = { default: ComponentType<Props> };
    const module = {
      // biome-ignore lint/suspicious/noThenProperty: a thenable React reads at once when loaded
      then(resolve: (value: Module) => void, reject: (error: unknown) => void) {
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
  // Intent is speculative. A later navigation can retry a failed request.
  const warm = () => {
    void preload().catch(() => {});
  };
  return { Component, preload, warm };
}
