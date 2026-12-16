// The site's own pages (privacy, rules, support) are also inside the iPhone app, which
// opens them in its own window. There a link that offers the iPhone app would offer the
// app to itself, so it goes back to plain words. A file, not an inline script, so the
// pages need no exception in the Content-Security-Policy.
if (window.Capacitor?.isNativePlatform?.() === true) {
  for (const link of document.querySelectorAll("a[data-phone-app]")) {
    link.replaceWith(...link.childNodes);
  }
}
