"use strict";
(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/phasingScripts/phase2To3/createDelegator.ts
  function createDelegator() {
    const sublistenersByEvent = {};
    const dispatchersByEvent = {};
    function ensureDispatcher(eventName) {
      if (dispatchersByEvent[eventName]) return;
      const dispatcher = (event) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (!target) return;
        const sublisteners = (sublistenersByEvent[eventName] || []).slice();
        for (const sublistener of sublisteners) {
          const matched = target.closest(sublistener.selector);
          if (!matched) continue;
          if (matched.tagName.toUpperCase() !== sublistener.tagName.toUpperCase()) continue;
          sublistener.handle(matched, event);
        }
      };
      dispatchersByEvent[eventName] = dispatcher;
      document.addEventListener(eventName, dispatcher);
    }
    function registerSublistener(sublistener) {
      if (!sublistenersByEvent[sublistener.eventName]) {
        sublistenersByEvent[sublistener.eventName] = [];
      }
      sublistenersByEvent[sublistener.eventName].push(sublistener);
      ensureDispatcher(sublistener.eventName);
      return function deregister() {
        const bucket = sublistenersByEvent[sublistener.eventName];
        if (!bucket) return;
        const index = bucket.indexOf(sublistener);
        if (index !== -1) bucket.splice(index, 1);
        if (bucket.length === 0 && dispatchersByEvent[sublistener.eventName]) {
          document.removeEventListener(sublistener.eventName, dispatchersByEvent[sublistener.eventName]);
          delete dispatchersByEvent[sublistener.eventName];
        }
      };
    }
    return { registerSublistener };
  }

  // src/phasingScripts/phase2To3/siteLinks.ts
  var MAIN_SITE = "https://servewell.net";
  function onSubdomain() {
    if (typeof location === "undefined") return false;
    return location.hostname.endsWith(".servewell.net");
  }
  function siteHref(href) {
    if (!href.startsWith("/") || href.startsWith("//")) return href;
    return onSubdomain() ? `${MAIN_SITE}${href}` : href;
  }
  function absolutizeSiteLinks(root) {
    if (!onSubdomain()) return;
    root.querySelectorAll('a[href^="/"]').forEach((link) => {
      link.setAttribute("href", siteHref(link.getAttribute("href") || ""));
    });
  }

  // src/phasingScripts/phase2To3/createShell.ts
  function qs(selector) {
    return document.querySelector(selector);
  }
  function qsa(selector) {
    return Array.from(document.querySelectorAll(selector));
  }
  function createShell() {
    const css = `
:root {
  --bg: #ffffff;
  --fg: #171717;
  --muted: #666666;
  --bar: #f4f4f5;
  --border: #d9d9de;
  --panel: #ffffff;
  --link: #1d4ed8;
}

:root[data-theme="dark"] {
  --bg: #111317;
  --fg: #f1f3f5;
  --muted: #a6aebb;
  --bar: #1a1d23;
  --border: #2c323c;
  --panel: #171a20;
  --link: #8ab4ff;
}

html, body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
}

body.with-app-shell {
  padding-top: 56px;
  padding-bottom: 60px;
  padding-left: 1%;
}

body.with-app-shell main.chapter-page {
  padding-right: 1%;
}

#app-shell-root button,
#app-shell-root input {
  font: inherit;
}

#app-shell-root .app-topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 56px;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0 0.75rem;
  background: var(--bar);
  border-bottom: 1px solid var(--border);
  z-index: 50;
}

#app-shell-root .app-topbar-home {
  color: var(--fg);
  font-size: 1rem;
  font-weight: 700;
  letter-spacing: 0.01em;
  text-decoration: none;
}

#app-shell-root .app-topbar-home:hover {
  color: var(--muted);
}

#app-shell-root .app-topbar-link {
  color: var(--fg);
  text-decoration: none;
  font-size: 0.9rem;
  padding: 0.2rem 0.45rem;
  border: 1px solid var(--border);
  border-radius: 0.35rem;
  background: var(--panel);
  white-space: nowrap;
}

#app-shell-root .app-topbar-link:hover {
  color: var(--fg);
  background: var(--bg);
}

#app-shell-root .app-auth-cluster {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

#app-shell-root .app-auth-menu-status,
#app-shell-root .app-sidepanel-auth-status {
  display: block;
  color: var(--fg);
  font-size: 0.82rem;
  line-height: 1.4;
  text-decoration: none;
  cursor: pointer;
}

#app-shell-root .app-auth-menu-status:hover,
#app-shell-root .app-sidepanel-auth-status:hover {
  text-decoration: underline;
}

#app-shell-root .app-auth-menu-copy {
  color: var(--muted);
  font-size: 0.8rem;
  line-height: 1.4;
  margin-top: 0.35rem;
}

#app-shell-root .app-auth-menu-toggle {
  color: var(--fg);
  font-size: 0.82rem;
  padding: 0.28rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--panel);
  cursor: pointer;
}

#app-shell-root .app-account-link { display: inline-flex; align-items: center; gap: .35rem; text-decoration: none; }
#app-shell-root .app-notification-badge { display: inline-flex; align-items: center; justify-content: center; width: 1.15rem; height: 1.15rem; padding: 0; box-sizing: border-box; border-radius: 50%; background: #d3d6d8; color: #777e82; font-size: .7rem; line-height: 1; }
#app-shell-root .app-notification-badge[data-active="true"] { background: #d56f13; color: #fff; }
#app-shell-root .app-menu-notification-badge { position: absolute; top: -.25rem; right: -.25rem; width: 1.05rem; height: 1.05rem; min-width: 0; padding: 0; border-radius: 50%; background: #d56f13; color: #fff; font-size: .68rem; line-height: 1.05rem; text-align: center; }
#app-shell-root [data-action="menu-open"] { position: relative; }

#app-shell-root .app-auth-menu-toggle:hover {
  background: var(--bg);
}

#app-shell-root .app-auth-menu {
  position: absolute;
  top: calc(100% + 0.4rem);
  right: 0;
  min-width: 16rem;
  padding: 0.75rem;
  border: 1px solid var(--border);
  border-radius: 0.6rem;
  background: var(--panel);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.18);
}

#app-shell-root .app-auth-menu[hidden] {
  display: none;
}

#app-shell-root .app-auth-menu-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 0.65rem;
}

#app-shell-root .app-auth-button,
#app-shell-root .app-sidepanel-auth-button {
  color: var(--fg);
  font-size: 0.9rem;
  padding: 0.35rem 0.55rem;
  border: 1px solid var(--border);
  border-radius: 0.35rem;
  background: var(--panel);
  cursor: pointer;
}

#app-shell-root .app-auth-button:hover,
#app-shell-root .app-sidepanel-auth-button:hover {
  background: var(--bg);
}

#app-shell-root .app-auth-modal {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgba(0, 0, 0, 0.34);
  z-index: 70;
}

#app-shell-root .app-auth-modal[hidden] {
  display: none;
}

#app-shell-root .app-auth-modal-card {
  width: min(92vw, 28rem);
  border: 1px solid var(--border);
  border-radius: 0.9rem;
  background: var(--panel);
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.22);
  padding: 1rem;
}

#app-shell-root .app-auth-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

#app-shell-root .app-auth-modal-title {
  margin: 0;
  font-size: 1.05rem;
}

#app-shell-root .app-auth-modal-close {
  color: var(--muted);
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bar);
  width: 2rem;
  height: 2rem;
  cursor: pointer;
}

#app-shell-root .app-auth-modal-close:hover {
  color: var(--fg);
  background: var(--bg);
}

#app-shell-root .app-auth-modal-copy {
  color: var(--muted);
  font-size: 0.95rem;
  line-height: 1.5;
  margin: 0.75rem 0 0.9rem;
}

#app-shell-root .app-auth-modal-form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

#app-shell-root .app-auth-modal-label {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: 0.9rem;
}

#app-shell-root .app-auth-modal-input {
  color: var(--fg);
  padding: 0.7rem 0.8rem;
  border: 1px solid var(--border);
  border-radius: 0.55rem;
  background: var(--bg);
}

#app-shell-root .app-auth-modal-message {
  margin: 0;
  padding: 0.7rem 0.8rem;
  border: 1px solid var(--border);
  border-radius: 0.55rem;
  background: var(--bar);
  font-size: 0.88rem;
  line-height: 1.45;
}

#app-shell-root .app-auth-modal-message[data-tone="error"] {
  border-color: #d97706;
}

#app-shell-root .app-auth-modal-message[data-tone="success"] {
  border-color: #15803d;
}

#app-shell-root .app-auth-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

#app-shell-root .app-auth-modal-secondary,
#app-shell-root .app-auth-modal-submit {
  color: var(--fg);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--panel);
  padding: 0.5rem 0.8rem;
  cursor: pointer;
}

#app-shell-root .app-auth-modal-secondary:hover,
#app-shell-root .app-auth-modal-submit:hover {
  background: var(--bg);
}

#app-shell-root .app-spacer {
  flex: 1;
}

#app-shell-root .app-checkrow {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

#app-shell-root .app-radioset {
  display: grid;
  gap: 0.35rem;
}

#app-shell-root .app-checkrow-info {
  margin-left: auto;
  color: var(--fg);
  text-decoration: none;
  border: 1px solid var(--border);
  border-radius: 999px;
  width: 1.1rem;
  height: 1.1rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.74rem;
  line-height: 1;
  background: var(--panel);
}

#app-shell-root .app-checkrow-info:hover {
  background: var(--bg);
}

#app-shell-root .app-sidepanel {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  width: min(86vw, 320px);
  transform: translateX(-102%);
  transition: transform 0.18s ease;
  background: var(--panel);
  border-right: 1px solid var(--border);
  z-index: 60;
  padding: 1rem;
  overflow: auto;
}

body.app-panel-open #app-shell-root .app-sidepanel {
  transform: translateX(0);
}

#app-shell-root .app-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.28);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.18s ease;
  z-index: 55;
}

body.app-panel-open #app-shell-root .app-overlay {
  opacity: 1;
  pointer-events: auto;
}

#app-shell-root .app-sidepanel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1rem;
}

#app-shell-root .app-sidepanel-home {
  color: var(--fg);
  font-size: 1.05rem;
  font-weight: 700;
  letter-spacing: 0.01em;
  text-decoration: none;
}

#app-shell-root .app-sidepanel-home:hover {
  color: var(--muted);
}

#app-shell-root .app-sidepanel section {
  margin-bottom: 1.25rem;
}

#app-shell-root .app-sidepanel-links {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

#app-shell-root .app-sidepanel-link {
  color: var(--fg);
  text-decoration: none;
  font-size: 0.95rem;
  border: 1px solid var(--border);
  border-radius: 0.35rem;
  padding: 0.45rem 0.6rem;
  background: var(--bar);
}

#app-shell-root .app-sidepanel-link:hover {
  background: var(--bg);
}

#app-shell-root .app-sidepanel h3 {
  margin: 0 0 0.5rem 0;
  font-size: 1rem;
}

#app-shell-root .app-sidepanel-auth {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

#app-shell-root .app-sidepanel-auth-status-row { display: flex; align-items: center; gap: .35rem; min-width: 0; }

#app-shell-root .app-bottombar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.5rem;
  padding: 0.5rem;
  background: var(--bar);
  border-top: 1px solid var(--border);
  z-index: 50;
}

#app-shell-root .app-bottombar button {
  background: var(--panel);
  color: var(--fg);
  border: 1px solid var(--border);
  border-radius: 0.35rem;
}

.is-inactive {
  opacity: 0.45;
}

/* Literal pane: apply small-caps only to literal English word tokens. */
.literal-pane .word-token {
  font-variant: all-small-caps;
}

/* Runtime override: ensure long word metadata popovers remain fully readable. */
.word-popover {
  max-height: min(72dvh, 34rem);
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

@media (max-width: 640px) {
  #app-shell-root .app-topbar > .app-topbar-home,
  #app-shell-root .app-topbar > .app-checkrow,
  #app-shell-root .app-topbar > .app-topbar-link,
  #app-shell-root .app-topbar > .app-topbar-search {
    display: none;
  }

  #app-shell-root .app-topbar > .app-auth-cluster {
    display: none;
  }
}

@media (min-width: 900px) {
  body.with-app-shell {
    padding-bottom: 0;
  }

  #app-shell-root .app-bottombar {
    display: none;
  }
}

#app-shell-root .app-suggestion-modal {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgba(0, 0, 0, 0.34);
  z-index: 70;
}

#app-shell-root .app-suggestion-modal[hidden] {
  display: none;
}

#app-shell-root .app-suggestion-modal-card {
  width: min(92vw, 32rem);
  border: 1px solid var(--border);
  border-radius: 0.85rem;
  background: var(--panel);
  padding: 1.25rem;
  max-height: 90dvh;
  overflow-y: auto;
}

#app-shell-root .app-suggestion-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.9rem;
}

#app-shell-root .app-suggestion-modal-title {
  margin: 0;
  font-size: 1.05rem;
}

#app-shell-root .app-suggestion-modal-close {
  color: var(--muted);
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bar);
  width: 2rem;
  height: 2rem;
  cursor: pointer;
  flex-shrink: 0;
}

#app-shell-root .app-suggestion-modal-close:hover {
  color: var(--fg);
  background: var(--bg);
}

#app-shell-root .app-suggestion-form {
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
}

#app-shell-root .app-suggestion-label {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: 0.9rem;
}

#app-shell-root .app-suggestion-input,
#app-shell-root .app-suggestion-textarea {
  color: var(--fg);
  padding: 0.7rem 0.8rem;
  border: 1px solid var(--border);
  border-radius: 0.55rem;
  background: var(--bg);
  font: inherit;
}

#app-shell-root .app-suggestion-textarea {
  resize: vertical;
  min-height: 7rem;
}

#app-shell-root .app-suggestion-checkgroup {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  font-size: 0.9rem;
}

#app-shell-root .app-suggestion-checkgroup legend {
  font-size: 0.9rem;
  margin-bottom: 0.3rem;
  padding: 0;
}

#app-shell-root .app-suggestion-checkrow {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

#app-shell-root .app-suggestion-message {
  margin: 0;
  padding: 0.7rem 0.8rem;
  border: 1px solid var(--border);
  border-radius: 0.55rem;
  background: var(--bar);
  font-size: 0.88rem;
  line-height: 1.45;
}

#app-shell-root .app-suggestion-message[data-tone="error"] {
  border-color: #d97706;
}

#app-shell-root .app-suggestion-message[data-tone="success"] {
  border-color: #15803d;
}

#app-shell-root .app-suggestion-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

#app-shell-root .app-suggestion-cancel,
#app-shell-root .app-suggestion-submit {
  color: var(--fg);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--panel);
  padding: 0.5rem 0.8rem;
  cursor: pointer;
  font: inherit;
}

#app-shell-root .app-suggestion-cancel:hover,
#app-shell-root .app-suggestion-submit:hover {
  background: var(--bg);
}

#app-shell-root .app-suggestion-noauth {
  font-size: 0.95rem;
  line-height: 1.5;
  color: var(--muted);
  margin: 0 0 1rem;
}
`;
    if (!qs("#app-shell-style")) {
      const style = document.createElement("style");
      style.id = "app-shell-style";
      style.textContent = css;
      document.head.appendChild(style);
    }
    if (!qs("#app-shell-root")) {
      document.body.insertAdjacentHTML(
        "afterbegin",
        `
<div id="app-shell-root">
  <header class="app-topbar">
    <button type="button" data-action="menu-open" aria-label="Open menu">\u2630<span class="app-menu-notification-badge" data-menu-notification-badge hidden></span></button>
    <a class="app-topbar-home" href="/">ServeWell.Net</a>
    <a class="app-topbar-link" href="/features">Features</a>
    <a class="app-topbar-link" href="/whats-next">What's Next</a>
    <a class="app-topbar-link" href="/about">About</a>
    <button type="button" id="ws-search-topbar-btn" class="app-auth-menu-toggle app-topbar-search" aria-label="Search">Search</button>
    <span class="app-spacer"></span>
    <div class="app-auth-cluster">
      <a class="app-auth-menu-toggle app-account-link" href="/my/">Account <span class="app-notification-badge" data-account-notification-badge data-active="false">0</span></a>
      <button type="button" class="app-auth-menu-toggle" data-auth-menu-toggle aria-label="Account menu" aria-haspopup="true" aria-expanded="false">\u2304</button>
      <div class="app-auth-menu" data-auth-menu hidden>
        <a class="app-auth-menu-status" data-auth-menu-status href="/my/">Not signed in</a>
        <div class="app-auth-menu-copy" data-auth-menu-copy>Magic-link sign-in unlocks account features like role-based tools and contribution workflows, not just voting.</div>
        <div class="app-auth-menu-actions">
          <button type="button" class="app-auth-button" data-auth-button>Sign in</button>
        </div>
      </div>
    </div>
  </header>

  <aside class="app-sidepanel">
    <div class="app-sidepanel-header">
      <a class="app-sidepanel-home" href="/">ServeWell.Net</a>
      <button type="button" data-action="menu-close">\u2715</button>
    </div>

    <section class="app-sidepanel-links">
      <a class="app-sidepanel-link" href="/features">Features</a>
      <a class="app-sidepanel-link" href="/recent-changes">Recent Changes</a>
      <a class="app-sidepanel-link" href="/whats-next">What's Next</a>
      <a class="app-sidepanel-link" href="/about">About</a>
      <a class="app-sidepanel-link" href="/moderator-page" data-moderation-link hidden>Moderator Page (0)</a>
      <button type="button" class="app-sidepanel-link" data-action="open-suggestion-form" style="text-align:left;cursor:pointer;width:100%;background:none;">Make a suggestion</button>
    </section>

    <section>
      <h3>Account</h3>
      <div class="app-sidepanel-auth">
        <a class="app-sidepanel-auth-status-row app-sidepanel-auth-status" data-auth-panel-status href="/my/">
          <span data-auth-panel-status-text>Not signed in</span>
          <span class="app-notification-badge" data-account-notification-badge data-active="false">0</span>
        </a>
        <button type="button" class="app-sidepanel-auth-button" data-auth-button>Sign in</button>
      </div>
    </section>

    <section>
      <label class="app-checkrow">
        <input type="checkbox" data-setting="dark-mode">
        <span>Dark mode</span>
        <a class="app-checkrow-info" href="/features#need-dark-mode" title="Open details" aria-label="Open details for Dark mode">i</a>
      </label>
    </section>

    <section>
      <div id="app-module-list"></div>
    </section>

    <section>
      <div class="app-radioset" role="radiogroup" aria-labelledby="app-nt-text-label">
        <div class="app-checkrow">
          <span id="app-nt-text-label">New Testament text</span>
          <a class="app-checkrow-info" href="/features#need-nt-text" title="Open details" aria-label="Open details for New Testament text">i</a>
        </div>
        <label class="app-checkrow"><input type="radio" name="nt-text" value="early" data-setting="nt-text"><span>Eclectic (early)</span></label>
        <label class="app-checkrow"><input type="radio" name="nt-text" value="common" data-setting="nt-text"><span>Majority (common)</span></label>
        <label class="app-checkrow"><input type="radio" name="nt-text" value="both" data-setting="nt-text"><span>Both, with \u27E6Majority additions\u27E7</span></label>
      </div>
    </section>
  </aside>

  <div class="app-overlay" data-action="menu-close"></div>

  <nav class="app-bottombar">
    <button type="button" data-action="menu-open">Menu</button>
    <button type="button" id="ws-search-bottombar-btn" class="ws-search-btn" aria-label="Search">Search</button>
    <button type="button" data-action="scroll-top">Top</button>
  </nav>

  <div class="app-auth-modal" data-auth-modal hidden>
    <div class="app-auth-modal-card" role="dialog" aria-modal="true" aria-labelledby="app-auth-modal-title">
      <div class="app-auth-modal-header">
        <h3 class="app-auth-modal-title" id="app-auth-modal-title">Sign in</h3>
        <button type="button" class="app-auth-modal-close" data-auth-modal-close aria-label="Close sign-in dialog">\u2715</button>
      </div>
      <p class="app-auth-modal-copy">We promise never to send you update emails unless we get your permission first. So please enter your trusted email address and then look for a sign-in link in your inbox.</p>
      <form class="app-auth-modal-form" data-auth-form>
        <label class="app-auth-modal-label">
          <span>Trusted email address</span>
          <input class="app-auth-modal-input" type="email" data-auth-email autocomplete="email" inputmode="email" placeholder="name@example.com" required>
        </label>
        <p class="app-auth-modal-message" data-auth-modal-message hidden></p>
        <div class="app-auth-modal-actions">
          <button type="button" class="app-auth-modal-secondary" data-auth-modal-close>Cancel</button>
          <button type="submit" class="app-auth-modal-submit" data-auth-submit>Send sign-in link</button>
        </div>
      </form>
    </div>
  </div>

  <div class="app-suggestion-modal" data-suggestion-modal hidden>
    <div class="app-suggestion-modal-card" role="dialog" aria-modal="true" aria-labelledby="app-suggestion-modal-title">
      <div class="app-suggestion-modal-header">
        <h3 class="app-suggestion-modal-title" id="app-suggestion-modal-title">Make a suggestion</h3>
        <button type="button" class="app-suggestion-modal-close" data-suggestion-modal-close aria-label="Close suggestion dialog">\u2715</button>
      </div>
      <p class="app-suggestion-noauth" data-suggestion-noauth hidden>You need to be signed in to make a suggestion. Sign in via the Account menu and try again.</p>
      <form class="app-suggestion-form" data-suggestion-form>
        <label class="app-suggestion-label">
          <span>Title</span>
          <input class="app-suggestion-input" type="text" data-suggestion-title placeholder="Brief summary" maxlength="200" required>
        </label>
        <label class="app-suggestion-label">
          <span>Description</span>
          <textarea class="app-suggestion-textarea" data-suggestion-description placeholder="Details, context, or examples" maxlength="4000" required></textarea>
        </label>
        <label class="app-suggestion-label">
          <span>Your name <span style="font-weight:400;opacity:0.7;">(optional \u2014 shown to moderators)</span></span>
          <input class="app-suggestion-input" type="text" data-suggestion-submitter-name placeholder="Leave blank to stay anonymous" maxlength="120">
        </label>
        <fieldset class="app-suggestion-checkgroup">
          <legend>Category \u2014 who should review this?</legend>
          <label class="app-suggestion-checkrow">
            <input type="checkbox" data-suggestion-cat="content">
            <span>Content \u2014 a suggestion about Bible text, commentary, or translations (goes to moderators)</span>
          </label>
          <label class="app-suggestion-checkrow">
            <input type="checkbox" data-suggestion-cat="code">
            <span>Code \u2014 a suggestion about features, design, or how the site works (goes to developers)</span>
          </label>
        </fieldset>
        <label class="app-suggestion-checkrow" style="margin-top:0.5rem;">
          <input type="checkbox" data-suggestion-notify-me checked>
          <span>Email me when there are updates about my suggestion</span>
        </label>
        <p class="app-suggestion-message" data-suggestion-message hidden></p>
        <div class="app-suggestion-actions">
          <button type="button" class="app-suggestion-cancel" data-suggestion-modal-close>Cancel</button>
          <button type="submit" class="app-suggestion-submit" data-suggestion-submit disabled>Send suggestion</button>
        </div>
      </form>
    </div>
  </div>
</div>`
      );
      const shellRoot = qs("#app-shell-root");
      if (shellRoot) absolutizeSiteLinks(shellRoot);
    }
    document.body.classList.add("with-app-shell");
    const legacyHomeLink = document.querySelector('body > a[href="/"]');
    if (legacyHomeLink?.textContent?.trim() === "Back to Home") {
      legacyHomeLink.remove();
    }
    const legacyChapterNote = document.querySelector("main.chapter-page > p.chapter-note");
    legacyChapterNote?.remove();
    const sharedWordPopover = document.querySelector(".shared-word-popover");
    if (sharedWordPopover) {
      const hiddenLabels = /* @__PURE__ */ new Set([
        "Snippet",
        "Word Position",
        "Morpheme Gloss",
        "Segment In Morpheme",
        "Segments In Morpheme",
        "Grammar Code",
        "Grammar Function"
      ]);
      sharedWordPopover.addEventListener("toggle", (event) => {
        if (event.newState !== "open") return;
        sharedWordPopover.querySelectorAll(".word-meta-row").forEach((row) => {
          const label = row.querySelector(".word-meta-label");
          if (label && hiddenLabels.has(label.textContent || "")) {
            row.remove();
          }
        });
      });
    }
    function openPanel() {
      document.body.classList.add("app-panel-open");
    }
    function closePanel() {
      document.body.classList.remove("app-panel-open");
    }
    const authMenu = qs("[data-auth-menu]");
    const authMenuToggle = qs("[data-auth-menu-toggle]");
    const authModal = qs("[data-auth-modal]");
    const authForm = qs("[data-auth-form]");
    const authEmailInput = qs("[data-auth-email]");
    const authModalMessage = qs("[data-auth-modal-message]");
    const authSubmit = qs("[data-auth-submit]");
    function closeAuthMenu() {
      authMenu?.setAttribute("hidden", "");
      authMenuToggle?.setAttribute("aria-expanded", "false");
    }
    function openAuthMenu() {
      authMenu?.removeAttribute("hidden");
      authMenuToggle?.setAttribute("aria-expanded", "true");
    }
    function setAuthModalMessage(message, tone) {
      if (!authModalMessage) return;
      authModalMessage.hidden = false;
      authModalMessage.textContent = message;
      authModalMessage.dataset.tone = tone;
    }
    function clearAuthModalMessage() {
      if (!authModalMessage) return;
      authModalMessage.hidden = true;
      authModalMessage.textContent = "";
      delete authModalMessage.dataset.tone;
    }
    function openAuthModal() {
      closeAuthMenu();
      clearAuthModalMessage();
      authForm?.reset();
      authModal?.removeAttribute("hidden");
      window.setTimeout(() => authEmailInput?.focus(), 0);
    }
    function closeAuthModal() {
      authModal?.setAttribute("hidden", "");
      clearAuthModalMessage();
    }
    function syncThemeInputs(theme) {
      const isDark = theme === "dark";
      qsa('input[data-setting="dark-mode"]').forEach((input) => {
        input.checked = isDark;
      });
    }
    let authState = { authenticated: false };
    let authStatus = "pending";
    let authRevision = 0;
    let authCheckInitial = false;
    let moderatorModeEnabled = false;
    let moderationQueueCount = 0;
    let accountNotificationCount = 0;
    function dispatchAuthState() {
      window.dispatchEvent(new CustomEvent("servewell-auth-changed", {
        detail: authStatus === "confirmed" ? { ...authState, status: authStatus } : { authenticated: false, status: authStatus, ...authStatus === "pending" && authCheckInitial ? { initial: true } : {} }
      }));
    }
    function hasModeratorRole() {
      return Boolean(authStatus === "confirmed" && authState.authenticated && authState.roles?.includes("moderator"));
    }
    function syncModerationUi() {
      const link = qs("[data-moderation-link]");
      if (!link) return;
      const visible = hasModeratorRole() && moderatorModeEnabled;
      link.hidden = !visible;
      if (visible) {
        link.textContent = `Moderator Page (${moderationQueueCount})`;
      }
    }
    function syncNotificationBadges() {
      qsa("[data-account-notification-badge]").forEach((badge) => {
        badge.textContent = String(accountNotificationCount);
        badge.dataset.active = accountNotificationCount > 0 ? "true" : "false";
      });
      qsa("[data-menu-notification-badge]").forEach((badge) => {
        badge.textContent = String(accountNotificationCount);
        badge.hidden = accountNotificationCount <= 0;
      });
    }
    async function refreshNotificationBadge() {
      if (authStatus !== "confirmed" || !authState.authenticated) {
        accountNotificationCount = 0;
        syncNotificationBadges();
        return;
      }
      const revision = authRevision;
      try {
        const response = await fetch(siteHref("/api/my/notifications"), { credentials: "include", headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("Could not load notifications");
        const data = await response.json();
        if (revision !== authRevision || authStatus !== "confirmed") return;
        accountNotificationCount = typeof data.count === "number" && Number.isFinite(data.count) ? Math.max(0, Math.floor(data.count)) : 0;
      } catch {
        if (revision !== authRevision || authStatus !== "confirmed") return;
        accountNotificationCount = 0;
      }
      syncNotificationBadges();
    }
    async function refreshModerationQueueCount() {
      if (!hasModeratorRole() || !moderatorModeEnabled) {
        moderationQueueCount = 0;
        syncModerationUi();
        return;
      }
      const revision = authRevision;
      try {
        const response = await fetch(siteHref("/api/moderation/count"), {
          credentials: "include",
          headers: { Accept: "application/json" }
        });
        if (!response.ok) throw new Error("Could not load moderation queue");
        const data = await response.json();
        if (revision !== authRevision || authStatus !== "confirmed") return;
        moderationQueueCount = typeof data.count === "number" && Number.isFinite(data.count) ? Math.max(0, Math.floor(data.count)) : 0;
      } catch {
        if (revision !== authRevision || authStatus !== "confirmed") return;
        moderationQueueCount = 0;
      }
      syncModerationUi();
    }
    function syncAuthUi() {
      const authenticated = authStatus === "confirmed" && authState.authenticated;
      const statusText = authStatus === "pending" ? "Checking account..." : authStatus === "unavailable" ? "Account verification unavailable" : authenticated && authState.email ? `Signed in as ${authState.email}` : "Not signed in";
      qsa("[data-auth-menu-status]").forEach((el2) => {
        el2.textContent = statusText;
      });
      qsa("[data-auth-menu-copy]").forEach((el2) => {
        el2.textContent = authenticated ? "You are signed in and can use account features, including role-based tools and contribution workflows." : "Magic-link sign-in unlocks account features like role-based tools and contribution workflows, not just voting.";
      });
      qsa("[data-auth-panel-status]").forEach((el2) => {
        const text = el2.querySelector("[data-auth-panel-status-text]");
        if (text) text.textContent = statusText;
        else el2.textContent = statusText;
      });
      qsa("[data-auth-button]").forEach((button) => {
        button.textContent = authenticated ? "Sign out" : "Sign in";
        button.setAttribute("aria-label", authenticated ? "Sign out" : "Sign in");
        button.disabled = authStatus === "pending";
      });
      dispatchAuthState();
      syncModerationUi();
      void refreshNotificationBadge();
    }
    async function refreshAuthState(initial = false) {
      const revision = ++authRevision;
      authCheckInitial = initial;
      authStatus = "pending";
      syncAuthUi();
      try {
        const response = await fetch(siteHref("/api/auth/me"), {
          credentials: "include",
          headers: { Accept: "application/json" },
          cache: "no-store"
        });
        if (response.status === 401 || response.status === 403) {
          if (revision !== authRevision) return;
          authState = { authenticated: false, roles: [] };
          authStatus = "confirmed";
        } else {
          if (!response.ok) throw new Error("Could not load auth state");
          const data = await response.json();
          if (revision !== authRevision) return;
          if (typeof data.authenticated !== "boolean" || data.authenticated && (typeof data.userId !== "string" || !data.userId)) throw new Error("Invalid auth state");
          authState = {
            authenticated: data.authenticated,
            userId: data.userId,
            email: data.email,
            roles: Array.isArray(data.roles) ? data.roles.filter((role) => typeof role === "string") : []
          };
          authStatus = "confirmed";
        }
      } catch (error) {
        if (revision !== authRevision) return;
        console.warn("Could not refresh auth state", error);
        authState = { authenticated: false, roles: [] };
        authStatus = "unavailable";
      }
      syncAuthUi();
      void refreshModerationQueueCount();
    }
    async function requestMagicLink() {
      const email = authEmailInput?.value.trim().toLowerCase() || "";
      if (!email) return;
      clearAuthModalMessage();
      if (authSubmit) {
        authSubmit.disabled = true;
        authSubmit.textContent = "Sending...";
      }
      const response = await fetch(siteHref("/api/auth/request-link"), {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not request sign-in link");
      }
      if (data.dev_magic_link) {
        setAuthModalMessage(`Development sign-in link: ${data.dev_magic_link}`, "success");
        return;
      }
      authForm?.reset();
      setAuthModalMessage("Check your email for a sign-in link.", "success");
    }
    async function signOut() {
      const response = await fetch(siteHref("/api/auth/logout"), {
        credentials: "include",
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      if (!response.ok) {
        throw new Error("Could not sign out");
      }
      authRevision += 1;
      authState = { authenticated: false };
      authStatus = "confirmed";
      syncAuthUi();
      closeAuthMenu();
    }
    authMenuToggle?.addEventListener("click", (event) => {
      event.stopPropagation();
      if (authMenu?.hasAttribute("hidden")) {
        openAuthMenu();
      } else {
        closeAuthMenu();
      }
    });
    qsa("[data-auth-modal-close]").forEach((button) => {
      button.addEventListener("click", () => {
        closeAuthModal();
      });
    });
    authModal?.addEventListener("click", (event) => {
      if (event.target === authModal) {
        closeAuthModal();
      }
    });
    authForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        await requestMagicLink();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Authentication request failed";
        setAuthModalMessage(message, "error");
      } finally {
        if (authSubmit) {
          authSubmit.disabled = false;
          authSubmit.textContent = "Send sign-in link";
        }
      }
    });
    qsa("[data-auth-button]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          if (authState.authenticated) {
            await signOut();
          } else {
            openAuthModal();
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "Authentication request failed";
          setAuthModalMessage(message, "error");
        }
      });
    });
    const suggestionModal = qs("[data-suggestion-modal]");
    const suggestionForm = qs("[data-suggestion-form]");
    const suggestionNoAuth = qs("[data-suggestion-noauth]");
    const suggestionMessage = qs("[data-suggestion-message]");
    const suggestionSubmit = qs("[data-suggestion-submit]");
    function openSuggestionForm() {
      closePanel();
      if (!suggestionModal) return;
      suggestionModal.removeAttribute("hidden");
      suggestionForm?.reset();
      clearSuggestionMessage();
      if (authState.authenticated) {
        if (suggestionNoAuth) suggestionNoAuth.hidden = true;
        if (suggestionForm) suggestionForm.hidden = false;
        updateSuggestionSubmitButton();
        window.setTimeout(() => {
          const titleInput = qs("[data-suggestion-title]");
          titleInput?.focus();
        }, 0);
      } else {
        if (suggestionNoAuth) suggestionNoAuth.hidden = false;
        if (suggestionForm) suggestionForm.hidden = true;
      }
    }
    function closeSuggestionForm() {
      suggestionModal?.setAttribute("hidden", "");
      clearSuggestionMessage();
    }
    function setSuggestionMessage(message, tone) {
      if (!suggestionMessage) return;
      suggestionMessage.hidden = false;
      suggestionMessage.textContent = message;
      suggestionMessage.dataset.tone = tone;
    }
    function clearSuggestionMessage() {
      if (!suggestionMessage) return;
      suggestionMessage.hidden = true;
      suggestionMessage.textContent = "";
      delete suggestionMessage.dataset.tone;
    }
    qsa("[data-suggestion-modal-close]").forEach((button) => {
      button.addEventListener("click", () => closeSuggestionForm());
    });
    function updateSuggestionSubmitButton() {
      if (!suggestionSubmit) return;
      const title = qs("[data-suggestion-title]")?.value.trim() || "";
      const description = qs("[data-suggestion-description]")?.value.trim() || "";
      const anyCatChecked = qsa("[data-suggestion-cat]").some((el2) => el2.checked);
      suggestionSubmit.disabled = !title || !description || !anyCatChecked;
    }
    suggestionForm?.addEventListener("input", updateSuggestionSubmitButton);
    suggestionForm?.addEventListener("change", updateSuggestionSubmitButton);
    suggestionModal?.addEventListener("click", (event) => {
      if (event.target === suggestionModal) closeSuggestionForm();
    });
    suggestionForm?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const titleInput = qs("[data-suggestion-title]");
      const descInput = qs("[data-suggestion-description]");
      const nameInput = qs("[data-suggestion-submitter-name]");
      const catInputs = qsa("[data-suggestion-cat]");
      const notifyMeInput = qs("[data-suggestion-notify-me]");
      const title = titleInput?.value.trim() || "";
      const description = descInput?.value.trim() || "";
      const submitterName = nameInput?.value.trim() || "";
      const categories = catInputs.filter((input) => input.checked).map((input) => input.dataset.suggestionCat);
      const notifyMe = notifyMeInput ? notifyMeInput.checked : true;
      if (!title) {
        setSuggestionMessage("Please enter a title.", "error");
        return;
      }
      if (!description) {
        setSuggestionMessage("Please enter a description.", "error");
        return;
      }
      if (categories.length === 0) {
        setSuggestionMessage("Please select at least one category.", "error");
        return;
      }
      clearSuggestionMessage();
      if (suggestionSubmit) {
        suggestionSubmit.disabled = true;
        suggestionSubmit.textContent = "Sending...";
      }
      try {
        const response = await fetch(siteHref("/api/suggestions"), {
          credentials: "include",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, description, submitterName, categories, notifyMe })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not submit suggestion");
        setSuggestionMessage("Suggestion sent \u2014 thank you!", "success");
        suggestionForm?.reset();
        if (suggestionSubmit) {
          suggestionSubmit.disabled = false;
          suggestionSubmit.textContent = "Send suggestion";
        }
        window.setTimeout(() => closeSuggestionForm(), 2e3);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Could not submit suggestion";
        setSuggestionMessage(message, "error");
        if (suggestionSubmit) {
          suggestionSubmit.disabled = false;
          suggestionSubmit.textContent = "Send suggestion";
        }
      }
    });
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (target?.closest('[data-action="open-suggestion-form"]')) {
        openSuggestionForm();
      }
    });
    window.addEventListener("servewell-open-suggestion-form", () => {
      openSuggestionForm();
    });
    void refreshAuthState(true);
    window.addEventListener("focus", () => {
      void refreshAuthState();
    });
    window.addEventListener("pageshow", (event) => {
      void refreshAuthState(!event.persisted);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        void refreshAuthState();
      }
    });
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.closest(".app-auth-cluster")) {
        closeAuthMenu();
      }
    });
    window.addEventListener("servewell-moderator-mode-changed", (event) => {
      moderatorModeEnabled = Boolean(event.detail?.enabled);
      void refreshModerationQueueCount();
    });
    window.addEventListener("servewell-moderation-queue-changed", () => {
      void refreshModerationQueueCount();
    });
    window.addEventListener("servewell-notifications-changed", (event) => {
      const count = Number(event.detail?.count);
      if (!Number.isFinite(count)) return;
      accountNotificationCount = Math.max(0, Math.floor(count));
      syncNotificationBadges();
    });
    function appendDemoLine(text) {
      const output = qs("#demoOutput");
      if (!output) return;
      const line = document.createElement("div");
      line.textContent = text;
      output.insertBefore(line, output.firstChild);
    }
    function syncModuleInputs(moduleId, active) {
      qsa(`input[data-module-id="${moduleId}"]`).forEach((input) => {
        input.checked = active;
      });
    }
    function syncDemoButtons(active) {
      qsa('[data-module-target="demo"]').forEach((el2) => {
        const inactive = !active;
        el2.classList.toggle("is-inactive", inactive);
        el2.setAttribute("aria-disabled", inactive ? "true" : "false");
        if (el2 instanceof HTMLButtonElement) {
          el2.disabled = inactive;
        }
      });
    }
    function renderModuleList(modules) {
      const container = qs("#app-module-list");
      if (!container) return;
      container.innerHTML = modules.map((module) => {
        const checked = module.active ? " checked" : "";
        const infoLink = module.infoHref ? `<a class="app-checkrow-info" href="${siteHref(module.infoHref)}" title="Open details" aria-label="Open details for ${module.label}">i</a>` : "";
        return `
<label class="app-checkrow">
  <input type="checkbox" data-module-id="${module.id}"${checked}>
  <span>${module.label}</span>
  ${infoLink}
</label>`;
      }).join("\n");
    }
    return {
      openPanel,
      closePanel,
      syncThemeInputs,
      appendDemoLine,
      syncModuleInputs,
      syncDemoButtons,
      renderModuleList,
      openSuggestionForm
    };
  }

  // src/phasingScripts/phase2To3/sharedPrefs.ts
  var SHARED_PREF_COOKIES = {
    "servewell-theme": "sw-theme",
    "servewell-module-reverent-capitals": "sw-reverent-capitals",
    "servewell-nt-text": "sw-nt-text",
    // The chapter read last ("Jhn 3"), for the Bible picker on word and note pages. Not needed before drawing.
    "servewell-nav-last": "sw-nav-last",
    // The Bible picker's bookmarks ("Jhn 3|Gen 1") and order of books, so word and note pages show them too.
    "servewell-nav-bookmarks": "sw-nav-bookmarks",
    "servewell-nav-alphabetical": "sw-nav-alphabetical"
  };
  var ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
  var SHARED_DOMAIN = "servewell.net";
  function readCookie(name) {
    try {
      const match = document.cookie.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
      return match ? decodeURIComponent(match[1]) : null;
    } catch {
      return null;
    }
  }
  function writeCookie(name, value) {
    try {
      const host = location.hostname;
      const onSharedDomain = host === SHARED_DOMAIN || host.endsWith("." + SHARED_DOMAIN);
      const parts = [
        `${name}=${encodeURIComponent(value)}`,
        "Path=/",
        `Max-Age=${ONE_YEAR_SECONDS}`,
        "SameSite=Lax"
      ];
      if (onSharedDomain) parts.push(`Domain=${SHARED_DOMAIN}`);
      if (location.protocol === "https:") parts.push("Secure");
      document.cookie = parts.join("; ");
    } catch {
    }
  }
  function readPref(storageKey2) {
    const cookieName = SHARED_PREF_COOKIES[storageKey2];
    if (cookieName) {
      const fromCookie = readCookie(cookieName);
      if (fromCookie !== null) return fromCookie;
    }
    try {
      return localStorage.getItem(storageKey2) ?? "";
    } catch {
      return "";
    }
  }
  function writePref(storageKey2, value) {
    try {
      localStorage.setItem(storageKey2, value);
    } catch {
    }
    const cookieName = SHARED_PREF_COOKIES[storageKey2];
    if (cookieName) writeCookie(cookieName, value);
  }

  // src/phasingScripts/phase2To3/createTheme.ts
  function createTheme(shell) {
    const themeStorageKey = "servewell-theme";
    function set2(theme) {
      document.documentElement.dataset.theme = theme;
      shell.syncThemeInputs(theme);
      writePref(themeStorageKey, theme);
    }
    function restore() {
      const savedTheme = readPref(themeStorageKey);
      set2(savedTheme === "dark" ? "dark" : "light");
    }
    return { set: set2, restore };
  }

  // src/phasingScripts/phase2To3/createModuleRegistry.ts
  var STORAGE_KEY_PREFIX = "servewell-module-";
  function storageKey(id) {
    return `${STORAGE_KEY_PREFIX}${id}`;
  }
  function createModuleRegistry(shell) {
    const modules = {};
    function register(module) {
      modules[module.id] = module;
    }
    function render() {
      shell.renderModuleList(Object.values(modules).filter((module) => module.includeInMenu !== false && module.available !== false));
    }
    function activate(id) {
      const module = modules[id];
      if (!module) return;
      module.activate();
      shell.syncModuleInputs(id, true);
      writePref(storageKey(id), "1");
    }
    function deactivate(id, options) {
      const module = modules[id];
      if (!module) return;
      module.deactivate();
      shell.syncModuleInputs(id, false);
      if (options?.persist === false) return;
      writePref(storageKey(id), "0");
    }
    function isActive(id) {
      return !!modules[id]?.active;
    }
    function getAll() {
      return Object.values(modules);
    }
    function restoreFromStorage() {
      Object.values(modules).forEach((module) => {
        if (module.includeInMenu === false) return;
        if (module.available === false) return;
        const saved = readPref(storageKey(module.id));
        if (saved === "1") activate(module.id);
        else if (!saved && module.defaultActive) activate(module.id);
      });
    }
    return { register, render, activate, deactivate, isActive, getAll, restoreFromStorage };
  }

  // src/phasingScripts/phase2To3/createNtTextSetting.ts
  var NT_TEXT_STORAGE_KEY = "servewell-nt-text";
  var NT_TEXT_INPUT = 'input[data-setting="nt-text"]';
  function show(choice) {
    document.documentElement.classList.toggle("nt-common", choice === "common");
    document.documentElement.classList.toggle("nt-both", choice === "both");
    document.querySelectorAll(NT_TEXT_INPUT).forEach((input) => {
      input.checked = input.value === choice;
    });
  }
  var toChoice = (value) => value === "common" || value === "both" ? value : "early";
  function setNtText(value) {
    const choice = toChoice(value);
    show(choice);
    writePref(NT_TEXT_STORAGE_KEY, choice);
  }
  function restoreNtText() {
    show(toChoice(readPref(NT_TEXT_STORAGE_KEY)));
  }
  function currentNtText() {
    const { classList } = document.documentElement;
    return classList.contains("nt-common") ? "common" : classList.contains("nt-both") ? "both" : "early";
  }

  // src/phasingScripts/phase2To3/registerShellListeners.ts
  function registerShellListeners(delegator, shell, theme, modules) {
    delegator.registerSublistener({
      eventName: "click",
      tagName: "BUTTON",
      selector: 'button[data-action="menu-open"]',
      handle() {
        shell.openPanel();
      }
    });
    delegator.registerSublistener({
      eventName: "click",
      tagName: "BUTTON",
      selector: 'button[data-action="menu-close"]',
      handle() {
        shell.closePanel();
      }
    });
    delegator.registerSublistener({
      eventName: "click",
      tagName: "DIV",
      selector: 'div[data-action="menu-close"]',
      handle() {
        shell.closePanel();
      }
    });
    delegator.registerSublistener({
      eventName: "click",
      tagName: "BUTTON",
      selector: 'button[data-action="scroll-top"]',
      handle() {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
    delegator.registerSublistener({
      eventName: "change",
      tagName: "INPUT",
      selector: NT_TEXT_INPUT,
      handle(matched) {
        setNtText(matched.value);
      }
    });
    delegator.registerSublistener({
      eventName: "change",
      tagName: "INPUT",
      selector: 'input[data-setting="dark-mode"]',
      handle(matched) {
        const input = matched;
        theme.set(input.checked ? "dark" : "light");
      }
    });
    delegator.registerSublistener({
      eventName: "change",
      tagName: "INPUT",
      selector: "input[data-module-id]",
      handle(matched) {
        const input = matched;
        const moduleId = input.getAttribute("data-module-id");
        if (!moduleId) return;
        if (input.checked) modules.activate(moduleId);
        else modules.deactivate(moduleId);
      }
    });
  }

  // src/phasingScripts/phase2To3/createDemoModule.ts
  function qs2(selector) {
    return document.querySelector(selector);
  }
  function createDemoModule(delegator, shell) {
    if (!qs2("#framework-demo-root")) {
      document.body.insertAdjacentHTML(
        "beforeend",
        `
<section id="framework-demo-root">
  <h2>Framework demo</h2>
  <p>Turn the Demo module off in the side panel, then tap Demo again.</p>
  <div class="demo-buttons">
    <button type="button" data-action="demo-ping" data-module-target="demo">Demo button</button>
    <button type="button" data-action="demo-clear" data-module-target="demo">Clear demo log</button>
  </div>
  <div id="demoOutput"></div>
</section>`
      );
    }
    if (!qs2("#demo-style")) {
      const style = document.createElement("style");
      style.id = "demo-style";
      style.textContent = `
#framework-demo-root {
  margin: 1rem;
  padding: 1rem;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
}

#framework-demo-root .demo-buttons {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

#demoOutput {
  margin-top: 0.75rem;
  padding: 0.75rem;
  min-height: 3rem;
  border: 1px dashed var(--border);
  color: var(--muted);
}
`;
      document.head.appendChild(style);
    }
    function appendDemoLine(text) {
      const output = qs2("#demoOutput");
      if (!output) return;
      const line = document.createElement("div");
      line.textContent = text;
      output.insertBefore(line, output.firstChild);
    }
    const module = {
      id: "demo",
      label: "Demo module",
      active: false,
      activate() {
        if (module.active) return;
        const disposers = [
          delegator.registerSublistener({
            eventName: "click",
            tagName: "BUTTON",
            selector: 'button[data-action="demo-ping"]',
            handle() {
              appendDemoLine(`Demo handled at ${(/* @__PURE__ */ new Date()).toLocaleTimeString()}`);
            }
          }),
          delegator.registerSublistener({
            eventName: "click",
            tagName: "BUTTON",
            selector: 'button[data-action="demo-clear"]',
            handle() {
              const output = qs2("#demoOutput");
              if (!output) return;
              output.innerHTML = "";
              appendDemoLine("Demo log cleared");
            }
          })
        ];
        module.active = true;
        shell.syncModuleInputs("demo", true);
        shell.syncDemoButtons(true);
        appendDemoLine("Demo module activated");
        module._disposers = disposers;
      },
      deactivate() {
        if (!module.active) return;
        const disposers = module._disposers || [];
        while (disposers.length > 0) {
          const dispose = disposers.pop();
          if (dispose) dispose();
        }
        module.active = false;
        shell.syncModuleInputs("demo", false);
        shell.syncDemoButtons(false);
        appendDemoLine("Demo module deactivated");
      }
    };
    return module;
  }

  // src/phasingScripts/phase2To3/createBibleNavModule.ts
  var CHAPTER_ORIGIN = typeof location !== "undefined" && location.hostname !== "servewell.net" ? "https://servewell.net" : "";
  function chapterUrl(bookUrl, chapter) {
    return `${CHAPTER_ORIGIN}/-/${bookUrl}/${chapter}`;
  }
  var navData = null;
  var navDataLoading = false;
  function loadNavData() {
    if (navData) return navData;
    try {
      const el2 = document.getElementById("bible-nav-data");
      if (el2) navData = JSON.parse(el2.textContent ?? "{}");
    } catch {
    }
    if (!navData) navData = { books: [], sections: [] };
    return navData;
  }
  function parseNavData(raw) {
    try {
      const parsed = JSON.parse(raw);
      const books = Array.isArray(parsed.books) ? parsed.books : [];
      const sections = Array.isArray(parsed.sections) ? parsed.sections : [];
      if (books.length === 0) return null;
      return {
        books,
        sections
      };
    } catch {
      return null;
    }
  }
  function loadNavDataFromHtml(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const el2 = doc.getElementById("bible-nav-data");
    if (!el2?.textContent) return null;
    return parseNavData(el2.textContent);
  }
  var STORAGE_KEY_BOOKMARKS = "servewell-nav-bookmarks";
  var STORAGE_KEY_ALPHABETICAL = "servewell-nav-alphabetical";
  var STORAGE_KEY_LAST = "servewell-nav-last";
  function isChapterRoute(pathname) {
    return /^\/-\/[^/]+\/(\d+)(?:\.html)?\/?$/.test(pathname);
  }
  function qs3(selector) {
    return document.querySelector(selector);
  }
  function escHtml(s2) {
    return s2.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  var CSS = `
#bible-nav-btns {
  display: flex;
  gap: 0.25rem;
  margin-left: 1rem;
  align-items: center;
  min-width: 0;
  flex: 1;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}

#bible-nav-btns::-webkit-scrollbar {
  display: none;
}

#bible-nav-btns ~ .app-spacer {
  display: none;
}

.nav-ref-chip {
  display: inline-flex;
  align-items: stretch;
  min-width: 0;
  flex-shrink: 0;
}

.nav-ref-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  padding: 0.2rem 0.45rem;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  background: var(--bar);
  color: var(--fg);
  font: inherit;
  font-size: 0.9rem;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  text-decoration: none;
}

.nav-ref-btn:hover { background: var(--bg); }

.nav-ref-btn--with-remove {
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
}

.nav-ref-chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.55rem;
  padding: 0 0.32rem;
  border: 1px solid var(--border);
  border-left: none;
  border-radius: 0 0.375rem 0.375rem 0;
  background: var(--bar);
  color: var(--muted);
  font: inherit;
  font-size: 0.8rem;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
}

.nav-ref-chip-remove:hover {
  background: var(--bg);
  color: var(--fg);
}

.nav-radio {
  font-size: 0.65em;
  line-height: 1;
  color: var(--muted);
  opacity: 0.45;
}

.nav-radio--enabled         { opacity: 1; color: var(--muted); }
.nav-radio--enabled-selected { opacity: 1; color: var(--fg); }

#bible-nav-popover {
  position: fixed;
  top: 62px;
  left: 0.75rem;
  width: min(96vw, 400px);
  max-height: calc(100dvh - 130px);
  overflow-y: auto;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--panel);
  padding: 0;
  margin: 0;
  box-shadow: 0 4px 16px rgba(0,0,0,0.18);
}

#bible-nav-popover:not(:popover-open) { display: none; }

.nav-pop-inner  { padding: 0.65rem 0.75rem; }

.nav-pop-header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin-bottom: 0.5rem;
  font-size: 0.95rem;
}

.nav-pop-controls {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  margin-bottom: 0.55rem;
}

.nav-check-row {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.85rem;
  color: var(--fg);
  cursor: pointer;
}

.nav-check-row input {
  accent-color: #3b82f6;
}

.nav-goto-btn {
  display: inline-block;
  padding: 0.25rem 0.55rem;
  border: 1px solid var(--border);
  border-radius: 0.25rem;
  background: var(--bar);
  color: var(--fg);
  font: inherit;
  font-size: 0.85rem;
  text-decoration: none;
  font-weight: 600;
}

.nav-goto-btn:hover { background: var(--bg); }

.nav-remove-btn {
  align-self: flex-start;
  padding: 0.2rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.25rem;
  background: var(--bar);
  color: var(--fg);
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}

.nav-remove-btn:hover { background: var(--bg); }

.nav-book-grid  { display: flex; flex-direction: column; gap: 0.2rem; }

.nav-book-group {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem;
}

.nav-book-btn {
  padding: 0.18rem 0.4rem;
  border: 1px solid var(--border);
  border-radius: 0.22rem;
  background: var(--bar);
  color: var(--fg);
  font: inherit;
  font-size: 0.78rem;
  cursor: pointer;
  white-space: nowrap;
}

.nav-book-btn:hover { background: var(--bg); }

.nav-ch-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem;
}

.nav-ch-btn {
  display: inline-block;
  padding: 0.18rem 0.3rem;
  min-width: 1.8rem;
  text-align: center;
  border: 1px solid var(--border);
  border-radius: 0.22rem;
  background: var(--bar);
  color: var(--fg);
  font: inherit;
  font-size: 0.78rem;
  text-decoration: none;
}

.nav-ch-btn:hover { background: var(--bg); }

.nav-back-btn {
  border: none;
  background: none;
  font: inherit;
  font-size: 1rem;
  cursor: pointer;
  color: var(--muted);
  padding: 0 0.15rem;
  line-height: 1;
}

.nav-back-btn:hover { color: var(--fg); }

/* The current book and chapter in the picker */
.nav-book-btn--current, .nav-ch-btn--current {
  background: #d56f13;
  border-color: #d56f13;
  color: #fff;
  font-weight: 700;
}
`;
  function createBibleNavModule(delegator) {
    let bookmarks = [];
    let alphabetical = false;
    let activeSlot = "current";
    let navView = "books";
    let navSelectedBook = null;
    const disposers = [];
    function ensureNavDataLoaded() {
      if (loadNavData().books.length > 0) return;
      if (navDataLoading) return;
      navDataLoading = true;
      fetch("https://servewell.net/-/Genesis/1").then((res) => res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))).then((html) => {
        const loaded = loadNavDataFromHtml(html);
        if (loaded) {
          navData = loaded;
          renderTopbar();
          renderPopover();
        }
      }).catch(() => {
      }).finally(() => {
        navDataLoading = false;
      });
    }
    function getCurrentRef() {
      if (typeof window !== "undefined" && !isChapterRoute(window.location.pathname)) return null;
      const main = qs3("main.chapter-page");
      if (!main) return null;
      const book = main.dataset.book ?? "";
      const chapter = parseInt(main.dataset.chapter ?? "0", 10);
      return book && chapter ? { book, chapter } : null;
    }
    function getHighlightRef() {
      const current = getCurrentRef();
      if (current) return current;
      const quoted = /^([1-3]?[A-Za-z]+)(\d+):/.exec(document.querySelector(".note-context [data-id]")?.dataset.id ?? "");
      if (quoted) return { book: quoted[1], chapter: Number(quoted[2]) };
      const last = /^(\S+) (\d+)$/.exec(readPref(STORAGE_KEY_LAST));
      return last ? { book: last[1], chapter: Number(last[2]) } : null;
    }
    function loadStorage() {
      const raw = readPref(STORAGE_KEY_BOOKMARKS);
      try {
        bookmarks = !raw ? [] : raw.startsWith("[") ? JSON.parse(raw) : raw.split("|").map((each) => /^(\S+) (\d+)(?: (\S+))?(?: (\S+))?$/.exec(each)).filter((each) => each !== null).map(([, book, chapter, url, display]) => ({ book, chapter: Number(chapter), url, display }));
      } catch {
        bookmarks = [];
      }
      alphabetical = readPref(STORAGE_KEY_ALPHABETICAL) === "true";
      if (raw.startsWith("[") || bookmarks.some((ref) => !ref.url && getBook(ref.book))) saveBookmarks();
    }
    function saveBookmarks() {
      writePref(STORAGE_KEY_BOOKMARKS, bookmarks.map((ref) => {
        const book = getBook(ref.book);
        const url = book?.url ?? ref.url;
        const display = book?.displayAbbr ?? ref.display;
        return [ref.book, ref.chapter, ...url ? [url] : [], ...url && display && display !== ref.book ? [display] : []].join(" ");
      }).join("|"));
    }
    function saveAlphabetical() {
      writePref(STORAGE_KEY_ALPHABETICAL, String(alphabetical));
    }
    function refsEqual(a2, b) {
      return a2.book === b.book && a2.chapter === b.chapter;
    }
    function isCurrentBookmarked() {
      const cur = getCurrentRef();
      return !!cur && bookmarks.some((b) => refsEqual(b, cur));
    }
    function addCurrentBookmark() {
      const cur = getCurrentRef();
      if (cur && !isCurrentBookmarked()) {
        bookmarks.push(cur);
        saveBookmarks();
      }
    }
    function removeCurrentBookmark() {
      const cur = getCurrentRef();
      if (cur) {
        bookmarks = bookmarks.filter((b) => !refsEqual(b, cur));
        saveBookmarks();
      }
    }
    function removeBookmarkAt(idx) {
      bookmarks.splice(idx, 1);
      saveBookmarks();
    }
    function getBook(abbr) {
      return loadNavData().books.find((b) => b.abbr === abbr);
    }
    function refLabel(ref) {
      const book = getBook(ref.book);
      return `${book?.displayAbbr ?? ref.display ?? ref.book}\xA0${ref.chapter}`;
    }
    function refHref(ref) {
      const url = getBook(ref.book)?.url ?? ref.url;
      return url ? chapterUrl(url, ref.chapter) : "#";
    }
    function injectOnce2() {
      if (qs3("#bible-nav-btns")) return;
      if (!qs3("#bible-nav-style")) {
        const style = document.createElement("style");
        style.id = "bible-nav-style";
        style.textContent = CSS;
        document.head.appendChild(style);
      }
      const topbar = qs3("#app-shell-root .app-topbar");
      if (!topbar) return;
      const titleLink = topbar.querySelector(".app-topbar-home");
      const btns = document.createElement("div");
      btns.id = "bible-nav-btns";
      btns.addEventListener("wheel", (event) => {
        if (event.deltaY !== 0) {
          event.preventDefault();
          btns.scrollLeft += event.deltaY;
        }
      }, { passive: false });
      if (titleLink?.nextSibling) {
        topbar.insertBefore(btns, titleLink.nextSibling);
      } else {
        topbar.appendChild(btns);
      }
      const popover = document.createElement("div");
      popover.id = "bible-nav-popover";
      popover.setAttribute("popover", "");
      document.body.appendChild(popover);
    }
    function renderTopbar() {
      const container = qs3("#bible-nav-btns");
      if (!container) return;
      const cur = getCurrentRef();
      const chip = (ref, bmIdx, labelHtml) => `<span class="nav-ref-chip"><a class="nav-ref-btn nav-ref-btn--with-remove" href="${escHtml(refHref(ref))}">${labelHtml}</a><button type="button" class="nav-ref-chip-remove" aria-label="Remove bookmark ${escHtml(refLabel(ref))}" data-nav-remove-top-bookmark="${bmIdx}">&times;</button></span>`;
      if (!cur) {
        container.innerHTML = `<button type="button" class="nav-ref-btn" popovertarget="bible-nav-popover" data-nav-slot="current">Bible</button>` + bookmarks.map((ref, i) => chip(ref, i, `<span class="nav-radio nav-radio--enabled" aria-hidden="true">\u25CB</span>${escHtml(refLabel(ref))}`)).join("");
        return;
      }
      const slots = [
        { ref: cur, isCurrent: true, bmIdx: -1 },
        ...bookmarks.map((b, i) => ({ ref: b, isCurrent: false, bmIdx: i })).filter((s2) => !refsEqual(s2.ref, cur))
      ];
      const hasMultiple = slots.length > 1;
      container.innerHTML = slots.map(({ ref, isCurrent, bmIdx }) => {
        let radioClass;
        let radioSymbol;
        if (!hasMultiple) {
          radioClass = "nav-radio";
          radioSymbol = "\u25CF";
        } else if (isCurrent) {
          radioClass = "nav-radio nav-radio--enabled-selected";
          radioSymbol = "\u25CF";
        } else {
          radioClass = "nav-radio nav-radio--enabled";
          radioSymbol = "\u25CB";
        }
        const labelHtml = `<span class="${radioClass}" aria-hidden="true">${radioSymbol}</span>${escHtml(refLabel(ref))}`;
        if (!isCurrent) return chip(ref, bmIdx, labelHtml);
        const slotData = isCurrent ? "current" : String(bmIdx);
        return `<button type="button" class="nav-ref-btn" popovertarget="bible-nav-popover" data-nav-book="${escHtml(ref.book)}" data-nav-chapter="${ref.chapter}" data-nav-slot="${slotData}">${labelHtml}</button>`;
      }).join("");
    }
    function renderPopover() {
      const popover = qs3("#bible-nav-popover");
      if (!popover) return;
      popover.innerHTML = navView === "chapters" && navSelectedBook ? renderChaptersView(navSelectedBook) : renderBooksView();
    }
    function renderBooksView() {
      ensureNavDataLoaded();
      const isCurrentSlot = activeSlot === "current";
      const bmIdx = typeof activeSlot === "number" ? activeSlot : -1;
      const currentRef = getCurrentRef();
      const slotRef = isCurrentSlot ? currentRef : bookmarks[bmIdx] ?? null;
      const marked = (isCurrentSlot ? getHighlightRef() : slotRef)?.book;
      const bookButton = (b) => b.abbr === marked ? `<button type="button" class="nav-book-btn nav-book-btn--current" aria-current="true" data-nav-pick-book="${escHtml(b.abbr)}">${escHtml(b.displayAbbr)}</button>` : `<button type="button" class="nav-book-btn" data-nav-pick-book="${escHtml(b.abbr)}">${escHtml(b.displayAbbr)}</button>`;
      let topControls = "";
      if (isCurrentSlot && currentRef) {
        const checked = isCurrentBookmarked() ? " checked" : "";
        topControls = `<label class="nav-check-row"><input type="checkbox" id="nav-bookmark-chk"${checked}><span>Bookmark This Reference</span></label>`;
      } else if (slotRef) {
        const book = getBook(slotRef.book);
        const href = book ? escHtml(chapterUrl(book.url, slotRef.chapter)) : "#";
        topControls = `<a class="nav-goto-btn" href="${href}">Go\xA0to ${escHtml(refLabel(slotRef))}</a><button type="button" class="nav-remove-btn" id="nav-remove-bookmark">Remove This Bookmark</button>`;
      }
      const alphaChecked = alphabetical ? " checked" : "";
      const alphaControl = `<label class="nav-check-row"><input type="checkbox" id="nav-alpha-chk"${alphaChecked}><span>Alphabetical</span></label>`;
      const data = loadNavData();
      if (data.books.length === 0) {
        return `<div class="nav-pop-inner">
<div class="nav-pop-header"><strong>Select A Document</strong></div>
<div class="nav-pop-controls">${topControls}${alphaControl}</div>
<div class="nav-book-grid"><div class="nav-check-row">Loading references...</div></div>
</div>`;
      }
      let booksHtml;
      if (alphabetical) {
        const sorted = [...data.books].sort((a2, b) => a2.displayAbbr.localeCompare(b.displayAbbr));
        const btns = sorted.map(bookButton).join("");
        booksHtml = `<div class="nav-book-group">${btns}</div>`;
      } else {
        const bookMap = new Map(data.books.map((b) => [b.abbr, b]));
        booksHtml = data.sections.map((section) => {
          const btns = section.map((abbr) => {
            const b = bookMap.get(abbr);
            if (!b) return "";
            return bookButton(b);
          }).join("");
          return `<div class="nav-book-group">${btns}</div>`;
        }).join("");
      }
      return `<div class="nav-pop-inner">
<div class="nav-pop-header"><strong>Select A Document</strong></div>
<div class="nav-pop-controls">${topControls}${alphaControl}</div>
<div class="nav-book-grid">${booksHtml}</div>
</div>`;
    }
    function renderChaptersView(abbr) {
      const book = getBook(abbr);
      if (!book) return "";
      const marked = activeSlot === "current" ? getHighlightRef() : bookmarks[activeSlot] ?? null;
      const current = marked?.book === abbr ? marked.chapter : 0;
      const links = Array.from({ length: book.chapters }, (_, i) => i + 1).map((n2) => n2 === current ? `<a class="nav-ch-btn nav-ch-btn--current" aria-current="page" href="${escHtml(chapterUrl(book.url, n2))}">${n2}</a>` : `<a class="nav-ch-btn" href="${escHtml(chapterUrl(book.url, n2))}">${n2}</a>`).join("");
      return `<div class="nav-pop-inner">
<div class="nav-pop-header"><button type="button" class="nav-back-btn" id="nav-back" aria-label="Back to book list">&#8249;</button><strong>${escHtml(book.name)}</strong></div>
<div class="nav-ch-grid">${links}</div>
</div>`;
    }
    const module = {
      id: "bible-nav",
      label: "Bible Navigation",
      active: false,
      includeInMenu: false,
      activate() {
        if (module.active) return;
        module.active = true;
        loadStorage();
        const reading = getCurrentRef();
        if (reading) writePref(STORAGE_KEY_LAST, `${reading.book} ${reading.chapter}`);
        ensureNavDataLoaded();
        injectOnce2();
        renderTopbar();
        disposers.push(delegator.registerSublistener({
          eventName: "click",
          tagName: "BUTTON",
          selector: "button.nav-ref-btn",
          handle(el2) {
            const slot = el2.dataset.navSlot ?? "current";
            activeSlot = slot === "current" ? "current" : parseInt(slot, 10);
            navView = "books";
            navSelectedBook = null;
            renderPopover();
          }
        }));
        disposers.push(delegator.registerSublistener({
          eventName: "click",
          tagName: "BUTTON",
          selector: "button[data-nav-remove-top-bookmark]",
          handle(el2, event) {
            event.preventDefault();
            const idx = parseInt(el2.dataset.navRemoveTopBookmark ?? "-1", 10);
            if (idx < 0) return;
            removeBookmarkAt(idx);
            renderTopbar();
          }
        }));
        disposers.push(delegator.registerSublistener({
          eventName: "click",
          tagName: "BUTTON",
          selector: "button[data-nav-pick-book]",
          handle(el2) {
            navSelectedBook = el2.dataset.navPickBook ?? null;
            if (navSelectedBook) {
              navView = "chapters";
              renderPopover();
            }
          }
        }));
        disposers.push(delegator.registerSublistener({
          eventName: "click",
          tagName: "BUTTON",
          selector: "button#nav-back",
          handle() {
            navView = "books";
            navSelectedBook = null;
            renderPopover();
          }
        }));
        disposers.push(delegator.registerSublistener({
          eventName: "change",
          tagName: "INPUT",
          selector: "input#nav-bookmark-chk",
          handle(el2) {
            const input = el2;
            if (input.checked) {
              addCurrentBookmark();
            } else {
              removeCurrentBookmark();
            }
            renderTopbar();
            renderPopover();
          }
        }));
        disposers.push(delegator.registerSublistener({
          eventName: "click",
          tagName: "BUTTON",
          selector: "button#nav-remove-bookmark",
          handle() {
            if (typeof activeSlot === "number") removeBookmarkAt(activeSlot);
            qs3("#bible-nav-popover")?.hidePopover();
            activeSlot = "current";
            renderTopbar();
          }
        }));
        disposers.push(delegator.registerSublistener({
          eventName: "change",
          tagName: "INPUT",
          selector: "input#nav-alpha-chk",
          handle(el2) {
            alphabetical = el2.checked;
            saveAlphabetical();
            renderPopover();
          }
        }));
      },
      deactivate() {
        if (!module.active) return;
        module.active = false;
        while (disposers.length) disposers.pop()?.();
      }
    };
    return module;
  }

  // src/phasingScripts/phase2To3/notesClient.ts
  var isLocal = () => ["localhost", "127.0.0.1"].includes(location.hostname);
  var noteHref = (path) => `${isLocal() ? "/notes-preview" : "https://notes.servewell.net"}/${path}`;
  var draftHref = (slug) => siteHref(`/my/drafts/${slug}`);
  var NotesRequestError = class extends Error {
    constructor(message, status) {
      super(message);
      __publicField(this, "status", status);
    }
  };
  async function notesRequest(path, method = "GET", body) {
    let response;
    try {
      response = await fetch(siteHref(path), {
        method,
        credentials: "include",
        cache: "no-store",
        headers: { Accept: "application/json", ...method === "GET" ? {} : { "Content-Type": "application/json" } },
        ...method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }
      });
    } catch {
      throw new NotesRequestError("No connection. Your note has not been saved yet.", 0);
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new NotesRequestError(response.status === 401 ? "Sign in to add notes." : data.error?.message ?? "Something went wrong. Please try again.", response.status);
    return data;
  }
  async function loadPublished(page) {
    try {
      const response = await fetch(noteHref(`_index/${page}.json`));
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data.notes) ? data.notes : [];
    } catch {
      return [];
    }
  }
  function addTo(parent, ...children) {
    for (const child of children) parent.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  function el(tag, props = {}, ...children) {
    const element = Object.assign(document.createElement(tag), props);
    addTo(element, ...children);
    return element;
  }
  var tagText = (note) => [...note.tags, ...note.correction ? ["Correction"] : [], ...note.agreement ? ["Agreement"] : []].join(" \xB7 ");

  // src/phasingScripts/phase2To3/createBibleProgressModule.ts
  var API = "/api/my/bible-progress";
  var TRACKER = "/my/Bible-progress";
  var BOX = "input[data-progress-chapter]";
  var SignedOutError = class extends Error {
  };
  async function request(path, method, body) {
    const response = await fetch(path, {
      method,
      cache: "no-store",
      // A box may be checked just before going on to the next chapter.
      keepalive: method !== "GET",
      headers: { Accept: "application/json", ...body === void 0 ? {} : { "Content-Type": "application/json" } },
      ...body === void 0 ? {} : { body: JSON.stringify(body) }
    });
    if (response.status === 401) throw new SignedOutError();
    if (!response.ok) throw new Error(`Error code ${response.status}`);
    return await response.json();
  }
  function createBibleProgressModule(delegator) {
    const disposers = [];
    const boxes = /* @__PURE__ */ new Map();
    let saved = /* @__PURE__ */ new Set();
    let tracker = null;
    let userId = null;
    let changes = 0;
    const saving = /* @__PURE__ */ new Map();
    let clearing = Promise.resolve();
    function say(...message) {
      const status = document.querySelector("[data-progress-status]");
      status?.replaceChildren(...message);
    }
    function showCount() {
      if (!tracker) return;
      const count = Array.from(boxes.values()).filter((box) => box.checked).length;
      const text = tracker.querySelector("[data-progress-count]");
      if (text) text.textContent = String(count);
      const button = tracker.querySelector('[data-action="progress-clear"]');
      if (button) button.disabled = count === 0;
    }
    function showSaved() {
      boxes.forEach((box, chapter) => {
        if (!saving.has(chapter)) box.checked = saved.has(chapter);
      });
      showCount();
    }
    function explain(error) {
      if (!(error instanceof SignedOutError)) say("Your change could not be saved. Please try again.");
      else if (tracker) location.reload();
      else say(el("a", { href: TRACKER }, "Sign in"), " to keep track of the chapters you complete.");
    }
    function save(box) {
      const chapter = box.dataset.progressChapter;
      const completed = box.checked;
      changes += 1;
      say();
      showCount();
      const current = (saving.get(chapter) ?? clearing).then(async () => {
        try {
          await request(`${API}/${chapter}`, "PUT", { completed });
          if (completed) saved.add(chapter);
          else saved.delete(chapter);
        } catch (error) {
          explain(error);
        }
        if (saving.get(chapter) !== current) return;
        saving.delete(chapter);
        showSaved();
      });
      saving.set(chapter, current);
    }
    async function load() {
      const before = changes;
      try {
        const { chapters } = await request(API, "GET");
        if (before !== changes || saving.size) return;
        saved = new Set(chapters);
        showSaved();
      } catch (error) {
        if (error instanceof SignedOutError && tracker) location.reload();
      }
    }
    function confirmClear() {
      return new Promise((resolve) => {
        const cancel = el("button", { type: "button" }, "Cancel");
        const confirm2 = el("button", { type: "button" }, "Clear all");
        const dialog = el("dialog", {}, el("p", {}, "Clear all of your completed chapters? This can\u2019t be undone."), cancel, confirm2);
        dialog.setAttribute("aria-label", "Clear all completed chapters");
        let confirmed = false;
        cancel.addEventListener("click", () => dialog.close());
        confirm2.addEventListener("click", () => {
          confirmed = true;
          dialog.close();
        });
        dialog.addEventListener("close", () => {
          dialog.remove();
          resolve(confirmed);
        }, { once: true });
        tracker.appendChild(dialog);
        dialog.showModal();
        cancel.focus();
      });
    }
    async function clearAll() {
      if (!await confirmClear()) return;
      changes += 1;
      say("Clearing\u2026");
      const earlier = Array.from(saving.values());
      saving.clear();
      boxes.forEach((box) => {
        box.checked = false;
      });
      showCount();
      clearing = Promise.all([clearing, ...earlier]).then(async () => {
        try {
          await request(API, "DELETE");
          saved.clear();
          say("All chapters cleared.");
        } catch (error) {
          explain(error);
        }
        showSaved();
      });
    }
    function onAuth(event) {
      const detail = event.detail;
      if (detail?.status !== "confirmed") return;
      const next = detail.authenticated && detail.userId ? detail.userId : null;
      if (tracker) {
        if (next !== userId) location.reload();
        return;
      }
      if (next === userId) return;
      userId = next;
      changes += 1;
      saved.clear();
      showSaved();
      if (userId) void load();
    }
    const onReturn = () => {
      if (userId && document.visibilityState === "visible") void load();
    };
    const module = {
      id: "bible-progress",
      label: "Bible progress",
      includeInMenu: false,
      active: false,
      activate() {
        if (module.active) return;
        module.active = true;
        document.querySelectorAll(BOX).forEach((box) => boxes.set(box.dataset.progressChapter, box));
        if (!boxes.size) return;
        tracker = document.querySelector("main[data-bible-progress]");
        userId = tracker?.dataset.owner ?? null;
        boxes.forEach((box, chapter) => {
          if (box.defaultChecked) saved.add(chapter);
        });
        disposers.push(
          delegator.registerSublistener({ eventName: "change", tagName: "INPUT", selector: BOX, handle: (box) => save(box) }),
          delegator.registerSublistener({ eventName: "click", tagName: "BUTTON", selector: 'button[data-action="progress-clear"]', handle: () => void clearAll() })
        );
        window.addEventListener("servewell-auth-changed", onAuth);
        window.addEventListener("pageshow", onReturn);
        document.addEventListener("visibilitychange", onReturn);
        disposers.push(() => {
          window.removeEventListener("servewell-auth-changed", onAuth);
          window.removeEventListener("pageshow", onReturn);
          document.removeEventListener("visibilitychange", onReturn);
        });
      },
      deactivate() {
        disposers.splice(0).forEach((dispose) => dispose());
        boxes.clear();
        module.active = false;
      }
    };
    return module;
  }

  // src/phasingScripts/phase2To3/createVerseNumberPopoverModule.ts
  var STYLE_ID = "verse-number-popover-style";
  var POPOVER_ID = "verse-number-popover";
  var COPIED_POPOVER_ID = "verse-link-copied-popover";
  var CSS2 = `
#verse-number-popover,
#verse-link-copied-popover {
  position: fixed;
  margin: 0;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--panel);
  color: var(--fg);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.18);
}

#verse-number-popover {
  width: min(36rem, calc(100vw - 1.5rem));
  min-width: min(18rem, calc(100vw - 1.5rem));
  min-height: 12rem;
  max-width: calc(100vw - 1.5rem);
  max-height: calc(100vh - 1.5rem);
  padding: 0.8rem 1rem 0.9rem 0.9rem;
  resize: both;
  overflow: auto;
  z-index: 75;
}

#verse-number-popover:not(:popover-open),
#verse-link-copied-popover:not(:popover-open) {
  display: none;
}

.verse-number-popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.65rem;
  cursor: move;
  user-select: none;
}

.verse-number-popover-title {
  font-size: 0.98rem;
  font-weight: 700;
}

.verse-number-popover-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.65rem;
}

.verse-number-popover-link-btn {
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bar);
  color: var(--fg);
  padding: 0.35rem 0.72rem;
  cursor: pointer;
}

.verse-number-popover-link-btn:hover {
  background: var(--bg);
}

.verse-number-popover-body {
  margin: 0;
  color: var(--muted);
  font-size: 0.92rem;
  line-height: 1.45;
}

.verse-number-popover-content {
  max-height: min(64vh, 34rem);
  overflow-y: auto;
  overflow-x: hidden;
  padding-right: 0.45rem;
}

#verse-link-copied-popover {
  padding: 0.35rem 0.6rem;
  border-radius: 999px;
  font-size: 0.82rem;
  font-weight: 600;
  z-index: 76;
}
`;
  function qs4(selector) {
    return document.querySelector(selector);
  }
  function escHtml2(s2) {
    return s2.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function createVerseNumberPopoverModule(delegator) {
    let activeVerseLink = "";
    let activeVerseButton = null;
    let manualPopoverPosition = null;
    let copyToastTimer = 0;
    const disposers = [];
    function injectOnce2() {
      if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = CSS2;
        document.head.appendChild(style);
      }
      if (!qs4(`#${POPOVER_ID}`)) {
        const popover = document.createElement("div");
        popover.id = POPOVER_ID;
        popover.setAttribute("popover", "auto");
        document.body.appendChild(popover);
      }
      if (!qs4(`#${COPIED_POPOVER_ID}`)) {
        const copiedPopover = document.createElement("div");
        copiedPopover.id = COPIED_POPOVER_ID;
        copiedPopover.setAttribute("popover", "manual");
        copiedPopover.textContent = "link copied";
        document.body.appendChild(copiedPopover);
      }
    }
    function getVerseContext(button) {
      const row = button.closest(".snippet-row");
      const main = qs4("main.chapter-page");
      let verse = row?.id || button.textContent?.trim() || "";
      const book = main?.dataset.book || "";
      let chapter = main?.dataset.chapter || "";
      if (!verse) return null;
      const url = new URL(window.location.href);
      const nearby = /^(prev|next)-/.exec(verse);
      const place = /(\d+):(\d+)$/.exec(row?.dataset.verse ?? "");
      if (nearby && place) {
        [, chapter, verse] = place;
        const chapterLink = qs4(`a.chapter-nav-${nearby[1]}-link`);
        if (chapterLink) url.href = chapterLink.href;
      }
      url.hash = verse;
      return {
        verse,
        book,
        chapter,
        title: book && chapter ? `${book} ${chapter}:${verse}` : `Verse ${verse}`,
        link: url.toString()
      };
    }
    function positionPopover(popover, anchor, preferAbove = false) {
      const margin = 12;
      const rect = anchor.getBoundingClientRect();
      const popRect = popover.getBoundingClientRect();
      let left = preferAbove ? rect.left + rect.width / 2 - popRect.width / 2 : rect.left;
      if (left + popRect.width > window.innerWidth - margin) {
        left = window.innerWidth - popRect.width - margin;
      }
      if (left < margin) left = margin;
      let top = preferAbove ? rect.top - popRect.height - 8 : rect.bottom + 8;
      if (!preferAbove && top + popRect.height > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - popRect.height - 8);
      }
      if (preferAbove && top < margin) {
        top = Math.min(window.innerHeight - popRect.height - margin, rect.bottom + 8);
      }
      popover.style.left = `${Math.round(left)}px`;
      popover.style.top = `${Math.round(top)}px`;
    }
    function positionVersePopover(popover, anchor) {
      if (manualPopoverPosition) {
        popover.style.left = `${Math.round(manualPopoverPosition.left)}px`;
        popover.style.top = `${Math.round(manualPopoverPosition.top)}px`;
        return;
      }
      positionPopover(popover, anchor);
    }
    function hideCopyToast() {
      window.clearTimeout(copyToastTimer);
      const copiedPopover = qs4(`#${COPIED_POPOVER_ID}`);
      if (copiedPopover?.matches(":popover-open")) {
        copiedPopover.hidePopover();
      }
    }
    async function copyText(text) {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return;
        } catch {
        }
      }
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.top = "-999px";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);
      const copied = document.execCommand("copy");
      textarea.remove();
      if (!copied) throw new Error("Copy failed");
    }
    function showCopyToast(anchor, message = "link copied") {
      const copiedPopover = qs4(`#${COPIED_POPOVER_ID}`);
      if (!copiedPopover) return;
      copiedPopover.textContent = message;
      if (copiedPopover.matches(":popover-open")) {
        copiedPopover.hidePopover();
      }
      copiedPopover.showPopover();
      positionPopover(copiedPopover, anchor, true);
      window.clearTimeout(copyToastTimer);
      copyToastTimer = window.setTimeout(() => {
        if (copiedPopover.matches(":popover-open")) {
          copiedPopover.hidePopover();
        }
      }, 1200);
    }
    function renderVersePopover(button) {
      const popover = qs4(`#${POPOVER_ID}`);
      if (!popover) return;
      const context = getVerseContext(button);
      if (!context) return;
      if (popover.matches(":popover-open") && activeVerseLink === context.link) {
        popover.hidePopover();
        activeVerseButton = null;
        return;
      }
      activeVerseLink = context.link;
      activeVerseButton = button;
      popover.innerHTML = `<div class="verse-number-popover-header"><div class="verse-number-popover-title">${escHtml2(context.title)}</div></div><div class="verse-number-popover-actions"><button type="button" class="verse-number-popover-link-btn" data-verse-copy-link="${escHtml2(context.link)}">Link</button></div>`;
      if (popover.matches(":popover-open")) {
        popover.hidePopover();
      }
      popover.showPopover();
      positionVersePopover(popover, button);
    }
    return {
      id: "verse-number-popover",
      label: "Verse Number Popover",
      active: false,
      includeInMenu: false,
      activate() {
        if (this.active) return;
        this.active = true;
        injectOnce2();
        disposers.push(
          delegator.registerSublistener({
            eventName: "mousedown",
            tagName: "DIV",
            selector: ".verse-number-popover-header",
            handle(header, event) {
              const mouseEvent = event;
              const popover = header.closest(`#${POPOVER_ID}`);
              if (!popover || !popover.matches(":popover-open")) return;
              const rect = popover.getBoundingClientRect();
              const offsetX = mouseEvent.clientX - rect.left;
              const offsetY = mouseEvent.clientY - rect.top;
              mouseEvent.preventDefault();
              const onMove = (moveEvent) => {
                const margin = 10;
                const maxLeft = Math.max(margin, window.innerWidth - popover.offsetWidth - margin);
                const maxTop = Math.max(margin, window.innerHeight - popover.offsetHeight - margin);
                const left = Math.min(maxLeft, Math.max(margin, moveEvent.clientX - offsetX));
                const top = Math.min(maxTop, Math.max(margin, moveEvent.clientY - offsetY));
                manualPopoverPosition = { left, top };
                popover.style.left = `${Math.round(left)}px`;
                popover.style.top = `${Math.round(top)}px`;
              };
              const onUp = () => {
                window.removeEventListener("mousemove", onMove);
                window.removeEventListener("mouseup", onUp);
              };
              window.addEventListener("mousemove", onMove);
              window.addEventListener("mouseup", onUp);
            }
          })
        );
        disposers.push(
          delegator.registerSublistener({
            eventName: "click",
            tagName: "BUTTON",
            selector: "button.verse-num",
            handle(button, event) {
              event.preventDefault();
              manualPopoverPosition = null;
              renderVersePopover(button);
            }
          })
        );
        disposers.push(
          delegator.registerSublistener({
            eventName: "click",
            tagName: "BUTTON",
            selector: "button[data-verse-copy-link]",
            handle(button, event) {
              event.preventDefault();
              const link = button.dataset.verseCopyLink || "";
              if (!link) return;
              copyText(link).then(() => showCopyToast(button, "link copied")).catch(() => showCopyToast(button, "copy failed"));
            }
          })
        );
      },
      deactivate() {
        this.active = false;
        while (disposers.length) {
          const dispose = disposers.pop();
          dispose?.();
        }
        hideCopyToast();
        const popover = qs4(`#${POPOVER_ID}`);
        if (popover?.matches(":popover-open")) {
          popover.hidePopover();
        }
        activeVerseLink = "";
        activeVerseButton = null;
        manualPopoverPosition = null;
      }
    };
  }

  // src/phasingScripts/phase2To3/createDeveloperRoleModule.ts
  function createDeveloperRoleModule() {
    return {
      id: "developer-role",
      label: "Developer role",
      active: false,
      includeInMenu: true,
      available: false,
      activate() {
        if (this.active) return;
        this.active = true;
        document.documentElement.dataset.developerMode = "1";
        window.dispatchEvent(new CustomEvent("servewell-developer-mode-changed", {
          detail: { enabled: true }
        }));
      },
      deactivate() {
        if (!this.active) return;
        this.active = false;
        delete document.documentElement.dataset.developerMode;
        window.dispatchEvent(new CustomEvent("servewell-developer-mode-changed", {
          detail: { enabled: false }
        }));
      }
    };
  }

  // src/phasingScripts/phase2To3/createModeratorRoleModule.ts
  function createModeratorRoleModule() {
    return {
      id: "moderator-role",
      label: "Moderator role",
      active: false,
      defaultActive: true,
      includeInMenu: true,
      available: false,
      activate() {
        if (this.active) return;
        this.active = true;
        document.documentElement.dataset.moderatorMode = "1";
        window.dispatchEvent(new CustomEvent("servewell-moderator-mode-changed", {
          detail: { enabled: true }
        }));
      },
      deactivate() {
        if (!this.active) return;
        this.active = false;
        delete document.documentElement.dataset.moderatorMode;
        window.dispatchEvent(new CustomEvent("servewell-moderator-mode-changed", {
          detail: { enabled: false }
        }));
      }
    };
  }

  // src/phasingScripts/phase2To3/createDevTimeModule.ts
  function qs5(selector) {
    return document.querySelector(selector);
  }
  function escHtml3(value) {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function isVisible(el2) {
    const rect = el2.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function toHoursMinutes(totalMinutes) {
    const normalized = Math.max(0, Math.round(totalMinutes));
    return {
      hours: Math.floor(normalized / 60),
      minutes: normalized % 60
    };
  }
  function rowToText(hours, minutes) {
    return `${hours}h ${minutes}m`;
  }
  function formatSummaryCell(minutes) {
    const hm = toHoursMinutes(minutes);
    return rowToText(hm.hours, hm.minutes);
  }
  function createDevTimeModule() {
    let active = false;
    let needsCache = [];
    let trackerSessionId = "";
    let running = false;
    let segments = [];
    let workType = "dev";
    let needId = "";
    let saving = false;
    const disposers = [];
    function ensureUi() {
      if (!document.getElementById("dev-time-style")) {
        const style = document.createElement("style");
        style.id = "dev-time-style";
        style.textContent = `
#app-shell-root .dev-time-btn {
  color: var(--fg);
  font-size: 0.82rem;
  padding: 0.28rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--panel);
  cursor: pointer;
}

#app-shell-root .dev-time-btn:hover {
  background: var(--bg);
}

#app-shell-root .dev-time-popover {
  position: fixed;
  top: 60px;
  right: 0.75rem;
  width: min(96vw, 430px);
  max-height: calc(100dvh - 80px);
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 0.6rem;
  padding: 0.75rem;
  background: var(--panel);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.18);
  z-index: 90;
}

#app-shell-root .dev-time-popover[hidden] {
  display: none;
}

#app-shell-root .dev-time-row {
  display: grid;
  grid-template-columns: 6.5rem 1fr;
  align-items: center;
  gap: 0.45rem;
  margin-bottom: 0.55rem;
}

#app-shell-root .dev-time-row label {
  font-size: 0.86rem;
  color: var(--fg);
}

#app-shell-root .dev-time-row select,
#app-shell-root .dev-time-duration input {
  color: var(--fg);
  border: 1px solid var(--border);
  border-radius: 0.4rem;
  background: var(--bg);
  padding: 0.42rem 0.5rem;
}

#app-shell-root .dev-time-actions {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  margin: 0.5rem 0;
}

#app-shell-root .dev-time-actions button,
#app-shell-root .dev-time-save {
  color: var(--fg);
  border: 1px solid var(--border);
  border-radius: 0.4rem;
  background: var(--bar);
  padding: 0.35rem 0.55rem;
  cursor: pointer;
}

#app-shell-root .dev-time-actions button:hover,
#app-shell-root .dev-time-save:hover {
  background: var(--bg);
}

#app-shell-root .dev-time-duration {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.6rem;
  margin-bottom: 0.6rem;
}

#app-shell-root .dev-time-duration label {
  font-size: 0.82rem;
  color: var(--muted);
  display: flex;
  flex-direction: column;
  gap: 0.28rem;
}

#app-shell-root .dev-time-summary {
  margin-top: 0.75rem;
  border-top: 1px solid var(--border);
  padding-top: 0.65rem;
}

#app-shell-root .dev-time-summary table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8rem;
}

#app-shell-root .dev-time-summary th,
#app-shell-root .dev-time-summary td {
  text-align: left;
  border-bottom: 1px solid var(--border);
  padding: 0.28rem 0.3rem;
}

#app-shell-root .dev-time-message {
  color: var(--muted);
  font-size: 0.8rem;
  margin-top: 0.35rem;
}

#app-shell-root .dev-time-message[data-tone='error'] {
  color: #9a3f00;
}
`;
        document.head.appendChild(style);
      }
      const topbar = qs5("#app-shell-root .app-topbar");
      if (topbar && !qs5("#dev-time-btn")) {
        const spacer = topbar.querySelector(".app-spacer");
        const button = document.createElement("button");
        button.type = "button";
        button.id = "dev-time-btn";
        button.className = "dev-time-btn";
        button.textContent = "time";
        if (spacer?.parentElement === topbar) {
          topbar.insertBefore(button, spacer);
        } else {
          topbar.appendChild(button);
        }
      }
      if (!qs5("#dev-time-popover")) {
        const pop = document.createElement("div");
        pop.id = "dev-time-popover";
        pop.className = "dev-time-popover";
        pop.hidden = true;
        pop.innerHTML = `
<div class="dev-time-row">
  <label for="dev-time-work-type">Work Type</label>
  <select id="dev-time-work-type">
    <option value="dev" selected>Dev (Development)</option>
    <option value="adm">Adm (Administration)</option>
    <option value="copy">Copy (Content creation)</option>
  </select>
</div>
<div class="dev-time-row">
  <label for="dev-time-need">Need</label>
  <select id="dev-time-need"></select>
</div>
<div class="dev-time-actions">
  <button type="button" id="dev-time-playpause" aria-label="Start timer">\u25B6</button>
  <button type="button" id="dev-time-stop" aria-label="Stop timer">\u25A0</button>
</div>
<div class="dev-time-duration" id="dev-time-duration" hidden>
  <label>Hours
    <input type="number" id="dev-time-hours" min="0" step="1" value="0">
  </label>
  <label>Minutes
    <input type="number" id="dev-time-minutes" min="0" max="59" step="1" value="0">
  </label>
</div>
<div id="dev-time-save-row" hidden style="display:flex;gap:0.45rem;">
  <button type="button" class="dev-time-save" id="dev-time-save">Save</button>
  <button type="button" class="dev-time-save" id="dev-time-cancel">Cancel</button>
</div>
<div class="dev-time-message" id="dev-time-message" hidden></div>
<div class="dev-time-summary">
  <table>
    <thead>
      <tr><th>Range</th><th>Dev</th><th>Adm</th><th>Copy</th><th>Total</th></tr>
    </thead>
    <tbody>
      <tr><td>Past 7 days</td><td id="dev-time-sum-7-dev">-</td><td id="dev-time-sum-7-adm">-</td><td id="dev-time-sum-7-copy">-</td><td id="dev-time-sum-7-total">-</td></tr>
      <tr><td>This week</td><td id="dev-time-sum-this-dev">-</td><td id="dev-time-sum-this-adm">-</td><td id="dev-time-sum-this-copy">-</td><td id="dev-time-sum-this-total">-</td></tr>
      <tr><td>Previous week</td><td id="dev-time-sum-prev-dev">-</td><td id="dev-time-sum-prev-adm">-</td><td id="dev-time-sum-prev-copy">-</td><td id="dev-time-sum-prev-total">-</td></tr>
    </tbody>
  </table>
</div>`;
        const shellRoot = document.getElementById("app-shell-root");
        (shellRoot || document.body).appendChild(pop);
      }
    }
    function setMessage(message, tone = "info") {
      const el2 = qs5("#dev-time-message");
      if (!el2) return;
      if (!message) {
        el2.hidden = true;
        el2.textContent = "";
        delete el2.dataset.tone;
        return;
      }
      el2.hidden = false;
      el2.textContent = message;
      el2.dataset.tone = tone;
    }
    function setRunningUi(value) {
      const playPause = qs5("#dev-time-playpause");
      if (!playPause) return;
      playPause.textContent = value ? "\u23F8" : "\u25B6";
      playPause.setAttribute("aria-label", value ? "Pause timer" : "Start timer");
    }
    function getNeedSelect() {
      const el2 = qs5("#dev-time-need");
      return el2 instanceof HTMLSelectElement ? el2 : null;
    }
    function getWorkTypeSelect() {
      const el2 = qs5("#dev-time-work-type");
      return el2 instanceof HTMLSelectElement ? el2 : null;
    }
    function setDurationInputs(totalMinutes) {
      const hm = toHoursMinutes(totalMinutes);
      const h = qs5("#dev-time-hours");
      const m = qs5("#dev-time-minutes");
      if (h) h.value = String(hm.hours);
      if (m) m.value = String(hm.minutes);
    }
    function getDurationMinutesFromInputs() {
      const h = Math.max(0, Math.floor(Number(qs5("#dev-time-hours")?.value || 0)));
      const mRaw = Math.floor(Number(qs5("#dev-time-minutes")?.value || 0));
      const m = Math.max(0, Math.min(59, mRaw));
      const mInput = qs5("#dev-time-minutes");
      if (mInput) mInput.value = String(m);
      return h * 60 + m;
    }
    function showStopControls(show2) {
      const duration = qs5("#dev-time-duration");
      const saveRow = qs5("#dev-time-save-row");
      if (duration) duration.hidden = !show2;
      if (saveRow) saveRow.hidden = !show2;
    }
    function getTotalMinutesFromSegments() {
      let totalMs = 0;
      for (const segment of segments) {
        if (typeof segment.stop !== "number") continue;
        totalMs += Math.max(0, segment.stop - segment.start);
      }
      return Math.round(totalMs / 6e4);
    }
    function getSessionBounds() {
      if (segments.length === 0) return null;
      const starts = segments.map((s2) => s2.start);
      const stops = segments.map((s2) => s2.stop).filter((value) => typeof value === "number");
      if (starts.length === 0 || stops.length === 0) return null;
      return {
        startTime: Math.min(...starts),
        endTime: Math.max(...stops)
      };
    }
    async function fetchJson(url, init) {
      const response = await fetch(url, init);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || `Request failed: ${response.status}`);
      }
      return data;
    }
    async function loadNeedOptions() {
      const payload = await fetchJson("/api/dev/time/needs");
      needsCache = Array.isArray(payload.needs) ? payload.needs : [];
      const select = getNeedSelect();
      if (!select) return;
      const previous = needId;
      select.innerHTML = '<option value=""></option>' + needsCache.map((need) => `<option value="${escHtml3(need.id)}">${escHtml3(need.label)}</option>`).join("");
      const next = needsCache.some((need) => need.id === previous) ? previous : "";
      select.value = next;
      needId = next;
    }
    async function loadSummary() {
      const tzOffsetMinutes = (/* @__PURE__ */ new Date()).getTimezoneOffset();
      const payload = await fetchJson(`/api/dev/time/summary?tzOffsetMinutes=${encodeURIComponent(String(tzOffsetMinutes))}`);
      const summary = payload.summary;
      const map = [
        ["#dev-time-sum-7-dev", summary.pastSevenDays.dev],
        ["#dev-time-sum-7-adm", summary.pastSevenDays.adm],
        ["#dev-time-sum-7-copy", summary.pastSevenDays.copy],
        ["#dev-time-sum-7-total", summary.pastSevenDays.dev + summary.pastSevenDays.adm + summary.pastSevenDays.copy],
        ["#dev-time-sum-this-dev", summary.thisWeek.dev],
        ["#dev-time-sum-this-adm", summary.thisWeek.adm],
        ["#dev-time-sum-this-copy", summary.thisWeek.copy],
        ["#dev-time-sum-this-total", summary.thisWeek.dev + summary.thisWeek.adm + summary.thisWeek.copy],
        ["#dev-time-sum-prev-dev", summary.previousWeek.dev],
        ["#dev-time-sum-prev-adm", summary.previousWeek.adm],
        ["#dev-time-sum-prev-copy", summary.previousWeek.copy],
        ["#dev-time-sum-prev-total", summary.previousWeek.dev + summary.previousWeek.adm + summary.previousWeek.copy]
      ];
      for (const [selector, value] of map) {
        const cell = qs5(selector);
        if (cell) cell.textContent = formatSummaryCell(value);
      }
    }
    async function persistEvent(eventType, eventAt) {
      await fetchJson("/api/dev/time/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          trackerSessionId,
          eventType,
          workType,
          needId,
          eventAt
        })
      });
    }
    async function onPlayPause() {
      const now = Date.now();
      if (!running) {
        if (!trackerSessionId) trackerSessionId = crypto.randomUUID();
        await persistEvent("start", now);
        segments.push({ start: now });
        running = true;
        setRunningUi(true);
        setMessage("Timer running.");
        return;
      }
      const openSegment = segments[segments.length - 1];
      if (openSegment && typeof openSegment.stop !== "number") {
        await persistEvent("pause", now);
        openSegment.stop = now;
      }
      running = false;
      setRunningUi(false);
      setMessage("Timer paused.");
    }
    async function onStop() {
      if (!trackerSessionId || segments.length === 0) {
        setMessage("Start the timer before stopping.", "error");
        return;
      }
      const now = Date.now();
      if (running) {
        const openSegment = segments[segments.length - 1];
        if (openSegment && typeof openSegment.stop !== "number") {
          await persistEvent("stop", now);
          openSegment.stop = now;
        }
      }
      running = false;
      setRunningUi(false);
      const totalMinutes = getTotalMinutesFromSegments();
      setDurationInputs(totalMinutes);
      showStopControls(true);
      setMessage("Adjust duration if needed, then Save.");
    }
    function onCancel() {
      trackerSessionId = "";
      segments = [];
      running = false;
      setRunningUi(false);
      setDurationInputs(0);
      showStopControls(false);
      setMessage("");
    }
    async function onSave() {
      if (saving) return;
      const bounds = getSessionBounds();
      if (!bounds) {
        setMessage("No completed timer segments to save.", "error");
        return;
      }
      const durationMinutes = getDurationMinutesFromInputs();
      saving = true;
      try {
        await fetchJson("/api/dev/time/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            trackerSessionId,
            workType,
            needId,
            startTime: bounds.startTime,
            endTime: bounds.endTime,
            durationMinutes
          })
        });
        setMessage(durationMinutes === 0 ? "Reset." : "Saved.");
        trackerSessionId = "";
        segments = [];
        setDurationInputs(0);
        showStopControls(false);
        if (durationMinutes > 0) await loadSummary();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Could not save time entry";
        setMessage(message, "error");
      } finally {
        saving = false;
      }
    }
    async function openPopover() {
      const popover = qs5("#dev-time-popover");
      if (!popover) return;
      popover.hidden = false;
      const btn = qs5("#dev-time-btn");
      if (btn && isVisible(btn)) {
        const rect = btn.getBoundingClientRect();
        const left = Math.max(8, Math.min(window.innerWidth - 440, rect.right - 430));
        popover.style.left = `${Math.round(left)}px`;
        popover.style.right = "auto";
        popover.style.top = `${Math.round(rect.bottom + 8)}px`;
      }
      const work = getWorkTypeSelect();
      if (work) work.value = workType;
      await loadNeedOptions();
      await loadSummary();
    }
    function closePopover() {
      const popover = qs5("#dev-time-popover");
      if (!popover) return;
      popover.hidden = true;
    }
    function wireListeners() {
      const onDocClick = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        const button = qs5("#dev-time-btn");
        const popover = qs5("#dev-time-popover");
        if (!button || !popover) return;
        if (target === button || target.closest("#dev-time-btn")) {
          if (popover.hidden) {
            void openPopover();
          } else {
            closePopover();
          }
          return;
        }
        if (!target.closest("#dev-time-popover")) {
          closePopover();
        }
      };
      const onWorkTypeChange = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLSelectElement)) return;
        if (target.id !== "dev-time-work-type") return;
        const next = target.value;
        if (next === "dev" || next === "adm" || next === "copy") {
          workType = next;
        }
      };
      const onNeedChange = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLSelectElement)) return;
        if (target.id !== "dev-time-need") return;
        needId = target.value;
      };
      const onActionClick = (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        if (target.id === "dev-time-playpause") {
          event.preventDefault();
          void onPlayPause();
        }
        if (target.id === "dev-time-stop") {
          event.preventDefault();
          void onStop();
        }
        if (target.id === "dev-time-save") {
          event.preventDefault();
          void onSave();
        }
        if (target.id === "dev-time-cancel") {
          event.preventDefault();
          onCancel();
        }
      };
      const onEscape = (event) => {
        const keyboard = event;
        if (keyboard.key === "Escape") closePopover();
      };
      document.addEventListener("click", onDocClick);
      document.addEventListener("change", onWorkTypeChange);
      document.addEventListener("change", onNeedChange);
      document.addEventListener("click", onActionClick);
      document.addEventListener("keydown", onEscape);
      disposers.push(() => document.removeEventListener("click", onDocClick));
      disposers.push(() => document.removeEventListener("change", onWorkTypeChange));
      disposers.push(() => document.removeEventListener("change", onNeedChange));
      disposers.push(() => document.removeEventListener("click", onActionClick));
      disposers.push(() => document.removeEventListener("keydown", onEscape));
    }
    function removeUi() {
      closePopover();
      qs5("#dev-time-btn")?.remove();
      qs5("#dev-time-popover")?.remove();
    }
    return {
      id: "dev-time",
      label: "Developer time",
      active,
      includeInMenu: false,
      available: false,
      activate() {
        if (this.active) return;
        this.active = true;
        ensureUi();
        setRunningUi(false);
        showStopControls(false);
        wireListeners();
      },
      deactivate() {
        if (!this.active) return;
        this.active = false;
        while (disposers.length) {
          const dispose = disposers.pop();
          dispose?.();
        }
        removeUi();
        running = false;
        saving = false;
        trackerSessionId = "";
        segments = [];
        needId = "";
        workType = "dev";
      }
    };
  }

  // src/phasingScripts/phase2To3/createInterlinearModules.ts
  var INTERLINEAR_COLORS = [
    "rgba(220,  60,  60, 0.28)",
    // red
    "rgba(225, 140,  30, 0.30)",
    // orange
    "rgba(195, 175,  10, 0.38)",
    // yellow
    "rgba( 40, 170,  70, 0.28)",
    // green
    "rgba( 20, 180, 165, 0.28)",
    // teal
    "rgba( 55, 130, 240, 0.30)",
    // blue
    "rgba(145,  65, 240, 0.28)",
    // purple
    "rgba(225,  50, 175, 0.28)",
    // pink
    "rgba(155,  95,  35, 0.32)",
    // brown
    "rgba(120, 185,  20, 0.32)"
    // lime
  ];
  var shown = { transliteration: false, alternates: false };
  var STYLE_ID2 = "interlinear-style";
  function decodePart(s2) {
    try {
      return decodeURIComponent(s2);
    } catch {
      return s2;
    }
  }
  function parseDataM(raw) {
    const result = {};
    for (const pair of raw.split("&")) {
      if (!pair) continue;
      const sep = pair.indexOf("=");
      if (sep < 0) continue;
      result[decodePart(pair.slice(0, sep))] = decodePart(pair.slice(sep + 1));
    }
    return result;
  }
  function removeInterlinear() {
    document.querySelectorAll(".word-interlinear").forEach((el2) => el2.remove());
  }
  function refreshInterlinear() {
    if (shown.transliteration || shown.alternates) applyInterlinear();
  }
  function applyInterlinear() {
    removeInterlinear();
    document.documentElement.classList.toggle("show-interlinear", shown.transliteration || shown.alternates);
    if (!shown.transliteration && !shown.alternates) return;
    ensureStyle();
    document.querySelectorAll(".snippet-row").forEach((snippetRow) => {
      const colorMap = /* @__PURE__ */ new Map();
      snippetRow.querySelectorAll(".literal-pane .word-token").forEach((btn) => {
        const mid = parseDataM(btn.dataset.m ?? "")["mid"];
        if (mid && !colorMap.has(mid)) colorMap.set(mid, INTERLINEAR_COLORS[colorMap.size % INTERLINEAR_COLORS.length]);
      });
      snippetRow.querySelectorAll(".word-token").forEach((btn) => {
        const wrap = btn.parentElement;
        if (!wrap) return;
        const meta = parseDataM(btn.dataset.m ?? "");
        const color = colorMap.get(meta["mid"] ?? "");
        const isLiteral = btn.closest(".literal-pane") !== null;
        const parts = [
          ["word-alternate", shown.alternates && !isLiteral ? btn.dataset.alt : void 0],
          ["word-translit", shown.transliteration || isLiteral ? meta["tr"] : void 0]
        ];
        const texts = parts.filter(([, text]) => text);
        const notes = btn.dataset.notes;
        if (!color && !texts.length && !notes) return;
        const area = document.createElement("span");
        area.className = "word-interlinear";
        if (color) area.style.background = color;
        if (!texts.length && !notes) area.textContent = "\xA0";
        if (notes) {
          const [published, own] = notes.split("+");
          const count = document.createElement("span");
          count.className = "word-note-count";
          count.textContent = published;
          if (own) {
            const mine = document.createElement("span");
            mine.className = "own";
            mine.textContent = ` + ${own}`;
            count.appendChild(mine);
          }
          area.appendChild(count);
        }
        for (const [className, text] of texts) {
          if (area.childNodes.length) area.append(" | ");
          const part = document.createElement("span");
          part.className = className;
          part.textContent = text;
          area.appendChild(part);
        }
        area.addEventListener("click", () => btn.click());
        wrap.appendChild(area);
      });
    });
  }
  function ensureStyle() {
    if (document.getElementById(STYLE_ID2)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID2;
    style.textContent = `
/* Transliteration and Alternate words interlinear */
.show-interlinear .word-wrap {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  vertical-align: top;
  gap: 2px;
}
.word-interlinear {
  font-size: 0.65em;
  color: var(--muted);
  border-radius: 3px;
  padding: 0 4px 1px;
  line-height: 1.4;
  white-space: nowrap;
  display: block;
  min-width: 1.5em;
  text-align: center;
  cursor: pointer;
  user-select: none;
}
.word-alternate {
  font-style: italic;
}
`;
    document.head.appendChild(style);
  }
  function interlinearModule(part, module) {
    return {
      ...module,
      active: false,
      defaultActive: true,
      includeInMenu: true,
      activate() {
        this.active = shown[part] = true;
        applyInterlinear();
      },
      deactivate() {
        this.active = shown[part] = false;
        applyInterlinear();
      }
    };
  }
  function createTransliterationModule() {
    return interlinearModule("transliteration", { id: "transliteration", label: "Transliteration interlinear", infoHref: "/features#need-interlinear" });
  }
  function createAlternateWordsModule() {
    return interlinearModule("alternates", { id: "alternate-words", label: "Alternate words interlinear", infoHref: "/features#need-alternate-words" });
  }

  // src/phasingScripts/phase2To3/reverentCapitalsText.ts
  var REVERENT_CAPITALS_EVENT = "servewell-reverent-capitals-changed";
  var REVERENT_CAPITALS_CLASS = "reverent-capitals";
  function withReverentCapitals(trad, positions, on) {
    if (on || !positions?.length || !trad) return trad;
    const words = trad.split(" ");
    for (const position of positions) {
      const word = words[position];
      if (word) words[position] = word.replace(/[A-Z]/, (letter) => letter.toLowerCase());
    }
    return words.join(" ");
  }
  function reverentCapitalsOn() {
    return typeof document !== "undefined" && document.documentElement.classList.contains(REVERENT_CAPITALS_CLASS);
  }

  // src/phasingScripts/phase2To3/createReverentCapitalsModule.ts
  function set(on) {
    document.documentElement.classList.toggle(REVERENT_CAPITALS_CLASS, on);
    window.dispatchEvent(new CustomEvent(REVERENT_CAPITALS_EVENT, { detail: { on } }));
  }
  function createReverentCapitalsModule() {
    return {
      id: "reverent-capitals",
      label: "Reverential capitalization",
      infoHref: "/features#need-reverent-capitals",
      active: false,
      includeInMenu: true,
      activate() {
        this.active = true;
        set(true);
      },
      deactivate() {
        this.active = false;
        set(false);
      }
    };
  }

  // src/phasingScripts/phase2To3/createSelectionControlModule.ts
  var STYLE_ID3 = "selection-control-style";
  function getChapterPage() {
    return document.querySelector("main.chapter-page");
  }
  function asElement(node) {
    if (!node) return null;
    if (node instanceof Element) return node;
    return node.parentElement;
  }
  function getPaneKindFromElement(element) {
    if (!element) return null;
    const pane = element.closest(".snippet-pane");
    if (!(pane instanceof HTMLElement)) return null;
    if (pane.classList.contains("literal-pane")) return "literal";
    if (pane.classList.contains("traditional-pane")) return "traditional";
    return null;
  }
  function getPaneKindFromNode(node) {
    return getPaneKindFromElement(asElement(node));
  }
  function tokenMatchesPaneMode(token, mode) {
    if (mode === "both") return true;
    return getPaneKindFromElement(token) === mode;
  }
  function decodePart2(value) {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  function parseMetadata(raw) {
    const result = {};
    for (const pair of raw.split("&")) {
      if (!pair) continue;
      const separatorIndex = pair.indexOf("=");
      if (separatorIndex < 0) continue;
      const key = decodePart2(pair.slice(0, separatorIndex));
      const value = decodePart2(pair.slice(separatorIndex + 1));
      result[key] = value;
    }
    return result;
  }
  function parseVerseLabelFromMid(mid) {
    const colonIndex = mid.lastIndexOf(":");
    if (colonIndex < 0) return null;
    const afterColon = mid.slice(colonIndex + 1);
    const verseLabel = afterColon.split(".")[0]?.trim() ?? "";
    return verseLabel || null;
  }
  function getTokenVerseLabel(token) {
    const metadata = parseMetadata(token.dataset.m ?? "");
    const mid = metadata.mid;
    if (mid) {
      const fromMid = parseVerseLabelFromMid(mid);
      if (fromMid) return fromMid;
    }
    const pane = token.closest(".snippet-pane");
    const paneVerse = pane?.querySelector(".verse-num")?.textContent?.trim();
    if (paneVerse) return paneVerse;
    const rowVerse = token.closest(".snippet-row")?.querySelector(".verse-num")?.textContent?.trim();
    return rowVerse || null;
  }
  function normalizeTokenText(value) {
    return value.replace(/\s+/g, " ").trim();
  }
  function shouldInsertSpaceBeforeToken(token, existingText) {
    if (/^[,.;:!?%\]\)]/.test(token)) return false;
    if (/[\[(]$/.test(existingText)) return false;
    return true;
  }
  function buildSelectionText(tokens) {
    let result = "";
    for (const token of tokens) {
      const tokenText = normalizeTokenText(token.textContent ?? "");
      if (!tokenText) continue;
      if (result && shouldInsertSpaceBeforeToken(tokenText, result)) {
        result += " ";
      }
      result += tokenText;
    }
    return result;
  }
  function buildTraditionalSelectionText(tokens) {
    const groups = [];
    let currentGroup = [];
    let currentPara = null;
    for (const token of tokens) {
      const para = token.closest(".traditional-paragraph") ?? token.closest(".snippet-row") ?? null;
      if (para !== currentPara) {
        if (currentGroup.length > 0) groups.push(currentGroup);
        currentGroup = [];
        currentPara = para;
      }
      currentGroup.push(token);
    }
    if (currentGroup.length > 0) groups.push(currentGroup);
    return groups.map(buildSelectionText).join("\n\n");
  }
  function rangeIntersectsNode(range, node) {
    try {
      const nodeRange = document.createRange();
      nodeRange.selectNodeContents(node);
      const endsAfterNodeStart = range.compareBoundaryPoints(Range.START_TO_END, nodeRange) > 0;
      const startsBeforeNodeEnd = range.compareBoundaryPoints(Range.END_TO_START, nodeRange) < 0;
      return endsAfterNodeStart && startsBeforeNodeEnd;
    } catch {
      return false;
    }
  }
  function rectsOverlap(a2, b) {
    const overlapWidth = Math.min(a2.right, b.right) - Math.max(a2.left, b.left);
    const overlapHeight = Math.min(a2.bottom, b.bottom) - Math.max(a2.top, b.top);
    return overlapWidth > 0 && overlapHeight > 0;
  }
  function hasVisualRangeOverlap(rangeRects, element) {
    const tokenRects = Array.from(element.getClientRects());
    if (tokenRects.length === 0) return false;
    for (const tokenRect of tokenRects) {
      for (const rangeRect of rangeRects) {
        if (rectsOverlap(tokenRect, rangeRect)) {
          return true;
        }
      }
    }
    return false;
  }
  function tokenIsSelectedByRange(range, rangeRects, token) {
    if (!rangeIntersectsNode(range, token)) return false;
    if (rangeRects.length > 0) {
      return hasVisualRangeOverlap(rangeRects, token);
    }
    return true;
  }
  function buildTraditionalSelectionTextFromRange(page, selection) {
    if (selection.rangeCount === 0) return "";
    const range = selection.getRangeAt(0);
    const rangeRects = Array.from(range.getClientRects());
    const blocks = Array.from(
      page.querySelectorAll(
        ".traditional-pane .traditional-heading, .traditional-pane .traditional-crossref, .traditional-pane .traditional-paragraph"
      )
    );
    const pieces = [];
    function pushPiece(text, kind) {
      const normalized = normalizeTokenText(text);
      if (!normalized) return;
      pieces.push({ text: normalized, kind });
    }
    for (const block of blocks) {
      if (!rangeIntersectsNode(range, block)) continue;
      if (block.classList.contains("traditional-paragraph")) {
        const tokens = Array.from(block.querySelectorAll("button.word-token")).filter(
          (token) => tokenIsSelectedByRange(range, rangeRects, token)
        );
        if (tokens.length > 0) {
          pushPiece(buildSelectionText(tokens), "paragraph");
        }
        continue;
      }
      if (block.classList.contains("traditional-heading")) {
        pushPiece(block.textContent ?? "", "heading");
        continue;
      }
      pushPiece(block.textContent ?? "", "crossref");
    }
    let result = "";
    for (const piece of pieces) {
      if (result) {
        result += piece.kind === "heading" ? "\n\n\n" : "\n\n";
      }
      result += piece.text;
    }
    return result;
  }
  function resolvePaneMode(selection) {
    const beginPane = getPaneKindFromNode(selection.anchorNode);
    const endPane = getPaneKindFromNode(selection.focusNode);
    if (beginPane && endPane && beginPane === endPane) return beginPane;
    return "both";
  }
  function getSelectedTokens(page, selection, mode) {
    if (selection.rangeCount === 0) return [];
    const range = selection.getRangeAt(0);
    const rangeRects = Array.from(range.getClientRects());
    const tokens = Array.from(page.querySelectorAll("button.word-token"));
    return tokens.filter((token) => {
      if (!tokenMatchesPaneMode(token, mode)) return false;
      return tokenIsSelectedByRange(range, rangeRects, token);
    });
  }
  function getSelectedPanesInVisualOrder(tokens) {
    const panesByKind = /* @__PURE__ */ new Map();
    for (const token of tokens) {
      const kind = getPaneKindFromElement(token);
      if (!kind || panesByKind.has(kind)) continue;
      const pane = token.closest(".snippet-pane");
      if (pane instanceof HTMLElement) {
        panesByKind.set(kind, pane);
      }
    }
    return Array.from(panesByKind.entries()).sort(([, a2], [, b]) => a2.getBoundingClientRect().left - b.getBoundingClientRect().left).map(([kind, element]) => ({ kind, element }));
  }
  function inferPaneFromPointerX(selectedPanes, pointerClientX) {
    if (selectedPanes.length === 0) return null;
    if (selectedPanes.length === 1) return selectedPanes[0].kind;
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    for (const pane of selectedPanes) {
      const rect = pane.element.getBoundingClientRect();
      left = Math.min(left, rect.left);
      right = Math.max(right, rect.right);
    }
    if (!(right > left)) return null;
    const clampedX = Math.min(Math.max(pointerClientX, left), right - 1e-3);
    const segmentWidth = (right - left) / selectedPanes.length;
    const index = Math.min(selectedPanes.length - 1, Math.floor((clampedX - left) / segmentWidth));
    return selectedPanes[index]?.kind ?? null;
  }
  function getVisibleModePane(page) {
    if (page.classList.contains("mode-traditional-only")) return "traditional";
    if (page.classList.contains("mode-literal-only")) return "literal";
    return null;
  }
  function addPartialSuffix(verseLabel, suffix) {
    if (/^\d+$/.test(verseLabel)) {
      return `${verseLabel}${suffix}`;
    }
    return verseLabel;
  }
  function getBookName(page) {
    const abbr = (page.dataset.book ?? "").trim();
    const fallback = abbr || "Reference";
    const navDataScript = document.getElementById("bible-nav-data");
    if (!(navDataScript instanceof HTMLScriptElement)) return fallback;
    if (!navDataScript.textContent) return fallback;
    try {
      const parsed = JSON.parse(navDataScript.textContent);
      const books = Array.isArray(parsed.books) ? parsed.books : [];
      for (const book of books) {
        if (book.abbr === abbr && typeof book.name === "string" && book.name.trim()) {
          return book.name.trim();
        }
      }
    } catch {
      return fallback;
    }
    return fallback;
  }
  function buildReferencePrefix(page, selectedTokens, mode) {
    if (selectedTokens.length === 0) return null;
    const allTokensInMode = Array.from(page.querySelectorAll("button.word-token")).filter(
      (token) => tokenMatchesPaneMode(token, mode)
    );
    const firstTokenByVerse = /* @__PURE__ */ new Map();
    const lastTokenByVerse = /* @__PURE__ */ new Map();
    for (const token of allTokensInMode) {
      const verseLabel = getTokenVerseLabel(token);
      if (!verseLabel) continue;
      if (!firstTokenByVerse.has(verseLabel)) {
        firstTokenByVerse.set(verseLabel, token);
      }
      lastTokenByVerse.set(verseLabel, token);
    }
    const firstSelected = selectedTokens[0];
    const lastSelected = selectedTokens[selectedTokens.length - 1];
    const startVerse = getTokenVerseLabel(firstSelected);
    const endVerse = getTokenVerseLabel(lastSelected);
    const chapterLabel = (page.dataset.chapter ?? "").trim();
    const bookName = getBookName(page);
    if (!startVerse || !endVerse || !chapterLabel) return null;
    const verseStartToken = firstTokenByVerse.get(startVerse);
    const verseEndToken = lastTokenByVerse.get(endVerse);
    const startPartial = !!verseStartToken && verseStartToken !== firstSelected;
    const endPartial = !!verseEndToken && verseEndToken !== lastSelected;
    let verseRangeLabel = "";
    if (startVerse === endVerse) {
      if (startPartial && !endPartial) {
        verseRangeLabel = addPartialSuffix(startVerse, "b");
      } else if (!startPartial && endPartial) {
        verseRangeLabel = addPartialSuffix(startVerse, "a");
      } else if (startPartial && endPartial) {
        verseRangeLabel = addPartialSuffix(startVerse, "b");
      } else {
        verseRangeLabel = startVerse;
      }
    } else {
      const startLabel = startPartial ? addPartialSuffix(startVerse, "b") : startVerse;
      const endLabel = endPartial ? addPartialSuffix(endVerse, "a") : endVerse;
      verseRangeLabel = `${startLabel}-${endLabel}`;
    }
    return `${bookName} ${chapterLabel}:${verseRangeLabel}`;
  }
  function trimLikelyBoundaryLeadToken(page, mode, tokens, lastGestureStartedOnToken) {
    if (mode === "both") return tokens;
    if (lastGestureStartedOnToken) return tokens;
    if (tokens.length < 2) return tokens;
    const firstToken = tokens[0];
    const secondToken = tokens[1];
    const firstVerse = getTokenVerseLabel(firstToken);
    const secondVerse = getTokenVerseLabel(secondToken);
    if (!firstVerse || !secondVerse || firstVerse === secondVerse) return tokens;
    const firstVerseCount = tokens.filter((token) => getTokenVerseLabel(token) === firstVerse).length;
    if (firstVerseCount !== 1) return tokens;
    const allTokensInMode = Array.from(page.querySelectorAll("button.word-token")).filter(
      (token) => tokenMatchesPaneMode(token, mode)
    );
    let lastTokenInFirstVerse = null;
    for (const token of allTokensInMode) {
      if (getTokenVerseLabel(token) === firstVerse) {
        lastTokenInFirstVerse = token;
      }
    }
    if (lastTokenInFirstVerse !== firstToken) return tokens;
    return tokens.slice(1);
  }
  function buildBothPanesSectionText(page, selection) {
    function groupByRow(tokens) {
      const rowMap = /* @__PURE__ */ new Map();
      for (const token of tokens) {
        const row = token.closest(".snippet-row");
        if (!row) continue;
        if (!rowMap.has(row)) rowMap.set(row, []);
        rowMap.get(row).push(token);
      }
      return Array.from(rowMap.values());
    }
    const literalGroups = groupByRow(getSelectedTokens(page, selection, "literal"));
    const traditionalText = buildTraditionalSelectionTextFromRange(page, selection);
    if (literalGroups.length === 0 && !traditionalText) return null;
    const sections = [];
    if (literalGroups.length > 0) {
      sections.push("LITERAL\n" + literalGroups.map(buildSelectionText).join("\n\n"));
    }
    if (traditionalText) {
      sections.push("TRADITIONAL\n" + traditionalText);
    }
    return sections.join("\n\n");
  }
  function ensureStyle2() {
    if (document.getElementById(STYLE_ID3)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID3;
    style.textContent = `
.chapter-page.selection-lock-literal .traditional-pane,
.chapter-page.selection-lock-traditional .literal-pane {
  user-select: none;
  -webkit-user-select: none;
}

.chapter-page .word-token {
  user-select: text;
  -webkit-user-select: text;
}
`;
    document.head.appendChild(style);
  }
  function createSelectionControlModule() {
    let page = null;
    let pointerId = null;
    let startPane = null;
    let lastPointerClientX = null;
    let gestureStartedOnToken = false;
    let lastGestureStartedOnToken = false;
    let gestureCrossedPanes = false;
    let lastGestureCrossedPanes = false;
    const disposers = [];
    function setLockedPane(pane) {
      if (!page) return;
      page.classList.toggle("selection-lock-literal", pane === "literal");
      page.classList.toggle("selection-lock-traditional", pane === "traditional");
    }
    function resetGestureState() {
      pointerId = null;
      startPane = null;
      gestureStartedOnToken = false;
      gestureCrossedPanes = false;
      window.setTimeout(() => setLockedPane(null), 0);
    }
    function onPointerDown(event) {
      if (!page) return;
      if (!event.isPrimary) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!(event.target instanceof Node)) return;
      pointerId = event.pointerId;
      startPane = getPaneKindFromNode(event.target);
      lastPointerClientX = event.clientX;
      gestureStartedOnToken = asElement(event.target)?.closest("button.word-token") !== null;
      lastGestureStartedOnToken = false;
      gestureCrossedPanes = false;
      lastGestureCrossedPanes = false;
      setLockedPane(startPane);
    }
    function onPointerMove(event) {
      if (!page) return;
      if (pointerId === null || event.pointerId !== pointerId) return;
      if (!(event.target instanceof Node)) return;
      lastPointerClientX = event.clientX;
      const hoverPane = getPaneKindFromNode(event.target);
      if (startPane && hoverPane && hoverPane !== startPane) {
        gestureCrossedPanes = true;
        setLockedPane(null);
        return;
      }
      if (!startPane && hoverPane) {
        setLockedPane(hoverPane);
      }
    }
    function onPointerUpOrCancel(event) {
      if (pointerId === null) return;
      if (event.pointerId !== pointerId) return;
      lastPointerClientX = event.clientX;
      lastGestureStartedOnToken = gestureStartedOnToken;
      lastGestureCrossedPanes = gestureCrossedPanes;
      resetGestureState();
    }
    function onWindowBlur() {
      lastGestureStartedOnToken = false;
      lastGestureCrossedPanes = false;
      resetGestureState();
    }
    function onCopy(event) {
      if (!page) return;
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      const selectionTouchesPage = page.contains(range.commonAncestorContainer) || rangeIntersectsNode(range, page);
      if (!selectionTouchesPage) return;
      const allSelectedTokens = getSelectedTokens(page, selection, "both");
      const traditionalBodyFromRange = buildTraditionalSelectionTextFromRange(page, selection);
      const forcedPane = getVisibleModePane(page);
      let paneMode = resolvePaneMode(selection);
      if (forcedPane) {
        paneMode = forcedPane;
      }
      const selectedPanes = getSelectedPanesInVisualOrder(
        forcedPane ? allSelectedTokens.filter((token) => getPaneKindFromElement(token) === forcedPane) : allSelectedTokens
      );
      if (!forcedPane && selectedPanes.length === 1) {
        paneMode = selectedPanes[0].kind;
      } else if (!forcedPane && selectedPanes.length === 0 && traditionalBodyFromRange) {
        paneMode = "traditional";
      } else if (!forcedPane && selectedPanes.length > 1) {
        if (lastGestureCrossedPanes) {
          paneMode = "both";
        } else if (lastPointerClientX !== null) {
          const inferredPane = inferPaneFromPointerX(selectedPanes, lastPointerClientX);
          if (inferredPane) {
            paneMode = inferredPane;
          }
        }
      }
      if (paneMode === "both") {
        if (selectedPanes.length < 2) return;
        const prefix2 = buildReferencePrefix(page, allSelectedTokens, "both");
        const bodyText2 = buildBothPanesSectionText(page, selection);
        if (!prefix2 && !bodyText2) return;
        const payload2 = prefix2 ? bodyText2 ? `${prefix2}
${bodyText2}` : prefix2 : bodyText2 ?? "";
        if (!payload2) return;
        event.preventDefault();
        event.clipboardData?.setData("text/plain", payload2);
        return;
      }
      let selectedTokens = allSelectedTokens.filter((token) => getPaneKindFromElement(token) === paneMode);
      selectedTokens = trimLikelyBoundaryLeadToken(page, paneMode, selectedTokens, lastGestureStartedOnToken);
      const prefix = selectedTokens.length > 0 ? buildReferencePrefix(page, selectedTokens, paneMode) : null;
      let bodyText = "";
      if (paneMode === "traditional") {
        bodyText = !lastGestureStartedOnToken && traditionalBodyFromRange ? traditionalBodyFromRange : selectedTokens.length > 0 ? buildTraditionalSelectionText(selectedTokens) : traditionalBodyFromRange;
      } else {
        if (selectedTokens.length === 0) return;
        bodyText = buildSelectionText(selectedTokens);
      }
      if (!prefix && !bodyText) return;
      const payload = prefix ? bodyText ? `${prefix}
${bodyText}` : prefix : bodyText;
      if (!payload) return;
      event.preventDefault();
      event.clipboardData?.setData("text/plain", payload);
    }
    return {
      id: "selection-control",
      label: "Selection Control",
      active: false,
      includeInMenu: false,
      activate() {
        if (this.active) return;
        page = getChapterPage();
        if (!page) return;
        this.active = true;
        ensureStyle2();
        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("pointermove", onPointerMove, true);
        document.addEventListener("pointerup", onPointerUpOrCancel, true);
        document.addEventListener("pointercancel", onPointerUpOrCancel, true);
        document.addEventListener("copy", onCopy, true);
        window.addEventListener("blur", onWindowBlur);
        disposers.push(() => document.removeEventListener("pointerdown", onPointerDown, true));
        disposers.push(() => document.removeEventListener("pointermove", onPointerMove, true));
        disposers.push(() => document.removeEventListener("pointerup", onPointerUpOrCancel, true));
        disposers.push(() => document.removeEventListener("pointercancel", onPointerUpOrCancel, true));
        disposers.push(() => document.removeEventListener("copy", onCopy, true));
        disposers.push(() => window.removeEventListener("blur", onWindowBlur));
      },
      deactivate() {
        if (!this.active) return;
        this.active = false;
        while (disposers.length > 0) {
          disposers.pop()?.();
        }
        setLockedPane(null);
        pointerId = null;
        startPane = null;
        lastPointerClientX = null;
        gestureStartedOnToken = false;
        lastGestureStartedOnToken = false;
        gestureCrossedPanes = false;
        lastGestureCrossedPanes = false;
        page = null;
      }
    };
  }

  // src/phasingScripts/phase2To3/wordSearchLogic.ts
  var IRREGULARS = {
    was: "be",
    is: "be",
    am: "be",
    are: "be",
    were: "be",
    been: "be",
    went: "go",
    gone: "go",
    goes: "go",
    had: "have",
    has: "have",
    having: "have",
    did: "do",
    does: "do",
    done: "do",
    doing: "do",
    said: "say",
    says: "say",
    saying: "say",
    gave: "give",
    given: "give",
    gives: "give",
    giving: "give",
    took: "take",
    taken: "take",
    takes: "take",
    came: "come",
    comes: "come",
    coming: "come",
    ran: "run",
    runs: "run",
    running: "run",
    saw: "see",
    seen: "see",
    sees: "see",
    seeing: "see",
    knew: "know",
    known: "know",
    knows: "know",
    knowing: "know",
    thought: "think",
    thinks: "think",
    thinking: "think"
  };
  function simplelemmatize(word) {
    const w = word.toLowerCase().trim();
    if (!w) return w;
    if (Object.hasOwn(IRREGULARS, w)) return IRREGULARS[w];
    const n2 = w.length;
    if (n2 > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
    if (n2 > 5 && w.endsWith("ing")) {
      const stem = w.slice(0, -3);
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
        return stem.slice(0, -1);
      }
      return stem + "e";
    }
    if (n2 > 4 && w.endsWith("ed")) {
      const stem = w.slice(0, -2);
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
        return stem.slice(0, -1);
      }
      return stem + "e";
    }
    if (n2 > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
    return w;
  }
  function resolveToken(token, idx) {
    const lower = token.toLowerCase().trim();
    if (!lower) return { kind: "unresolved" };
    if (Object.hasOwn(idx, lower)) return { kind: "resolved", lemma: lower };
    const lem = simplelemmatize(lower);
    if (lem !== lower && Object.hasOwn(idx, lem)) return { kind: "resolved", lemma: lem };
    if (lem !== lower && lem.endsWith("e") && lem.length > 2) {
      const noE = lem.slice(0, -1);
      if (Object.hasOwn(idx, noE)) return { kind: "resolved", lemma: noE };
    }
    if (lower.endsWith("ing") && lower.length > 5) {
      const bareStem = lower.slice(0, -3);
      if (Object.hasOwn(idx, bareStem)) return { kind: "resolved", lemma: bareStem };
    }
    const MAX_CANDIDATES = 40;
    const candidates = [];
    for (const k of Object.keys(idx)) {
      if (k.startsWith(lower)) {
        candidates.push(k);
        if (candidates.length >= MAX_CANDIDATES) break;
      }
    }
    if (candidates.length === 1) return { kind: "resolved", lemma: candidates[0] };
    if (candidates.length > 1) return { kind: "ambiguous", candidates };
    return { kind: "unresolved" };
  }
  var NAME_PAGES = { yahweh: "lord", jehovah: "lord", yah: "lord_5" };
  function mentionsAny(trad, words) {
    const escaped = [...new Set(words.filter(Boolean))].map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return escaped.length > 0 && new RegExp(`\\b(?:${escaped.join("|")})(?:e?s)?\\b`, "i").test(trad);
  }
  function findTraditionalWord(token, tradIndex) {
    const lower = token.toLowerCase();
    if (Object.hasOwn(NAME_PAGES, lower)) return NAME_PAGES[lower];
    const base = simplelemmatize(lower);
    return [lower, base, base.replace(/e$/, "")].map((key) => Object.hasOwn(tradIndex, key) ? tradIndex[key] : void 0).find(Boolean);
  }
  function bestMatchCount(texts, patterns) {
    return Math.max(0, ...texts.map((text) => patterns.filter((pattern) => pattern.test(text)).length));
  }
  function suggestSimilarWords(words, index) {
    const typed = new Set(words.flatMap((word) => [word.typed.toLowerCase(), word.lemma ?? ""]));
    const found = words.flatMap(({ typed: token, lemma }) => {
      const lower = token.toLowerCase();
      const base = simplelemmatize(lower);
      const key = [lower, base, base.replace(/e$/, ""), lemma ?? ""].find((form) => Object.hasOwn(index, form));
      const similar = key === void 0 ? [] : index[key].filter((word) => !typed.has(word));
      return similar.length ? [{ typed: token, similar }] : [];
    });
    return found.length > 1 ? found.slice(0, 3).map((entry) => ({ ...entry, similar: entry.similar.slice(0, 3) })) : found;
  }
  function textsToShow(early, common, choice, patterns) {
    if (!common || common === early) return early ? [{ text: early }] : [];
    if (!early) return [{ text: common, label: choice === "common" ? void 0 : "Majority" }];
    const [first, second] = choice === "common" ? [{ text: common }, { text: early, label: "Eclectic" }] : [{ text: early }, { text: common, label: "Majority" }];
    const more = bestMatchCount([second.text], patterns) > bestMatchCount([first.text], patterns);
    return choice === "both" || more ? [first, second] : [first];
  }
  function getFileNamesForLemma(lemma, idx) {
    const count = idx[lemma] ?? 1;
    if (count <= 1) return [lemma];
    return [lemma, ...Array.from({ length: count - 1 }, (_, i) => `${lemma}_${i + 2}`)];
  }
  function extractVerseRef(ref) {
    const dot = ref.lastIndexOf(".");
    return dot !== -1 ? ref.slice(0, dot) : ref;
  }
  function canonicalNumericForm(token) {
    const stripped = token.replace(/,/g, "");
    if (!/^\d+$/.test(stripped)) return null;
    const n2 = parseInt(stripped, 10);
    if (!Number.isFinite(n2) || n2 < 0) return null;
    return stripped.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  var STOP_WORDS = /* @__PURE__ */ new Set([
    "a",
    "an",
    "the",
    "in",
    "of",
    "to",
    "at",
    "by",
    "on",
    "up",
    "as",
    "or",
    "is",
    "for",
    "and",
    "but",
    "not",
    "nor",
    "yet",
    "so",
    "from",
    "with",
    "into",
    "upon",
    "over",
    "unto",
    "also"
  ]);
  var ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  var TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  var TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  function convertTens(n2) {
    if (n2 < 10) return ONES[n2];
    if (n2 < 20) return TEENS[n2 - 10];
    return [TENS[Math.floor(n2 / 10)], ONES[n2 % 10]].filter(Boolean).join(" ");
  }
  function convertHundreds(n2) {
    if (n2 > 99) return [ONES[Math.floor(n2 / 100)], "hundred", convertTens(n2 % 100)].filter(Boolean).join(" ");
    return convertTens(n2);
  }
  function convertThousands(n2) {
    if (n2 >= 1e3) return [convertHundreds(Math.floor(n2 / 1e3)), "thousand", convertHundreds(n2 % 1e3)].filter(Boolean).join(" ");
    return convertHundreds(n2);
  }
  function convertMillions(n2) {
    if (n2 >= 1e6) return [convertMillions(Math.floor(n2 / 1e6)), "million", convertThousands(n2 % 1e6)].filter(Boolean).join(" ");
    return convertThousands(n2);
  }
  function numberToWords(n2) {
    if (n2 === 0) return "zero";
    return convertMillions(n2);
  }
  function expandNumericToken(token) {
    const stripped = token.replace(/,/g, "");
    if (!/^\d+$/.test(stripped)) return null;
    const n2 = parseInt(stripped, 10);
    if (!Number.isFinite(n2) || n2 < 0) return null;
    return numberToWords(n2).split(" ").filter(Boolean);
  }
  function parseQueryTokens(query) {
    const result = [];
    for (const t of query.split(/\s+/)) {
      if (!t) continue;
      const expanded = expandNumericToken(t);
      if (expanded) {
        result.push(...expanded.filter((w) => !STOP_WORDS.has(w)));
      } else if (!STOP_WORDS.has(t.toLowerCase())) {
        result.push(t);
      }
    }
    return result;
  }
  function sortByRarity(lemmas, idx) {
    return [...lemmas].sort((a2, b) => (idx[a2] ?? 1) - (idx[b] ?? 1));
  }

  // src/phasingScripts/phase2To3/wordSearchFetch.ts
  var WORD_INDEX_URL = (() => {
    if (typeof location === "undefined") return "https://servewell.net/_word_index.json";
    const h = location.hostname;
    return h === "servewell.net" || h === "localhost" || h === "127.0.0.1" ? "/_word_index.json" : "https://servewell.net/_word_index.json";
  })();
  var WORDS_BASE_URL = "https://words.servewell.net";
  var reverentCapitalsByText = /* @__PURE__ */ new Map();
  function reverentCapitalPositions(trad) {
    return reverentCapitalsByText.get(trad);
  }
  var indexData = null;
  var indexLoading = false;
  var indexLoadFailed = false;
  function getIndexSync() {
    return indexData;
  }
  function isIndexLoadFailed() {
    return indexLoadFailed;
  }
  function loadIndex() {
    if (indexData) return Promise.resolve(indexData);
    if (indexLoadFailed) return Promise.resolve(null);
    if (indexLoading) {
      return new Promise((resolve) => {
        const id = setInterval(() => {
          if (!indexLoading) {
            clearInterval(id);
            resolve(indexData);
          }
        }, 50);
      });
    }
    indexLoading = true;
    return fetch(WORD_INDEX_URL).then((r2) => r2.ok ? r2.json() : Promise.reject(new Error(`HTTP ${r2.status}`))).then((d) => {
      indexData = d;
      indexLoading = false;
      return d;
    }).catch(() => {
      indexLoadFailed = true;
      indexLoading = false;
      return null;
    });
  }
  function prefetchIndex() {
    if (!indexData && !indexLoading && !indexLoadFailed) loadIndex().catch(() => {
    });
  }
  var TRAD_INDEX_URL = (() => {
    if (typeof location === "undefined") return "https://servewell.net/_trad_index.json";
    const h = location.hostname;
    return h === "servewell.net" || h === "localhost" || h === "127.0.0.1" ? "/_trad_index.json" : "https://servewell.net/_trad_index.json";
  })();
  var tradIndexData = null;
  var tradIndexLoading = false;
  var tradIndexLoadFailed = false;
  function getTradIndexSync() {
    return tradIndexData;
  }
  function loadTradIndex() {
    if (tradIndexData) return Promise.resolve(tradIndexData);
    if (tradIndexLoadFailed) return Promise.resolve(null);
    if (tradIndexLoading) {
      return new Promise((resolve) => {
        const id = setInterval(() => {
          if (!tradIndexLoading) {
            clearInterval(id);
            resolve(tradIndexData);
          }
        }, 50);
      });
    }
    tradIndexLoading = true;
    return fetch(TRAD_INDEX_URL).then((r2) => r2.ok ? r2.json() : Promise.reject(new Error(`HTTP ${r2.status}`))).then((d) => {
      tradIndexData = d;
      tradIndexLoading = false;
      return d;
    }).catch(() => {
      tradIndexLoadFailed = true;
      tradIndexLoading = false;
      return null;
    });
  }
  function prefetchTradIndex() {
    if (!tradIndexData && !tradIndexLoading && !tradIndexLoadFailed) loadTradIndex().catch(() => {
    });
  }
  var majorityText = {};
  var majorityTextLoad = null;
  function loadMajorityText() {
    return majorityTextLoad ?? (majorityTextLoad = fetch(TRAD_INDEX_URL.replace("_trad_index", "_majority_text")).then((r2) => r2.ok ? r2.json() : Promise.resolve({})).then((verses) => {
      majorityText = verses;
      for (const [text, capitals] of Object.values(verses)) if (capitals) reverentCapitalsByText.set(text, capitals);
    }).catch(() => {
    }));
  }
  function majorityTextOf(verseRef) {
    return majorityText[verseRef]?.[0];
  }
  var similarWordsLoad = null;
  function loadSimilarWords() {
    return similarWordsLoad ?? (similarWordsLoad = fetch(TRAD_INDEX_URL.replace("_trad_index", "_similar_words")).then((r2) => r2.ok ? r2.json() : Promise.resolve({})).catch(() => ({})));
  }
  var fileCache = /* @__PURE__ */ new Map();
  function fetchWordFile(fileName) {
    const cached = fileCache.get(fileName);
    if (cached !== void 0) return cached;
    const url = `${WORDS_BASE_URL}/${encodeURIComponent(fileName)}`;
    const p = fetch(url).then((r2) => {
      if (!r2.ok) return Promise.resolve(null);
      return r2.text().then((html) => {
        const m = html.match(/<pre id="ws-data">([\s\S]*?)<\/pre>/);
        if (!m) return null;
        const jsonText = m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
        try {
          return JSON.parse(jsonText);
        } catch {
          return null;
        }
      });
    }).then((json) => {
      if (!json?.ancientWord) return null;
      const { _meta, slots, overflow } = json.ancientWord;
      const byVerse = /* @__PURE__ */ new Map();
      const litByVerse = /* @__PURE__ */ new Map();
      const tradByVerse = /* @__PURE__ */ new Map();
      for (const slot of Object.values(slots)) {
        for (const [rendering, trans] of Object.entries(slot.translations)) {
          for (const inst of trans.instances) {
            const vr = extractVerseRef(inst.ref);
            if (!byVerse.has(vr)) byVerse.set(vr, rendering);
            if (inst.lit && !litByVerse.has(vr)) litByVerse.set(vr, inst.lit);
            if (inst.trad && !tradByVerse.get(vr)) tradByVerse.set(vr, inst.trad);
            if (inst.trad && inst.tc) reverentCapitalsByText.set(inst.trad, inst.tc);
          }
        }
      }
      return {
        lemma: _meta.wordKey,
        fileName,
        totalInstances: _meta.totalInstances,
        hasOverflow: !!(overflow && Object.keys(overflow).length > 0),
        crossRefFileNames: json.crossRefs?.filter((c2) => !c2.backLink).map((c2) => c2.fileName) ?? [],
        tradOnlyCrossRefs: json.crossRefs?.filter((c2) => c2.tradOnly).map((c2) => c2.fileName) ?? [],
        byVerse,
        litByVerse,
        tradByVerse
      };
    }).catch(() => null);
    fileCache.set(fileName, p);
    return p;
  }
  async function fetchLemmaFiles(lemma, idx, typed = []) {
    const names = getFileNamesForLemma(lemma, idx);
    const primaryResults = await Promise.all(names.map(fetchWordFile));
    const primaryNameSet = new Set(names);
    const crossRefNames = (primaryResults[0]?.crossRefFileNames ?? []).filter((n2) => !primaryNameSet.has(n2));
    const crossRefResults = crossRefNames.length > 0 ? await Promise.all(crossRefNames.map(fetchWordFile)) : [];
    const verseSet = /* @__PURE__ */ new Set();
    const sampleByVerse = /* @__PURE__ */ new Map();
    const litByVerse = /* @__PURE__ */ new Map();
    const tradByVerse = /* @__PURE__ */ new Map();
    let totalInstances = 0;
    let hasOverflow = false;
    for (const r2 of primaryResults) {
      if (!r2) continue;
      totalInstances += r2.totalInstances;
      if (r2.hasOverflow) hasOverflow = true;
      for (const [vr, rendering] of r2.byVerse) {
        verseSet.add(vr);
        if (!sampleByVerse.has(vr)) sampleByVerse.set(vr, rendering);
      }
      for (const [vr, lit] of r2.litByVerse) {
        if (!litByVerse.has(vr)) litByVerse.set(vr, lit);
      }
      for (const [vr, trad] of r2.tradByVerse) {
        if (!tradByVerse.has(vr)) tradByVerse.set(vr, trad);
      }
    }
    const primaryVerseSet = new Set(verseSet);
    const tradOnly = new Set(primaryResults[0]?.tradOnlyCrossRefs ?? []);
    for (const r2 of crossRefResults) {
      if (!r2) continue;
      for (const [vr, rendering] of r2.byVerse) {
        const tradText = r2.tradByVerse.get(vr);
        if (tradOnly.has(r2.fileName) && !(tradText && mentionsAny(tradText, [lemma, ...typed]))) continue;
        verseSet.add(vr);
        if (tradText && mentionsAny(tradText, [lemma, ...typed])) primaryVerseSet.add(vr);
        if (!sampleByVerse.has(vr)) sampleByVerse.set(vr, rendering);
        const lit = r2.litByVerse.get(vr);
        if (lit && !litByVerse.has(vr)) litByVerse.set(vr, lit);
        const trad = r2.tradByVerse.get(vr);
        if (trad && !tradByVerse.has(vr)) tradByVerse.set(vr, trad);
      }
    }
    return { verseSet, primaryVerseSet, totalInstances, hasOverflow, sampleByVerse, litByVerse, tradByVerse };
  }

  // node_modules/unicode-case-folding/index.mjs
  function e(e2) {
    if (typeof e2 != `string`) throw TypeError(`Input must be a string`);
  }
  function n(e2) {
    let t = e2.charCodeAt(0) - 48, n2 = [], r2 = 0;
    for (let i = 1; i < e2.length; ) {
      let a2 = 0, o = 1, s2;
      do
        s2 = e2.charCodeAt(i++) - 48, a2 += (s2 & 31) * o, o *= 32;
      while (s2 & 32);
      t & 2 && (a2 = a2 % 2 ? -(a2 + 1) / 2 : a2 / 2), t & 1 && (a2 = r2 += a2), n2.push(a2);
    }
    return n2;
  }
  function r(e2, t) {
    let r2;
    return { get(i) {
      if (r2 === void 0) {
        let i2 = t.split(`	`);
        r2 = new Map(n(e2).map((e3, t2) => [e3, i2[t2]]));
      }
      return r2.get(i);
    } };
  }
  var a = /* @__PURE__ */ r(`1Q21111111111111111111111111k2;111111111111111111111121111111Q12222222222222222222222222223222222221222222222222222222222221222212212113111212114121222123212112214812121222222223222222222112211222222222222222222222222222228121321112222g7[124972112211111111111111111112111111115B=11412222222222222131221311111111111111111111111111111111111111111111111111a12222222222222222:222222222222222222222222222122222232222222222222222222222222222222222222222222222231111111111111111111111111111111111111a1ih2111111111111111111111111111111111111126[I11111ST21111111117111111111111111111111111111111111111111111311Q:222222222222222222222222222222222222222222222222222222222222222222222222222111113222222222222222222222222222222222222222222222222:1111111911111;1111111911111119111113222322291111111A111111111111111111111111111111111111111111111113112111111241121111116131111171121111116112111111Z9417^1111111111111111DcI1111111111111111111111111ai111111111111111111111111111111111111111111111111a12113222111239112222222222222222222222222222222222222222222222222925^ZN2222222222222222222222D2222222222222X42222224222222222222222222222222222222;2212222523242222222222111121111222222221112212222222215CgK131111111111111111111111111111111111111111111111111111111111111111111111111111111QjC111111=1111ZP11111111111111111111111111VV1111111111111111111111111111111111111111Y411111111111111111111111111111111111m41111111111211111111111111211111121[g111111111111111111111111111111111111111111111111111n4111111111111111111111ki21111111111111111111111111111111Q\\E1111111111111111111111111111111Q2111111111111111111111111XTL8234G2224222222G[[2111111111111111111111111111111111`, `a	b	c	d	e	f	g	h	i	j	k	l	m	n	o	p	q	r	s	t	u	v	w	x	y	z	\u03BC	\xE0	\xE1	\xE2	\xE3	\xE4	\xE5	\xE6	\xE7	\xE8	\xE9	\xEA	\xEB	\xEC	\xED	\xEE	\xEF	\xF0	\xF1	\xF2	\xF3	\xF4	\xF5	\xF6	\xF8	\xF9	\xFA	\xFB	\xFC	\xFD	\xFE	ss	\u0101	\u0103	\u0105	\u0107	\u0109	\u010B	\u010D	\u010F	\u0111	\u0113	\u0115	\u0117	\u0119	\u011B	\u011D	\u011F	\u0121	\u0123	\u0125	\u0127	\u0129	\u012B	\u012D	\u012F	i\u0307	\u0133	\u0135	\u0137	\u013A	\u013C	\u013E	\u0140	\u0142	\u0144	\u0146	\u0148	\u02BCn	\u014B	\u014D	\u014F	\u0151	\u0153	\u0155	\u0157	\u0159	\u015B	\u015D	\u015F	\u0161	\u0163	\u0165	\u0167	\u0169	\u016B	\u016D	\u016F	\u0171	\u0173	\u0175	\u0177	\xFF	\u017A	\u017C	\u017E	s	\u0253	\u0183	\u0185	\u0254	\u0188	\u0256	\u0257	\u018C	\u01DD	\u0259	\u025B	\u0192	\u0260	\u0263	\u0269	\u0268	\u0199	\u026F	\u0272	\u0275	\u01A1	\u01A3	\u01A5	\u0280	\u01A8	\u0283	\u01AD	\u0288	\u01B0	\u028A	\u028B	\u01B4	\u01B6	\u0292	\u01B9	\u01BD	\u01C6	\u01C6	\u01C9	\u01C9	\u01CC	\u01CC	\u01CE	\u01D0	\u01D2	\u01D4	\u01D6	\u01D8	\u01DA	\u01DC	\u01DF	\u01E1	\u01E3	\u01E5	\u01E7	\u01E9	\u01EB	\u01ED	\u01EF	j\u030C	\u01F3	\u01F3	\u01F5	\u0195	\u01BF	\u01F9	\u01FB	\u01FD	\u01FF	\u0201	\u0203	\u0205	\u0207	\u0209	\u020B	\u020D	\u020F	\u0211	\u0213	\u0215	\u0217	\u0219	\u021B	\u021D	\u021F	\u019E	\u0223	\u0225	\u0227	\u0229	\u022B	\u022D	\u022F	\u0231	\u0233	\u2C65	\u023C	\u019A	\u2C66	\u0242	\u0180	\u0289	\u028C	\u0247	\u0249	\u024B	\u024D	\u024F	\u03B9	\u0371	\u0373	\u0377	\u03F3	\u03AC	\u03AD	\u03AE	\u03AF	\u03CC	\u03CD	\u03CE	\u03B9\u0308\u0301	\u03B1	\u03B2	\u03B3	\u03B4	\u03B5	\u03B6	\u03B7	\u03B8	\u03B9	\u03BA	\u03BB	\u03BC	\u03BD	\u03BE	\u03BF	\u03C0	\u03C1	\u03C3	\u03C4	\u03C5	\u03C6	\u03C7	\u03C8	\u03C9	\u03CA	\u03CB	\u03C5\u0308\u0301	\u03C3	\u03D7	\u03B2	\u03B8	\u03C6	\u03C0	\u03D9	\u03DB	\u03DD	\u03DF	\u03E1	\u03E3	\u03E5	\u03E7	\u03E9	\u03EB	\u03ED	\u03EF	\u03BA	\u03C1	\u03B8	\u03B5	\u03F8	\u03F2	\u03FB	\u037B	\u037C	\u037D	\u0450	\u0451	\u0452	\u0453	\u0454	\u0455	\u0456	\u0457	\u0458	\u0459	\u045A	\u045B	\u045C	\u045D	\u045E	\u045F	\u0430	\u0431	\u0432	\u0433	\u0434	\u0435	\u0436	\u0437	\u0438	\u0439	\u043A	\u043B	\u043C	\u043D	\u043E	\u043F	\u0440	\u0441	\u0442	\u0443	\u0444	\u0445	\u0446	\u0447	\u0448	\u0449	\u044A	\u044B	\u044C	\u044D	\u044E	\u044F	\u0461	\u0463	\u0465	\u0467	\u0469	\u046B	\u046D	\u046F	\u0471	\u0473	\u0475	\u0477	\u0479	\u047B	\u047D	\u047F	\u0481	\u048B	\u048D	\u048F	\u0491	\u0493	\u0495	\u0497	\u0499	\u049B	\u049D	\u049F	\u04A1	\u04A3	\u04A5	\u04A7	\u04A9	\u04AB	\u04AD	\u04AF	\u04B1	\u04B3	\u04B5	\u04B7	\u04B9	\u04BB	\u04BD	\u04BF	\u04CF	\u04C2	\u04C4	\u04C6	\u04C8	\u04CA	\u04CC	\u04CE	\u04D1	\u04D3	\u04D5	\u04D7	\u04D9	\u04DB	\u04DD	\u04DF	\u04E1	\u04E3	\u04E5	\u04E7	\u04E9	\u04EB	\u04ED	\u04EF	\u04F1	\u04F3	\u04F5	\u04F7	\u04F9	\u04FB	\u04FD	\u04FF	\u0501	\u0503	\u0505	\u0507	\u0509	\u050B	\u050D	\u050F	\u0511	\u0513	\u0515	\u0517	\u0519	\u051B	\u051D	\u051F	\u0521	\u0523	\u0525	\u0527	\u0529	\u052B	\u052D	\u052F	\u0561	\u0562	\u0563	\u0564	\u0565	\u0566	\u0567	\u0568	\u0569	\u056A	\u056B	\u056C	\u056D	\u056E	\u056F	\u0570	\u0571	\u0572	\u0573	\u0574	\u0575	\u0576	\u0577	\u0578	\u0579	\u057A	\u057B	\u057C	\u057D	\u057E	\u057F	\u0580	\u0581	\u0582	\u0583	\u0584	\u0585	\u0586	\u0565\u0582	\u2D00	\u2D01	\u2D02	\u2D03	\u2D04	\u2D05	\u2D06	\u2D07	\u2D08	\u2D09	\u2D0A	\u2D0B	\u2D0C	\u2D0D	\u2D0E	\u2D0F	\u2D10	\u2D11	\u2D12	\u2D13	\u2D14	\u2D15	\u2D16	\u2D17	\u2D18	\u2D19	\u2D1A	\u2D1B	\u2D1C	\u2D1D	\u2D1E	\u2D1F	\u2D20	\u2D21	\u2D22	\u2D23	\u2D24	\u2D25	\u2D27	\u2D2D	\u13F0	\u13F1	\u13F2	\u13F3	\u13F4	\u13F5	\u0432	\u0434	\u043E	\u0441	\u0442	\u0442	\u044A	\u0463	\uA64B	\u1C8A	\u10D0	\u10D1	\u10D2	\u10D3	\u10D4	\u10D5	\u10D6	\u10D7	\u10D8	\u10D9	\u10DA	\u10DB	\u10DC	\u10DD	\u10DE	\u10DF	\u10E0	\u10E1	\u10E2	\u10E3	\u10E4	\u10E5	\u10E6	\u10E7	\u10E8	\u10E9	\u10EA	\u10EB	\u10EC	\u10ED	\u10EE	\u10EF	\u10F0	\u10F1	\u10F2	\u10F3	\u10F4	\u10F5	\u10F6	\u10F7	\u10F8	\u10F9	\u10FA	\u10FD	\u10FE	\u10FF	\u1E01	\u1E03	\u1E05	\u1E07	\u1E09	\u1E0B	\u1E0D	\u1E0F	\u1E11	\u1E13	\u1E15	\u1E17	\u1E19	\u1E1B	\u1E1D	\u1E1F	\u1E21	\u1E23	\u1E25	\u1E27	\u1E29	\u1E2B	\u1E2D	\u1E2F	\u1E31	\u1E33	\u1E35	\u1E37	\u1E39	\u1E3B	\u1E3D	\u1E3F	\u1E41	\u1E43	\u1E45	\u1E47	\u1E49	\u1E4B	\u1E4D	\u1E4F	\u1E51	\u1E53	\u1E55	\u1E57	\u1E59	\u1E5B	\u1E5D	\u1E5F	\u1E61	\u1E63	\u1E65	\u1E67	\u1E69	\u1E6B	\u1E6D	\u1E6F	\u1E71	\u1E73	\u1E75	\u1E77	\u1E79	\u1E7B	\u1E7D	\u1E7F	\u1E81	\u1E83	\u1E85	\u1E87	\u1E89	\u1E8B	\u1E8D	\u1E8F	\u1E91	\u1E93	\u1E95	h\u0331	t\u0308	w\u030A	y\u030A	a\u02BE	\u1E61	ss	\u1EA1	\u1EA3	\u1EA5	\u1EA7	\u1EA9	\u1EAB	\u1EAD	\u1EAF	\u1EB1	\u1EB3	\u1EB5	\u1EB7	\u1EB9	\u1EBB	\u1EBD	\u1EBF	\u1EC1	\u1EC3	\u1EC5	\u1EC7	\u1EC9	\u1ECB	\u1ECD	\u1ECF	\u1ED1	\u1ED3	\u1ED5	\u1ED7	\u1ED9	\u1EDB	\u1EDD	\u1EDF	\u1EE1	\u1EE3	\u1EE5	\u1EE7	\u1EE9	\u1EEB	\u1EED	\u1EEF	\u1EF1	\u1EF3	\u1EF5	\u1EF7	\u1EF9	\u1EFB	\u1EFD	\u1EFF	\u1F00	\u1F01	\u1F02	\u1F03	\u1F04	\u1F05	\u1F06	\u1F07	\u1F10	\u1F11	\u1F12	\u1F13	\u1F14	\u1F15	\u1F20	\u1F21	\u1F22	\u1F23	\u1F24	\u1F25	\u1F26	\u1F27	\u1F30	\u1F31	\u1F32	\u1F33	\u1F34	\u1F35	\u1F36	\u1F37	\u1F40	\u1F41	\u1F42	\u1F43	\u1F44	\u1F45	\u03C5\u0313	\u03C5\u0313\u0300	\u03C5\u0313\u0301	\u03C5\u0313\u0342	\u1F51	\u1F53	\u1F55	\u1F57	\u1F60	\u1F61	\u1F62	\u1F63	\u1F64	\u1F65	\u1F66	\u1F67	\u1F00\u03B9	\u1F01\u03B9	\u1F02\u03B9	\u1F03\u03B9	\u1F04\u03B9	\u1F05\u03B9	\u1F06\u03B9	\u1F07\u03B9	\u1F00\u03B9	\u1F01\u03B9	\u1F02\u03B9	\u1F03\u03B9	\u1F04\u03B9	\u1F05\u03B9	\u1F06\u03B9	\u1F07\u03B9	\u1F20\u03B9	\u1F21\u03B9	\u1F22\u03B9	\u1F23\u03B9	\u1F24\u03B9	\u1F25\u03B9	\u1F26\u03B9	\u1F27\u03B9	\u1F20\u03B9	\u1F21\u03B9	\u1F22\u03B9	\u1F23\u03B9	\u1F24\u03B9	\u1F25\u03B9	\u1F26\u03B9	\u1F27\u03B9	\u1F60\u03B9	\u1F61\u03B9	\u1F62\u03B9	\u1F63\u03B9	\u1F64\u03B9	\u1F65\u03B9	\u1F66\u03B9	\u1F67\u03B9	\u1F60\u03B9	\u1F61\u03B9	\u1F62\u03B9	\u1F63\u03B9	\u1F64\u03B9	\u1F65\u03B9	\u1F66\u03B9	\u1F67\u03B9	\u1F70\u03B9	\u03B1\u03B9	\u03AC\u03B9	\u03B1\u0342	\u03B1\u0342\u03B9	\u1FB0	\u1FB1	\u1F70	\u1F71	\u03B1\u03B9	\u03B9	\u1F74\u03B9	\u03B7\u03B9	\u03AE\u03B9	\u03B7\u0342	\u03B7\u0342\u03B9	\u1F72	\u1F73	\u1F74	\u1F75	\u03B7\u03B9	\u03B9\u0308\u0300	\u03B9\u0308\u0301	\u03B9\u0342	\u03B9\u0308\u0342	\u1FD0	\u1FD1	\u1F76	\u1F77	\u03C5\u0308\u0300	\u03C5\u0308\u0301	\u03C1\u0313	\u03C5\u0342	\u03C5\u0308\u0342	\u1FE0	\u1FE1	\u1F7A	\u1F7B	\u1FE5	\u1F7C\u03B9	\u03C9\u03B9	\u03CE\u03B9	\u03C9\u0342	\u03C9\u0342\u03B9	\u1F78	\u1F79	\u1F7C	\u1F7D	\u03C9\u03B9	\u03C9	k	\xE5	\u214E	\u2170	\u2171	\u2172	\u2173	\u2174	\u2175	\u2176	\u2177	\u2178	\u2179	\u217A	\u217B	\u217C	\u217D	\u217E	\u217F	\u2184	\u24D0	\u24D1	\u24D2	\u24D3	\u24D4	\u24D5	\u24D6	\u24D7	\u24D8	\u24D9	\u24DA	\u24DB	\u24DC	\u24DD	\u24DE	\u24DF	\u24E0	\u24E1	\u24E2	\u24E3	\u24E4	\u24E5	\u24E6	\u24E7	\u24E8	\u24E9	\u2C30	\u2C31	\u2C32	\u2C33	\u2C34	\u2C35	\u2C36	\u2C37	\u2C38	\u2C39	\u2C3A	\u2C3B	\u2C3C	\u2C3D	\u2C3E	\u2C3F	\u2C40	\u2C41	\u2C42	\u2C43	\u2C44	\u2C45	\u2C46	\u2C47	\u2C48	\u2C49	\u2C4A	\u2C4B	\u2C4C	\u2C4D	\u2C4E	\u2C4F	\u2C50	\u2C51	\u2C52	\u2C53	\u2C54	\u2C55	\u2C56	\u2C57	\u2C58	\u2C59	\u2C5A	\u2C5B	\u2C5C	\u2C5D	\u2C5E	\u2C5F	\u2C61	\u026B	\u1D7D	\u027D	\u2C68	\u2C6A	\u2C6C	\u0251	\u0271	\u0250	\u0252	\u2C73	\u2C76	\u023F	\u0240	\u2C81	\u2C83	\u2C85	\u2C87	\u2C89	\u2C8B	\u2C8D	\u2C8F	\u2C91	\u2C93	\u2C95	\u2C97	\u2C99	\u2C9B	\u2C9D	\u2C9F	\u2CA1	\u2CA3	\u2CA5	\u2CA7	\u2CA9	\u2CAB	\u2CAD	\u2CAF	\u2CB1	\u2CB3	\u2CB5	\u2CB7	\u2CB9	\u2CBB	\u2CBD	\u2CBF	\u2CC1	\u2CC3	\u2CC5	\u2CC7	\u2CC9	\u2CCB	\u2CCD	\u2CCF	\u2CD1	\u2CD3	\u2CD5	\u2CD7	\u2CD9	\u2CDB	\u2CDD	\u2CDF	\u2CE1	\u2CE3	\u2CEC	\u2CEE	\u2CF3	\uA641	\uA643	\uA645	\uA647	\uA649	\uA64B	\uA64D	\uA64F	\uA651	\uA653	\uA655	\uA657	\uA659	\uA65B	\uA65D	\uA65F	\uA661	\uA663	\uA665	\uA667	\uA669	\uA66B	\uA66D	\uA681	\uA683	\uA685	\uA687	\uA689	\uA68B	\uA68D	\uA68F	\uA691	\uA693	\uA695	\uA697	\uA699	\uA69B	\uA723	\uA725	\uA727	\uA729	\uA72B	\uA72D	\uA72F	\uA733	\uA735	\uA737	\uA739	\uA73B	\uA73D	\uA73F	\uA741	\uA743	\uA745	\uA747	\uA749	\uA74B	\uA74D	\uA74F	\uA751	\uA753	\uA755	\uA757	\uA759	\uA75B	\uA75D	\uA75F	\uA761	\uA763	\uA765	\uA767	\uA769	\uA76B	\uA76D	\uA76F	\uA77A	\uA77C	\u1D79	\uA77F	\uA781	\uA783	\uA785	\uA787	\uA78C	\u0265	\uA791	\uA793	\uA797	\uA799	\uA79B	\uA79D	\uA79F	\uA7A1	\uA7A3	\uA7A5	\uA7A7	\uA7A9	\u0266	\u025C	\u0261	\u026C	\u026A	\u029E	\u0287	\u029D	\uAB53	\uA7B5	\uA7B7	\uA7B9	\uA7BB	\uA7BD	\uA7BF	\uA7C1	\uA7C3	\uA794	\u0282	\u1D8E	\uA7C8	\uA7CA	\u0264	\uA7CD	\uA7CF	\uA7D1	\uA7D3	\uA7D5	\uA7D7	\uA7D9	\uA7DB	\u019B	\u0277	\u027C	\uA7F6	\uAB4B	\uAB4C	\u13A0	\u13A1	\u13A2	\u13A3	\u13A4	\u13A5	\u13A6	\u13A7	\u13A8	\u13A9	\u13AA	\u13AB	\u13AC	\u13AD	\u13AE	\u13AF	\u13B0	\u13B1	\u13B2	\u13B3	\u13B4	\u13B5	\u13B6	\u13B7	\u13B8	\u13B9	\u13BA	\u13BB	\u13BC	\u13BD	\u13BE	\u13BF	\u13C0	\u13C1	\u13C2	\u13C3	\u13C4	\u13C5	\u13C6	\u13C7	\u13C8	\u13C9	\u13CA	\u13CB	\u13CC	\u13CD	\u13CE	\u13CF	\u13D0	\u13D1	\u13D2	\u13D3	\u13D4	\u13D5	\u13D6	\u13D7	\u13D8	\u13D9	\u13DA	\u13DB	\u13DC	\u13DD	\u13DE	\u13DF	\u13E0	\u13E1	\u13E2	\u13E3	\u13E4	\u13E5	\u13E6	\u13E7	\u13E8	\u13E9	\u13EA	\u13EB	\u13EC	\u13ED	\u13EE	\u13EF	ff	fi	fl	ffi	ffl	st	st	\u0574\u0576	\u0574\u0565	\u0574\u056B	\u057E\u0576	\u0574\u056D	\uFF41	\uFF42	\uFF43	\uFF44	\uFF45	\uFF46	\uFF47	\uFF48	\uFF49	\uFF4A	\uFF4B	\uFF4C	\uFF4D	\uFF4E	\uFF4F	\uFF50	\uFF51	\uFF52	\uFF53	\uFF54	\uFF55	\uFF56	\uFF57	\uFF58	\uFF59	\uFF5A	\u{10428}	\u{10429}	\u{1042A}	\u{1042B}	\u{1042C}	\u{1042D}	\u{1042E}	\u{1042F}	\u{10430}	\u{10431}	\u{10432}	\u{10433}	\u{10434}	\u{10435}	\u{10436}	\u{10437}	\u{10438}	\u{10439}	\u{1043A}	\u{1043B}	\u{1043C}	\u{1043D}	\u{1043E}	\u{1043F}	\u{10440}	\u{10441}	\u{10442}	\u{10443}	\u{10444}	\u{10445}	\u{10446}	\u{10447}	\u{10448}	\u{10449}	\u{1044A}	\u{1044B}	\u{1044C}	\u{1044D}	\u{1044E}	\u{1044F}	\u{104D8}	\u{104D9}	\u{104DA}	\u{104DB}	\u{104DC}	\u{104DD}	\u{104DE}	\u{104DF}	\u{104E0}	\u{104E1}	\u{104E2}	\u{104E3}	\u{104E4}	\u{104E5}	\u{104E6}	\u{104E7}	\u{104E8}	\u{104E9}	\u{104EA}	\u{104EB}	\u{104EC}	\u{104ED}	\u{104EE}	\u{104EF}	\u{104F0}	\u{104F1}	\u{104F2}	\u{104F3}	\u{104F4}	\u{104F5}	\u{104F6}	\u{104F7}	\u{104F8}	\u{104F9}	\u{104FA}	\u{104FB}	\u{10597}	\u{10598}	\u{10599}	\u{1059A}	\u{1059B}	\u{1059C}	\u{1059D}	\u{1059E}	\u{1059F}	\u{105A0}	\u{105A1}	\u{105A3}	\u{105A4}	\u{105A5}	\u{105A6}	\u{105A7}	\u{105A8}	\u{105A9}	\u{105AA}	\u{105AB}	\u{105AC}	\u{105AD}	\u{105AE}	\u{105AF}	\u{105B0}	\u{105B1}	\u{105B3}	\u{105B4}	\u{105B5}	\u{105B6}	\u{105B7}	\u{105B8}	\u{105B9}	\u{105BB}	\u{105BC}	\u{10CC0}	\u{10CC1}	\u{10CC2}	\u{10CC3}	\u{10CC4}	\u{10CC5}	\u{10CC6}	\u{10CC7}	\u{10CC8}	\u{10CC9}	\u{10CCA}	\u{10CCB}	\u{10CCC}	\u{10CCD}	\u{10CCE}	\u{10CCF}	\u{10CD0}	\u{10CD1}	\u{10CD2}	\u{10CD3}	\u{10CD4}	\u{10CD5}	\u{10CD6}	\u{10CD7}	\u{10CD8}	\u{10CD9}	\u{10CDA}	\u{10CDB}	\u{10CDC}	\u{10CDD}	\u{10CDE}	\u{10CDF}	\u{10CE0}	\u{10CE1}	\u{10CE2}	\u{10CE3}	\u{10CE4}	\u{10CE5}	\u{10CE6}	\u{10CE7}	\u{10CE8}	\u{10CE9}	\u{10CEA}	\u{10CEB}	\u{10CEC}	\u{10CED}	\u{10CEE}	\u{10CEF}	\u{10CF0}	\u{10CF1}	\u{10CF2}	\u{10D70}	\u{10D71}	\u{10D72}	\u{10D73}	\u{10D74}	\u{10D75}	\u{10D76}	\u{10D77}	\u{10D78}	\u{10D79}	\u{10D7A}	\u{10D7B}	\u{10D7C}	\u{10D7D}	\u{10D7E}	\u{10D7F}	\u{10D80}	\u{10D81}	\u{10D82}	\u{10D83}	\u{10D84}	\u{10D85}	\u{118C0}	\u{118C1}	\u{118C2}	\u{118C3}	\u{118C4}	\u{118C5}	\u{118C6}	\u{118C7}	\u{118C8}	\u{118C9}	\u{118CA}	\u{118CB}	\u{118CC}	\u{118CD}	\u{118CE}	\u{118CF}	\u{118D0}	\u{118D1}	\u{118D2}	\u{118D3}	\u{118D4}	\u{118D5}	\u{118D6}	\u{118D7}	\u{118D8}	\u{118D9}	\u{118DA}	\u{118DB}	\u{118DC}	\u{118DD}	\u{118DE}	\u{118DF}	\u{16E60}	\u{16E61}	\u{16E62}	\u{16E63}	\u{16E64}	\u{16E65}	\u{16E66}	\u{16E67}	\u{16E68}	\u{16E69}	\u{16E6A}	\u{16E6B}	\u{16E6C}	\u{16E6D}	\u{16E6E}	\u{16E6F}	\u{16E70}	\u{16E71}	\u{16E72}	\u{16E73}	\u{16E74}	\u{16E75}	\u{16E76}	\u{16E77}	\u{16E78}	\u{16E79}	\u{16E7A}	\u{16E7B}	\u{16E7C}	\u{16E7D}	\u{16E7E}	\u{16E7F}	\u{16EBB}	\u{16EBC}	\u{16EBD}	\u{16EBE}	\u{16EBF}	\u{16EC0}	\u{16EC1}	\u{16EC2}	\u{16EC3}	\u{16EC4}	\u{16EC5}	\u{16EC6}	\u{16EC7}	\u{16EC8}	\u{16EC9}	\u{16ECA}	\u{16ECB}	\u{16ECC}	\u{16ECD}	\u{16ECE}	\u{16ECF}	\u{16ED0}	\u{16ED1}	\u{16ED2}	\u{16ED3}	\u{1DF41}	\u{1DF49}	\u{1DF4B}	\u{1DF4E}	\u{1DF52}	\u{1DF69}	\u{1DF6B}	\u{1DF6D}	\u{1DF6F}	\u{1DF73}	\u{1DF75}	\u{1DF77}	\u{1DF79}	\u{1DF7B}	\u{1DF7D}	\u{1DF7F}	ss	\u{1E922}	\u{1E923}	\u{1E924}	\u{1E925}	\u{1E926}	\u{1E927}	\u{1E928}	\u{1E929}	\u{1E92A}	\u{1E92B}	\u{1E92C}	\u{1E92D}	\u{1E92E}	\u{1E92F}	\u{1E930}	\u{1E931}	\u{1E932}	\u{1E933}	\u{1E934}	\u{1E935}	\u{1E936}	\u{1E937}	\u{1E938}	\u{1E939}	\u{1E93A}	\u{1E93B}	\u{1E93C}	\u{1E93D}	\u{1E93E}	\u{1E93F}	\u{1E940}	\u{1E941}	\u{1E942}	\u{1E943}`);
  var s = /\P{ASCII}/u;
  function c(t) {
    if (e(t), !s.test(t)) return t.toLowerCase();
    let n2 = ``;
    for (let e2 of t) n2 += a.get(e2.codePointAt(0)) ?? e2;
    return n2;
  }

  // src/contacts/normalization.ts
  function normalizeNameKey(value) {
    return c(value.trim().normalize("NFC")).normalize("NFC");
  }

  // src/phasingScripts/phase2To3/contactsSearchLogic.ts
  var FIELD_LABELS = {
    uniqueName: "Unique Name",
    casualName: "Casual Name",
    birthdate: "Birthdate",
    friends: "Friends",
    groups: "Groups",
    popoverNotes: "Popover notes"
  };
  function searchContactsSnapshot(snapshot, notes, query, selectedFields, selectedGroupIds = []) {
    const terms = normalizeNameKey(query).split(/\s+/).filter(Boolean);
    const selected = new Set(selectedFields);
    const groupFilter = new Set(selectedGroupIds);
    const groups = new Map(snapshot.groups.map((group) => [group.id, group.groupName]));
    const contacts = new Map(snapshot.contacts.map((contact) => [contact.id, contact]));
    const results = [];
    for (const contact of snapshot.contacts) {
      const contactGroupIds = contact.groupIds || [];
      if (groupFilter.size && !contactGroupIds.some((id) => groupFilter.has(id))) continue;
      if (!terms.length && !groupFilter.size) continue;
      const values = {
        uniqueName: [contact.uniqueName],
        casualName: contact.casualName ? [contact.casualName] : [],
        birthdate: contact.birthdate ? [contact.birthdate] : [],
        friends: (contact.friendIds || []).map((id) => contacts.get(id)?.uniqueName || "").filter(Boolean),
        groups: contactGroupIds.map((id) => groups.get(id) || "").filter(Boolean),
        popoverNotes: [contact.otherNotes || "", ...(notes[contact.id] || []).map((note) => note.body)].filter(Boolean)
      };
      const searchable = [...selected].flatMap((field2) => (values[field2] || []).map((value) => ({ field: field2, value, normalized: normalizeNameKey(value) })));
      if (terms.length && !terms.every((term) => searchable.some((item) => item.normalized.includes(term)))) continue;
      const matched = searchable.find((item) => terms.some((term) => item.normalized.includes(term))) || { value: contact.uniqueName, field: "uniqueName" };
      if (!matched) continue;
      const excerpt = matched.value.length > 120 ? matched.value.slice(0, 117) + "..." : matched.value;
      results.push({
        contactId: contact.id,
        uniqueName: contact.uniqueName,
        matchingFields: [...new Set(searchable.filter((item) => terms.some((term) => item.normalized.includes(term))).map((item) => FIELD_LABELS[item.field]))],
        excerpt
      });
    }
    return results.sort((left, right) => normalizeNameKey(left.uniqueName).localeCompare(normalizeNameKey(right.uniqueName)) || left.contactId.localeCompare(right.contactId));
  }

  // src/phasingScripts/phase2To3/createWordSearchModule.ts
  var POPOVER_ID2 = "ws-search-popover";
  var INPUT_ID = "ws-search-input";
  var RESULTS_ID = "ws-search-results";
  var TOPBAR_BTN_ID = "ws-search-topbar-btn";
  var BOTTOMBAR_BTN_ID = "ws-search-bottombar-btn";
  var MAX_DISPLAYED = 50;
  var activeScope = "bible";
  var contactsSnapshot = null;
  var contactsNotes = {};
  var contactsLoadPromise = null;
  var contactsGeneration = 0;
  var contactsAuthenticated = null;
  var contactsAuthKey = null;
  var contactsOwner = null;
  var contactsPageSearchQuarantined = false;
  function normalizeContactsNotes(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const record = value;
    const wrapped = record.byTarget;
    const targets = wrapped && typeof wrapped === "object" && !Array.isArray(wrapped) ? wrapped : record;
    const notes = /* @__PURE__ */ Object.create(null);
    for (const [target, entries] of Object.entries(targets)) {
      if (!Array.isArray(entries)) continue;
      notes[target] = entries.filter((entry) => entry && typeof entry.body === "string");
    }
    return notes;
  }
  function rejectContactsAuthorization(status, owner) {
    if (![401, 403, 404, 409].includes(status) || contactsOwner !== owner) return false;
    contactsGeneration++;
    contactsOwner = null;
    contactsAuthKey = null;
    contactsSnapshot = null;
    contactsNotes = {};
    contactsLoadPromise = null;
    document.getElementById("ws-contacts-group-options")?.replaceChildren();
    if (activeScope === "contacts") {
      activeSearchId++;
      clearDisplay();
      setStatus(status === 401 ? "Sign in to search Contacts." : status === 409 ? "Confirming account\u2026" : "Contacts search is not available for this account. Visit My pages to request access.");
    }
    return true;
  }
  var BOOK_DISPLAY = {
    Gen: "Genesis",
    Exo: "Exodus",
    Lev: "Leviticus",
    Num: "Numbers",
    Deu: "Deuteronomy",
    Jos: "Joshua",
    Jdg: "Judges",
    Rut: "Ruth",
    "1Sa": "1 Samuel",
    "2Sa": "2 Samuel",
    "1Ki": "1 Kings",
    "2Ki": "2 Kings",
    "1Ch": "1 Chronicles",
    "2Ch": "2 Chronicles",
    Ezr: "Ezra",
    Neh: "Nehemiah",
    Est: "Esther",
    Job: "Job",
    Psa: "Psalms",
    Pro: "Proverbs",
    Ecc: "Ecclesiastes",
    Sol: "Song of Songs",
    Isa: "Isaiah",
    Jer: "Jeremiah",
    Lam: "Lamentations",
    Eze: "Ezekiel",
    Dan: "Daniel",
    Hos: "Hosea",
    Joe: "Joel",
    Amo: "Amos",
    Oba: "Obadiah",
    Jon: "Jonah",
    Mic: "Micah",
    Nah: "Nahum",
    Hab: "Habakkuk",
    Zep: "Zephaniah",
    Hag: "Haggai",
    Zec: "Zechariah",
    Mal: "Malachi",
    Mat: "Matthew",
    Mrk: "Mark",
    Luk: "Luke",
    Jhn: "John",
    Act: "Acts",
    Rom: "Romans",
    "1Co": "1 Corinthians",
    "2Co": "2 Corinthians",
    Gal: "Galatians",
    Eph: "Ephesians",
    Php: "Philippians",
    Col: "Colossians",
    "1Th": "1 Thessalonians",
    "2Th": "2 Thessalonians",
    "1Ti": "1 Timothy",
    "2Ti": "2 Timothy",
    Tit: "Titus",
    Phm: "Philemon",
    Heb: "Hebrews",
    Jas: "James",
    "1Pe": "1 Peter",
    "2Pe": "2 Peter",
    "1Jn": "1 John",
    "2Jn": "2 John",
    "3Jn": "3 John",
    Jud: "Jude",
    Rev: "Revelation"
  };
  var BOOK_ALIASES = { Ezk: "Eze", Jol: "Joe", Sng: "Sol", Nam: "Nah" };
  var BOOK_ORDER = Object.fromEntries(Object.keys(BOOK_DISPLAY).map((k, i) => [k, i]));
  var BOOK_NAME_TO_CODE = (() => {
    const m = {};
    const add = (alias, code) => {
      m[alias.toLowerCase()] = code;
    };
    for (const [code, name] of Object.entries(BOOK_DISPLAY)) {
      add(code, code);
      add(name, code);
      add(name.replace(/\s+/g, ""), code);
    }
    for (const [alias, code] of Object.entries(BOOK_ALIASES)) add(alias, code);
    const extras = [
      // OT
      ["ge", "Gen"],
      ["gn", "Gen"],
      ["ex", "Exo"],
      ["exod", "Exo"],
      ["lv", "Lev"],
      ["nm", "Num"],
      ["nb", "Num"],
      ["dt", "Deu"],
      ["deut", "Deu"],
      ["josh", "Jos"],
      ["judg", "Jdg"],
      ["jg", "Jdg"],
      ["ru", "Rut"],
      ["1sam", "1Sa"],
      ["1 sam", "1Sa"],
      ["i sam", "1Sa"],
      ["i samuel", "1Sa"],
      ["2sam", "2Sa"],
      ["2 sam", "2Sa"],
      ["ii sam", "2Sa"],
      ["ii samuel", "2Sa"],
      ["1kgs", "1Ki"],
      ["1 kgs", "1Ki"],
      ["i kgs", "1Ki"],
      ["i kings", "1Ki"],
      ["2kgs", "2Ki"],
      ["2 kgs", "2Ki"],
      ["ii kgs", "2Ki"],
      ["ii kings", "2Ki"],
      ["1chr", "1Ch"],
      ["1 chr", "1Ch"],
      ["1chron", "1Ch"],
      ["i chronicles", "1Ch"],
      ["2chr", "2Ch"],
      ["2 chr", "2Ch"],
      ["2chron", "2Ch"],
      ["ii chronicles", "2Ch"],
      ["ezra", "Ezr"],
      ["neh", "Neh"],
      ["esth", "Est"],
      ["ps", "Psa"],
      ["pss", "Psa"],
      ["psalm", "Psa"],
      ["prov", "Pro"],
      ["pv", "Pro"],
      ["eccl", "Ecc"],
      ["qoh", "Ecc"],
      ["song", "Sol"],
      ["ss", "Sol"],
      ["sg", "Sol"],
      ["song of solomon", "Sol"],
      ["canticles", "Sol"],
      ["cant", "Sol"],
      ["isa", "Isa"],
      ["jer", "Jer"],
      ["lam", "Lam"],
      ["ezek", "Eze"],
      ["dan", "Dan"],
      ["hos", "Hos"],
      ["joel", "Joe"],
      ["amos", "Amo"],
      ["obad", "Oba"],
      ["jonah", "Jon"],
      ["mic", "Mic"],
      ["nah", "Nah"],
      ["hab", "Hab"],
      ["zeph", "Zep"],
      ["hag", "Hag"],
      ["zech", "Zec"],
      ["mal", "Mal"],
      // NT
      ["matt", "Mat"],
      ["mt", "Mat"],
      ["mk", "Mrk"],
      ["mar", "Mrk"],
      ["lk", "Luk"],
      ["jn", "Jhn"],
      ["joh", "Jhn"],
      ["acts", "Act"],
      ["rom", "Rom"],
      ["1cor", "1Co"],
      ["1 cor", "1Co"],
      ["i cor", "1Co"],
      ["i corinthians", "1Co"],
      ["2cor", "2Co"],
      ["2 cor", "2Co"],
      ["ii cor", "2Co"],
      ["ii corinthians", "2Co"],
      ["gal", "Gal"],
      ["eph", "Eph"],
      ["phil", "Php"],
      ["php", "Php"],
      ["col", "Col"],
      ["1th", "1Th"],
      ["1 th", "1Th"],
      ["1thess", "1Th"],
      ["i thess", "1Th"],
      ["2th", "2Th"],
      ["2 th", "2Th"],
      ["2thess", "2Th"],
      ["ii thess", "2Th"],
      ["1tim", "1Ti"],
      ["1 tim", "1Ti"],
      ["i tim", "1Ti"],
      ["i timothy", "1Ti"],
      ["2tim", "2Ti"],
      ["2 tim", "2Ti"],
      ["ii tim", "2Ti"],
      ["ii timothy", "2Ti"],
      ["titus", "Tit"],
      ["philem", "Phm"],
      ["phlm", "Phm"],
      ["heb", "Heb"],
      ["jas", "Jas"],
      ["1pt", "1Pe"],
      ["1 pet", "1Pe"],
      ["i pet", "1Pe"],
      ["i peter", "1Pe"],
      ["2pt", "2Pe"],
      ["2 pet", "2Pe"],
      ["ii pet", "2Pe"],
      ["ii peter", "2Pe"],
      ["1jn", "1Jn"],
      ["1 jn", "1Jn"],
      ["i jn", "1Jn"],
      ["i john", "1Jn"],
      ["2jn", "2Jn"],
      ["2 jn", "2Jn"],
      ["ii jn", "2Jn"],
      ["ii john", "2Jn"],
      ["3jn", "3Jn"],
      ["3 jn", "3Jn"],
      ["iii jn", "3Jn"],
      ["iii john", "3Jn"],
      ["jude", "Jud"],
      ["rev", "Rev"],
      ["apoc", "Rev"]
    ];
    for (const [alias, code] of extras) add(alias, code);
    return m;
  })();
  function parseVerseRefQuery(query) {
    const q = query.trim();
    const m = q.match(/^((?:\d\s*)?[a-z\s]+?)\s+(\d+)(?:[:.]\s*(\d+)(?:\s*[-\u2013\u2014]\s*(\d+))?)?$/i);
    if (!m) return null;
    const bookRaw = m[1].trim().toLowerCase();
    const chapter = parseInt(m[2], 10);
    const verse = m[3] ? parseInt(m[3], 10) : null;
    const endVerse = m[4] ? parseInt(m[4], 10) : null;
    const code = BOOK_NAME_TO_CODE[bookRaw];
    if (!code) return null;
    const bookName = BOOK_DISPLAY[code];
    if (!bookName) return null;
    let anchor = "";
    let displaySuffix = "";
    if (verse !== null) {
      anchor = endVerse !== null ? `#${verse}-${endVerse}` : `#${verse}`;
      displaySuffix = endVerse !== null ? `:${verse}-${endVerse}` : `:${verse}`;
    }
    const url = `https://servewell.net/-/${bookName.replace(/\s+/g, "-")}/${chapter}${anchor}`;
    const display = `${bookName} ${chapter}${displaySuffix}`;
    return { url, display };
  }
  function sortCanonical(refs) {
    return [...refs].sort((a2, b) => {
      const ma = a2.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
      const mb = b.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
      const ai = ma ? BOOK_ORDER[BOOK_ALIASES[ma[1]] ?? ma[1]] ?? 999 : 999;
      const bi = mb ? BOOK_ORDER[BOOK_ALIASES[mb[1]] ?? mb[1]] ?? 999 : 999;
      return ai - bi || parseInt(ma?.[2] ?? "0") - parseInt(mb?.[2] ?? "0") || parseInt(ma?.[3] ?? "0") - parseInt(mb?.[3] ?? "0");
    });
  }
  function formatVerseRef(ref) {
    const m = ref.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
    if (!m) return ref;
    const code = BOOK_ALIASES[m[1]] ?? m[1];
    return `${BOOK_DISPLAY[code] ?? m[1]} ${m[2]}:${m[3]}`;
  }
  function verseUrl(ref) {
    const m = ref.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
    if (!m) return null;
    const code = BOOK_ALIASES[m[1]] ?? m[1];
    const bookName = BOOK_DISPLAY[code];
    if (!bookName) return null;
    return `https://servewell.net/-/${bookName.replace(/\s+/g, "-")}/${m[2]}#${m[3]}`;
  }
  function esc(s2) {
    return s2.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  var STYLES = `
#ws-search-popover {
  position: fixed;
  top: 62px;
  right: 0.75rem;
  left: 0.75rem;
  width: min(calc(100vw - 1.5rem), 380px);
  box-sizing: border-box;
}
@media (min-width: 540px) {
  #ws-search-popover {
    left: auto;
  }
  #ws-search-input { font-size: 1.05rem; }
  #ws-search-status { font-size: 0.88rem; }
  .ws-sr-verse-link { font-size: 0.97rem; }
  .ws-sr-word-link { font-size: 1rem; }
  #ws-see-text-bar { font-size: 0.85rem; }
  .ws-sr-verse-text { font-size: 0.84rem; }
}
#ws-search-popover {
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--panel);
  padding: 0.65rem 0.75rem 0.5rem;
  margin: 0;
  box-shadow: 0 4px 16px rgba(0,0,0,0.18);
  display: flex;
  flex-direction: column;
  gap: 0;
}
#ws-search-popover:not(:popover-open) { display: none; }
#ws-see-text-bar[hidden] { display: none; }

#ws-search-input {
  width: 100%;
  font-size: 0.97rem;
  padding: 0.35rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.4rem;
  background: var(--bg);
  color: var(--fg);
  box-sizing: border-box;
}

#ws-search-scopes, #ws-contacts-search-fields { display: flex; flex-wrap: wrap; gap: .45rem .8rem; border: 0; padding: .35rem 0; margin: 0; font-size: .82rem; color: var(--fg); }
#ws-search-scopes label, #ws-contacts-search-fields label { display: inline-flex; align-items: center; gap: .25rem; color: var(--fg); }
#ws-search-popover input, #ws-search-popover select, #ws-search-popover button { color: var(--fg); }
#ws-search-popover input[type="radio"], #ws-search-popover input[type="checkbox"] { accent-color: #2563eb; }
#ws-contacts-search-options { display: grid; gap: .35rem; padding: .2rem 0 .45rem; }
#ws-contacts-search-options[hidden] { display: none; }
#ws-contacts-group-filter { border-top: 1px solid var(--border); padding-top: .25rem; color: var(--fg); }
#ws-contacts-group-filter summary { cursor: pointer; color: var(--fg); font-size: .84rem; }
#ws-contacts-group-options { display: flex; flex-wrap: wrap; gap: .3rem .65rem; padding: .4rem 0 .1rem; }
#ws-contacts-group-options label { display: inline-flex; align-items: center; gap: .25rem; color: var(--fg); font-size: .8rem; }
#ws-contacts-group-empty { color: var(--muted); font-size: .78rem; }
.ws-contact-result { display: grid; gap: .15rem; padding: .45rem .5rem; color: var(--fg); text-decoration: none; }
.ws-contact-result:hover, .ws-contact-result:focus { background: var(--bg); }
.ws-contact-result small { color: var(--muted); line-height: 1.35; }
.ws-contact-highlight { outline: 2px solid #d56f13; outline-offset: 3px; }
.ws-contact-cue { color: #d56f13; font-size: .9em; animation: ws-contact-cue 0.6s ease-in-out 3 alternate; }
@keyframes ws-contact-cue { to { transform: translateX(4px); } }
@media (prefers-reduced-motion: reduce) { .ws-contact-cue { animation: none; } }

#ws-search-status {
  font-size: 0.8rem;
  color: var(--muted);
  min-height: 1.3em;
  padding: 0.25rem 0.1rem 0.1rem;
}

#ws-search-results {
  list-style: none;
  padding: 0;
  margin: 0;
  max-height: 55vh;
  overflow-y: auto;
  overscroll-behavior: contain;
}

#ws-search-results li {
  border-top: 1px solid var(--border);
}
#ws-search-results:empty { border: none; }

.ws-sr-verse-link {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.5rem;
  padding: 0.4rem 0.4rem;
  text-decoration: none;
  color: var(--fg);
  font-size: 0.88rem;
}
.ws-sr-verse-link:hover, .ws-sr-verse-link:focus {
  background: var(--bg);
  border-radius: 0.3rem;
}
.ws-sr-ref { font-weight: 600; white-space: nowrap; }
.ws-sr-hint {
  font-size: 0.78rem;
  color: var(--muted);
  padding: 0.35rem 0.4rem 0.1rem;
  font-style: italic;
  border-top: none !important;
}
.ws-sr-word-link {
  display: block;
  padding: 0.38rem 0.4rem;
  border-radius: 0.35rem;
  text-decoration: none;
  color: var(--fg);
  font-size: 0.9rem;
}
.ws-sr-word-link:hover, .ws-sr-word-link:focus { background: var(--bg); }
button.ws-sr-word-link { background: none; border: none; cursor: pointer; text-align: left; width: 100%; font-family: inherit; }
.ws-sr-trad-hint { color: var(--muted); font-style: italic; font-size: 0.85em; }
.ws-sr-ws-lemma { font-weight: 700; letter-spacing: 0.04em; }
.ws-sr-count {
  font-size: 0.78em;
  color: var(--muted);
  margin-left: 0.35em;
}
#ws-see-text-bar {
  font-size: 0.78rem;
  color: var(--muted);
  padding: 0.15rem 0.1rem 0;
  display: flex;
  gap: 0.6rem;
  align-items: center;
}
#ws-see-text-bar label { cursor: pointer; user-select: none; display: inline-flex; align-items: center; gap: 0.3em; }
.ws-sr-verse-text {
  font-size: 0.76rem;
  padding: 0.15rem 0.4rem 0.3rem;
  color: var(--muted);
  line-height: 1.55;
}
.ws-sr-trad { font-size: 0.9rem; }
#ws-similar-words { font-size: 0.8rem; color: var(--muted); margin: 0.15rem 0 0.25rem; line-height: 1.7; }
#ws-similar-words button {
  border: 1px solid var(--border);
  border-radius: 0.8rem;
  background: none;
  color: var(--ink, inherit);
  font: inherit;
  padding: 0 0.5rem;
  cursor: pointer;
}
#ws-similar-words button:hover { background: var(--hover-bg); color: var(--hover-fg); }
.ws-sr-text-label { font-weight: 600; }
.ws-sr-nav-link {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.4rem 0.4rem;
  text-decoration: none;
  color: var(--fg);
  font-size: 0.9rem;
  font-weight: 600;
}
.ws-sr-nav-link:hover, .ws-sr-nav-link:focus { background: var(--bg); border-radius: 0.3rem; }
.ws-sr-nav-link::before { content: '\u2192'; color: var(--muted); font-weight: 400; }
.ws-sr-partial .ws-sr-ref { font-weight: 400; }
.ws-sr-partial { opacity: 0.7; }
.ws-sr-verse-text mark {
  background: #ffe08a;
  color: #1a1a1a;
  border-radius: 0.1em;
  padding: 0 0.1em;
}
:root[data-theme="dark"] .ws-sr-verse-text mark {
  background: #7a5f00;
  color: #f5e6a3;
}
`;
  var injected = false;
  function injectOnce() {
    if (injected) return;
    injected = true;
    activeScope = window.location.pathname.startsWith("/my/contacts/") ? "contacts" : "bible";
    if (!document.getElementById("ws-search-styles")) {
      const style = document.createElement("style");
      style.id = "ws-search-styles";
      style.textContent = STYLES;
      document.head.appendChild(style);
    }
    if (!document.getElementById(POPOVER_ID2)) {
      const popover = document.createElement("div");
      popover.id = POPOVER_ID2;
      popover.setAttribute("popover", "");
      popover.innerHTML = `
<fieldset id="ws-search-scopes" aria-label="Search scope">
  <label><input type="radio" name="ws-search-scope" value="this-page"> This page</label>
  <label><input type="radio" name="ws-search-scope" value="bible"> Bible</label>
  <label><input type="radio" name="ws-search-scope" value="contacts"> Contacts</label>
</fieldset>
<input id="${INPUT_ID}" type="search" placeholder="Search\u2026" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Search">
<div id="ws-contacts-search-options" hidden>
  <fieldset id="ws-contacts-search-fields" aria-label="Search in">
    <label><input type="checkbox" data-contacts-search-field="uniqueName" checked> Unique Name</label>
    <label><input type="checkbox" data-contacts-search-field="casualName" checked> Casual Name</label>
    <label><input type="checkbox" data-contacts-search-field="birthdate" checked> Birthdate</label>
    <label><input type="checkbox" data-contacts-search-field="friends" checked> Friends</label>
    <label><input type="checkbox" data-contacts-search-field="groups" checked> Groups</label>
    <label><input type="checkbox" data-contacts-search-field="otherNotes" checked> Other Notes</label>
    <label><input type="checkbox" data-contacts-search-field="popoverNotes" checked> Popover notes</label>
  </fieldset>
  <details id="ws-contacts-group-filter">
    <summary>Filter by group</summary>
    <div id="ws-contacts-group-options"></div>
    <span id="ws-contacts-group-empty" hidden>No groups yet.</span>
  </details>
</div>
<div id="ws-search-status" aria-live="polite"></div><div id="ws-similar-words" hidden></div><div id="ws-see-text-bar">Show: <label><input type="checkbox" id="ws-show-lit"> Literal</label> <label><input type="checkbox" id="ws-show-trad"> Traditional</label></div><ul id="${RESULTS_ID}" role="list" aria-label="Search results"></ul>`;
      document.body.appendChild(popover);
    }
    const scopeRadios = Array.from(document.querySelectorAll('input[name="ws-search-scope"]'));
    for (const radio of scopeRadios) radio.checked = radio.value === activeScope;
    syncSearchScopeUi();
    scopeRadios.forEach((radio) => radio.addEventListener("change", () => {
      if (!radio.checked) return;
      activeSearchId++;
      activeScope = radio.value;
      syncSearchScopeUi();
      clearDisplay();
      const query = document.getElementById(INPUT_ID)?.value || "";
      if (activeScope === "contacts") {
        const searchId = activeSearchId;
        void ensureContactsSnapshot().then((ready) => {
          if (ready && query && searchId === activeSearchId && activeScope === "contacts") void handleInput(query);
        });
      } else if (query) void handleInput(query);
    }));
    document.querySelectorAll("[data-contacts-search-field]").forEach((input) => input.addEventListener("change", () => {
      if (activeScope === "contacts") void handleInput(document.getElementById(INPUT_ID)?.value || "");
    }));
    window.addEventListener("servewell-contacts-snapshot", (event) => {
      const detail = event.detail;
      const sample = detail?.sample === true && document.getElementById("contact-sample-snapshot");
      if (!sample && (!contactsOwner || detail?.ownerId !== contactsOwner)) return;
      if (!detail?.snapshot || !Array.isArray(detail.snapshot.contacts) || !Array.isArray(detail.snapshot.groups)) return;
      contactsGeneration++;
      contactsSnapshot = detail.snapshot;
      contactsNotes = normalizeContactsNotes(detail.notes);
      contactsLoadPromise = Promise.resolve(true);
      populateContactsGroupFilter();
      if (activeScope === "contacts") void handleInput(document.getElementById(INPUT_ID)?.value || "");
    });
    window.addEventListener("servewell-auth-changed", (event) => {
      const detail = event.detail;
      const authenticated = Boolean(detail?.authenticated);
      const owner = authenticated && typeof detail?.userId === "string" && detail.userId ? detail.userId : null;
      if (window.location.pathname === "/my/contacts/" && !document.getElementById("contact-sample-snapshot")) {
        if (detail?.source === "contacts-shield" && authenticated && owner) {
          contactsPageSearchQuarantined = false;
        } else if (detail?.status === "pending" || detail?.status === "unavailable" || !owner || contactsOwner && owner !== contactsOwner) {
          contactsPageSearchQuarantined = true;
          if (activeScope === "this-page") {
            activeSearchId++;
            clearDisplay();
          }
        }
      }
      const authKey = JSON.stringify([authenticated, owner, Array.isArray(detail?.roles) ? [...detail.roles].sort() : []]);
      const initial = contactsAuthenticated === null;
      if (!initial && authKey === contactsAuthKey) return;
      contactsAuthenticated = authenticated;
      contactsAuthKey = authKey;
      contactsOwner = owner;
      contactsGeneration++;
      contactsSnapshot = null;
      contactsNotes = {};
      contactsLoadPromise = null;
      document.getElementById("ws-contacts-group-options")?.replaceChildren();
      if (activeScope === "contacts") {
        activeSearchId++;
        clearDisplay();
        const query = document.getElementById(INPUT_ID)?.value || "";
        if (query || document.getElementById("contact-sample-snapshot")) void handleInput(query);
        else if (!owner) setStatus(authenticated ? "Confirming account\u2026" : "Sign in to search Contacts.");
      }
    });
    for (const id of [TOPBAR_BTN_ID, BOTTOMBAR_BTN_ID]) {
      document.getElementById(id)?.setAttribute("popovertarget", POPOVER_ID2);
    }
    document.getElementById(POPOVER_ID2)?.addEventListener("toggle", (e2) => {
      if (e2.newState === "open") {
        activeScope = window.location.pathname.startsWith("/my/contacts/") ? "contacts" : "bible";
        scopeRadios.forEach((radio) => {
          radio.checked = radio.value === activeScope;
        });
        syncSearchScopeUi();
        setTimeout(() => document.getElementById(INPUT_ID)?.focus(), 30);
        if (activeScope !== "contacts") {
          prefetchIndex();
          prefetchTradIndex();
          void loadMajorityText();
        }
      } else {
        activeSearchId++;
        const inp = document.getElementById(INPUT_ID);
        if (inp) inp.value = "";
        clearDisplay();
      }
    });
    document.getElementById(INPUT_ID)?.addEventListener("input", (e2) => {
      handleInput(e2.target.value);
    });
    document.getElementById(RESULTS_ID)?.addEventListener("click", (e2) => {
      const btn = e2.target.closest("[data-lemma]");
      if (!btn) return;
      const lemma = btn.getAttribute("data-lemma");
      if (!lemma) return;
      const tradKey = btn.getAttribute("data-trad-key");
      const searchValue = tradKey || lemma;
      if (tradKey) pendingTradResolutions.set(tradKey, lemma);
      const inp = document.getElementById(INPUT_ID);
      if (inp) inp.value = searchValue;
      handleInput(searchValue);
    });
    document.getElementById(INPUT_ID)?.addEventListener("keydown", (e2) => {
      if (e2.key === "Enter" && currentVerseUrl) {
        e2.preventDefault();
        window.location.href = currentVerseUrl;
      }
    });
    for (const id of ["ws-show-lit", "ws-show-trad"]) {
      document.getElementById(id)?.addEventListener("change", () => {
        void updateVerseText();
      });
    }
  }
  function setStatus(msg) {
    const el2 = document.getElementById("ws-search-status");
    if (el2) el2.textContent = msg;
  }
  function syncSearchScopeUi() {
    const contactsOptions = document.getElementById("ws-contacts-search-options");
    const showText = document.getElementById("ws-see-text-bar");
    const input = document.getElementById(INPUT_ID);
    if (contactsOptions) contactsOptions.hidden = activeScope !== "contacts";
    if (showText) showText.hidden = activeScope !== "bible";
    if (input) {
      input.placeholder = activeScope === "contacts" ? "Search contacts\u2026" : activeScope === "this-page" ? "Search this page\u2026" : "Search Bible words\u2026";
      input.setAttribute("aria-label", activeScope === "contacts" ? "Search contacts" : activeScope === "this-page" ? "Search this page" : "Search Bible words");
    }
  }
  function populateContactsGroupFilter() {
    const options = document.getElementById("ws-contacts-group-options");
    const empty = document.getElementById("ws-contacts-group-empty");
    if (!options || !empty || !contactsSnapshot) return;
    const selected = new Set(Array.from(options.querySelectorAll("input:checked"), (input) => input.value));
    options.replaceChildren();
    empty.hidden = contactsSnapshot.groups.length > 0;
    for (const group of contactsSnapshot.groups) {
      const label = document.createElement("label");
      const checkbox2 = document.createElement("input");
      checkbox2.type = "checkbox";
      checkbox2.value = group.id;
      checkbox2.checked = selected.has(group.id);
      checkbox2.addEventListener("change", () => {
        if (activeScope === "contacts") void handleInput(document.getElementById(INPUT_ID)?.value || "");
      });
      label.appendChild(checkbox2);
      label.appendChild(document.createTextNode(group.groupName));
      options.appendChild(label);
    }
  }
  async function ensureContactsSnapshot() {
    if (contactsSnapshot) return true;
    if (contactsLoadPromise) return contactsLoadPromise;
    const sample = document.getElementById("contact-sample-snapshot");
    if (sample) {
      try {
        const snapshot = JSON.parse(sample.textContent || "{}");
        if (!Array.isArray(snapshot.contacts) || !Array.isArray(snapshot.groups)) throw new Error("Invalid sample.");
        contactsSnapshot = snapshot;
        contactsNotes = normalizeContactsNotes(JSON.parse(document.getElementById("contact-popover-notes")?.textContent || "{}"));
        populateContactsGroupFilter();
        return true;
      } catch {
        setStatus("Could not load Contacts.");
        return false;
      }
    }
    if (!contactsOwner) {
      setStatus(contactsAuthenticated === false ? "Sign in to search Contacts." : "Confirming account\u2026");
      return false;
    }
    const owner = contactsOwner;
    const generation = contactsGeneration;
    contactsLoadPromise = (async () => {
      setStatus("Loading Contacts\u2026");
      try {
        const response = await fetch("/api/my/contacts", { headers: { Accept: "application/json", "X-Contacts-Owner": owner }, cache: "no-store" });
        if (rejectContactsAuthorization(response.status, owner)) return false;
        if (generation !== contactsGeneration) return false;
        if (!response.ok) throw new Error("Could not load Contacts.");
        const snapshot = await response.json();
        if (generation !== contactsGeneration) return false;
        const notesResponse = await fetch("/api/my/contacts/notes", { headers: { Accept: "application/json", "X-Contacts-Owner": owner }, cache: "no-store" });
        if (rejectContactsAuthorization(notesResponse.status, owner)) return false;
        if (generation !== contactsGeneration) return false;
        const notes = notesResponse.ok ? normalizeContactsNotes(await notesResponse.json()) : {};
        if (generation !== contactsGeneration) return false;
        contactsSnapshot = snapshot;
        contactsNotes = notes;
        populateContactsGroupFilter();
        setStatus("");
        return true;
      } catch {
        if (generation !== contactsGeneration) return false;
        contactsSnapshot = null;
        contactsNotes = {};
        setStatus("Could not load Contacts.");
        return false;
      } finally {
        if (generation === contactsGeneration) contactsLoadPromise = null;
      }
    })();
    return contactsLoadPromise;
  }
  async function handleContactsSearch(query, searchId) {
    const list = document.getElementById(RESULTS_ID);
    if (!(list instanceof HTMLUListElement)) return;
    const ready = await ensureContactsSnapshot();
    if (searchId !== activeSearchId) return;
    if (!ready || !contactsSnapshot) {
      list.replaceChildren();
      return;
    }
    const fields = Array.from(document.querySelectorAll("[data-contacts-search-field]:checked")).map((input) => input.dataset.contactsSearchField);
    const groupIds = Array.from(document.querySelectorAll("#ws-contacts-group-options input:checked"), (input) => input.value);
    const terms = query.trim();
    if (!terms && !groupIds.length) {
      list.replaceChildren();
      setStatus("Enter search terms or choose a group.");
      return;
    }
    const results = searchContactsSnapshot(contactsSnapshot, contactsNotes, terms, fields, groupIds);
    list.replaceChildren();
    setStatus(results.length ? `${results.length} contact${results.length === 1 ? "" : "s"} found.` : "No matching contacts.");
    for (const result of results.slice(0, MAX_DISPLAYED)) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.className = "ws-contact-result";
      link.href = `/my/contacts/#contact-${encodeURIComponent(result.contactId)}`;
      const title = document.createElement("strong");
      title.textContent = result.uniqueName;
      const detail = document.createElement("small");
      detail.textContent = `${result.matchingFields.join(", ") || "Group filter"}: ${result.excerpt}`;
      link.appendChild(title);
      link.appendChild(detail);
      link.addEventListener("click", (event) => {
        if (window.location.pathname !== "/my/contacts/") return;
        const target = document.getElementById(`contact-${result.contactId}`);
        if (!target) return;
        event.preventDefault();
        history.replaceState(null, "", `#contact-${encodeURIComponent(result.contactId)}`);
        target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
        target.classList.add("ws-contact-highlight");
        const trigger = target.querySelector(".contact-trigger");
        if (trigger) {
          const cue = document.createElement("span");
          cue.className = "ws-contact-cue";
          cue.textContent = " \u261E";
          cue.setAttribute("aria-hidden", "true");
          trigger.appendChild(cue);
          setTimeout(() => cue.remove(), 1800);
        }
        setTimeout(() => target.classList.remove("ws-contact-highlight"), 1800);
      });
      item.appendChild(link);
      list.appendChild(item);
    }
  }
  function handleThisPageSearch(query) {
    const list = document.getElementById(RESULTS_ID);
    if (!(list instanceof HTMLUListElement)) return;
    if (contactsPageSearchQuarantined && window.location.pathname === "/my/contacts/") {
      list.replaceChildren();
      setStatus("Contacts are hidden until account verification completes.");
      return;
    }
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const page = document.querySelector(".chapter-page") || document.querySelector("main") || document.body;
    const text = page.textContent || "";
    const normalized = text.toLocaleLowerCase();
    list.replaceChildren();
    if (!terms.length) {
      setStatus("");
      return;
    }
    if (!terms.every((term) => normalized.includes(term))) {
      setStatus("No matches on this page.");
      return;
    }
    const firstTerm = terms[0];
    const index = normalized.indexOf(firstTerm);
    const excerpt = text.slice(Math.max(0, index - 60), Math.min(text.length, index + firstTerm.length + 100)).replace(/\s+/g, " ").trim();
    const item = document.createElement("li");
    const result = document.createElement("a");
    result.className = "ws-contact-result";
    result.href = window.location.pathname + window.location.search;
    const title = document.createElement("strong");
    title.textContent = document.title || "This page";
    const detail = document.createElement("small");
    detail.textContent = excerpt;
    result.appendChild(title);
    result.appendChild(detail);
    item.appendChild(result);
    list.appendChild(item);
    setStatus("Match on this page.");
  }
  async function showSimilarWords(words, searchId) {
    const index = await loadSimilarWords();
    const box = document.getElementById("ws-similar-words");
    if (!box || searchId !== activeSearchId) return;
    const suggestions = suggestSimilarWords(words, index);
    box.hidden = suggestions.length === 0;
    box.replaceChildren(...suggestions.length ? ["Try also: "] : [], ...suggestions.flatMap(({ typed, similar }) => [
      ...suggestions.length > 1 ? [` ${typed} \u2192 `] : [],
      ...similar.flatMap((word) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = word;
        button.setAttribute("aria-label", `Search for ${word} instead of ${typed}`);
        button.addEventListener("click", () => {
          const input = document.getElementById(INPUT_ID);
          if (!input) return;
          input.value = input.value.trim().split(/\s+/).map((part) => part === typed ? word : part).join(" ");
          input.focus();
          void handleInput(input.value);
        });
        return [button, " "];
      })
    ]));
  }
  function hideSimilarWords() {
    const box = document.getElementById("ws-similar-words");
    if (box) box.hidden = true;
  }
  function clearDisplay() {
    hideSimilarWords();
    const ul = document.getElementById(RESULTS_ID);
    if (ul) ul.innerHTML = "";
    setStatus("");
    currentAllRenderingsByVerse = /* @__PURE__ */ new Map();
    currentLitByVerse = /* @__PURE__ */ new Map();
    currentTradByVerse = /* @__PURE__ */ new Map();
    currentVerseUrl = null;
    for (const id of ["ws-show-lit", "ws-show-trad"]) {
      const cb = document.getElementById(id);
      if (cb) cb.checked = false;
    }
  }
  function bookSuggestionHtml(query) {
    const q = query.trim().toLowerCase();
    if (q.length < 2 || /\d/.test(q)) return "";
    let code = BOOK_NAME_TO_CODE[q];
    if (!code) {
      for (const [alias, c2] of Object.entries(BOOK_NAME_TO_CODE)) {
        if (alias.startsWith(q)) {
          code = c2;
          break;
        }
      }
    }
    if (!code) return "";
    const bookName = BOOK_DISPLAY[code];
    if (!bookName) return "";
    const url = `https://servewell.net/-/${bookName.replace(/\s+/g, "-")}/1`;
    return `<li><a class="ws-sr-nav-link" href="${esc(url)}">${esc(bookName)} 1</a></li>`;
  }
  function showWordLinks(matches, idx, tradSuggestions = [], bookSugHtml = "") {
    const ul = document.getElementById(RESULTS_ID);
    if (!ul) return;
    const tradItems = tradSuggestions.map(({ lemma, tradKey }) => {
      const count = idx[lemma];
      const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : "";
      return `<li><button class="ws-sr-word-link" data-lemma="${esc(lemma)}" data-trad-key="${esc(tradKey)}">${esc(lemma)}${countHtml} <span class="ws-sr-trad-hint">(${esc(tradKey)})</span></button></li>`;
    }).join("");
    const wordItems = matches.map((lemma) => {
      const count = idx[lemma];
      const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : "";
      return `<li><button class="ws-sr-word-link" data-lemma="${esc(lemma)}">${esc(lemma)}${countHtml}</button></li>`;
    }).join("");
    ul.innerHTML = bookSugHtml + tradItems + wordItems;
  }
  function showVerseResults(verseRefs, primaryLemma, resolvedCount, hasOverflow, wordStudyHtml = "", partialRefs = [], partialLabel = "Partial Matches:", bookSugHtml = "") {
    const ul = document.getElementById(RESULTS_ID);
    if (!ul) return;
    const slice = verseRefs.slice(0, MAX_DISPLAYED);
    const items = slice.map((vr) => {
      const display = formatVerseRef(vr);
      const url = verseUrl(vr);
      const textDivs = `<div class="ws-sr-verse-text ws-sr-lit" hidden></div><div class="ws-sr-verse-text ws-sr-trad" hidden></div>`;
      return url ? `<li data-vr="${esc(vr)}"><a class="ws-sr-verse-link" href="${esc(url)}"><span class="ws-sr-ref">${esc(display)}</span></a>${textDivs}</li>` : `<li data-vr="${esc(vr)}"><span class="ws-sr-verse-link"><span class="ws-sr-ref">${esc(display)}</span></span>${textDivs}</li>`;
    }).join("");
    const overflow = hasOverflow ? "+" : "";
    const hint = verseRefs.length > MAX_DISPLAYED ? `<li class="ws-sr-hint">Showing ${MAX_DISPLAYED} of ${verseRefs.length}${overflow} \u2014 keep typing to narrow down</li>` : "";
    const versesHint = wordStudyHtml && verseRefs.length > 0 ? `<li class="ws-sr-hint">Matching verses:</li>` : "";
    const showPartials = resolvedCount !== 1 && partialRefs.length > 0 && (resolvedCount === 0 || verseRefs.length < 10);
    const partialSection = showPartials ? `<li class="ws-sr-hint">${esc(partialLabel)}</li>` + partialRefs.slice(0, 20).map((vr) => {
      const display = formatVerseRef(vr);
      const url = verseUrl(vr);
      const textDivs = `<div class="ws-sr-verse-text ws-sr-lit" hidden></div><div class="ws-sr-verse-text ws-sr-trad" hidden></div>`;
      return url ? `<li data-vr="${esc(vr)}"><a class="ws-sr-verse-link ws-sr-partial" href="${esc(url)}"><span class="ws-sr-ref">${esc(display)}</span></a>${textDivs}</li>` : `<li data-vr="${esc(vr)}"><span class="ws-sr-verse-link ws-sr-partial"><span class="ws-sr-ref">${esc(display)}</span></span>${textDivs}</li>`;
    }).join("") : "";
    ul.innerHTML = bookSugHtml + wordStudyHtml + versesHint + items + hint + partialSection;
    const overflowNote = "";
    if (resolvedCount > 1) {
      setStatus(`${verseRefs.length}${overflow} verses match all terms`);
    } else {
      setStatus(`${verseRefs.length}${overflow} verses for "${primaryLemma}"${verseRefs.length ? " \u2014 type more words to narrow" : ""}`);
    }
    const litCb = document.getElementById("ws-show-lit");
    const tradCb = document.getElementById("ws-show-trad");
    if (litCb?.checked || tradCb?.checked) {
      void updateVerseText();
    }
  }
  var activeSearchId = 0;
  var currentAllRenderingsByVerse = /* @__PURE__ */ new Map();
  var currentLitByVerse = /* @__PURE__ */ new Map();
  var currentTradByVerse = /* @__PURE__ */ new Map();
  var currentVerseUrl = null;
  var currentRawTerms = [];
  var pendingTradResolutions = /* @__PURE__ */ new Map();
  function escapeRegex(s2) {
    return s2.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function highlightRenderings(text, renderings) {
    let result = esc(text);
    for (const rendering of renderings) {
      const noTags = rendering.replace(/<[^>]*>/g, " ").replace(/\[[^\]]*\]/g, " ").trim();
      if (/^[\d,]+$/.test(noTags) && noTags.length >= 2) {
        try {
          result = result.replace(new RegExp(`\\b(${escapeRegex(noTags)})\\b`, "gi"), "<mark>$1</mark>");
        } catch {
        }
        continue;
      }
      const cleaned = noTags.replace(/[^a-zA-Z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
      if (!cleaned || cleaned.length < 2) continue;
      try {
        result = result.replace(new RegExp(`\\b(${escapeRegex(cleaned)})\\b`, "gi"), "<mark>$1</mark>");
      } catch {
      }
    }
    return result;
  }
  function traditionalTextHtml(vr, renderings) {
    const typed = currentRawTerms.map((term) => new RegExp(`\\b${escapeRegex(term)}\\b`, "i"));
    return textsToShow(currentTradByVerse.get(vr) ?? "", majorityTextOf(vr), currentNtText(), typed).map(({ text, label }) => {
      const html = highlightRenderings(withReverentCapitals(text, reverentCapitalPositions(text), reverentCapitalsOn()), renderings);
      return `<div>${label ? `<span class="ws-sr-text-label">${label}:</span> ` : ""}${html}</div>`;
    }).join("");
  }
  async function updateVerseText() {
    const ul = document.getElementById(RESULTS_ID);
    if (!ul) return;
    const showLit = document.getElementById("ws-show-lit")?.checked ?? false;
    const showTrad = document.getElementById("ws-show-trad")?.checked ?? false;
    for (const li of ul.querySelectorAll("li[data-vr]")) {
      const vr = li.dataset.vr ?? "";
      const renderings = /* @__PURE__ */ new Set([...currentAllRenderingsByVerse.get(vr) ?? [], ...currentRawTerms]);
      const litDiv = li.querySelector(".ws-sr-lit");
      const tradDiv = li.querySelector(".ws-sr-trad");
      if (litDiv) {
        if (showLit) {
          if (!litDiv.dataset.loaded) {
            const text = currentLitByVerse.get(vr) ?? "";
            litDiv.innerHTML = text ? highlightRenderings(text, renderings) : "";
            litDiv.dataset.loaded = "1";
          }
          litDiv.removeAttribute("hidden");
        } else {
          litDiv.setAttribute("hidden", "");
        }
      }
      if (tradDiv) {
        if (showTrad) {
          if (!tradDiv.dataset.loaded) {
            tradDiv.innerHTML = traditionalTextHtml(vr, renderings);
            tradDiv.dataset.loaded = "1";
          }
          tradDiv.removeAttribute("hidden");
        } else {
          tradDiv.setAttribute("hidden", "");
        }
      }
    }
  }
  async function handleInput(rawQuery) {
    const searchId = ++activeSearchId;
    const query = rawQuery.trim();
    hideSimilarWords();
    if (activeScope === "contacts") {
      currentVerseUrl = null;
      await handleContactsSearch(query, searchId);
      return;
    }
    if (activeScope === "this-page") {
      currentVerseUrl = null;
      handleThisPageSearch(query);
      return;
    }
    if (!query) {
      clearDisplay();
      return;
    }
    currentRawTerms = query.split(/\s+/).filter(Boolean).map((t) => t.toLowerCase());
    currentRawTerms = currentRawTerms.map((t) => canonicalNumericForm(t) ?? t);
    currentAllRenderingsByVerse = /* @__PURE__ */ new Map();
    const verseRef = parseVerseRefQuery(query);
    if (verseRef) {
      currentVerseUrl = verseRef.url;
      const ul = document.getElementById(RESULTS_ID);
      if (ul) ul.innerHTML = `<li><a class="ws-sr-nav-link" href="${esc(verseRef.url)}">${esc(verseRef.display)}</a></li>`;
      setStatus("Go to verse");
      return;
    }
    currentVerseUrl = null;
    const majorityReady = loadMajorityText();
    const bookSugHtml = bookSuggestionHtml(query);
    let idx = getIndexSync();
    if (!idx) {
      if (isIndexLoadFailed()) {
        setStatus("Search index unavailable.");
        return;
      }
      setStatus("Loading index\u2026");
      idx = await loadIndex();
      if (searchId !== activeSearchId) return;
      if (!idx) {
        setStatus("Search index unavailable.");
        return;
      }
    }
    const tokens = parseQueryTokens(query);
    const resolutions = tokens.map((t) => ({ token: t, res: resolveToken(t, idx) }));
    const tradIdx = getTradIndexSync();
    const tradResolvedOriginals = /* @__PURE__ */ new Map();
    const tradResolvedRawFiles = /* @__PURE__ */ new Map();
    const tradBypassedCandidates = /* @__PURE__ */ new Map();
    if (tradIdx) {
      for (const r2 of resolutions) {
        if (r2.res.kind === "unresolved") {
          const raw = findTraditionalWord(r2.token, tradIdx);
          if (!raw) continue;
          const target = raw in idx ? raw : raw.replace(/_\d+$/, "");
          if (target && target in idx) {
            r2.res = { kind: "resolved", lemma: target };
            tradResolvedOriginals.set(target, r2.token);
            tradResolvedRawFiles.set(target, raw);
          }
        } else if (r2.res.kind === "ambiguous" && pendingTradResolutions.has(r2.token)) {
          const forcedLemma = pendingTradResolutions.get(r2.token);
          pendingTradResolutions.delete(r2.token);
          tradBypassedCandidates.set(forcedLemma, r2.res.candidates);
          r2.res = { kind: "resolved", lemma: forcedLemma };
          tradResolvedOriginals.set(forcedLemma, r2.token);
          const rawForced = tradIdx[r2.token];
          if (rawForced) tradResolvedRawFiles.set(forcedLemma, rawForced);
        } else {
          if (pendingTradResolutions.has(r2.token)) pendingTradResolutions.delete(r2.token);
        }
      }
    }
    const suggestFor = resolutions.map(({ token, res }) => ({ typed: token, lemma: res.kind === "resolved" ? res.lemma : void 0 }));
    const resolvedLemmas = resolutions.filter((r2) => r2.res.kind === "resolved").map((r2) => r2.res.lemma);
    if (resolvedLemmas.length === 0) {
      let tradIdx2 = getTradIndexSync();
      if (!tradIdx2) {
        tradIdx2 = await loadTradIndex();
        if (searchId !== activeSearchId) return;
        if (tradIdx2 && resolutions.some((r2) => r2.res.kind === "unresolved" && findTraditionalWord(r2.token, tradIdx2))) return handleInput(rawQuery);
      }
      const lastRes = resolutions[resolutions.length - 1]?.res;
      const wordCandidates = lastRes?.kind === "ambiguous" ? lastRes.candidates.slice(0, 8) : [];
      const tradSugs = [];
      if (tradIdx2 && lastRes?.kind === "ambiguous") {
        const token = tokens[tokens.length - 1];
        const candidateSet = new Set(wordCandidates);
        const seenLemmas = /* @__PURE__ */ new Set();
        for (const [key, raw] of Object.entries(tradIdx2)) {
          if (key.startsWith(token)) {
            const target = raw in idx ? raw : raw.replace(/_\d+$/, "");
            if (target && target in idx && !candidateSet.has(target) && !seenLemmas.has(target)) {
              seenLemmas.add(target);
              tradSugs.push({ lemma: target, tradKey: key });
            }
          }
        }
      }
      if (wordCandidates.length > 0 || tradSugs.length > 0) {
        showWordLinks(wordCandidates, idx, tradSugs, bookSugHtml);
        setStatus("");
      } else if (bookSugHtml) {
        const ul = document.getElementById(RESULTS_ID);
        if (ul) ul.innerHTML = bookSugHtml;
        setStatus("");
      } else {
        clearDisplay();
        setStatus("No matching words found.");
      }
      void showSimilarWords(suggestFor, searchId);
      return;
    }
    const sorted = sortByRarity(resolvedLemmas, idx);
    const primary = sorted[0];
    setStatus(`Searching "${sorted.join(" + ")}"\u2026`);
    void showSimilarWords(suggestFor, searchId);
    const typedFor = (lemma) => resolutions.filter((r2) => r2.res.kind === "resolved" && r2.res.lemma === lemma).map((r2) => r2.token.toLowerCase());
    const fetchPromises = new Map(sorted.map((lemma) => [lemma, fetchLemmaFiles(lemma, idx, typedFor(lemma))]));
    const [primaryResult] = await Promise.all([fetchPromises.get(primary), majorityReady]);
    if (searchId !== activeSearchId) return;
    if (!primaryResult || primaryResult.verseSet.size === 0) {
      clearDisplay();
      setStatus(`No verse data found for "${primary}".`);
      return;
    }
    const isSingleWord = sorted.length === 1;
    let currentSet = isSingleWord ? primaryResult.verseSet : primaryResult.primaryVerseSet;
    const unionSet = new Set(isSingleWord ? [] : primaryResult.primaryVerseSet);
    let anyOverflow = primaryResult.hasOverflow;
    currentLitByVerse = new Map(primaryResult.litByVerse);
    currentTradByVerse = new Map(primaryResult.tradByVerse);
    for (const [vr, r2] of primaryResult.sampleByVerse) {
      currentAllRenderingsByVerse.set(vr, /* @__PURE__ */ new Set([r2, ...sorted]));
    }
    let wordStudyHtml = "";
    if (sorted.length === 1) {
      const wsUrl = `${WORDS_BASE_URL}/${encodeURIComponent(primary)}`;
      const count = idx[primary];
      const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : "";
      wordStudyHtml = `<li><a class="ws-sr-word-link" href="${esc(wsUrl)}" target="_blank" rel="noopener"><span class="ws-sr-ws-lemma">${esc(primary.toUpperCase())}</span> word study page${countHtml}</a></li>`;
    }
    const collectedResults = /* @__PURE__ */ new Map();
    collectedResults.set(primary, primaryResult);
    const computePartials = () => sorted.length > 1 ? sortCanonical([...unionSet].filter((vr) => !currentSet.has(vr))).slice(0, 20) : [];
    const computeScoredPartials = () => {
      if (sorted.length <= 1) return [];
      const resolvedForPartials = new Set(
        resolutions.filter((r2) => r2.res.kind === "resolved").map((r2) => r2.token.toLowerCase())
      );
      const tokenSetForPartials = new Set(tokens.map((t) => t.toLowerCase()));
      const tradPatterns = currentRawTerms.filter((t) => !tokenSetForPartials.has(t) || resolvedForPartials.has(t)).map((t) => new RegExp(`\\b${escapeRegex(t)}\\b`, "i"));
      const scored = [...unionSet].filter((vr) => !currentSet.has(vr)).map((vr) => {
        let trad = currentTradByVerse.get(vr) ?? "";
        if (!trad) {
          for (const [, r2] of collectedResults) {
            trad = r2.tradByVerse.get(vr) ?? "";
            if (trad) break;
          }
        }
        return { vr, score: bestMatchCount([trad, majorityTextOf(vr) ?? ""], tradPatterns) };
      }).filter((s2) => s2.score > 0);
      scored.sort(
        (a2, b) => b.score - a2.score || (sortCanonical([a2.vr, b.vr])[0] === a2.vr ? -1 : 1)
      );
      return scored.slice(0, 20).map((s2) => s2.vr);
    };
    if (isSingleWord && tradResolvedOriginals.has(primary)) {
      const tradOriginal = tradResolvedOriginals.get(primary);
      const tradRe = new RegExp(`\\b${escapeRegex(tradOriginal)}\\b`, "i");
      const filteredVrs = [];
      const spillOverVrs = [];
      for (const vr of currentSet) {
        const trad = currentTradByVerse.get(vr) ?? "";
        if (bestMatchCount([trad, majorityTextOf(vr) ?? ""], [tradRe])) filteredVrs.push(vr);
        else spillOverVrs.push(vr);
      }
      if (filteredVrs.length > 0) {
        const partials = sortCanonical(spillOverVrs).slice(0, 20);
        const bypassed = tradBypassedCandidates.get(primary) ?? [];
        const seeAlsoHtml = bypassed.length > 0 ? `<li class="ws-sr-hint">See also:</li>` + bypassed.map((lemma) => {
          const count = idx[lemma];
          const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : "";
          return `<li><button class="ws-sr-word-link" data-lemma="${esc(lemma)}">${esc(lemma)}${countHtml}</button></li>`;
        }).join("") : "";
        showVerseResults(sortCanonical(filteredVrs), primary, 0, anyOverflow, wordStudyHtml + seeAlsoHtml, partials, `Other ${primary} verses:`, bookSugHtml);
        setStatus(`${filteredVrs.length} verse${filteredVrs.length !== 1 ? "s" : ""} translated "${tradOriginal}"`);
        return;
      }
      const rawFile = tradResolvedRawFiles.get(primary);
      if (rawFile && rawFile !== primary) {
        const fileResult = await fetchWordFile(rawFile);
        if (searchId !== activeSearchId) return;
        if (fileResult && fileResult.byVerse.size > 0) {
          for (const [vr, lit] of fileResult.litByVerse) {
            if (!currentLitByVerse.has(vr)) currentLitByVerse.set(vr, lit);
          }
          for (const [vr, trad] of fileResult.tradByVerse) {
            if (!currentTradByVerse.has(vr)) currentTradByVerse.set(vr, trad);
          }
          for (const [vr, r2] of fileResult.byVerse) {
            currentAllRenderingsByVerse.set(vr, /* @__PURE__ */ new Set([r2]));
          }
          const fileVrs = sortCanonical([...fileResult.byVerse.keys()]);
          const otherVrs = sortCanonical([...currentSet].filter((vr) => !fileResult.byVerse.has(vr))).slice(0, 20);
          const bypassed2 = tradBypassedCandidates.get(primary) ?? [];
          const seeAlsoHtml2 = bypassed2.length > 0 ? `<li class="ws-sr-hint">See also:</li>` + bypassed2.map((lemma) => {
            const count = idx[lemma];
            const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : "";
            return `<li><button class="ws-sr-word-link" data-lemma="${esc(lemma)}">${esc(lemma)}${countHtml}</button></li>`;
          }).join("") : "";
          showVerseResults(fileVrs, primary, 0, fileResult.hasOverflow, wordStudyHtml + seeAlsoHtml2, otherVrs, `Other ${primary} verses:`, bookSugHtml);
          setStatus(`${fileVrs.length} verses ("${tradOriginal}"-related)`);
          return;
        }
      }
    }
    showVerseResults(sortCanonical([...currentSet]), primary, sorted.length > 1 ? 0 : 1, anyOverflow, wordStudyHtml, computePartials(), "Partial Matches:", bookSugHtml);
    if (sorted.length > 1) {
      const remaining = sorted.slice(1);
      await Promise.all(remaining.map(async (lemma) => {
        const result = await fetchPromises.get(lemma);
        if (searchId !== activeSearchId) return;
        if (!result) return;
        collectedResults.set(lemma, result);
        const narrowed = /* @__PURE__ */ new Set();
        for (const vr of currentSet) {
          if (result.primaryVerseSet.has(vr)) narrowed.add(vr);
        }
        currentSet = narrowed;
        for (const vr of result.primaryVerseSet) unionSet.add(vr);
        if (result.hasOverflow) anyOverflow = true;
        for (const [vr, r2] of result.sampleByVerse) {
          const s2 = currentAllRenderingsByVerse.get(vr);
          if (s2) s2.add(r2);
          else currentAllRenderingsByVerse.set(vr, /* @__PURE__ */ new Set([r2]));
        }
        for (const [vr, lit] of result.litByVerse) {
          if (!currentLitByVerse.has(vr)) currentLitByVerse.set(vr, lit);
        }
        for (const [vr, trad] of result.tradByVerse) {
          if (!currentTradByVerse.has(vr)) currentTradByVerse.set(vr, trad);
        }
        if (searchId !== activeSearchId) return;
        showVerseResults(sortCanonical([...currentSet]), primary, sorted.length, anyOverflow, "", computePartials());
      }));
      if (searchId !== activeSearchId) return;
      if (currentSet.size < 10) {
        const resolvedTokenSet = new Set(
          resolutions.filter((r2) => r2.res.kind === "resolved").map((r2) => r2.token.toLowerCase())
        );
        const tokenSet = new Set(tokens.map((t) => t.toLowerCase()));
        const tradPatterns = currentRawTerms.filter((t) => !tokenSet.has(t) || resolvedTokenSet.has(t)).map((t) => new RegExp(`\\b${escapeRegex(t)}\\b`, "i"));
        const tradExpanded = /* @__PURE__ */ new Set();
        for (const [, result] of collectedResults) {
          for (const [vr, trad] of result.tradByVerse) {
            if (!trad || currentSet.has(vr) || tradExpanded.has(vr)) continue;
            if (bestMatchCount([trad, majorityTextOf(vr) ?? ""], tradPatterns) === tradPatterns.length) tradExpanded.add(vr);
          }
        }
        if (tradExpanded.size > 0) {
          for (const vr of tradExpanded) currentSet.add(vr);
          for (const [, result] of collectedResults) {
            for (const [vr, lit] of result.litByVerse) {
              if (!currentLitByVerse.has(vr)) currentLitByVerse.set(vr, lit);
            }
            for (const [vr, trad] of result.tradByVerse) {
              if (!currentTradByVerse.has(vr)) currentTradByVerse.set(vr, trad);
            }
          }
        }
      }
      if (searchId !== activeSearchId) return;
      showVerseResults(sortCanonical([...currentSet]), primary, sorted.length, anyOverflow, "", computeScoredPartials());
    }
  }
  function createWordSearchModule() {
    const disposers = [];
    return {
      id: "word-search",
      label: "Word search",
      active: false,
      includeInMenu: false,
      activate() {
        if (this.active) return;
        this.active = true;
        injectOnce();
        const keydownHandler = (e2) => {
          if (e2.key === "k" && (e2.metaKey || e2.ctrlKey) || e2.key === "/") {
            const active = document.activeElement;
            if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
            e2.preventDefault();
            document.getElementById(POPOVER_ID2)?.showPopover?.();
          }
        };
        document.addEventListener("keydown", keydownHandler);
        disposers.push(() => document.removeEventListener("keydown", keydownHandler));
        const capitalsHandler = () => {
          document.querySelectorAll(`#${RESULTS_ID} .ws-sr-trad`).forEach((div) => {
            delete div.dataset.loaded;
          });
          void updateVerseText();
        };
        window.addEventListener(REVERENT_CAPITALS_EVENT, capitalsHandler);
        disposers.push(() => window.removeEventListener(REVERENT_CAPITALS_EVENT, capitalsHandler));
        if (typeof requestIdleCallback !== "undefined") {
          const handle = requestIdleCallback(() => {
            prefetchIndex();
            setTimeout(() => prefetchTradIndex(), 500);
          });
          disposers.push(() => typeof cancelIdleCallback !== "undefined" ? cancelIdleCallback(handle) : void 0);
        } else {
          setTimeout(() => prefetchIndex(), 300);
          setTimeout(() => prefetchTradIndex(), 1e3);
        }
      },
      deactivate() {
        if (!this.active) return;
        this.active = false;
        while (disposers.length) disposers.pop()?.();
        document.getElementById(POPOVER_ID2)?.hidePopover?.();
      }
    };
  }

  // src/notes/noteText.ts
  var NOTE_TAGS = ["Distress", "Examples", "Law of Love", "Inspiration", "History", "Terminology", "Structure"];
  var MAX_LINK_TEXT = 120;
  var MAX_BODY = 12e3;

  // src/notes/noteContext.ts
  var isNotePage = (page) => page.startsWith("n-");
  var pageOfWord = (id) => {
    const name = id.slice(0, id.lastIndexOf("."));
    return isNotePage(name) ? name : name.split(":")[0];
  };

  // src/phasingScripts/phase2To3/noteForm.ts
  var SUBMIT_CHECKED_AT_FIRST = false;
  function unsavedCopy(key) {
    const name = `servewell-note-unsaved${key ? `-${key}` : ""}`;
    return {
      load() {
        try {
          const stored = JSON.parse(localStorage.getItem(name) ?? "null");
          if (stored && Date.now() - stored.at < 30 * 864e5) return stored.value;
          localStorage.removeItem(name);
        } catch {
        }
        return null;
      },
      save(value) {
        try {
          localStorage.setItem(name, JSON.stringify({ value, at: Date.now() }));
        } catch {
        }
      },
      forget() {
        try {
          localStorage.removeItem(name);
        } catch {
        }
      }
    };
  }
  var hints = 0;
  function field(label, control, hint = "") {
    const row = el("div", { className: "note-field" }, el("label", { className: "note-field" }, el("span", { className: "note-field-label" }, label), control));
    if (hint) {
      const note = el("small", { id: `note-hint-${++hints}` }, hint);
      control.setAttribute("aria-describedby", note.id);
      addTo(row, note);
    }
    return row;
  }
  function checkbox(label, name, checked = false) {
    const input = el("input", { type: "checkbox", name, checked });
    return { row: el("label", { className: "note-check" }, input, el("span", {}, label)), input };
  }
  var onNotePageWords = (words = []) => words.some((word) => word.startsWith("n-"));
  function createNoteForm({ initial = {}, allowExisting = false, moderator = false, review = false, submitLabel, hours: firstHours = "24", commentForModerators = false, stance: askStance = true, onSubmit }) {
    const existing = checkbox("Use existing note page", "useExisting");
    const existingLink = el("input", { type: "text", name: "existing", placeholder: "https://notes.servewell.net/\u2026", autocomplete: "off" });
    const existingField = field("Link to the note page", existingLink);
    const body = el("textarea", { name: "body", rows: 8, maxLength: MAX_BODY, value: initial.body ?? "" });
    const linkText = el("input", { type: "text", name: "linkText", maxLength: MAX_LINK_TEXT, value: initial.linkText ?? "", autocomplete: "off" });
    const tags = NOTE_TAGS.map((tag) => ({ tag, ...checkbox(tag, `tag-${tag}`, initial.tags?.includes(tag)) }));
    const stance = (label, value, checked) => {
      const input = el("input", { type: "radio", name: "stance", value, checked });
      return { row: el("label", { className: "note-check" }, input, el("span", {}, label)), input };
    };
    const correction = stance("This corrects the words it is on", "correction", initial.correction === true);
    const agreement = stance("This agrees with the words it is on", "agreement", initial.agreement === true && initial.correction !== true);
    const neither = stance("Neither", "neither", !correction.input.checked && !agreement.input.checked);
    const stances = el("fieldset", { className: "note-stance-choices" }, neither.row, correction.row, agreement.row);
    stances.setAttribute("aria-label", "Correction or agreement");
    stances.hidden = !askStance;
    const submit = checkbox("", "submit", initial.submit ?? SUBMIT_CHECKED_AT_FIRST);
    submit.row.querySelector("span").replaceChildren(
      "I contribute this content to the ",
      el("a", { href: "https://creativecommons.org/publicdomain/zero/1.0/", target: "_blank", rel: "noopener" }, "public domain"),
      " (waiving copyright) and submit for moderation to publish and possibly modify it"
    );
    const comment = el("textarea", { name: "comment", rows: 3, maxLength: 2e3, value: initial.comment ?? "" });
    const hours = el("input", { type: "number", name: "autoApproveHours", min: "0", max: "720", step: "1", value: firstHours });
    const hoursRow = el("label", { className: "note-check" }, el("span", {}, "Auto-approve in "), hours, el("span", {}, " hours (0 = now)"));
    const status = el("p", { className: "note-form-status" });
    status.setAttribute("role", "status");
    const button = el("button", { type: "submit", className: "note-primary" });
    const newNote = el(
      "div",
      { className: "note-new-fields" },
      field("Note", body, 'Leave an empty line between paragraphs. Start a line with "- " for a list or "> " for a quotation. **Bold**, *italic*, [link text](https://\u2026).'),
      field("Link Text", linkText, "The heading of the note\u2019s page, and the text of links to it. Suggestion: Capitalize the first letter of each word."),
      el("fieldset", { className: "note-tag-choices" }, el("legend", {}, "Tags"), ...tags.map(({ row }) => row)),
      stances
    );
    const form = el("form", { className: "note-form", noValidate: true });
    if (allowExisting) addTo(form, existing.row, existingField);
    addTo(form, newNote);
    if (commentForModerators) addTo(form, field("Comment for moderators only", comment));
    if (!review) addTo(form, submit.row, ...moderator ? [hoursRow] : [], button);
    addTo(form, status);
    const sync = () => {
      existingField.hidden = !existing.input.checked;
      newNote.hidden = existing.input.checked;
      submit.row.hidden = existing.input.checked;
      hoursRow.hidden = !existing.input.checked && !submit.input.checked;
      button.textContent = submitLabel ?? (existing.input.checked || submit.input.checked ? "Submit" : "Save draft");
      if (submitLabel) button.hidden = !submit.input.checked;
    };
    existing.input.addEventListener("change", sync);
    submit.input.addEventListener("change", sync);
    sync();
    const read = () => ({
      ...existing.input.checked ? { existing: existingLink.value.trim() } : {},
      linkText: linkText.value.trim(),
      body: body.value.trim(),
      tags: tags.filter(({ input }) => input.checked).map(({ tag }) => tag),
      correction: correction.input.checked,
      agreement: agreement.input.checked,
      submit: submit.input.checked,
      ...moderator ? { autoApproveHours: hours.value } : {},
      ...commentForModerators ? { comment: comment.value.trim() } : {}
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = read();
      const missing = values.existing !== void 0 ? values.existing ? null : existingLink : !values.body ? body : !values.linkText ? linkText : null;
      if (!missing && submitLabel && !values.submit) {
        status.textContent = "Check the box to contribute your text to the public domain.";
        submit.input.focus();
        return;
      }
      if (missing) {
        status.textContent = missing === existingLink ? "Enter the link to the note page." : missing === body ? "Write the note first." : "Link text is required.";
        missing.focus();
        return;
      }
      button.disabled = true;
      status.textContent = "Saving\u2026";
      try {
        await onSubmit(values);
        status.textContent = "";
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : "Something went wrong. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
    return { form, read };
  }

  // src/phasingScripts/phase2To3/notesStyle.ts
  var STYLE_ID4 = "notes-style";
  function ensureNotesStyle() {
    if (document.getElementById(STYLE_ID4)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID4;
    style.textContent = `
.note-word { cursor: pointer; border-radius: 2px; }
.note-word:hover { background: rgba(217, 119, 6, .15); }
.note-word[data-notes]::after { content: attr(data-notes); margin-left: .15em; font-size: .6em; vertical-align: super; color: var(--muted, #475467); }
/* On a note's page, under the public-domain line */
.note-suggest { margin: .25rem 0 1rem; padding: .35rem .8rem; border: 1px solid var(--pane-border, #dbe3ea); border-radius: .4rem; background: var(--pane-bg, #fff); color: inherit; font: inherit; cursor: pointer; }
/* No numbers in the quotation of the Bible at the top of a note's page */
.note-context .note-word[data-notes]::after { content: none; }
.word-note-count { font-weight: 600; }
.word-note-count .own { opacity: .6; font-weight: 400; }
.word-token.note-chosen-word, .note-word.note-chosen-word { background: #fbbf24; color: #1f2937; }
.note-popover-section { margin-top: .6rem; padding-top: .5rem; border-top: 1px solid var(--pane-border, #dbe3ea); }
.note-popover-section ul { margin: .3rem 0; padding-left: 1.2rem; }
.note-popover-section summary { cursor: pointer; font-weight: 600; }
.note-popover-section a { color: var(--link, #1d4ed8); }
.note-link-tags, .note-own-heading { color: var(--muted, #475467); font-size: .85em; }
.note-own-heading { margin: .9rem 0 0; }
.note-word-popover { width: min(26rem, 92vw); box-sizing: border-box; padding: .7rem .9rem; border: 1px solid var(--pane-border, #dbe3ea); border-radius: .6rem; background: var(--pane-bg, #fff); color: inherit; font-size: 1rem; }
.note-popover-section button, .note-panel button, .notes-actions button { font: inherit; cursor: pointer; padding: .35rem .8rem; border: 1px solid var(--pane-border, #94a3b8); border-radius: .35rem; background: var(--pane-bg, #fff); color: inherit; }
.note-panel button.note-primary, .notes-actions button.note-primary { background: #1d4ed8; border-color: #1d4ed8; color: #fff; justify-self: start; }
.note-panel { position: fixed; z-index: 54; right: 0; bottom: 0; left: 0; height: 55vh; overflow: auto; box-sizing: border-box; padding: .75rem 1rem 2rem; background: var(--pane-bg, #fff); color: var(--page-fg, inherit); border-top: 2px solid #d97706; box-shadow: 0 -8px 24px rgba(15, 23, 42, .25); font-size: 1rem; line-height: 1.45; }
.note-panel-open body { padding-bottom: 55vh; }
.note-panel-head { display: flex; justify-content: space-between; align-items: center; }
.note-chosen { margin: .5rem 0 0; font-weight: 600; }
.note-panel-hint, .note-form small { color: var(--muted, #475467); font-size: .85rem; }
.note-panel-hint { margin: .2rem 0 .8rem; }
.note-form, .note-new-fields { display: grid; gap: .8rem; }
.note-form [hidden], .note-form[hidden] { display: none; }
.note-field { display: grid; gap: .25rem; }
.note-field-label, .note-tag-choices legend { font-weight: 600; }
.note-form input[type="text"], .note-form input[type="number"], .note-form textarea { font: inherit; min-width: 0; box-sizing: border-box; padding: .45rem; border: 1px solid var(--pane-border, #94a3b8); border-radius: .3rem; background: var(--page-bg, #fff); color: inherit; }
.note-form input[type="number"] { width: 5rem; }
.note-check { display: flex; gap: .5rem; align-items: baseline; }
.note-tag-choices { display: flex; flex-wrap: wrap; gap: .3rem 1rem; margin: 0; border: 1px solid var(--pane-border, #dbe3ea); border-radius: .35rem; }
.note-stance-choices { margin: 0; padding: 0; border: 0; }
.note-form-status { margin: 0; min-height: 1.4em; }
.notes-list { list-style: none; padding: 0; display: grid; gap: .6rem; }
.notes-list li, .notes-review { padding: .7rem .9rem; border: 1px solid var(--pane-border, #dbe3ea); border-radius: .4rem; background: var(--pane-bg, #fff); }
.notes-state { color: var(--muted, #475467); font-size: .9rem; margin: .2rem 0 0; }
.notes-actions { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; margin: 1rem 0; }
.notes-actions input { font: inherit; width: 5rem; padding: .3rem; }
@media (min-width: 56rem) {
  .note-panel { top: 0; left: auto; width: 26rem; height: auto; padding-top: 4.2rem; border-top: 0; border-left: 2px solid #d97706; }
  .note-panel-open body { padding-bottom: 0; padding-right: 26rem; }
}
`;
    document.head.appendChild(style);
  }

  // src/phasingScripts/phase2To3/createNotesModule.ts
  var WORD = ".word-token[data-w], .note-word[data-w], .note-word[data-id]";
  var LITERAL = ".literal-pane .word-token";
  var PANEL_ID = "note-panel";
  var OWN_POPOVER_ID = "note-word-popover";
  var unsaved = unsavedCopy("");
  var STATE_TEXT = {
    draft: "Draft",
    proposed: "Submitted to publish",
    scheduled: "Pending approval",
    rejected: "Not accepted",
    published: "Published"
  };
  function createNotesModule() {
    const published = /* @__PURE__ */ new Map();
    const own = /* @__PURE__ */ new Map();
    let moderator = false;
    let signedIn = false;
    let panel = null;
    const disposers = [];
    const notePage = () => document.querySelector("main[data-note-page]");
    const chapterPage = () => document.querySelector("main.chapter-page");
    function wordId(word) {
      if (word.dataset.id) return word.dataset.id;
      if (word.matches(LITERAL)) return parseDataM(word.dataset.m ?? "").mid || null;
      const owner = word.closest("[data-verse]")?.dataset.verse ?? word.closest("[data-note-page]")?.dataset.notePage;
      return owner && word.dataset.w ? `${owner}.${word.dataset.w}` : null;
    }
    const wordElements = () => [...document.querySelectorAll(WORD)];
    const literalElements = () => [...document.querySelectorAll(LITERAL)];
    function linkedMids(word) {
      const meta = parseDataM(word.dataset.m ?? "");
      return [meta.mid, ...(meta.amid ?? "").split(" ")].filter(Boolean);
    }
    function idsOf(word) {
      const own2 = wordId(word);
      if (!own2) return [];
      if (!word.matches(".snippet-row .word-token")) return [own2];
      const mid = parseDataM(word.dataset.m ?? "").mid;
      if (!mid) return [own2];
      const partners = word.matches(LITERAL) ? [...word.closest(".snippet-row")?.querySelectorAll(".traditional-pane .word-token[data-w]") ?? []].filter((each) => linkedMids(each).includes(mid)).map((each) => wordId(each)).filter(Boolean) : linkedMids(word);
      return [.../* @__PURE__ */ new Set([own2, ...partners])];
    }
    function shownText(word) {
      const text = word.textContent ?? "";
      const lower = word.classList.contains("reverent-capital") && !document.documentElement.classList.contains("reverent-capitals");
      return lower ? text.charAt(0).toLowerCase() + text.slice(1) : text;
    }
    function notesOn(ids) {
      const entries = /* @__PURE__ */ new Map();
      const mine = /* @__PURE__ */ new Map();
      for (const id of ids) {
        for (const entry of published.get(id) ?? []) entries.set(entry.slug, entry);
        for (const each of own.get(id) ?? []) mine.set(each.href, each);
      }
      return { entries: [...entries.values()], mine: [...mine.values()] };
    }
    function add(map, words, value) {
      for (const word of words) map.set(word, [...map.get(word) ?? [], value]);
    }
    function decorate() {
      for (const word of [...wordElements(), ...literalElements()]) {
        const { entries, mine: mineNotes } = notesOn(idsOf(word));
        const shown2 = entries.length;
        const mine = mineNotes.length;
        word.classList.toggle("has-notes", shown2 > 0);
        word.classList.toggle("has-own-notes", shown2 === 0 && mine > 0);
        if (shown2 || mine) word.dataset.notes = mine ? `${shown2}+${mine}` : `${shown2}`;
        else delete word.dataset.notes;
      }
      if (chapterPage()) refreshInterlinear();
    }
    async function loadPublic() {
      const page = notePage()?.dataset.notePage;
      const pages = page ? [page, ...new Set([...document.querySelectorAll(".note-context [data-id]")].map((word) => pageOfWord(word.dataset.id)))] : [document.querySelector("main.chapter-page [data-verse]")?.dataset.verse?.split(":")[0] ?? ""];
      const lists = await Promise.all(pages.filter(Boolean).map(loadPublished));
      published.clear();
      for (const entry of lists.flat()) add(published, entry.words, entry);
      decorate();
    }
    async function loadOwn() {
      own.clear();
      signedIn = false;
      try {
        const mine = await notesRequest("/api/my/notes");
        signedIn = true;
        moderator = mine.moderator;
        for (const note of mine.notes) {
          if (note.status !== "published") add(own, note.words, { href: draftHref(note.slug), linkText: note.linkText, state: STATE_TEXT[note.status], live: note.live });
        }
        for (const link of mine.links) add(own, link.words, { href: noteHref(link.slug), linkText: link.linkText, state: STATE_TEXT[link.status] ?? "", live: false });
      } catch {
      }
      decorate();
    }
    function notesSection(ids, first) {
      const { entries, mine } = notesOn(ids);
      const item = (href, text, tags) => el("li", {}, el("a", { href }, text), ...tags ? [el("span", { className: "note-link-tags" }, ` ${tags}`)] : []);
      const section = el("div", { className: "note-popover-section" });
      if (entries.length || mine.length) {
        const details = el("details", { open: true }, el("summary", {}, `Notes (${entries.length}${mine.length ? ` + ${mine.length}` : ""})`));
        if (entries.length) addTo(details, el("ul", {}, ...entries.map((entry) => item(noteHref(entry.slug), entry.linkText, tagText(entry)))));
        if (mine.length) addTo(details, el("p", { className: "note-own-heading" }, "Notes visible only to you"), el("ul", {}, ...mine.map((each) => item(each.href, each.linkText, each.state))));
        addTo(section, details);
      }
      const button = el("button", { type: "button", className: "note-add" }, "Add Note");
      button.addEventListener("click", () => {
        section.closest("[popover]")?.hidePopover();
        openPanel(first);
      });
      addTo(section, button);
      return section;
    }
    function ownPopover() {
      const found = document.getElementById(OWN_POPOVER_ID);
      if (found) return found;
      const popover = el("div", { id: OWN_POPOVER_ID, className: "note-word-popover" });
      popover.setAttribute("popover", "auto");
      addTo(document.body, popover);
      disposers.push(() => popover.remove());
      return popover;
    }
    function onClick(event) {
      const target = event.target instanceof Element ? event.target : null;
      const selector = `${WORD}, ${LITERAL}`;
      const word = target?.closest(selector) ?? target?.closest(".word-wrap")?.querySelector(selector) ?? null;
      if (!word) return;
      const ids = idsOf(word);
      const own2 = wordId(word);
      if (word.matches(".word-token")) {
        document.getElementById("word-popover-shared")?.querySelector(".note-popover-section")?.remove();
      }
      if (!ids.length) return;
      if (panel?.selecting) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (own2) panel.toggle([own2]);
        return;
      }
      if (word.matches(".word-token")) {
        const popover2 = document.getElementById("word-popover-shared");
        if (popover2) addTo(popover2, notesSection(ids, own2 ? [own2] : []));
        return;
      }
      if (target?.closest("a")) return;
      const popover = ownPopover();
      popover.replaceChildren(el("strong", {}, shownText(word)), notesSection(ids, own2 ? [own2] : []));
      popover.showPopover();
    }
    function openPanel(firstWords, editing, restored) {
      panel?.close();
      const chosen = new Set(firstWords);
      let read = null;
      const remember = () => {
        if (read) unsaved.save({ path: location.pathname, ...editing ? { editing: editing.id } : {}, words: [...chosen], values: read() });
      };
      const forget = () => unsaved.forget();
      const words = el("p", { className: "note-chosen" });
      const content = el("div", { className: "note-panel-content" });
      const closeButton = el("button", { type: "button", className: "note-panel-close" }, "Close");
      closeButton.setAttribute("aria-label", "Close the note form");
      const hint = el("p", { className: "note-panel-hint" }, "Tap more words to include them, or a highlighted word to leave it out.");
      const aside = el(
        "aside",
        { id: PANEL_ID, className: "note-panel" },
        el("div", { className: "note-panel-head" }, el("strong", {}, editing ? "Change Note" : "Add Note"), closeButton),
        words,
        hint,
        content
      );
      aside.setAttribute("aria-label", "Add a note");
      const mark = () => {
        let shown2 = "";
        let last = -2;
        for (const word of [...wordElements(), ...literalElements()]) word.classList.toggle("note-chosen-word", chosen.has(wordId(word) ?? ""));
        for (const side of [wordElements(), literalElements()]) {
          const visible = side.filter((word) => wordId(word) !== null && word.offsetParent !== null);
          let piece = "";
          visible.forEach((word, index) => {
            if (!chosen.has(wordId(word))) return;
            piece += (piece ? index === last + 1 ? " " : " \u2026 " : "") + shownText(word);
            last = index;
          });
          if (piece) shown2 += (shown2 ? " \xB7 " : "") + piece;
          last = -2;
        }
        words.textContent = shown2 ? `On: ${shown2}` : "Tap the words that the note is about.";
      };
      const close = () => {
        forget();
        aside.remove();
        document.documentElement.classList.remove("note-panel-open");
        document.querySelectorAll(".note-chosen-word").forEach((word) => word.classList.remove("note-chosen-word"));
        panel = null;
      };
      panel = {
        close,
        selecting: true,
        toggle(ids) {
          if (ids.every((id) => chosen.has(id))) ids.forEach((id) => chosen.delete(id));
          else ids.forEach((id) => chosen.add(id));
          mark();
          remember();
        }
      };
      closeButton.addEventListener("click", close);
      const save = async (values) => {
        if (!chosen.size) throw new Error("Tap at least one word for the note.");
        remember();
        const payload = { ...values, words: [...chosen], consent: values.submit };
        let done;
        if (values.existing !== void 0) {
          await notesRequest("/api/my/notes/links", "POST", { note: values.existing, words: [...chosen], autoApproveHours: values.autoApproveHours });
          done = ["The link was submitted to a moderator.", ""];
        } else {
          const { note } = editing ? await notesRequest(`/api/my/notes/${editing.id}`, "PUT", { ...payload, revision: editing.revision }) : await notesRequest("/api/my/notes", "POST", payload);
          done = [`${STATE_TEXT[note.status]}: `, note.status === "published" ? noteHref(note.slug) : draftHref(note.slug)];
          content.replaceChildren(el("p", {}, done[0], el("a", { href: done[1] }, note.linkText)));
        }
        if (!done[1]) content.replaceChildren(el("p", {}, done[0]));
        forget();
        read = null;
        if (panel) panel.selecting = false;
        hint.hidden = true;
        words.hidden = true;
        document.querySelectorAll(".note-chosen-word").forEach((word) => word.classList.remove("note-chosen-word"));
        await Promise.all([loadOwn(), loadPublic()]);
      };
      if (signedIn) {
        const created = createNoteForm({ allowExisting: !editing, moderator, stance: notePage() !== null, initial: restored ?? (editing && { ...editing }), onSubmit: save });
        read = created.read;
        created.form.addEventListener("input", remember);
        created.form.addEventListener("change", remember);
        addTo(content, created.form);
      } else {
        addTo(content, el("p", {}, el("a", { href: siteHref("/my/") }, "Sign in"), " to add a note."));
      }
      addTo(document.body, aside);
      document.documentElement.classList.add("note-panel-open");
      mark();
      [...wordElements(), ...literalElements()].find((word) => chosen.has(wordId(word) ?? ""))?.scrollIntoView({ block: "center" });
    }
    let changeButton = null;
    const readPublished = () => notesRequest(`/api/my/notes/${encodeURIComponent(notePage().dataset.notePage)}/published`);
    async function changePublished() {
      if (!signedIn) {
        openPanel([]);
        return;
      }
      let published2;
      try {
        published2 = await readPublished();
      } catch (error) {
        alert(error instanceof Error ? error.message : "Could not load the note.");
        return;
      }
      const { note, pending, mine, moderator: canChange } = published2;
      if (mine && !canChange) {
        location.href = draftHref(note.slug);
        return;
      }
      panel?.close();
      const unsaved2 = unsavedCopy(`published-${note.id}`);
      const content = el("div", { className: "note-panel-content" });
      const closeButton = el("button", { type: "button", className: "note-panel-close" }, "Close");
      closeButton.setAttribute("aria-label", "Close the note form");
      const title = canChange ? "Change Note" : "Suggest an Improvement";
      const aside = el("aside", { id: PANEL_ID, className: "note-panel" }, el("div", { className: "note-panel-head" }, el("strong", {}, title), closeButton), content);
      aside.setAttribute("aria-label", title);
      const close = () => {
        unsaved2.forget();
        aside.remove();
        document.documentElement.classList.remove("note-panel-open");
        panel = null;
      };
      panel = { close, selecting: false, toggle() {
      } };
      closeButton.addEventListener("click", close);
      if (canChange && pending) {
        addTo(content, el(
          "p",
          {},
          "This note has changes that are waiting for a moderator. ",
          el("a", { href: siteHref(`/my/note-moderation/?note=${encodeURIComponent(note.id)}`) }, "Review them first"),
          "."
        ));
      } else {
        addTo(content, el("p", { className: "note-panel-hint" }, canChange ? "Your change is published right away, or after the hours you choose." : "A moderator reads your suggestion and may change the note to match it."));
        const { form, read } = createNoteForm({
          moderator: canChange,
          initial: unsaved2.load() ?? note,
          submitLabel: canChange ? "Publish changes" : "Send suggestion",
          hours: "0",
          commentForModerators: !canChange,
          onSubmit: async (values) => {
            if (canChange) {
              await notesRequest(`/api/moderation/notes/${encodeURIComponent(note.id)}`, "POST", {
                decision: "edit",
                revision: note.revision,
                linkText: values.linkText,
                body: values.body,
                tags: values.tags,
                correction: values.correction,
                agreement: values.agreement,
                hours: values.autoApproveHours
              });
            } else {
              await notesRequest(`/api/my/notes/${encodeURIComponent(note.id)}/suggest`, "POST", { ...values, consent: values.submit });
            }
            unsaved2.forget();
            content.replaceChildren(el("p", {}, canChange ? values.autoApproveHours === "0" ? "Published. Reload the page to see it." : "The change will be published automatically." : "Thank you. Your suggestion was sent to the moderators."));
          }
        });
        const remember = () => unsaved2.save(read());
        form.addEventListener("input", remember);
        form.addEventListener("change", remember);
        addTo(content, form);
      }
      addTo(document.body, aside);
      document.documentElement.classList.add("note-panel-open");
    }
    async function restoreUnsaved() {
      if (!signedIn || panel) return;
      const kept = unsaved.load();
      if (!kept || kept.path !== location.pathname) return;
      try {
        const editing = kept.editing ? (await notesRequest(`/api/my/notes/${encodeURIComponent(kept.editing)}`)).note : void 0;
        openPanel(kept.words, editing, kept.values);
      } catch (error) {
        console.warn("Could not bring back the unsaved note", error);
      }
    }
    async function openRequestedNote() {
      const id = new URLSearchParams(location.search).get("edit-note");
      if (!id || !signedIn) return;
      try {
        const { note } = await notesRequest(`/api/my/notes/${encodeURIComponent(id)}`);
        openPanel(note.words, note);
      } catch (error) {
        console.warn("Could not open the note", error);
      }
    }
    return {
      id: "notes",
      label: "Notes",
      active: false,
      includeInMenu: false,
      activate() {
        if (this.active || !chapterPage() && !notePage()) return;
        this.active = true;
        ensureNotesStyle();
        document.querySelectorAll("[data-note-hint]").forEach((hint) => {
          hint.hidden = false;
        });
        const legal = notePage()?.querySelector(".note-legal");
        if (legal) {
          changeButton = el("button", { type: "button", className: "note-suggest" }, "Suggest an improvement");
          changeButton.addEventListener("click", () => void changePublished());
          legal.insertAdjacentElement("afterend", changeButton);
          disposers.push(() => {
            changeButton?.remove();
            changeButton = null;
          });
        }
        void loadPublic();
        let user = null;
        const refresh = () => loadOwn().then(openRequestedNote).then(restoreUnsaved);
        const onAuth = (event) => {
          const detail = event.detail;
          const next = detail?.authenticated ? String(detail.userId) : null;
          if (detail?.status === "pending" || next === user) return;
          user = next;
          if (next) void refresh();
          else {
            own.clear();
            signedIn = false;
            moderator = false;
            panel?.close();
            decorate();
          }
        };
        if (location.hostname === "notes.servewell.net") void refresh();
        else {
          window.addEventListener("servewell-auth-changed", onAuth);
          disposers.push(() => window.removeEventListener("servewell-auth-changed", onAuth));
        }
        window.addEventListener("click", onClick, { capture: true });
        disposers.push(() => window.removeEventListener("click", onClick, { capture: true }));
      },
      deactivate() {
        panel?.close();
        disposers.splice(0).forEach((dispose) => dispose());
        published.clear();
        own.clear();
        if (this.active) decorate();
        this.active = false;
      }
    };
  }

  // src/phasingScripts/phase2To3/createNotesPagesModule.ts
  var when = (time) => new Date(time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  function stateText(note) {
    const change = note.live ? "Published; your changes are " : "";
    const states = {
      draft: note.live ? "not submitted" : "Draft, visible only to you",
      proposed: note.live ? "waiting for a moderator" : "Submitted to publish, waiting for a moderator",
      scheduled: `${note.live ? "to" : "To"} be published ${note.publishAfter ? when(note.publishAfter) : "automatically"}`,
      rejected: `${note.live ? "not" : "Not"} accepted${note.moderationNotes ? `: ${note.moderationNotes}` : ""}`,
      published: "Published"
    };
    return note.status === "published" ? "Published" : change + states[note.status];
  }
  function action(label, run, status, primary = false) {
    const button = el("button", { type: "button", className: primary ? "note-primary" : "" }, label);
    button.addEventListener("click", async () => {
      button.disabled = true;
      status.textContent = "Saving\u2026";
      try {
        await run();
        status.textContent = "";
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : "Something went wrong. Please try again.";
      } finally {
        button.disabled = false;
      }
    });
    return button;
  }
  function article(html) {
    const element = el("div", { className: "notes-review" });
    element.innerHTML = html;
    return element;
  }
  var statusLine = () => {
    const line = el("p", { className: "note-form-status" });
    line.setAttribute("role", "status");
    return line;
  };
  function linkItem(link, ...actions) {
    return el("li", {}, `${link.page}, ${link.words.length} ${link.words.length === 1 ? "word" : "words"} \u2192 `, el("a", { href: noteHref(link.slug) }, link.linkText), ...actions);
  }
  async function showDrafts(content) {
    const { notes, links } = await notesRequest("/api/my/notes");
    const status = statusLine();
    content.replaceChildren(
      notes.length ? el("ul", { className: "notes-list" }, ...notes.map((note) => el(
        "li",
        {},
        el("a", { href: note.status === "published" ? noteHref(note.slug) : draftHref(note.slug) }, note.linkText),
        el("p", { className: "notes-state" }, [stateText(note), tagText(note)].filter(Boolean).join(" \xB7 ")),
        ...note.status === "published" ? [el("a", { href: draftHref(note.slug) }, "Change")] : []
      ))) : el("p", {}, "You have no notes yet. On any chapter, tap a word and choose Add Note."),
      ...links.length ? [el("h2", {}, "Links waiting for a moderator"), el("ul", { className: "notes-list" }, ...links.map((link) => linkItem(link, el(
        "div",
        { className: "notes-actions" },
        action("Remove", async () => {
          await notesRequest(`/api/my/notes/links/${link.id}`, "DELETE");
          await showDrafts(content);
        }, status)
      ))))] : [],
      status
    );
  }
  async function showDraft(content, slug) {
    const list = await notesRequest("/api/my/notes");
    const found = list.notes.find((note2) => note2.slug.toLowerCase() === slug.toLowerCase());
    if (!found) throw new Error("There is no note of yours at this address.");
    const { note } = await notesRequest(`/api/my/notes/${found.id}`);
    const heading = document.querySelector("main h1");
    if (heading) heading.textContent = note.linkText;
    document.title = `${note.linkText} | ServeWell.Net`;
    const path = `/api/my/notes/${note.id}`;
    const status = statusLine();
    const show2 = async (updated) => {
      if (updated.slug !== slug) history.replaceState(null, "", draftHref(updated.slug));
      await showDraft(content, updated.slug);
    };
    const waiting = note.status === "proposed" || note.status === "scheduled";
    const submitted = el("input", { type: "checkbox", checked: waiting });
    submitted.addEventListener("change", async () => {
      submitted.disabled = true;
      try {
        await show2((await notesRequest(`${path}/withdraw`, "POST", { revision: note.revision })).note);
      } catch (error) {
        submitted.checked = true;
        submitted.disabled = false;
        status.textContent = error instanceof Error ? error.message : "Something went wrong.";
      }
    });
    const unsaved2 = unsavedCopy(`draft-${note.id}`);
    const kept = unsaved2.load();
    const { form, read } = createNoteForm({
      moderator: list.moderator,
      stance: onNotePageWords(note.words),
      initial: kept ?? { ...note },
      onSubmit: async (values) => {
        const saved = (await notesRequest(path, "PUT", { ...values, revision: note.revision, consent: values.submit })).note;
        unsaved2.forget();
        await show2(saved);
      }
    });
    const remember = () => unsaved2.save(read());
    form.addEventListener("input", remember);
    form.addEventListener("change", remember);
    const chapter = /<a href="([^"#]+)/.exec(note.html)?.[1];
    content.replaceChildren(
      el("p", { className: "notes-state" }, stateText(note), ...note.live ? [" \xB7 ", el("a", { href: noteHref(note.slug) }, "See the published page")] : []),
      ...waiting ? [el("label", { className: "note-check" }, submitted, el("span", {}, "Submitted to publish"))] : [],
      article(note.html),
      el(
        "details",
        { open: Boolean(kept) || !waiting && note.status !== "published" },
        el("summary", {}, "Change this note"),
        ...chapter ? [el("p", {}, el("a", { href: `${chapter}?edit-note=${note.id}` }, "Choose other words"))] : [],
        form
      ),
      el(
        "div",
        { className: "notes-actions" },
        ...note.live && note.status === "published" ? [] : [action(note.live ? "Discard my changes" : "Delete", async () => {
          if (!confirm(note.live ? "Discard your changes to this note?" : "Delete this note?")) return;
          await notesRequest(path, "DELETE", { revision: note.revision });
          unsaved2.forget();
          location.href = draftHref("");
        }, status)]
      ),
      status
    );
  }
  async function showImported(content) {
    const { notes } = await notesRequest("/api/moderation/notes/imported");
    const details = /* @__PURE__ */ new Map();
    const load = (id) => {
      if (!details.has(id)) details.set(id, notesRequest(`/api/moderation/notes/${encodeURIComponent(id)}`).then((answer) => answer.note));
      return details.get(id);
    };
    const done = { approved: 0, rejected: 0, skipped: 0 };
    const status = statusLine();
    const back = () => el("p", {}, el("a", { href: location.pathname }, "\u2190 All notes to review"));
    let index = 0;
    let busy = false;
    let current;
    const buttons = [];
    async function decide(decision) {
      if (busy || !current) return;
      busy = true;
      buttons.forEach((button) => {
        button.disabled = true;
      });
      try {
        if (decision !== "skip") {
          status.textContent = "Saving\u2026";
          await notesRequest(`/api/moderation/notes/${current.id}`, "POST", { revision: current.revision, decision, hours: 0, reason: decision === "reject" ? "Not chosen in the review of imported notes" : void 0 });
        }
        done[decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "skipped"]++;
        index++;
        await show2();
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : "Something went wrong. Please try again.";
      } finally {
        busy = false;
        buttons.forEach((button) => {
          button.disabled = false;
        });
      }
    }
    async function show2() {
      const tally = `${done.approved} approved, ${done.rejected} rejected, ${done.skipped} skipped`;
      if (index >= notes.length) {
        current = void 0;
        content.replaceChildren(back(), el("p", {}, notes.length ? `That was all of them: ${tally}.` : "No imported notes are waiting."), el("p", {}, el("a", { href: "?imported" }, "Start again with the skipped ones")));
        return;
      }
      current = await load(notes[index].id);
      if (notes[index + 1]) load(notes[index + 1].id).catch(() => {
      });
      buttons.length = 0;
      const button = (label, decision, primary = false) => {
        const made = el("button", { type: "button", className: primary ? "note-primary" : "" }, label);
        made.addEventListener("click", () => {
          void decide(decision);
        });
        buttons.push(made);
        return made;
      };
      content.replaceChildren(
        back(),
        el("p", { className: "notes-state" }, `Imported note ${index + 1} of ${notes.length} \xB7 ${tally}`),
        el("h2", {}, current.linkText),
        el("p", { className: "notes-state" }, tagText(current)),
        article(current.html),
        el(
          "div",
          { className: "notes-actions" },
          button("Approve (A)", "approve", true),
          button("Reject (R)", "reject"),
          button("Skip (S)", "skip"),
          el("a", { href: `?note=${current.id}`, target: "_blank" }, "Change before approving")
        ),
        el("p", { className: "notes-state" }, "Approving publishes the note at once."),
        status
      );
      buttons[0].focus();
    }
    document.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.target?.closest("input, textarea, select")) return;
      const decision = { a: "approve", r: "reject", s: "skip" }[event.key.toLowerCase()];
      if (!decision || !current) return;
      event.preventDefault();
      void decide(decision);
    });
    await show2();
  }
  async function showModeration(content) {
    if (new URLSearchParams(location.search).has("imported")) return showImported(content);
    const id = new URLSearchParams(location.search).get("note");
    const status = statusLine();
    if (id) {
      const { note } = await notesRequest(`/api/moderation/notes/${encodeURIComponent(id)}`);
      const { form, read } = createNoteForm({ review: true, stance: onNotePageWords(note.words), initial: { ...note }, onSubmit: async () => {
      } });
      const hours = el("input", { type: "number", min: "0", max: "720", value: "24" });
      const reason = el("input", { type: "text", placeholder: "Reason, shown to the author" });
      reason.style.width = "16rem";
      const decide = (body) => async () => {
        const { linkText, body: text, tags, correction, agreement } = read();
        const edited = linkText !== note.linkText || text !== note.body || correction !== note.correction || agreement !== note.agreement || tags.join() !== note.tags.join();
        await notesRequest(`/api/moderation/notes/${note.id}`, "POST", {
          ...body,
          revision: note.revision,
          ...body.decision === "approve" && edited ? { linkText, body: text, tags, correction, agreement } : {}
        });
        history.replaceState(null, "", location.pathname);
        await showModeration(content);
      };
      content.replaceChildren(
        el("p", {}, el("a", { href: location.pathname }, "\u2190 All notes to review")),
        el("h2", {}, note.linkText),
        el("p", { className: "notes-state" }, note.imported ? "Imported" : stateText(note)),
        article(note.html),
        ...note.publishedHtml ? [el("details", {}, el("summary", {}, "Published now"), el("h2", {}, note.publishedLinkText ?? ""), article(note.publishedHtml))] : [],
        el("details", {}, el("summary", {}, "Change before approving"), form),
        el(
          "div",
          { className: "notes-actions" },
          action("Approve now", decide({ decision: "approve", hours: 0 }), status, true),
          action("Approve in", () => decide({ decision: "approve", hours: hours.value })(), status),
          hours,
          "hours"
        ),
        el("div", { className: "notes-actions" }, action("Reject", () => decide({ decision: "reject", reason: reason.value })(), status), reason),
        status
      );
      return;
    }
    const { notes, links, imported } = await notesRequest("/api/moderation/notes");
    content.replaceChildren(
      el("p", {}, el("a", { href: "/moderator-page" }, "\u2190 Moderator Page")),
      ...imported ? [el("p", {}, el("a", { href: "?imported" }, `Review the ${imported} imported ${imported === 1 ? "note" : "notes"} one at a time`))] : [],
      notes.length ? el("ul", { className: "notes-list" }, ...notes.map((note) => el(
        "li",
        {},
        el("a", { href: `?note=${note.id}` }, note.linkText),
        el("p", { className: "notes-state" }, [note.imported ? "Imported" : stateText(note), tagText(note)].filter(Boolean).join(" \xB7 "))
      ))) : el("p", {}, "No notes from people are waiting."),
      ...links.length ? [el("h2", {}, "Links to existing notes"), el("ul", { className: "notes-list" }, ...links.map((link) => {
        const decide = (decision) => async () => {
          await notesRequest(`/api/moderation/notes/links/${link.id}`, "POST", { decision });
          await showModeration(content);
        };
        return linkItem(link, el("div", { className: "notes-actions" }, action("Approve", decide("approve"), status, true), action("Reject", decide("reject"), status)));
      }))] : [],
      status
    );
  }
  function createNotesPagesModule() {
    return {
      id: "notes-pages",
      label: "Notes pages",
      active: false,
      includeInMenu: false,
      activate() {
        const main = document.querySelector("main[data-notes-page]");
        const content = main?.querySelector("[data-notes-content]");
        if (this.active || !main || !content) return;
        this.active = true;
        ensureNotesStyle();
        const slug = location.pathname.replace(/^\/my\/drafts\//, "").replace(/\/$/, "");
        const shown2 = main.dataset.notesPage === "moderation" ? showModeration(content) : slug ? showDraft(content, slug) : showDrafts(content);
        shown2.catch((error) => content.replaceChildren(el("p", {}, error instanceof Error ? error.message : "The notes could not be loaded.")));
      },
      deactivate() {
        this.active = false;
      }
    };
  }

  // src/phasingScripts/phase2To3/jsDomFramework.ts
  function isDemoRoute(pathname) {
    const normalizedPath = pathname.replace(/\/+$/, "") || "/";
    return normalizedPath === "/-/hey" || normalizedPath === "/-/hey.html";
  }
  function jsDomFramework() {
    if (typeof document === "undefined") return;
    if (!document.body) {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => jsDomFramework(), { once: true });
      }
      return;
    }
    if (document.documentElement.dataset.appBootstrapped === "1") return;
    document.documentElement.dataset.appBootstrapped = "1";
    {
      const removeScrollSnap = () => {
        document.documentElement.style.scrollSnapType = "none";
      };
      if ("onscrollend" in window) {
        let fallbackTimer;
        const onScrollEnd = () => {
          clearTimeout(fallbackTimer);
          removeScrollSnap();
        };
        window.addEventListener("scrollend", onScrollEnd, { once: true });
        fallbackTimer = setTimeout(() => {
          window.removeEventListener("scrollend", onScrollEnd);
          removeScrollSnap();
        }, 1e3);
      } else {
        setTimeout(removeScrollSnap, 100);
      }
    }
    const delegator = createDelegator();
    const shell = createShell();
    const theme = createTheme(shell);
    const modules = createModuleRegistry(shell);
    const moderatorRoleModule = createModeratorRoleModule();
    const developerRoleModule = createDeveloperRoleModule();
    const devTimeModule = createDevTimeModule();
    const onDemoPage = typeof window !== "undefined" && isDemoRoute(window.location.pathname);
    if (onDemoPage) {
      modules.register(createDemoModule(delegator, shell));
    }
    modules.register(moderatorRoleModule);
    modules.register(developerRoleModule);
    modules.register(devTimeModule);
    modules.register(createBibleNavModule(delegator));
    modules.register(createVerseNumberPopoverModule(delegator));
    modules.register(createAlternateWordsModule());
    modules.register(createTransliterationModule());
    modules.register(createReverentCapitalsModule());
    modules.register(createSelectionControlModule());
    modules.register(createWordSearchModule());
    modules.register(createNotesModule());
    modules.register(createNotesPagesModule());
    modules.register(createBibleProgressModule(delegator));
    registerShellListeners(delegator, shell, theme, modules);
    theme.restore();
    restoreNtText();
    modules.render();
    modules.restoreFromStorage();
    modules.activate("word-search");
    function applyRoleAvailability(detail) {
      const roles = Array.isArray(detail?.roles) ? detail.roles.filter((role) => typeof role === "string") : [];
      const hasModerator = roles.includes("moderator");
      const hasDeveloper = roles.includes("developer");
      moderatorRoleModule.available = hasModerator;
      if (!hasModerator && modules.isActive("moderator-role")) {
        modules.deactivate("moderator-role", { persist: false });
      }
      developerRoleModule.available = hasDeveloper;
      if (!hasDeveloper) {
        if (modules.isActive("dev-time")) modules.deactivate("dev-time", { persist: false });
        if (modules.isActive("developer-role")) modules.deactivate("developer-role", { persist: false });
        devTimeModule.available = false;
      }
      modules.render();
      if (hasModerator || hasDeveloper) {
        modules.restoreFromStorage();
      }
    }
    window.addEventListener("servewell-auth-changed", (event) => {
      const customEvent = event;
      applyRoleAvailability(customEvent.detail);
    });
    window.addEventListener("servewell-developer-mode-changed", (event) => {
      const enabled = Boolean(event.detail?.enabled);
      devTimeModule.available = enabled;
      if (enabled) {
        modules.activate("dev-time");
      } else if (modules.isActive("dev-time")) {
        modules.deactivate("dev-time");
      }
      modules.render();
    });
    if (onDemoPage) {
      modules.activate("demo");
      shell.appendDemoLine("Framework booted");
    }
    modules.activate("bible-nav");
    modules.activate("notes");
    modules.activate("notes-pages");
    modules.activate("bible-progress");
    if (document.querySelector("main.chapter-page")) {
      modules.activate("verse-number-popover");
      modules.activate("selection-control");
      activateVerseHashHighlight();
    }
  }
  function activateVerseHashHighlight() {
    const styleId = "verse-highlight-style";
    if (!document.getElementById(styleId)) {
      const style = document.createElement("style");
      style.id = styleId;
      style.textContent = [
        "@keyframes verseHighlight {",
        "  0%   { outline: 3px solid rgba(253, 224, 71, 0.9); background-color: rgba(254, 249, 195, 0.6); }",
        "  60%  { outline: 3px solid rgba(253, 224, 71, 0.9); background-color: rgba(254, 249, 195, 0.6); }",
        "  100% { outline: 3px solid rgba(253, 224, 71, 0); background-color: rgba(254, 249, 195, 0); }",
        "}",
        "@keyframes verseHighlightDark {",
        "  0%   { outline: 3px solid rgba(251, 191, 36, 0.6); background-color: rgba(251, 191, 36, 0.18); }",
        "  60%  { outline: 3px solid rgba(251, 191, 36, 0.6); background-color: rgba(251, 191, 36, 0.18); }",
        "  100% { outline: 3px solid rgba(251, 191, 36, 0); background-color: rgba(251, 191, 36, 0); }",
        "}",
        ".verse-highlight {",
        "  animation: verseHighlight 2.2s ease-out forwards;",
        "  border-radius: 4px;",
        "}",
        '[data-theme="dark"] .verse-highlight {',
        "  animation-name: verseHighlightDark;",
        "}"
      ].join("\n");
      document.head.appendChild(style);
    }
    function highlight() {
      const hash = window.location.hash;
      if (!hash) return;
      const verseRef = hash.slice(1);
      const match = /^(\d+)(?:-(\d+))?$/.exec(verseRef);
      if (!match) return;
      const start = parseInt(match[1], 10);
      const end = match[2] ? parseInt(match[2], 10) : start;
      const low = Math.min(start, end);
      const high = Math.max(start, end);
      if (high - low > 200) return;
      const targets = [];
      for (let verse = low; verse <= high; verse += 1) {
        const el2 = document.getElementById(String(verse));
        if (el2 && el2.classList.contains("snippet-row")) {
          targets.push(el2);
        }
      }
      if (targets.length === 0) return;
      targets[0].scrollIntoView({ block: "start" });
      targets.forEach((target) => {
        target.classList.remove("verse-highlight");
        void target.offsetWidth;
        target.classList.add("verse-highlight");
        target.addEventListener("animationend", () => {
          target.classList.remove("verse-highlight");
        }, { once: true });
      });
    }
    window.addEventListener("hashchange", highlight);
    highlight();
  }

  // src/phasingScripts/phase2To3/browserEntry.ts
  jsDomFramework();
})();
/*! Bundled license information:

unicode-case-folding/index.mjs:
  (*! unicode-case-folding | MIT License | Includes data © Unicode, Inc., Unicode License v3 (https://www.unicode.org/license.txt) *)
*/
