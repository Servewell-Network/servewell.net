// Applies the saved light/dark choice before the page is drawn, so dark mode doesn't flash white
// while the app shell script at the bottom of the page is still loading. Load it in the <head>,
// without async or defer. Chapter and word pages do the same inline (makeHtmlBase).
// Keep the cookie name in step with sharedPrefs.ts and the colors in step with createShell.ts.
(function () {
  try {
    const match = document.cookie.match(/(?:^|;\s*)sw-theme=([^;]*)/);
    let theme = match ? decodeURIComponent(match[1]) : null;
    if (theme === null) theme = localStorage.getItem('servewell-theme');
    if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
  } catch (_error) {
    // Ignore storage access failures (private mode, disabled storage).
  }
  const style = document.createElement('style');
  style.textContent = `
:root[data-theme="dark"] {
  --bg: #111317;
  --fg: #f1f3f5;
  --muted: #a6aebb;
  --bar: #1a1d23;
  --border: #2c323c;
  --panel: #171a20;
  --link: #8ab4ff;
}
:root[data-theme="dark"], :root[data-theme="dark"] body { background: var(--bg); color: var(--fg); }
`;
  document.head.appendChild(style);
})();
