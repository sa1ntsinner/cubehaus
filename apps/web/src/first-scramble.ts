/** However long the first scramble takes, what waits for it goes on after this. */
export const FIRST_LATEST_MS = 8000;

/**
 * The first scramble is on screen (or none is coming: the page opened on another screen
 * and has loaded). The offline copy starts from here: a first visit must not end before
 * it, so it asks for no idle moment, which a busy phone may not have for seconds.
 */
export const scrambleShown = new Promise<void>((resolve) => {
  if (typeof document === "undefined") return;
  const settle = () => {
    observer.disconnect();
    clearTimeout(late);
    resolve();
  };
  const observer = new MutationObserver(() => {
    if (document.querySelector('[data-part="scramble"] [data-move]')) settle();
  });
  // Nothing came (no worker, a puzzle without one): the rest is not held for ever.
  const late = setTimeout(settle, FIRST_LATEST_MS);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  if (!/^#?\/?$/.test(location.hash))
    window.addEventListener("load", settle, { once: true });
});

/**
 * The same, and the page has a moment to spare. What nobody has asked for yet waits for
 * it: on a slow connection every file fetched before it makes the person wait longer for
 * a scramble.
 */
export const firstScramble = scrambleShown.then(
  () =>
    new Promise<void>((resolve) => {
      if ("requestIdleCallback" in window)
        requestIdleCallback(() => resolve(), { timeout: 2000 });
      else setTimeout(resolve, 200);
    }),
);
