/** The account signed in in this browser, kept where every tab reads it. */
const marker = "cubehaus.account.v1";

/** Signed in here where the browser refused to keep the mark of it. */
let unmarked: string | null = null;

export function markedAccount<T extends { id: string }>(): T | null {
  try {
    return JSON.parse(localStorage.getItem(marker) ?? "null");
  } catch {
    return null;
  }
}

export function markSignedIn<T extends { id: string }>(account: T | null) {
  unmarked = null;
  try {
    if (account) localStorage.setItem(marker, JSON.stringify(account));
    else localStorage.removeItem(marker);
  } catch {
    // The mark that stands says who it is already.
    if (!account || markedAccount()?.id === account.id) return;
    try {
      // Another account's must not stand for this one, and leaves room for a short one.
      localStorage.removeItem(marker);
      const { id } = account;
      localStorage.setItem(
        marker,
        JSON.stringify({ id, email: null, device: "", devices: [] }),
      );
    } catch {
      // Cookies still work when localStorage is unavailable.
      unmarked = account.id;
    }
  }
}

/** Whose a solve timed now is, whichever tab the person signed in in. */
export const signedIn = (): string | null => markedAccount()?.id ?? unmarked;

/** Calls `listener` when another tab signs in or out; returns the stop. */
export function watchSignedIn(listener: () => void): () => void {
  const heard = ({ key }: StorageEvent) => {
    if (key === marker || key === null) listener();
  };
  window.addEventListener("storage", heard);
  return () => window.removeEventListener("storage", heard);
}
