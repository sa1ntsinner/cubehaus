import { afterEach, expect, test, vi } from "vitest";
import { watchOffline } from "./offline";

function worker() {
  return Object.assign(new EventTarget(), {
    state: "installing",
    postMessage: vi.fn(),
  });
}

function setup() {
  const registration = Object.assign(new EventTarget(), {
    installing: null as ReturnType<typeof worker> | null,
    active: null as ReturnType<typeof worker> | null,
    waiting: null as ReturnType<typeof worker> | null,
    update: vi.fn().mockResolvedValue(undefined),
  });
  const services = Object.assign(new EventTarget(), {
    controller: null as ReturnType<typeof worker> | null,
    register: vi.fn().mockResolvedValue(registration),
  });
  const reload = vi.fn();
  vi.stubGlobal("navigator", { serviceWorker: services });
  vi.stubGlobal("location", { reload });
  return { registration, services, reload, change: vi.fn() };
}

afterEach(() => vi.unstubAllGlobals());

test("the first install is ready once the page is controlled", async () => {
  const { registration, services, change } = setup();
  const first = worker();
  registration.installing = first;
  watchOffline(change);
  expect(change).toHaveBeenLastCalledWith("caching");
  await Promise.resolve();

  registration.installing = null;
  registration.active = first;
  first.state = "activating";
  first.dispatchEvent(new Event("statechange"));
  expect(change).toHaveBeenLastCalledWith("caching");

  services.controller = first;
  services.dispatchEvent(new Event("controllerchange"));
  expect(change).toHaveBeenLastCalledWith("ready");
});

test("a failed install stays caching and a subsequent visit registers again", async () => {
  const { registration, services, change } = setup();
  const first = worker();
  registration.installing = first;
  watchOffline(change);
  await Promise.resolve();

  registration.installing = null;
  first.state = "redundant";
  first.dispatchEvent(new Event("statechange"));
  expect(change.mock.calls).toEqual([["caching"]]);

  watchOffline(vi.fn());
  expect(services.register).toHaveBeenCalledTimes(2);
});

test("a first install that failed starts again in the same visit, as soon as the network is back", async () => {
  const { registration, services, change } = setup();
  const page = new EventTarget();
  vi.stubGlobal("window", page);
  const looks = vi.fn();
  vi.stubGlobal("setInterval", looks);
  vi.stubGlobal(
    "document",
    Object.assign(new EventTarget(), {
      hidden: false,
      readyState: "complete",
    }),
  );
  Object.assign(navigator, { onLine: true });
  const first = worker();
  registration.installing = first;
  watchOffline(change);
  await vi.waitFor(() => expect(looks).toHaveBeenCalled());

  // Still on its way: nothing is started over.
  page.dispatchEvent(new Event("online"));
  await Promise.resolve();
  expect(services.register).toHaveBeenCalledTimes(1);
  await new Promise((done) => setTimeout(done));

  registration.installing = null;
  first.state = "redundant";
  first.dispatchEvent(new Event("statechange"));
  expect(change).toHaveBeenLastCalledWith("caching");
  // The browser forgets a registration that has no worker, and makes another.
  const next = Object.assign(new EventTarget(), {
    installing: worker(),
    active: null,
    waiting: null,
    update: vi.fn(),
  });
  services.register.mockResolvedValue(next as never);
  page.dispatchEvent(new Event("online"));
  await vi.waitFor(() => expect(services.register).toHaveBeenCalledTimes(2));
  await new Promise((done) => setTimeout(done));

  const second = next.installing;
  Object.assign(next, { installing: null, active: second });
  services.controller = second;
  second.state = "activated";
  second.dispatchEvent(new Event("statechange"));
  expect(change).toHaveBeenLastCalledWith("ready");
});

test("a worker already waiting is reported as an update", async () => {
  const { registration, services, change } = setup();
  registration.active = services.controller = worker();
  registration.waiting = worker();
  watchOffline(change);
  await Promise.resolve();
  expect(change).toHaveBeenLastCalledWith("update-waiting");
});

test("an update found after registration is reported when it finishes installing", async () => {
  const { registration, services, change } = setup();
  registration.active = services.controller = worker();
  watchOffline(change);
  await Promise.resolve();
  expect(change).toHaveBeenLastCalledWith("ready");

  const next = worker();
  registration.installing = next;
  registration.dispatchEvent(new Event("updatefound"));
  expect(change).toHaveBeenLastCalledWith("ready");

  registration.installing = null;
  registration.waiting = next;
  next.state = "installed";
  next.dispatchEvent(new Event("statechange"));
  expect(change).toHaveBeenLastCalledWith("update-waiting");
});

