/**
 * What waits in this browser for its write (`cubehaus.pending-…` and the drills' changes)
 * belongs to the history that is here. When a person signs in and has that history removed,
 * what is left of it goes with it: written later, it would land in theirs, and in their
 * account. Nothing else clears it: after a sign-out the history stays, and so does this.
 * Solves (`cubehaus.pending.<id>`) are not among these (db/pending.ts).
 */
const PREFIXES = ["cubehaus.pending-", "cubehaus.drill."];

/** Returns what puts it all back, for a history that then could not be removed. */
export function clearWaiting(): () => void {
  const gone: [string, string][] = [];
  try {
    const names = Array.from({ length: localStorage.length }, (_, i) =>
      localStorage.key(i),
    );
    for (const name of names)
      if (name && PREFIXES.some((prefix) => name.startsWith(prefix))) {
        gone.push([name, localStorage.getItem(name) ?? ""]);
        localStorage.removeItem(name);
      }
  } catch {
    // Without local storage nothing waits in it.
  }
  return () => {
    for (const [name, value] of gone)
      try {
        // What was written since is newer.
        if (localStorage.getItem(name) === null)
          localStorage.setItem(name, value);
      } catch {}
  };
}
