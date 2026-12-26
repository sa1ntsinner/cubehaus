/**
 * Which of the timers heard is the person's. At a club several are switched on: one alone
 * is taken as it is, among several the person chooses, and the one they chose is taken by
 * itself the next time it is heard. While that one is silent, a neighbour's alone is not
 * taken for it: the person is asked.
 */
export type Nearby = { id: string; name: string };

/** How long the others have to answer after the first one did. */
export const LISTEN_MS = 1500;
const KEY = "cubehaus.bluetooth-timer";

/** This phone's own name for the timer: an identifier the system made up, no address. */
export function rememberedTimer(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function rememberTimer(id: string | null): void {
  try {
    if (id === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, id);
  } catch {
    // Asked again the next time.
  }
}

/**
 * Takes in what is heard and settles on one. `ask` shows the list whenever it grows,
 * nearest first as they stood when it opened, and gives what to call with the choice.
 */
export function chooseNearby<T extends Nearby & { rssi: number }>(
  settle: (found: T) => void,
  ask: (list: readonly T[], choose: (id: string) => void) => void,
  {
    known = rememberedTimer(),
    always = false,
  }: { known?: string | null; always?: boolean } = {},
) {
  const heard: T[] = [];
  let open = false;
  let done = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const take = (found: T) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    settle(found);
  };
  const choose = (id: string) => {
    const found = heard.find((each) => each.id === id);
    if (!found || done) return;
    rememberTimer(id);
    take(found);
  };
  return {
    hear(found: T) {
      if (done || heard.some((each) => each.id === found.id)) return;
      heard.push(found);
      if (found.id === known && !always) {
        take(found);
        return;
      }
      if (open) {
        ask([...heard], choose);
        return;
      }
      timer ??= setTimeout(() => {
        const [only] = heard;
        if (heard.length === 1 && only && known === null && !always) {
          take(only);
          return;
        }
        open = true;
        heard.sort((a, b) => b.rssi - a.rssi);
        ask([...heard], choose);
      }, LISTEN_MS);
    },
    /** The person is choosing: the search has found what it was for. */
    asking: () => open,
    stop() {
      done = true;
      clearTimeout(timer);
    },
  };
}