test("applyUpdate messages the waiting worker once and reloads only when it takes control", async () => {
  const { registration, services, reload, change } = setup();
  registration.active = services.controller = worker();
  const next = worker();
  registration.waiting = next;
  const update = watchOffline(change);
  await Promise.resolve();
  expect(reload).not.toHaveBeenCalled();

  update.applyUpdate();
  update.applyUpdate();
  expect(next.postMessage.mock.calls).toEqual([["SKIP_WAITING"]]);
  expect(reload).not.toHaveBeenCalled();

  services.dispatchEvent(new Event("controllerchange"));
  expect(reload).not.toHaveBeenCalled();

  registration.waiting = null;
  registration.active = services.controller = next;
  services.dispatchEvent(new Event("controllerchange"));
  services.dispatchEvent(new Event("controllerchange"));
  expect(reload).toHaveBeenCalledTimes(1);
});

test("a navigator without service workers is unsupported", () => {
  vi.stubGlobal("navigator", {});
  const change = vi.fn();
  watchOffline(change);
  expect(change).toHaveBeenCalledExactlyOnceWith("unsupported");
});

test("the files are fetched for offline use only once the page says it is ready", async () => {
  const { services, change } = setup();
  let ready!: () => void;
  watchOffline(change, {
    ready: new Promise<void>((resolve) => (ready = resolve)),
  });
  await Promise.resolve();
  // The first scramble is not on screen yet: nothing competes with the first load.
  expect(services.register).not.toHaveBeenCalled();
  ready();
  await Promise.resolve();
  await Promise.resolve();
  expect(services.register).toHaveBeenCalledTimes(1);
});

test("a page that turns hidden to reload or close does not take the waiting update", async () => {
  vi.useFakeTimers();
  try {
    const { registration, services } = setup();
    const page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval }));
    vi.stubGlobal("document", page);
    registration.active = services.controller = worker();
    const next = worker();
    registration.waiting = next;
    watchOffline(vi.fn());
    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(0);
    expect(next.postMessage).not.toHaveBeenCalled();

    // Reloading: the old worker already answered with the old page, so a new worker
    // taken now would leave that page on the old version with nothing to offer.
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    expect(next.postMessage).not.toHaveBeenCalled();

    // Still alive and hidden a while later: a tab in the background.
    await vi.advanceTimersByTimeAsync(3000);
    expect(next.postMessage.mock.calls).toEqual([["SKIP_WAITING"]]);
  } finally {
    vi.useRealTimers();
  }
});

test("background updates leave temporary solves alone", async () => {
  vi.useFakeTimers();
  try {
    const { registration, services } = setup();
    const page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval }));
    vi.stubGlobal("document", page);
    registration.active = services.controller = worker();
    const next = worker();
    registration.waiting = next;
    watchOffline(vi.fn(), { protect: () => true });
    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(0);
    page.hidden = true;
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(3000);
    expect(next.postMessage).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

test("a failed update is said and goes once the next install succeeds", async () => {
  const { registration, services, change } = setup();
  registration.active = services.controller = worker();
  watchOffline(change);
  await Promise.resolve();

  const broken = worker();
  registration.installing = broken;
  registration.dispatchEvent(new Event("updatefound"));
  registration.installing = null;
  broken.state = "redundant";
  broken.dispatchEvent(new Event("statechange"));
  expect(change).toHaveBeenLastCalledWith("update-failed");

  const next = worker();
  registration.installing = next;
  registration.dispatchEvent(new Event("updatefound"));
  registration.installing = null;
  registration.waiting = next;
  next.state = "installed";
  next.dispatchEvent(new Event("statechange"));
  expect(change).toHaveBeenLastCalledWith("update-waiting");
});

// A page in a browser: a window, a visible document, and the host in reach.
function browser() {
  const page = Object.assign(new EventTarget(), {
    hidden: false,
    readyState: "complete",
  });
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setInterval }));
  vi.stubGlobal("document", page);
  return page;
}

