import { absolutizeSiteLinks, siteHref } from './siteLinks';

export type ShellModuleListItem = {
  id: string;
  label: string;
  infoHref?: string;
  active: boolean;
};

export type ShellApi = {
  openPanel: () => void;
  closePanel: () => void;
  syncThemeInputs: (theme: 'light' | 'dark') => void;
  appendDemoLine: (text: string) => void;
  syncModuleInputs: (moduleId: string, active: boolean) => void;
  syncDemoButtons: (active: boolean) => void;
  renderModuleList: (modules: ShellModuleListItem[]) => void;
  openSuggestionForm: () => void;
};

function qs<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector(selector) as T | null;
}

function qsa<T extends HTMLElement>(selector: string): T[] {
  return Array.from(document.querySelectorAll(selector)) as T[];
}

export function createShell(): ShellApi {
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

  if (!qs('#app-shell-style')) {
    const style = document.createElement('style');
    style.id = 'app-shell-style';
    style.textContent = css;
    document.head.appendChild(style);
  }

  if (!qs('#app-shell-root')) {
    document.body.insertAdjacentHTML(
      'afterbegin',
      `
<div id="app-shell-root">
  <header class="app-topbar">
    <button type="button" data-action="menu-open" aria-label="Open menu">☰<span class="app-menu-notification-badge" data-menu-notification-badge hidden></span></button>
    <a class="app-topbar-home" href="/">ServeWell.Net</a>
    <a class="app-topbar-link" href="/features">Features</a>
    <a class="app-topbar-link" href="/whats-next">What's Next</a>
    <a class="app-topbar-link" href="/about">About</a>
    <button type="button" id="ws-search-topbar-btn" class="app-auth-menu-toggle app-topbar-search" aria-label="Search">Search</button>
    <span class="app-spacer"></span>
    <div class="app-auth-cluster">
      <a class="app-auth-menu-toggle app-account-link" href="/my/">Account <span class="app-notification-badge" data-account-notification-badge data-active="false">0</span></a>
      <button type="button" class="app-auth-menu-toggle" data-auth-menu-toggle aria-label="Account menu" aria-haspopup="true" aria-expanded="false">⌄</button>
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
      <button type="button" data-action="menu-close">✕</button>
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
        <label class="app-checkrow"><input type="radio" name="nt-text" value="both" data-setting="nt-text"><span>Both, with ⟦Majority additions⟧</span></label>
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
        <button type="button" class="app-auth-modal-close" data-auth-modal-close aria-label="Close sign-in dialog">✕</button>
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
        <button type="button" class="app-suggestion-modal-close" data-suggestion-modal-close aria-label="Close suggestion dialog">✕</button>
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
          <span>Your name <span style="font-weight:400;opacity:0.7;">(optional — shown to moderators)</span></span>
          <input class="app-suggestion-input" type="text" data-suggestion-submitter-name placeholder="Leave blank to stay anonymous" maxlength="120">
        </label>
        <fieldset class="app-suggestion-checkgroup">
          <legend>Category — who should review this?</legend>
          <label class="app-suggestion-checkrow">
            <input type="checkbox" data-suggestion-cat="content">
            <span>Content — a suggestion about Bible text, commentary, or translations (goes to moderators)</span>
          </label>
          <label class="app-suggestion-checkrow">
            <input type="checkbox" data-suggestion-cat="code">
            <span>Code — a suggestion about features, design, or how the site works (goes to developers)</span>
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
    // On words.servewell.net, "/features" and the like must open the main site.
    const shellRoot = qs('#app-shell-root');
    if (shellRoot) absolutizeSiteLinks(shellRoot);
  }

  document.body.classList.add('with-app-shell');

  // Remove legacy static link emitted by older generated pages.
  const legacyHomeLink = document.querySelector<HTMLAnchorElement>('body > a[href="/"]');
  if (legacyHomeLink?.textContent?.trim() === 'Back to Home') {
    legacyHomeLink.remove();
  }

  // Remove legacy chapter-note text from previously generated pages.
  const legacyChapterNote = document.querySelector<HTMLParagraphElement>('main.chapter-page > p.chapter-note');
  legacyChapterNote?.remove();

  // Filter removed metadata fields from word popovers on already-generated pages.
  const sharedWordPopover = document.querySelector<HTMLElement>('.shared-word-popover');
  if (sharedWordPopover) {
    const hiddenLabels = new Set([
      'Snippet', 'Word Position', 'Morpheme Gloss',
      'Segment In Morpheme', 'Segments In Morpheme',
      'Grammar Code', 'Grammar Function'
    ]);

    sharedWordPopover.addEventListener('toggle', (event) => {
      if ((event as ToggleEvent).newState !== 'open') return;
      sharedWordPopover.querySelectorAll<HTMLElement>('.word-meta-row').forEach((row) => {
        const label = row.querySelector('.word-meta-label');
        if (label && hiddenLabels.has(label.textContent || '')) {
          row.remove();
        }
      });
    });
  }

  function openPanel() {
    document.body.classList.add('app-panel-open');
  }

  function closePanel() {
    document.body.classList.remove('app-panel-open');
  }

  const authMenu = qs<HTMLElement>('[data-auth-menu]');
  const authMenuToggle = qs<HTMLButtonElement>('[data-auth-menu-toggle]');
  const authModal = qs<HTMLElement>('[data-auth-modal]');
  const authForm = qs<HTMLFormElement>('[data-auth-form]');
  const authEmailInput = qs<HTMLInputElement>('[data-auth-email]');
  const authModalMessage = qs<HTMLElement>('[data-auth-modal-message]');
  const authSubmit = qs<HTMLButtonElement>('[data-auth-submit]');

  function closeAuthMenu() {
    authMenu?.setAttribute('hidden', '');
    authMenuToggle?.setAttribute('aria-expanded', 'false');
  }

  function openAuthMenu() {
    authMenu?.removeAttribute('hidden');
    authMenuToggle?.setAttribute('aria-expanded', 'true');
  }

  function setAuthModalMessage(message: string, tone: 'success' | 'error') {
    if (!authModalMessage) return;
    authModalMessage.hidden = false;
    authModalMessage.textContent = message;
    authModalMessage.dataset.tone = tone;
  }

  function clearAuthModalMessage() {
    if (!authModalMessage) return;
    authModalMessage.hidden = true;
    authModalMessage.textContent = '';
    delete authModalMessage.dataset.tone;
  }

  function openAuthModal() {
    closeAuthMenu();
    clearAuthModalMessage();
    authForm?.reset();
    authModal?.removeAttribute('hidden');
    window.setTimeout(() => authEmailInput?.focus(), 0);
  }

  function closeAuthModal() {
    authModal?.setAttribute('hidden', '');
    clearAuthModalMessage();
  }

  function syncThemeInputs(theme: 'light' | 'dark') {
    const isDark = theme === 'dark';
    qsa<HTMLInputElement>('input[data-setting="dark-mode"]').forEach((input) => {
      input.checked = isDark;
    });
  }

  type AuthState = {
    authenticated: boolean;
    userId?: string;
    email?: string;
    roles?: string[];
  };

  let authState: AuthState = { authenticated: false };
  let authStatus: 'confirmed' | 'pending' | 'unavailable' = 'pending';
  let authRevision = 0;
  // True while the page-load auth check runs; the server already authorized private pages it rendered.
  let authCheckInitial = false;
  let moderatorModeEnabled = false;
  let moderationQueueCount = 0;
  let accountNotificationCount = 0;

  function dispatchAuthState() {
    window.dispatchEvent(new CustomEvent('servewell-auth-changed', {
      detail: authStatus === 'confirmed'
        ? { ...authState, status: authStatus }
        : { authenticated: false, status: authStatus, ...(authStatus === 'pending' && authCheckInitial ? { initial: true } : {}) }
    }));
  }

  function hasModeratorRole(): boolean {
    return Boolean(authStatus === 'confirmed' && authState.authenticated && authState.roles?.includes('moderator'));
  }

  function syncModerationUi() {
    const link = qs<HTMLAnchorElement>('[data-moderation-link]');
    if (!link) return;

    const visible = hasModeratorRole() && moderatorModeEnabled;
    link.hidden = !visible;
    if (visible) {
      link.textContent = `Moderator Page (${moderationQueueCount})`;
    }
  }

  function syncNotificationBadges() {
    qsa<HTMLElement>('[data-account-notification-badge]').forEach((badge) => {
      badge.textContent = String(accountNotificationCount);
      badge.dataset.active = accountNotificationCount > 0 ? 'true' : 'false';
    });
    qsa<HTMLElement>('[data-menu-notification-badge]').forEach((badge) => {
      badge.textContent = String(accountNotificationCount);
      badge.hidden = accountNotificationCount <= 0;
    });
  }

  async function refreshNotificationBadge() {
    if (authStatus !== 'confirmed' || !authState.authenticated) {
      accountNotificationCount = 0;
      syncNotificationBadges();
      return;
    }
    const revision = authRevision;
    try {
      const response = await fetch(siteHref('/api/my/notifications'), { credentials: 'include', headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Could not load notifications');
      const data = await response.json() as { count?: unknown };
      if (revision !== authRevision || authStatus !== 'confirmed') return;
      accountNotificationCount = typeof data.count === 'number' && Number.isFinite(data.count)
        ? Math.max(0, Math.floor(data.count))
        : 0;
    } catch { if (revision !== authRevision || authStatus !== 'confirmed') return; accountNotificationCount = 0; }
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
      const response = await fetch(siteHref('/api/moderation/count'), { credentials: 'include',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new Error('Could not load moderation queue');
      const data = await response.json() as { count?: unknown };
      if (revision !== authRevision || authStatus !== 'confirmed') return;
      moderationQueueCount = typeof data.count === 'number' && Number.isFinite(data.count)
        ? Math.max(0, Math.floor(data.count))
        : 0;
    } catch {
      if (revision !== authRevision || authStatus !== 'confirmed') return;
      moderationQueueCount = 0;
    }

    syncModerationUi();
  }

  function syncAuthUi() {
    const authenticated = authStatus === 'confirmed' && authState.authenticated;
    const statusText = authStatus === 'pending' ? 'Checking account...' : authStatus === 'unavailable' ? 'Account verification unavailable' : authenticated && authState.email
      ? `Signed in as ${authState.email}`
      : 'Not signed in';

    qsa<HTMLElement>('[data-auth-menu-status]').forEach((el) => {
      el.textContent = statusText;
    });

    qsa<HTMLElement>('[data-auth-menu-copy]').forEach((el) => {
      el.textContent = authenticated
        ? 'You are signed in and can use account features, including role-based tools and contribution workflows.'
        : 'Magic-link sign-in unlocks account features like role-based tools and contribution workflows, not just voting.';
    });

    qsa<HTMLElement>('[data-auth-panel-status]').forEach((el) => {
      const text = el.querySelector('[data-auth-panel-status-text]');
      if (text) text.textContent = statusText;
      else el.textContent = statusText;
    });

    qsa<HTMLButtonElement>('[data-auth-button]').forEach((button) => {
      button.textContent = authenticated ? 'Sign out' : 'Sign in';
      button.setAttribute('aria-label', authenticated ? 'Sign out' : 'Sign in');
      button.disabled = authStatus === 'pending';
    });

    dispatchAuthState();
    syncModerationUi();
    void refreshNotificationBadge();
  }

  async function refreshAuthState(initial = false) {
    const revision = ++authRevision;
    authCheckInitial = initial;
    authStatus = 'pending';
    syncAuthUi();
    try {
      const response = await fetch(siteHref('/api/auth/me'), { credentials: 'include',
        headers: { Accept: 'application/json' }, cache: 'no-store'
      });
      if (response.status === 401 || response.status === 403) {
        if (revision !== authRevision) return;
        authState = { authenticated: false, roles: [] };
        authStatus = 'confirmed';
      } else {
      if (!response.ok) throw new Error('Could not load auth state');

      const data = await response.json() as { authenticated?: boolean; email?: string; userId?: string; roles?: unknown };
      if (revision !== authRevision) return;
      if (typeof data.authenticated !== 'boolean' || (data.authenticated && (typeof data.userId !== 'string' || !data.userId))) throw new Error('Invalid auth state');
      authState = {
        authenticated: data.authenticated,
        userId: data.userId,
        email: data.email,
        roles: Array.isArray(data.roles) ? data.roles.filter((role: unknown): role is string => typeof role === 'string') : []
      };
      authStatus = 'confirmed';
      }
    } catch (error) {
      if (revision !== authRevision) return;
      console.warn('Could not refresh auth state', error);
      authState = { authenticated: false, roles: [] };
      authStatus = 'unavailable';
    }

    syncAuthUi();
    void refreshModerationQueueCount();
  }

  async function requestMagicLink() {
    const email = authEmailInput?.value.trim().toLowerCase() || '';
    if (!email) return;

    clearAuthModalMessage();
    if (authSubmit) {
      authSubmit.disabled = true;
      authSubmit.textContent = 'Sending...';
    }

    const response = await fetch(siteHref('/api/auth/request-link'), { credentials: 'include',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await response.json() as { error?: string; dev_magic_link?: string };

    if (!response.ok) {
      throw new Error(data.error || 'Could not request sign-in link');
    }

    if (data.dev_magic_link) {
      setAuthModalMessage(`Development sign-in link: ${data.dev_magic_link}`, 'success');
      return;
    }

    authForm?.reset();
    setAuthModalMessage('Check your email for a sign-in link.', 'success');
  }

  async function signOut() {
    const response = await fetch(siteHref('/api/auth/logout'), { credentials: 'include',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    if (!response.ok) {
      throw new Error('Could not sign out');
    }
    authRevision += 1;
    authState = { authenticated: false };
    authStatus = 'confirmed';
    syncAuthUi();
    closeAuthMenu();
  }

  authMenuToggle?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (authMenu?.hasAttribute('hidden')) {
      openAuthMenu();
    } else {
      closeAuthMenu();
    }
  });

  qsa<HTMLElement>('[data-auth-modal-close]').forEach((button) => {
    button.addEventListener('click', () => {
      closeAuthModal();
    });
  });

  authModal?.addEventListener('click', (event) => {
    if (event.target === authModal) {
      closeAuthModal();
    }
  });

  authForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      await requestMagicLink();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Authentication request failed';
      setAuthModalMessage(message, 'error');
    } finally {
      if (authSubmit) {
        authSubmit.disabled = false;
        authSubmit.textContent = 'Send sign-in link';
      }
    }
  });

  qsa<HTMLButtonElement>('[data-auth-button]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        if (authState.authenticated) {
          await signOut();
        } else {
          openAuthModal();
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Authentication request failed';
        setAuthModalMessage(message, 'error');
      }
    });
  });

  // ---- Suggestion Form ----

  const suggestionModal = qs<HTMLElement>('[data-suggestion-modal]');
  const suggestionForm = qs<HTMLFormElement>('[data-suggestion-form]');
  const suggestionNoAuth = qs<HTMLElement>('[data-suggestion-noauth]');
  const suggestionMessage = qs<HTMLElement>('[data-suggestion-message]');
  const suggestionSubmit = qs<HTMLButtonElement>('[data-suggestion-submit]');

  function openSuggestionForm() {
    closePanel();
    if (!suggestionModal) return;
    suggestionModal.removeAttribute('hidden');
    suggestionForm?.reset();
    clearSuggestionMessage();

    if (authState.authenticated) {
      if (suggestionNoAuth) suggestionNoAuth.hidden = true;
      if (suggestionForm) suggestionForm.hidden = false;
      updateSuggestionSubmitButton();
      window.setTimeout(() => {
        const titleInput = qs<HTMLInputElement>('[data-suggestion-title]');
        titleInput?.focus();
      }, 0);
    } else {
      if (suggestionNoAuth) suggestionNoAuth.hidden = false;
      if (suggestionForm) suggestionForm.hidden = true;
    }
  }

  function closeSuggestionForm() {
    suggestionModal?.setAttribute('hidden', '');
    clearSuggestionMessage();
  }

  function setSuggestionMessage(message: string, tone: 'success' | 'error') {
    if (!suggestionMessage) return;
    suggestionMessage.hidden = false;
    suggestionMessage.textContent = message;
    suggestionMessage.dataset.tone = tone;
  }

  function clearSuggestionMessage() {
    if (!suggestionMessage) return;
    suggestionMessage.hidden = true;
    suggestionMessage.textContent = '';
    delete suggestionMessage.dataset.tone;
  }

  qsa<HTMLButtonElement>('[data-suggestion-modal-close]').forEach((button) => {
    button.addEventListener('click', () => closeSuggestionForm());
  });

  function updateSuggestionSubmitButton() {
    if (!suggestionSubmit) return;
    const title = qs<HTMLInputElement>('[data-suggestion-title]')?.value.trim() || '';
    const description = qs<HTMLTextAreaElement>('[data-suggestion-description]')?.value.trim() || '';
    const anyCatChecked = qsa<HTMLInputElement>('[data-suggestion-cat]').some((el) => el.checked);
    suggestionSubmit.disabled = !title || !description || !anyCatChecked;
  }

  suggestionForm?.addEventListener('input', updateSuggestionSubmitButton);
  suggestionForm?.addEventListener('change', updateSuggestionSubmitButton);

  suggestionModal?.addEventListener('click', (event) => {
    if (event.target === suggestionModal) closeSuggestionForm();
  });

  suggestionForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const titleInput = qs<HTMLInputElement>('[data-suggestion-title]');
    const descInput = qs<HTMLTextAreaElement>('[data-suggestion-description]');
    const nameInput = qs<HTMLInputElement>('[data-suggestion-submitter-name]');
    const catInputs = qsa<HTMLInputElement>('[data-suggestion-cat]');
    const notifyMeInput = qs<HTMLInputElement>('[data-suggestion-notify-me]');

    const title = titleInput?.value.trim() || '';
    const description = descInput?.value.trim() || '';
    const submitterName = nameInput?.value.trim() || '';
    const categories = catInputs
      .filter((input) => input.checked)
      .map((input) => input.dataset.suggestionCat as string);
    const notifyMe = notifyMeInput ? notifyMeInput.checked : true;

    if (!title) { setSuggestionMessage('Please enter a title.', 'error'); return; }
    if (!description) { setSuggestionMessage('Please enter a description.', 'error'); return; }
    if (categories.length === 0) { setSuggestionMessage('Please select at least one category.', 'error'); return; }

    clearSuggestionMessage();
    if (suggestionSubmit) {
      suggestionSubmit.disabled = true;
      suggestionSubmit.textContent = 'Sending...';
    }

    try {
      const response = await fetch(siteHref('/api/suggestions'), { credentials: 'include',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, submitterName, categories, notifyMe })
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not submit suggestion');

      setSuggestionMessage('Suggestion sent — thank you!', 'success');
      suggestionForm?.reset();
      if (suggestionSubmit) {
        suggestionSubmit.disabled = false;
        suggestionSubmit.textContent = 'Send suggestion';
      }
      window.setTimeout(() => closeSuggestionForm(), 2000);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not submit suggestion';
      setSuggestionMessage(message, 'error');
      if (suggestionSubmit) {
        suggestionSubmit.disabled = false;
        suggestionSubmit.textContent = 'Send suggestion';
      }
    }
  });

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-action="open-suggestion-form"]')) {
      openSuggestionForm();
    }
  });

  window.addEventListener('servewell-open-suggestion-form', () => {
    openSuggestionForm();
  });

  void refreshAuthState(true);

  window.addEventListener('focus', () => {
    void refreshAuthState();
  });

  window.addEventListener('pageshow', (event) => {
    void refreshAuthState(!event.persisted);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void refreshAuthState();
    }
  });

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.closest('.app-auth-cluster')) {
      closeAuthMenu();
    }
  });

  window.addEventListener('servewell-moderator-mode-changed', (event) => {
    moderatorModeEnabled = Boolean((event as CustomEvent).detail?.enabled);
    void refreshModerationQueueCount();
  });

  window.addEventListener('servewell-moderation-queue-changed', () => {
    void refreshModerationQueueCount();
  });

  window.addEventListener('servewell-notifications-changed', (event) => {
    const count = Number((event as CustomEvent).detail?.count);
    if (!Number.isFinite(count)) return;
    accountNotificationCount = Math.max(0, Math.floor(count));
    syncNotificationBadges();
  });

  function appendDemoLine(text: string) {
    const output = qs<HTMLDivElement>('#demoOutput');
    if (!output) return;

    const line = document.createElement('div');
    line.textContent = text;
    output.insertBefore(line, output.firstChild);
  }

  function syncModuleInputs(moduleId: string, active: boolean) {
    qsa<HTMLInputElement>(`input[data-module-id="${moduleId}"]`).forEach((input) => {
      input.checked = active;
    });
  }

  function syncDemoButtons(active: boolean) {
    qsa<HTMLElement>('[data-module-target="demo"]').forEach((el) => {
      const inactive = !active;
      el.classList.toggle('is-inactive', inactive);
      el.setAttribute('aria-disabled', inactive ? 'true' : 'false');

      if (el instanceof HTMLButtonElement) {
        el.disabled = inactive;
      }
    });
  }

  function renderModuleList(modules: ShellModuleListItem[]) {
    const container = qs<HTMLDivElement>('#app-module-list');
    if (!container) return;

    container.innerHTML = modules
      .map((module) => {
        const checked = module.active ? ' checked' : '';
        const infoLink = module.infoHref
          ? `<a class="app-checkrow-info" href="${siteHref(module.infoHref)}" title="Open details" aria-label="Open details for ${module.label}">i</a>`
          : '';
        return `
<label class="app-checkrow">
  <input type="checkbox" data-module-id="${module.id}"${checked}>
  <span>${module.label}</span>
  ${infoLink}
</label>`;
      })
      .join('\n');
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