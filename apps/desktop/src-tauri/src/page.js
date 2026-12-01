// Runs in the page before its own scripts (lib.rs, PAGE_SCRIPT).

// A right click on the page itself opened the web view's browser menu (Back, Forward,
// Reload): Reload in the middle of a session is nothing the app offers. The system's menu
// stays where it is of use: in a text field (Paste, spelling) and on selected text (Copy,
// Look Up). On the selection itself, where the click lands: an element that only holds a
// selection (the page around a selected move of the scramble) still got the browser's menu.
window.addEventListener("contextmenu", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (
    target?.closest(
      "input, textarea, [contenteditable]:not([contenteditable=false])",
    )
  )
    return;
  const selection = window.getSelection();
  if (selection !== null && !selection.isCollapsed) {
    for (let index = 0; index < selection.rangeCount; index++) {
      for (const box of selection.getRangeAt(index).getClientRects()) {
        if (
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom
        )
          return;
      }
    }
  }
  event.preventDefault();
});

// The web view's own reload keys (WebView2 on Windows: F5, Ctrl+R, Ctrl+Shift+R, the
// keyboard's Refresh key) started the app again in the middle of a session and lost a
// running solve. The key still reaches the page, which may give it a meaning of its own;
// only the web view's answer is taken away. By the key's place, so Ctrl+R is the same key
// on every layout.
window.addEventListener(
  "keydown",
  (event) => {
    const reload =
      event.key === "F5" ||
      event.code === "F5" ||
      event.key === "BrowserRefresh" ||
      ((event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        (event.code === "KeyR" || event.key === "r" || event.key === "R"));
    if (reload) event.preventDefault();
  },
  true,
);