test("the page asks the host for a new worker when it opens and when it is looked at again", async () => {
  const { registration, services } = setup();
  Object.assign(navigator, { onLine: true });
  const page = browser();
  registration.active = services.controller = worker();
  watchOffline(vi.fn());
  await Promise.resolve();
  expect(registration.update).toHaveBeenCalledTimes(1);
  await Promise.resolve();
  await Promise.resolve();

  // Coming back to the tab is a focus and a visibility change together: one check.
  window.dispatchEvent(new Event("focus"));
  page.dispatchEvent(new Event("visibilitychange"));
  expect(registration.update).toHaveBeenCalledTimes(2);
  await Promise.resolve();
  await Promise.resolve();

  // Back from the back-forward cache, where nothing was heard.
  window.dispatchEvent(
    Object.assign(new Event("pageshow"), { persisted: true }),
  );
  expect(registration.update).toHaveBeenCalledTimes(3);
});

test("the host is asked again a minute after a press, and once an hour by a page nobody touches", async () => {
  vi.useFakeTimers();
  try {
    const { registration, services } = setup();
    Object.assign(navigator, { onLine: true });
    browser();
    registration.active = services.controller = worker();
    watchOffline(vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    expect(registration.update).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3_000_000);
    expect(registration.update).toHaveBeenCalledTimes(1);
    // Timed by a cube or a stackmat alone, nobody presses anything: once an hour still.
    await vi.advanceTimersByTimeAsync(600_000);
    expect(registration.update).toHaveBeenCalledTimes(2);
    registration.update.mockClear();

    // Presses close together are one check.
    window.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(20_000);
    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(registration.update).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(registration.update).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test("a first visit does not ask again while its worker installs", async () => {
  const { registration } = setup();
  Object.assign(navigator, { onLine: true });
  browser();
  registration.installing = worker();
  watchOffline(vi.fn());
  await Promise.resolve();
  expect(registration.update).not.toHaveBeenCalled();
});

test("an untouched page takes the waiting update a moment after it has loaded", async () => {
  vi.useFakeTimers();
  try {
    const { registration, services } = setup();
    browser();
    registration.active = services.controller = worker();
    const next = worker();
    registration.waiting = next;
    watchOffline(vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    // Chromium does not swap workers asked to in the first moments of a page load.
    expect(next.postMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(next.postMessage.mock.calls).toEqual([["SKIP_WAITING"]]);
  } finally {
    vi.useRealTimers();
  }
});

test("an update the browser does not let through is fetched from the host instead", async () => {
  vi.useFakeTimers();
  try {
    const { registration, services, reload } = setup();
    Object.assign(navigator, { onLine: true });
    browser();
    const unregister = vi.fn().mockResolvedValue(true);
    Object.assign(registration, { unregister });
    const host = vi.fn().mockRejectedValue(new TypeError("offline"));
    vi.stubGlobal("fetch", host);
    registration.active = services.controller = worker();
    const next = worker();
    next.state = "installed";
    registration.waiting = next;
    const update = watchOffline(vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    update.applyUpdate();
    expect(next.postMessage).toHaveBeenCalledTimes(1);

    // The old worker never lets go, and the host is out of reach: nothing is given up.
    await vi.advanceTimersByTimeAsync(8000);
    expect(unregister).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    // Pressed again with the host in reach: the old worker is dropped, the page reloads.
    host.mockResolvedValue({ ok: true });
    update.applyUpdate();
    expect(next.postMessage).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(8000);
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

test("a volatile history prevents an update, even if it appeared during activation", async () => {
  const { registration, services, change, reload } = setup();
  registration.active = services.controller = worker();
  const next = worker();
  registration.waiting = next;
  let protectedData = true;
  const app = watchOffline(change, { protect: () => protectedData });
  await Promise.resolve();
  app.applyUpdate();
  expect(next.postMessage).not.toHaveBeenCalled();
  protectedData = false;
  app.applyUpdate();
  expect(next.postMessage).toHaveBeenCalledWith("SKIP_WAITING");
  protectedData = true;
  services.controller = next;
  registration.waiting = null;
  services.dispatchEvent(new Event("controllerchange"));
  expect(reload).not.toHaveBeenCalled();
  protectedData = false;
  app.applyUpdate();
  expect(reload).toHaveBeenCalledOnce();
});

test("a new attempt between Update and controllerchange keeps its page", async () => {
  const { registration, services, change, reload } = setup();
  registration.active = services.controller = worker();
  const next = worker();
  registration.waiting = next;
  let busy = false;
  const app = watchOffline(change, { busy: () => busy });
  await Promise.resolve();
  app.applyUpdate();
  expect(next.postMessage).toHaveBeenCalledOnce();
  busy = true;
  registration.waiting = null;
  registration.active = services.controller = next;
  services.dispatchEvent(new Event("controllerchange"));
  expect(reload).not.toHaveBeenCalled();
  expect(change).toHaveBeenLastCalledWith("update-waiting");
  app.applyUpdate();
  expect(reload).not.toHaveBeenCalled();
  busy = false;
  app.applyUpdate();
  expect(reload).toHaveBeenCalledOnce();
});

test("pressing Update while a timer is held never activates a worker", async () => {
  const { registration, services, change } = setup();
  registration.active = services.controller = worker();
  const next = worker();
  registration.waiting = next;
  const app = watchOffline(change, { busy: () => true });
  await Promise.resolve();
  app.applyUpdate();
  expect(next.postMessage).not.toHaveBeenCalled();
});

/** Somebody at the page all this time: a press in every minute, and its check after it. */
async function pressed(minutes: number) {
  for (let minute = 0; minute < minutes; minute++) {
    window.dispatchEvent(new Event("keydown"));
    await vi.advanceTimersByTimeAsync(60_000);
  }
}

test("a first install that never fits is not started over every minute", async () => {
  vi.useFakeTimers();
  try {
    const { registration, services, change } = setup();
    Object.assign(navigator, { onLine: true });
    browser();
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), { setInterval, setTimeout }),
    );
    // Without room the registration is left with no worker at all.
    registration.installing = null;
    watchOffline(change);
    await pressed(60);
    const tries = services.register.mock.calls.length;
    expect(tries).toBeGreaterThan(2);
    expect(tries).toBeLessThan(10);
    // The network coming back is a reason not to wait.
    window.dispatchEvent(new Event("online"));
    expect(services.register).toHaveBeenCalledTimes(tries + 1);
  } finally {
    vi.useRealTimers();
  }
});

test("a first visit whose worker's own script did not come asks for it again", async () => {
  const { services, change } = setup();
  Object.assign(navigator, { onLine: true });
  browser();
  services.register.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  watchOffline(change);
  await new Promise((done) => setTimeout(done));
  expect(services.register).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event("online"));
  expect(services.register).toHaveBeenCalledTimes(2);
});

/** A page with a version in charge, and every update of it refused for want of room. */
function updates() {
  const { registration, services, change } = setup();
  Object.assign(navigator, { onLine: true });
  browser();
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { setInterval, setTimeout }),
  );
  registration.active = services.controller = worker();
  const settle = async (state: string) => {
    const next = worker();
    registration.installing = next;
    registration.dispatchEvent(new Event("updatefound"));
    registration.installing = null;
    next.state = state;
    next.dispatchEvent(new Event("statechange"));
  };
  let ends = "redundant";
  registration.update.mockImplementation(() => settle(ends));
  return {
    registration,
    change,
    become: (state: string) => {
      ends = state;
    },
  };
}

test("an update that never fits is tried less and less often, but at least once an hour", async () => {
  vi.useFakeTimers();
  try {
    const { registration, change } = updates();
    watchOffline(change);
    await pressed(60);
    const { calls } = registration.update.mock;
    expect(change).toHaveBeenLastCalledWith("update-failed");
    expect(calls.length).toBeGreaterThan(2);
    expect(calls.length).toBeLessThan(10);
    // Days later, with nobody at it, it is still tried, whatever the device's clock was set to meanwhile.
    vi.setSystemTime(0);
    for (let day = 0; day < 3; day++) {
      const before = calls.length;
      await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
      expect(calls.length - before).toBeGreaterThanOrEqual(22);
      expect(calls.length - before).toBeLessThanOrEqual(25);
    }
  } finally {
    vi.useRealTimers();
  }
});

test("once an update came through, the host is asked a minute after every press again", async () => {
  vi.useFakeTimers();
  try {
    const { registration, change, become } = updates();
    watchOffline(change);
    await pressed(60);
    become("installed");
    await vi.advanceTimersByTimeAsync(2 * 60 * 60_000);
    const before = registration.update.mock.calls.length;
    await pressed(10);
    expect(registration.update.mock.calls.length - before).toBe(10);
  } finally {
    vi.useRealTimers();
  }
});
