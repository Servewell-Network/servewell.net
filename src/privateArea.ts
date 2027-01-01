export const privateHead = `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script src="/js/early-theme.js"></script>
<style>
body { margin: 0; font-family: sans-serif; font-size: 1.125rem; line-height: 1.5; color: var(--fg, #24292f); background: var(--bg, #fff); }
main { max-width: 42rem; margin: 2.25rem auto; padding: 0 1.25rem; }
h1 { font-size: 1.75rem; line-height: 1.2; }
a { color: var(--link, #1d4ed8); text-underline-offset: .12em; }
button, input, textarea, select { font: inherit; }
button { cursor: pointer; border: 1px solid var(--border, #53677d); border-radius: .25rem; padding: .5rem .85rem; background: var(--panel, #fff); color: var(--fg, #1c344d); }
button:focus-visible, input:focus-visible, a:focus-visible { outline: 3px solid #0b57d0; outline-offset: 2px; }
form:not([hidden]) { display: grid; gap: .75rem; margin-top: 1.25rem; max-width: 24rem; }
label { display: grid; gap: .25rem; }
input, textarea, select { min-width: 0; padding: .5rem; border: 1px solid var(--border, #687785); border-radius: .25rem; background: var(--panel, #fff); color: var(--fg, #24292f); }
:root[data-theme="dark"] select { color-scheme: dark; }
form button { justify-self: start; }
.import-template-row { display: flex; align-items: end; gap: .5rem; max-width: 48rem; margin: .5rem 0 .75rem; }
.import-template-row input { flex: 1 1 auto; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
.import-template-row button { flex: 0 0 auto; }
</style>`;

export function privateIndexPage(showContacts: boolean, showTrash = false, isAmbassador = showContacts, displayName = 'My', ownerId = ''): string {
  const links = ['<li><a href="/my/drafts/">My Notes</a></li>', '<li><a href="/my/Bible-progress">Bible Progress Tracker</a></li>', showContacts ? '<li><a href="/my/contacts/">Contacts</a></li>' : '', showTrash ? '<li><a href="/my/contacts/trash/">Contacts Trash</a></li>' : '', showTrash ? '<li><a id="contacts-export" href="/api/my/contacts/export.csv" download>Export Contacts CSV</a></li>' : ''].join('');
  const safeDisplayName = escapeText(displayName.split('|')[0].trim() || 'My');
  return `<!doctype html><html lang="en"><head>${privateHead}<title>${safeDisplayName} | ServeWell.Net</title>
<style>
.notice { border-left: 4px solid #d98419; padding: .7rem .9rem; margin: .75rem 0; background: #fff8eb; color: #24292f; }
:root[data-theme="dark"] .notice { background: #3a2a12; color: #f3e7d3; }
:root[data-theme="dark"] .notice button { background: transparent; color: inherit; border-color: #a07a45; }
.notice-head { display: flex; justify-content: space-between; gap: .75rem; align-items: start; }
.notice button { padding: .1rem .45rem; }
#account-notifications:empty { display: none; }
</style></head><body><main><h1>${safeDisplayName}</h1>
${links ? `<ul>${links}</ul>` : ''}
${showTrash ? '<p id="export-status" role="status" aria-live="polite"></p>' : ''}
${isAmbassador ? '' : '<section><h2>Contacts access</h2><p>Only the Ambassador role has access to the Contacts feature.</p><button type="button" id="request-ambassador">Ask for the Ambassador role</button><p id="request-status" role="status" aria-live="polite"></p></section>'}
<section><h2>Notifications</h2><div id="account-notifications" aria-live="polite"></div><p id="notifications-empty">No notifications.</p></section>
<p><a href="/">Home</a></p></main>
<script src="/js/servewell-app-shell.js"></script>
<script>
(() => {
  const notices = document.getElementById('account-notifications');
  const empty = document.getElementById('notifications-empty');
  const requestButton = document.getElementById('request-ambassador');
  const requestStatus = document.getElementById('request-status');
  function render(items) {
    notices.replaceChildren();
    empty.hidden = items.length > 0;
    for (const item of items) {
      const article = document.createElement('article'); article.className = 'notice';
      const header = document.createElement('div'); header.className = 'notice-head';
      const message = document.createElement('p'); message.textContent = item.message; header.append(message);
      const dismiss = document.createElement('button'); dismiss.type = 'button'; dismiss.textContent = '×'; dismiss.setAttribute('aria-label', 'Dismiss notification');
      dismiss.addEventListener('click', async () => {
        dismiss.disabled = true;
        try {
          const response = await fetch('/api/my/notifications/' + encodeURIComponent(item.id), { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
          if (!response.ok) throw new Error('Could not dismiss notification.');
          article.remove();
          empty.hidden = notices.children.length > 0;
          window.dispatchEvent(new CustomEvent('servewell-notifications-changed', { detail: { count: notices.children.length } }));
        } catch { dismiss.disabled = false; }
      });
      header.append(dismiss); article.append(header); notices.append(article);
    }
    window.dispatchEvent(new CustomEvent('servewell-notifications-changed', { detail: { count: items.length } }));
  }
  fetch('/api/my/notifications', { headers: { Accept: 'application/json' } })
    .then(response => response.ok ? response.json() : { notifications: [] })
    .then(data => render(Array.isArray(data.notifications) ? data.notifications : []))
    .catch(() => { empty.textContent = 'Notifications could not be loaded.'; });
  if (requestButton) requestButton.addEventListener('click', async () => {
    requestButton.disabled = true; requestStatus.textContent = 'Sending request…';
    try {
      const response = await fetch('/api/my/ambassador-requests', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{}' });
      const result = await response.json();
      requestStatus.textContent = response.ok ? result.message : (result.error?.message || 'Could not send request.');
    } catch { requestStatus.textContent = 'Could not send request.'; }
    finally { requestButton.disabled = false; }
  });
})();
</script>${showTrash ? `<script>
(() => {
  const root = document.querySelector('main');
  const status = document.getElementById('export-status');
  ${contactPageGuardScript(ownerId, false)}
  ${contactsExportScript(true)}
})();
</script>` : ''}</body></html>`;
}

type EmbeddedPopoverNotes = { byTarget: Record<string, { id: string; body: string; isPrivate: boolean; createdAt: number; updatedAt: number }[]> };
type ContactsSnapshotFixture = { id: string; listRevision: number; templateVersion: number; schemaId: string; contacts: { id: string; uniqueName: string; casualName?: string | null; birthdate?: string | null; otherNotes?: string | null; revision: number; groupIds: string[]; friendIds: string[] }[]; groups: { id: string; groupName: string }[] };
type FieldType = { kind: string; format?: string; unknownComponent?: string; items?: FieldType };
type SchemaField = { fieldId: string; label: string; required: boolean; type: FieldType };

function safeJsonForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, character => ({ '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' })[character] || character);
}

function identityShieldScript(): string {
  return `
  let identityVersion = 0;
  let privateContent = null;
  let openPrivatePopover = null;
  const safeNavigation = root.querySelector('[data-identity-safe-navigation]');
  const shieldStatus = document.createElement('p');
  shieldStatus.id = status.id;
  shieldStatus.setAttribute('role', 'status');
  shieldStatus.setAttribute('aria-live', 'polite');
  const retryIdentity = document.createElement('button');
  retryIdentity.type = 'button';
  retryIdentity.textContent = 'Retry account verification';
  retryIdentity.addEventListener('click', () => void checkAccount());
  function quarantine(message, confirmed = false) {
    identityVersion += 1;
    if (!quarantined) {
      quarantined = true;
      openPrivatePopover = root.querySelector(':popover-open');
      if (openPrivatePopover) openPrivatePopover.hidePopover();
      privateContent = document.createDocumentFragment();
      for (const child of Array.from(root.childNodes)) {
        if (child !== safeNavigation) privateContent.append(child);
      }
      root.append(shieldStatus, retryIdentity);
      onShield();
    }
    if (confirmed) onIdentityChanged();
    shieldStatus.textContent = message || 'Account verification is unavailable. Your private information is hidden for privacy; unsaved changes remain in this tab.';
  }
  // This page was server-rendered for the verified owner, so the shell's page-load check ('initial') need not hide it.
  let skippedInitialPending = false;
  function deny(message, confirmed) {
    if (quarantined) {
      if (confirmed) onIdentityChanged();
      shieldStatus.textContent = message;
    } else quarantine(message, confirmed);
  }
  async function checkAccount(silent = false) {
    if (!expectedOwner) return;
    if (!silent || quarantined) quarantine('Checking your account. Your private information is hidden for privacy; unsaved changes remain in this tab.');
    const version = identityVersion;
    try {
      const response = await window.fetch('/api/auth/me', { cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
      const auth = response.ok ? await response.json() : null;
      if (version !== identityVersion) return;
      if (response.status === 401 || response.status === 403 || (response.ok && auth?.authenticated === false)) {
        deny('You are signed out. Your information is hidden for privacy. Sign in to the original account and retry to recover unsaved changes in this tab.', true);
      } else if (response.ok && auth?.authenticated === true && typeof auth.userId === 'string') {
        if (auth.userId !== expectedOwner) {
          deny('A different account is signed in. Your private information is hidden for privacy. Sign in to the original account and retry to recover unsaved changes in this tab.', true);
        } else {
          if (boundListId) {
            const access = await window.fetch('/api/my/contacts/revision', { cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json', 'X-Contacts-Owner': expectedOwner, 'X-Contacts-List': boundListId } });
            const revision = access.ok ? await access.json() : null;
            if (version !== identityVersion) return;
            if ([401, 403, 404, 409].includes(access.status) || (access.ok && revision?.id !== boundListId)) {
              deny('Contacts access has changed. Your information is hidden for privacy; unsaved changes remain in this tab. Restore access and retry.', true);
              return;
            }
            if (!access.ok) throw new Error('Contacts access unavailable');
          }
          if (!quarantined) return true;
          if (safeNavigation) {
            shieldStatus.remove();
            retryIdentity.remove();
            root.append(privateContent);
          } else root.replaceChildren(privateContent);
          privateContent = null;
          quarantined = false;
          if (openPrivatePopover?.isConnected) openPrivatePopover.showPopover();
          openPrivatePopover = null;
          onRestore(auth);
          return true;
        }
      } else throw new Error('Identity unavailable');
    } catch {
      if (version === identityVersion) deny('Account verification is unavailable. Your private information is hidden for privacy; unsaved changes remain in this tab. Retry when connected.', false);
    }
  }
  window.addEventListener('servewell-auth-changed', event => {
    if (!expectedOwner || event.detail?.source === 'contacts-shield') return;
    if (event.detail?.status === 'pending' && event.detail.initial === true && !quarantined) { skippedInitialPending = true; return; }
    const announce = skippedInitialPending;
    skippedInitialPending = false;
    if (event.detail?.status === 'pending' || event.detail?.status === 'unavailable') quarantine();
    else if (event.detail?.authenticated === false || (event.detail?.authenticated === true && event.detail.userId !== expectedOwner)) {
      quarantine('Your session or account has changed. Your private information is hidden for privacy. Sign in to the original account and retry to recover unsaved changes in this tab.', true);
    }
    else if (quarantined && event.detail?.authenticated === true && event.detail.userId === expectedOwner) void checkAccount();
    else if (announce && !quarantined && event.detail?.authenticated === true && event.detail.userId === expectedOwner) {
      window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: expectedOwner, roles: Array.isArray(event.detail.roles) ? event.detail.roles : [], source: 'contacts-shield' } }));
      if (typeof onVerified === 'function') onVerified();
    }
  });
  window.addEventListener('focus', () => void checkAccount());
  window.addEventListener('online', () => void checkAccount());
  window.addEventListener('pagehide', () => { if (expectedOwner) quarantine(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (expectedOwner) quarantine(); }
    else void checkAccount();
  });
  `;
}

function contactsExportScript(loadList = false): string {
  return `
  document.getElementById('contacts-export')?.addEventListener('click', async event => {
    event.preventDefault();
    const link = event.currentTarget;
    if (link.dataset.pending) return;
    link.dataset.pending = 'true';
    const exportStatus = document.getElementById('export-status');
    exportStatus.textContent = 'Preparing export...';
    try {
      ${loadList ? `if (!boundListId) {
        const revision = await fetch('/api/my/contacts/revision', { cache: 'no-store' });
        if (!revision.ok) throw new Error('Could not find Contacts for export.');
        bindList((await revision.json()).id);
      }` : ''}
      if (!expectedOwner || !boundListId) throw new Error('Contacts are not ready to export.');
      const response = await fetch('/api/my/contacts/export.csv', { cache: 'no-store' });
      if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().startsWith('text/csv')) throw new Error('Could not export Contacts (error code ' + response.status + ').');
      const blob = await response.blob();
      if (quarantined) return;
      if (!await checkAccount(true) || quarantined) return;
      const objectUrl = URL.createObjectURL(blob);
      const download = document.createElement('a');
      download.href = objectUrl; download.download = 'contacts.csv';
      download.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
      exportStatus.textContent = '';
    } catch (error) {
      if (!quarantined) exportStatus.textContent = error.message || 'Could not export Contacts.';
    } finally { delete link.dataset.pending; }
  });`;
}

export function privateContactsPage(canEdit: boolean, notes: EmbeddedPopoverNotes = { byTarget: {} }, canDeleteNotes = canEdit, canDeleteContacts = canEdit, sampleSnapshot?: ContactsSnapshotFixture, sampleEditor = false, ownerId = ''): string {
  const isSample = Boolean(sampleSnapshot);
  sampleEditor = isSample && sampleEditor;
  return `<!doctype html><html lang="en"><head>${privateHead}<title>${isSample ? 'Contacts sample' : 'Contacts'} | ServeWell.Net</title>
<style>
main { max-width: 70rem; }
.sample-banner { margin: .75rem 0; padding: .55rem .75rem; border-left: 4px solid #2563eb; background: #edf4ff; color: #173c70; }
.page-head { border-bottom: 1px solid #d5dce2; padding-bottom: .35rem; }
.page-head h1 { margin: .15rem 0; }
.page-head > a { display: inline-block; margin-top: .1rem; font-size: .9rem; }
.page-head nav { margin-top: .2rem; }
.toolbar { display: flex; gap: .45rem; align-items: center; flex-wrap: wrap; margin: .5rem 0 .25rem; }
.toolbar input[type="search"] { flex: 1 1 15rem; width: 100%; padding: .35rem .5rem; border: 1px solid #687785; border-radius: .25rem; font: inherit; }
.toolbar select { min-width: 9rem; max-width: 14rem; padding: .35rem .5rem; border: 1px solid #687785; border-radius: .25rem; font: inherit; }
.advanced-filtering { margin: .15rem 0 .5rem; }
.advanced-filtering summary { cursor: pointer; color: #52616e; font-size: .85rem; }
.search-fields { display: flex; gap: .35rem .7rem; flex-wrap: wrap; border: 0; padding: .4rem 0; margin: 0; }
.search-fields label { display: flex; align-items: center; gap: .35rem; }
.search-fields input { min-width: auto; }
.contact-list { display: grid; gap: .25rem; }
.contact { position: relative; padding: .15rem 0; }
.contact-trigger { display: block; width: 100%; min-height: 2.75rem; border: 0; border-radius: .25rem; padding: .55rem .65rem; background: transparent; color: var(--fg, #24292f); font: inherit; font-weight: 650; text-align: left; }
.contact-trigger:hover { text-decoration: underline; background: var(--bar, #f4f4f5); }
.contact-popover { box-sizing: border-box; width: min(34rem, calc(100vw - 2rem)); max-height: min(75vh, 42rem); overflow: auto; padding: 1rem; border: 1px solid var(--border, #aeb8c2); border-radius: .35rem; background: var(--panel, #fff); color: var(--fg, #24292f); box-shadow: 0 8px 28px rgba(0,0,0,.24); color-scheme: light dark; }
.contact-popover button, .contact-popover input, .contact-popover textarea, .contact-popover select { color: inherit; background-color: var(--bg, #fff); border-color: var(--border, #aeb8c2); }
.contact-popover .contact-reference-button { display: inline; min-height: 0; width: auto; border: 0; padding: 0; background: transparent; color: inherit; text-decoration: underline; }
.contact-popover::backdrop { background: rgba(0,0,0,.35); }
.contact-popover h2 { margin: 0 0 .75rem; font-size: 1.25rem; }
.contact-popover-close { float: right; padding: .15rem .45rem; }
.contact-popover-body { clear: both; padding-top: .25rem; }
.contact-popover-body p { margin: .5rem 0; }
.contact-body p { white-space: pre-wrap; overflow-wrap: anywhere; }
.contact-body p a { font-weight: 600; }
.popover-notes { margin-top: .55rem; padding-top: .1rem; }
.popover-note { margin: .5rem 0; }
.popover-note textarea { display: block; width: min(100%, 34rem); min-height: 5rem; font: inherit; padding: .5rem; }
.private-notes { margin-top: .35rem; padding-top: .15rem; }
.private-notes summary { cursor: pointer; font-weight: 600; }
.reference-suggestions { display: grid; max-width: 24rem; max-height: 12rem; overflow: auto; border: 1px solid var(--border, #687785); background: var(--panel, #fff); }
.reference-suggestions[hidden] { display: none; }
.reference-suggestions button { border: 0; border-radius: 0; text-align: left; }
.friend-form { display: flex; align-items: end; gap: .5rem; flex-wrap: wrap; }
.friend-form[hidden] { display: none; }
.friend-form label { max-width: 22rem; flex: 1 1 14rem; }
.friend-picker { box-sizing: border-box; width: 100%; max-width: 100%; }
.friend-picker .friend-filter-label { max-width: none; }
.friend-options { max-height: 12rem; overflow-y: auto; margin: .5rem 0; border: 1px solid var(--border, #687785); }
.friend-options label { display: flex; align-items: center; gap: .5rem; max-width: none; padding: .35rem .5rem; overflow-wrap: anywhere; }
.friend-options label[hidden] { display: none; }
.friend-options input { flex: 0 0 auto; }
form.contact-edit-form:not([hidden]) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: none; gap: .75rem; align-items: start; }
.contact-edit-form label { max-width: none; min-width: 0; }
.contact-edit-form .birthdate-field { grid-column: 1 / -1; width: fit-content; max-width: 100%; min-width: 0; box-sizing: border-box; }
.contact-edit-form .birthdate-selects { display: flex; flex-wrap: wrap; gap: .5rem; }
.contact-edit-form .birthdate-selects label { flex: 0 1 auto; }
.contact-edit-form select { font: inherit; max-width: 100%; }
.contact-edit-form .friend-picker { grid-column: 1 / -1; min-width: 0; }
.contact-edit-form .notes-editor-label { grid-column: 1 / -1; width: 100%; }
.contact-edit-form .note-rows { grid-column: 1 / -1; min-width: 0; }
.contact-edit-form .note-row { margin-bottom: .75rem; }
.contact-edit-form .note-row label { display: block; }
.contact-edit-form .note-row input[type="checkbox"] { width: auto; }
.contact-edit-form .contact-note-editor { box-sizing: border-box; width: 100%; min-height: 7rem; font: inherit; padding: .5rem; border: 1px solid var(--border, #687785); border-radius: .25rem; resize: vertical; }
.contact-edit-form .reference-suggestions { max-width: 100%; }
.contact-edit-form .editor-actions { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: .5rem; }
.contact-edit-form > [role="status"] { grid-column: 1 / -1; }
@media (max-width: 30rem) { form.contact-edit-form:not([hidden]) { grid-template-columns: minmax(0, 1fr); } }
.create-panel { border-top: 2px solid #344d60; margin-top: 2rem; padding-top: 1rem; }
.create-panel form { max-width: 42rem; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.create-panel label:last-of-type { grid-column: 1 / -1; }
.create-panel textarea { min-height: 7rem; font: inherit; padding: .5rem; border: 1px solid #687785; border-radius: .25rem; }
.importer { border-top: 1px solid #d5dce2; margin-top: 2rem; padding-top: 1rem; scroll-margin-top: 5rem; }
.importer label { display: block; max-width: 48rem; margin: .75rem 0; }
.importer input[type="file"] { box-sizing: border-box; max-width: 100%; }
.importer textarea { display: block; width: 100%; min-height: 10rem; box-sizing: border-box; margin-top: .25rem; font: inherit; padding: .5rem; border: 1px solid #687785; border-radius: .25rem; }
.import-results { margin: .75rem 0; }
.import-results p { margin: .35rem 0; }
.full-row { grid-column: 1 / -1; }
.status { min-height: 1.5em; }
@media (max-width: 40rem) { .create-panel form { grid-template-columns: 1fr; } .create-panel label:last-of-type, .full-row { grid-column: auto; } }
</style></head><body><main data-can-edit="${canEdit ? 'true' : 'false'}" data-can-delete-notes="${canDeleteNotes ? 'true' : 'false'}" data-can-delete-contacts="${canDeleteContacts ? 'true' : 'false'}">
<header class="page-head"><h1>Contacts</h1><a href="/my/">Account</a>${isSample ? '' : `<nav><a href="/my/contact-groups/">Groups</a> · <a href="/my/contacts/trash/">Trash</a> · <a id="contacts-export" href="/api/my/contacts/export.csv" download>Export&nbsp;CSV</a>${canEdit ? ' · <a href="#contact-importer">Import</a>' : ''} · <a href="/my/contacts/_fields">Contact&nbsp;fields</a></nav><p id="export-status" role="status" aria-live="polite"></p>`}</header>
${isSample ? `<p class="sample-banner">${sampleEditor ? 'Sample edits are not saved.' : 'Sample data only. Editing, importing, and deletion are disabled.'}</p>` : ''}
<p id="contacts-status" class="status" role="status" aria-live="polite">Loading contacts…</p>
<div class="toolbar"><input id="contacts-search" type="search" placeholder="Filter contacts" aria-label="Filter contacts" autocomplete="off"><select id="group-filter" aria-label="Filter by group"><option value="">All groups</option></select></div>
<details class="advanced-filtering"><summary>Advanced filtering</summary><fieldset class="search-fields"><legend>Search in</legend>
<label><input type="checkbox" data-search-field="uniqueName" checked> Unique Name</label>
<label><input type="checkbox" data-search-field="casualName" checked> Casual Name</label>
<label><input type="checkbox" data-search-field="birthdate" checked> Birthdate</label>
<label><input type="checkbox" data-search-field="friends" checked> Friends</label>
<label><input type="checkbox" data-search-field="groups" checked> Groups</label>
<label><input type="checkbox" data-search-field="popoverNotes" checked> Popover notes</label>
</fieldset></details>
<p id="contacts-empty" hidden></p><section id="contact-list" class="contact-list" aria-label="Contacts"></section>
<script type="application/json" id="contact-popover-notes">${safeJsonForHtml(notes)}</script>
${sampleSnapshot ? `<script type="application/json" id="contact-sample-snapshot">${safeJsonForHtml(sampleSnapshot)}</script>` : ''}
${canEdit ? `<section class="create-panel"><h2>Add contact</h2><form id="contact-create-form">
<label>Unique Name <input name="uniqueName" maxlength="200" required></label>
<label>Casual Name <input name="casualName" maxlength="200"></label>
<fieldset class="birthdate-field"><legend>Birthdate</legend><div id="create-birthdate-selects"></div></fieldset>
<label class="notes-editor-label"><textarea class="contact-note-editor" name="otherNotes" maxlength="20000" aria-label="Popover notes"></textarea></label>
<div class="full-row"><button type="submit">Add contact</button><span id="contact-form-message" role="status" aria-live="polite"></span></div>
</form><section class="importer" id="contact-importer"><h2>Import contacts</h2><p>Format info below.</p>
<label>CSV or TSV file <input id="contact-import-file" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values"></label>
<label>Paste CSV or TSV <textarea id="contact-import-source" spellcheck="false"></textarea></label>
<button id="contact-import-preview" type="button">Preload import</button>
<div id="contact-import-results" class="import-results" role="status" aria-live="polite"></div>
<button id="contact-import-confirm" type="button" hidden>Import contacts</button>
<p><strong>Copy this header into Excel or Google Sheets:</strong></p>
<div class="import-template-row"><input id="contact-import-template" type="text" readonly value="Unique Name\tCasual Name\tBirthdate\tGroups\tOther Notes" aria-label="Copyable TSV import headers"><button id="contact-import-copy-template" type="button">Copy template</button></div>
<p>One row per contact. Only Unique Name is required. Birthdate uses <code>YYYY-MM-DD</code>, with <code>????</code> and <code>??</code> for unknowns. Groups are separated by semicolons with optional spaces.</p>
</section></section>` : ''}
</main>
<script src="/js/servewell-app-shell.js"></script>
<script>
(() => {
  const root = document.querySelector('main');
  const canEdit = root.dataset.canEdit === 'true';
  const canDeleteNotes = root.dataset.canDeleteNotes === 'true';
  const canDeleteContacts = root.dataset.canDeleteContacts === 'true';
  const list = document.getElementById('contact-list');
  const status = document.getElementById('contacts-status');
  const empty = document.getElementById('contacts-empty');
  const search = document.getElementById('contacts-search');
  const sampleMode = ${isSample ? 'true' : 'false'};
  const sampleEditor = ${sampleEditor ? 'true' : 'false'};
  const expectedOwner = ${safeJsonForHtml(ownerId)};
  let boundListId = null;
  let stateVersion = 0;
  let pendingWrites = 0;
  let pendingLoads = 0;
  let quarantined = false;
  let refreshDeferred = false;
  let trashPending = false;
  let trashBlocked = false;
  let trashDialog = null;
  const identityWaiters = new Set();
  const onShield = () => {
    stateVersion += 1;
    trashDialog?.close();
    activeEditor?.cancelOpening();
    if (document.querySelector('input[name="ws-search-scope"][value="contacts"]:checked')) {
      const sharedSearch = document.getElementById('ws-search-input');
      if (sharedSearch) sharedSearch.value = '';
    }
    window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: false, status: 'unavailable', source: 'contacts-shield' } }));
  };
  const onRestore = auth => {
    window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: expectedOwner, roles: Array.isArray(auth.roles) ? auth.roles : [], source: 'contacts-shield' } }));
    for (const resolve of identityWaiters) resolve();
    identityWaiters.clear();
    if (snapshot) window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail: { snapshot, notes: popoverNotes, ownerId: expectedOwner } }));
    if (activeEditor) void activeEditor.renew();
    if (snapshot) void revalidate();
    else void loadSnapshot().catch(error => setStatus(error.message || 'Could not load Contacts.'));
  };
  const onIdentityChanged = () => activeEditor?.release();
  const onVerified = () => { if (snapshot) window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail: { snapshot, notes: popoverNotes, ownerId: expectedOwner } })); };
  ${isSample ? 'let identityVersion = 0; const quarantine = () => {};' : identityShieldScript()}
  const fetch = async (...args) => {
    if (sampleMode) throw new Error('Sample data cannot be saved.');
    const releasing = args[1]?.method === 'DELETE' && String(args[0]).endsWith('/reservation');
    const shieldedRenewal = document.hidden && expectedOwner && boundListId && args[1]?.method === 'PUT' && String(args[0]).endsWith('/reservation');
    if (quarantined && !releasing && !shieldedRenewal) throw new Error('Contacts are unavailable. Reload after signing in.');
    const headers = new Headers(args[1]?.headers);
    if (expectedOwner) headers.set('X-Contacts-Owner', expectedOwner);
    if (boundListId) headers.set('X-Contacts-List', boundListId);
    args[1] = { ...args[1], headers };
    const writing = args[1]?.method && args[1].method !== 'GET';
    const requestVersion = identityVersion;
    if (writing) { pendingWrites += 1; stateVersion += 1; }
    try {
      const response = await window.fetch(...args);
      if (releasing) return response;
      if (response.ok && args[1]?.method === 'DELETE' && String(args[0]).startsWith('/api/my/contacts/contact/')) return response;
      if (requestVersion !== identityVersion) {
        if (response.ok && args[1]?.method === 'POST' && String(args[0]).endsWith('/reservation')) return response;
        throw new Error('Contacts verification changed.');
      }
      const identityError = (response.status === 409 || response.status === 404) && (await response.clone().json().catch(() => null))?.error?.code === 'IDENTITY_CHANGED';
      if (requestVersion !== identityVersion) throw new Error('Contacts verification changed.');
      if (identityError) quarantine('The signed-in account has changed. Your information is hidden for privacy; sign in to the original account and retry.', true);
      if (response.status === 401 || (response.status === 403 && !writing)) quarantine('Your session or access has changed. Your information is hidden for privacy; sign in to the original account and retry.', true);
      if (response.status === 404 && snapshot && !writing && ['/api/my/contacts', '/api/my/contacts/revision', '/api/my/contacts/notes'].includes(args[0])) {
        quarantine('Contacts are not available for the signed-in account. Your information is hidden for privacy.', true);
      }
      if (quarantined && !shieldedRenewal && !(args[1]?.method === 'POST' && String(args[0]).endsWith('/reservation'))) throw new Error('Contacts are unavailable. Reload after signing in.');
      if (!(args[1]?.method === 'POST' && String(args[0]).endsWith('/reservation'))) {
        for (const method of ['json', 'blob']) {
          const read = response[method].bind(response);
          response[method] = async () => {
            const body = await read();
            if (requestVersion !== identityVersion) throw new Error('Contacts verification changed.');
            return body;
          };
        }
      }
      return response;
    }
    finally { if (writing) { pendingWrites -= 1; stateVersion += 1; retryDeferred(); } }
  };
  const pendingReservationAcquisitions = new Map();
  const pendingReservationReleases = new Map();
  let activeEditor = null;
  let renderPending = false;
  let snapshot = null;
  let loadSequence = 0;
  let popoverNotes = Object.create(null);
  if (!sampleMode) document.getElementById('contact-popover-notes')?.remove();
  const formDefaults = new WeakMap();
  const formValue = form => JSON.stringify(Array.from(form.elements).filter(control => !control.hasAttribute('data-draft-ignore')).map(control => {
    if (control.type === 'select-multiple') return Array.from(control.selectedOptions, option => option.value);
    if (control.type === 'checkbox' || control.type === 'radio') return control.checked;
    if (control.type === 'file') return Array.from(control.files, file => [file.name, file.size, file.lastModified]);
    return control.value;
  }));
  const rememberForm = form => formDefaults.set(form, formValue(form));
  const hasDraft = () => Array.from(document.querySelectorAll('form')).some(form => formDefaults.has(form) && formDefaults.get(form) !== formValue(form))
    || Boolean(document.getElementById('contact-import-source')?.value || document.getElementById('contact-import-file')?.files.length);
  document.addEventListener('input', () => { stateVersion += 1; queueMicrotask(retryDeferred); }, true);
  document.addEventListener('change', () => { stateVersion += 1; queueMicrotask(retryDeferred); }, true);
  const text = value => value == null ? '' : String(value);
  const setStatus = value => { if (!quarantined) status.textContent = value; };
  window.addEventListener('beforeunload', event => {
    if (activeEditor?.hasDraft()) { event.preventDefault(); event.returnValue = ''; }
  });
  ${isSample ? `if (sampleMode) {
      console.log('private-sample-load');
    }` : ''}
  ${isSample ? '' : contactsExportScript()}
  function retryDeferred() {
    if (refreshDeferred && !quarantined && !trashDialog && !trashPending && !trashBlocked && !activeEditor && !pendingWrites && !pendingLoads && !hasDraft()) {
      refreshDeferred = false;
      void revalidate();
    }
  }
  async function bounded(operation) {
    const controller = new AbortController();
    let timeout;
    try {
      return await Promise.race([
        operation(controller.signal),
        new Promise((resolve, reject) => { timeout = setTimeout(() => { controller.abort(); reject(new Error('Contacts request timed out.')); }, 15000); })
      ]);
    } finally { clearTimeout(timeout); }
  }
  async function readContacts(url) {
    return bounded(async signal => {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store', signal });
      if (!response.ok) throw new Error('Could not refresh Contacts (error code ' + response.status + ').');
      return response.json();
    });
  }
  function checkIdentity(revision, expected) {
    if (expected && revision.id !== expected.id) {
      quarantine('The signed-in account has changed. Your information is hidden for privacy.', true);
      throw new Error('Contacts account changed.');
    }
    if (!revision.id || !Number.isSafeInteger(revision.listRevision)) throw new Error('Could not verify Contacts revision.');
  }
  async function coherentSnapshot(expected) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const revision = await readContacts('/api/my/contacts/revision');
      checkIdentity(revision, expected);
      const [nextSnapshot, notes] = await Promise.all([readContacts('/api/my/contacts'), readContacts('/api/my/contacts/notes')]);
      checkIdentity(nextSnapshot, revision);
      const confirmed = await readContacts('/api/my/contacts/revision');
      checkIdentity(confirmed, revision);
      if (revision.listRevision === nextSnapshot.listRevision && revision.listRevision === confirmed.listRevision &&
          Array.isArray(nextSnapshot.contacts) && Array.isArray(nextSnapshot.groups) && notes && notes.byTarget &&
          typeof notes.byTarget === 'object' && !Array.isArray(notes.byTarget)) return { nextSnapshot, notes: notes.byTarget };
    }
    throw new Error('Contacts changed while loading. Try again.');
  }
  async function waitForIdentity(signal) {
    while (quarantined) await new Promise((resolve, reject) => {
      const done = () => { identityWaiters.delete(done); signal?.removeEventListener('abort', abort); resolve(); };
      const abort = () => { identityWaiters.delete(done); reject(new Error('Contacts request timed out.')); };
      if (signal?.aborted) return abort();
      identityWaiters.add(done);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }
  async function reconcileTrash(originalSnapshot) {
    return bounded(async signal => {
      while (!signal.aborted) {
        await waitForIdentity(signal);
        const version = identityVersion;
        try {
          const loaded = await coherentSnapshot(originalSnapshot);
          if (!signal.aborted && !quarantined && version === identityVersion) return loaded;
        } catch (error) {
          if (!quarantined && version === identityVersion) throw error;
        }
      }
      throw new Error('Contacts request timed out.');
    });
  }
  async function loadSnapshot() {
    const sequence = ++loadSequence;
    pendingLoads += 1;
    stateVersion += 1;
    try {
    if (sampleMode) {
      const fixture = JSON.parse(document.getElementById('contact-sample-snapshot').textContent || '{}');
      snapshot = fixture;
      const embeddedNotes = document.getElementById('contact-popover-notes');
      popoverNotes = JSON.parse(embeddedNotes.textContent || '{"byTarget":{}}').byTarget || Object.create(null);
      render();
      setStatus('Sample data only · ' + snapshot.contacts.length + ' contacts');
      window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail: { snapshot, notes: popoverNotes, sample: true } }));
      return;
    }
    let response = await fetch('/api/my/contacts', { headers: { Accept: 'application/json' } });
    if (response.status === 404 && canEdit) {
      const initialized = await fetch('/api/my/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{}' });
      if (!initialized.ok) throw new Error('Could not initialize Contacts (error code ' + initialized.status + ').');
      response = await fetch('/api/my/contacts', { headers: { Accept: 'application/json' } });
    }
    if (!response.ok) throw new Error(response.status === 404 ? 'Contacts are not available for this account.' : 'Could not load Contacts (error code ' + response.status + ').');
    const initialSnapshot = await response.json();
    checkIdentity(initialSnapshot, snapshot);
    boundListId = initialSnapshot.id;
    const loaded = await coherentSnapshot(initialSnapshot);
    if (quarantined || sequence !== loadSequence) return;
    snapshot = loaded.nextSnapshot;
    popoverNotes = loaded.notes;
    render();
    setStatus(snapshot.contacts.length + (snapshot.contacts.length === 1 ? ' contact' : ' contacts'));
    window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail: { snapshot, notes: popoverNotes, ownerId: expectedOwner } }));
    } finally { pendingLoads -= 1; stateVersion += 1; retryDeferred(); }
  }
  let revalidating = false;
  let revalidateAgain = false;
  async function revalidate() {
    if (sampleMode || quarantined || trashBlocked || !snapshot) return;
    if (revalidating) { revalidateAgain = true; return; }
    revalidating = true;
    const version = stateVersion;
    const currentSnapshot = snapshot;
    const safe = () => stateVersion === version && snapshot === currentSnapshot && !trashDialog && !trashPending && !trashBlocked && !activeEditor && !pendingWrites && !pendingLoads && !hasDraft();
    try {
      const revision = await readContacts('/api/my/contacts/revision');
      checkIdentity(revision, currentSnapshot);
      if (!safe()) { refreshDeferred = true; return; }
      if (revision.listRevision === currentSnapshot.listRevision) return;
      const loaded = await coherentSnapshot(currentSnapshot);
      if (!safe()) { refreshDeferred = true; return; }
      snapshot = loaded.nextSnapshot;
      popoverNotes = loaded.notes;
      stateVersion += 1;
      render(true);
      setStatus(snapshot.contacts.length + (snapshot.contacts.length === 1 ? ' contact' : ' contacts'));
      window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail: { snapshot, notes: popoverNotes, ownerId: expectedOwner } }));
    } catch (error) {
      if (safe()) setStatus(error.message || 'Could not refresh Contacts.');
      else if (!quarantined && snapshot === currentSnapshot) refreshDeferred = true;
    }
    finally {
      revalidating = false;
      if (revalidateAgain) { revalidateAgain = false; void revalidate(); }
      else retryDeferred();
    }
  }
  function makeText(tag, value) {
    const node = document.createElement(tag);
    node.textContent = text(value);
    return node;
  }
  function confirmTrash(popover, message) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.setAttribute('aria-label', 'Move contact to Trash');
      trashDialog = dialog;
      stateVersion += 1;
      const cancel = makeText('button', 'Cancel');
      const confirmButton = makeText('button', 'Move to Trash');
      cancel.type = confirmButton.type = 'button';
      dialog.append(makeText('p', message), cancel, confirmButton);
      popover.append(dialog);
      let confirmed = false;
      cancel.addEventListener('click', () => dialog.close());
      confirmButton.addEventListener('click', () => { confirmed = true; dialog.close(); });
      dialog.addEventListener('close', () => { if (trashDialog === dialog) trashDialog = null; dialog.remove(); resolve(confirmed); if (!confirmed) retryDeferred(); }, { once: true });
      dialog.showModal();
      cancel.focus();
    });
  }
  async function moveToTrash(contact, baseRevision, beforeDelete) {
    const originalSnapshot = snapshot;
    const version = identityVersion;
    let response;
    function uncertainOutcome() {
      const error = new Error('Could not confirm whether the contact was moved to Trash. Copy any draft, then reload and review the contact before trying again.');
      error.uncertain = true;
      throw error;
    }
    if (beforeDelete) await beforeDelete();
    if (quarantined || version !== identityVersion) {
      throw new Error('Account verification interrupted Trash before the contact was moved. Review and try again.');
    }
    try {
      response = await bounded(async signal => {
        const result = await fetch('/api/my/contacts/contact/' + encodeURIComponent(contact.id), {
          method: 'DELETE', signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ baseRevision, expectedContactRevision: contact.revision })
        });
        if (!result.ok && result.status < 500 && result.status !== 408) await result.clone().json().catch(() => null);
        return result;
      });
    } catch { return uncertainOutcome(); }
    if (response.status >= 500 || response.status === 408) return uncertainOutcome();
    if (!response.ok) {
      let result;
      try { result = await response.json(); }
      catch { return uncertainOutcome(); }
      if (result.error?.code === 'STALE_REVISION') {
        const revision = await readContacts('/api/my/contacts/revision');
        checkIdentity(revision, originalSnapshot);
        const error = new Error('Contacts changed. Review the contact and try moving it to Trash again.');
        error.listRevision = revision.listRevision;
        throw error;
      }
      throw new Error(result.error?.message || 'Could not move contact to Trash.');
    }
    let loaded;
    try { loaded = await reconcileTrash(originalSnapshot); }
    catch { return uncertainOutcome(); }
    if (loaded.nextSnapshot.listRevision <= baseRevision || loaded.nextSnapshot.contacts.some(item => item.id === contact.id)) {
      const error = new Error('The Trash result could not be verified. Copy any draft, then reload and review the contact before trying again.');
      error.uncertain = true;
      throw error;
    }
    return { loaded };
  }
  function finishTrash(result) {
    snapshot = result.loaded.nextSnapshot;
    popoverNotes = result.loaded.notes;
    render();
    setStatus(snapshot.contacts.length + (snapshot.contacts.length === 1 ? ' contact' : ' contacts'));
    window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail: { snapshot, notes: popoverNotes, ownerId: expectedOwner } }));
  }
  function serializeReference(label, id) {
    return '[' + Array.from(label, character => character === '[' || character === ']' || character === String.fromCharCode(92) ? String.fromCharCode(92) + character : character).join('') + '](#contact-' + id + ')';
  }
  function setupReferenceEditor(textarea) {
    if (!textarea || textarea.dataset.referenceReady) return;
    textarea.dataset.referenceReady = 'true';
    const picker = document.createElement('div');
    picker.className = 'reference-suggestions';
    picker.setAttribute('role', 'listbox');
    picker.hidden = true;
    textarea.insertAdjacentElement('afterend', picker);
    textarea.addEventListener('input', () => {
      const beforeCursor = textarea.value.slice(0, textarea.selectionStart);
      const match = /@Contacts\.([^\s]*)$/.exec(beforeCursor);
      picker.replaceChildren();
      if (!match || !snapshot) { picker.hidden = true; return; }
      const triggerStart = beforeCursor.length - match[0].length;
      const query = match[1].toLocaleLowerCase();
      const results = snapshot.contacts.filter(contact => (contact.uniqueName + ' ' + (contact.casualName || '')).toLocaleLowerCase().includes(query)).slice(0, 8);
      for (const contact of results) {
        const option = document.createElement('button');
        option.type = 'button';
        option.setAttribute('role', 'option');
        option.textContent = contact.uniqueName + (contact.casualName ? ' (' + contact.casualName + ')' : '');
        option.addEventListener('pointerdown', event => event.preventDefault());
        option.addEventListener('click', () => {
          const end = textarea.selectionStart;
          const token = serializeReference(contact.uniqueName, contact.id);
          textarea.value = textarea.value.slice(0, triggerStart) + token + textarea.value.slice(end);
          const cursor = triggerStart + token.length;
          textarea.setSelectionRange(cursor, cursor);
          textarea.focus();
          picker.hidden = true;
        });
        picker.append(option);
      }
      picker.hidden = results.length === 0;
    });
    textarea.addEventListener('keydown', event => {
      if (event.key === 'Escape') picker.hidden = true;
    });
  }
  function openContactPopover(contactId, toggle = false) {
    if (activeEditor) { setStatus('Save or cancel your contact changes before leaving the editor.'); return; }
    let target = document.getElementById('contact-popover-' + contactId);
    if (!target) {
      search.value = '';
      document.getElementById('group-filter').value = '';
      render();
      target = document.getElementById('contact-popover-' + contactId);
    }
    if (!target || typeof target.showPopover !== 'function') return;
    const open = list.querySelector('.contact-popover:popover-open');
    if (open === target) { if (toggle) target.hidePopover(); return; }
    if (open) open.hidePopover();
    target.showPopover();
  }
  document.addEventListener('click', event => {
    if (quarantined || activeEditor || document.querySelector('dialog:modal')) return;
    const open = list.querySelector('.contact-popover:popover-open');
    if (open && !event.target.closest('.contact-popover, .contact-trigger')) open.hidePopover();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || quarantined || activeEditor || document.querySelector('dialog:modal')) return;
    const open = list.querySelector('.contact-popover:popover-open');
    if (open) {
      event.preventDefault();
      const restoreFocus = open.contains(document.activeElement);
      const trigger = open.parentElement?.querySelector('.contact-trigger');
      open.hidePopover();
      if (restoreFocus && !list.querySelector('.contact-popover:popover-open')) trigger?.focus();
    }
  });
  function appendContactNote(parent, value, contacts) {
    const paragraph = document.createElement('p');
    let offset = 0;
    let searchOffset = 0;
    const marker = '](#contact-';
    while (true) {
      const markerIndex = value.indexOf(marker, searchOffset);
      if (markerIndex < 0) break;
      let markerSlashes = 0;
      for (let cursor = markerIndex - 1; cursor >= 0 && value[cursor] === String.fromCharCode(92); cursor -= 1) markerSlashes += 1;
      if (markerSlashes % 2 === 1) {
        searchOffset = markerIndex + marker.length;
        continue;
      }
      let labelStart = -1;
      for (let cursor = markerIndex - 1; cursor >= offset; cursor -= 1) {
        if (value.charCodeAt(cursor) === 10 || value.charCodeAt(cursor) === 13) break;
        if (value[cursor] !== '[' && value[cursor] !== ']') continue;
        let slashCount = 0;
        for (let preceding = cursor - 1; preceding >= 0 && value[preceding] === String.fromCharCode(92); preceding -= 1) slashCount += 1;
        if (slashCount % 2 === 1) continue;
        if (value[cursor] === '[') labelStart = cursor;
        break;
      }
      const idStart = markerIndex + marker.length;
      const id = value.slice(idStart, idStart + 36);
      if (labelStart < offset || !/^[0-9a-f-]{36}$/i.test(id) || value[idStart + 36] !== ')') {
        searchOffset = markerIndex + marker.length;
        continue;
      }
      appendSafeNoteText(paragraph, value.slice(offset, labelStart));
      const target = contacts.get(id);
      const link = document.createElement('button');
      link.type = 'button';
      link.textContent = target ? '@' + target.uniqueName : '@Unavailable contact';
      link.disabled = !target;
      if (target) link.addEventListener('click', () => openContactPopover(id));
      paragraph.append(link);
      offset = idStart + 37;
      searchOffset = offset;
    }
    appendSafeNoteText(paragraph, value.slice(offset));
    parent.append(paragraph);
  }
  function appendSafeNoteText(parent, value) {
    let offset = 0;
    let cursor = 0;
    while (cursor < value.length) {
      const schemeLength = value.startsWith('https://', cursor) ? 8 : value.startsWith('http://', cursor) ? 7 : 0;
      if (!schemeLength || (cursor > 0 && /[A-Za-z0-9+.-]/.test(value[cursor - 1]))) { cursor += 1; continue; }
      let end = cursor + schemeLength;
      while (end < value.length && value.charCodeAt(end) > 32) end += 1;
      while (end > cursor + schemeLength && '.,;:!?)]}'.includes(value[end - 1])) end -= 1;
      const candidate = value.slice(cursor, end);
      let safe = false;
      try { const url = new URL(candidate); safe = url.protocol === 'http:' || url.protocol === 'https:'; } catch {}
      if (!safe) { cursor += schemeLength; continue; }
      parent.append(document.createTextNode(value.slice(offset, cursor)));
      const link = document.createElement('a');
      link.href = candidate;
      link.rel = 'noopener noreferrer';
      link.textContent = candidate;
      parent.append(link);
      offset = end;
      cursor = end;
    }
    parent.append(document.createTextNode(value.slice(offset)));
  }
  function addBirthdateSelectors(parent, initialValue, namePrefix = '') {
    const [initialYear = '', initialMonth = '', initialDay = ''] = (initialValue || '').split('-');
    const fields = {};
    const years = Array.from({ length: 130 }, (_, index) => String(new Date().getFullYear() - index));
    if (/^[0-9]{4}$/.test(initialYear) && !years.includes(initialYear)) years.push(initialYear);
    const choices = [
      ['Year', 'year', years],
      ['Month', 'month', ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((_, index) => String(index + 1).padStart(2, '0'))],
      ['Day', 'day', Array.from({ length: 31 }, (_, index) => String(index + 1).padStart(2, '0'))]
    ];
    const row = document.createElement('div'); row.className = 'birthdate-selects';
    for (const [labelText, name, values] of choices) {
      const label = document.createElement('label'); label.append(document.createTextNode(labelText));
      const select = document.createElement('select'); select.name = namePrefix + name; select.setAttribute('aria-label', labelText);
      select.append(new Option('Unknown', ''));
      for (const value of values) {
        const option = new Option(name === 'month' ? new Date(2000, Number(value) - 1, 1).toLocaleString(undefined, { month: 'long' }) : value, value);
        option.selected = value === ({ year: initialYear, month: initialMonth, day: initialDay })[name];
        select.append(option);
      }
      fields[name] = select; label.append(select); row.append(label);
    }
    parent.append(row);
    return fields;
  }
  function readBirthdate(fields) {
    const values = [fields.year.value, fields.month.value, fields.day.value];
    if (values.every(value => !value)) return '';
    return [values[0] || '????', values[1] || '??', values[2] || '??'].join('-');
  }
  function formatBirthdate(value) {
    const [year, month, day] = value.split('-');
    const parts = [];
    if (month !== '??') parts.push(new Date(2000, Number(month) - 1, 1).toLocaleString(undefined, { month: 'long' }));
    if (day !== '??') parts.push(String(Number(day)));
    if (year !== '????') parts.push(year);
    return parts.join(' ');
  }
  function renderPopoverNotes(parent, contact, contacts) {
    const notes = popoverNotes[contact.id] || [];
    const section = document.createElement('section');
    section.className = 'popover-notes';
    const privateSection = document.createElement('details');
    privateSection.className = 'private-notes';
    privateSection.append(makeText('summary', 'Private notes'));
    for (const note of notes) {
      const item = document.createElement('article');
      item.className = note.isPrivate ? 'private-note' : 'popover-note';
      const content = document.createElement('div');
      const codePoints = Array.from(note.body);
      const long = codePoints.length > 100;
      let expanded = false;
      const drawBody = () => {
        content.replaceChildren();
        const firstLine = note.body.split(String.fromCharCode(10), 1)[0];
        const shown = long && !expanded ? (Array.from(firstLine).slice(0, 100).join('') + '…') : note.body;
        appendContactNote(content, shown, contacts);
      };
      drawBody();
      item.append(content);
      if (long) {
        const expand = document.createElement('button');
        expand.type = 'button';
        expand.textContent = 'Expand';
        expand.addEventListener('click', () => { expanded = !expanded; drawBody(); expand.textContent = expanded ? 'Collapse' : 'Expand'; });
        item.append(expand);
      }
      if (!canEdit && canDeleteNotes) {
        const remove = document.createElement('button');
        remove.type = 'button'; remove.textContent = 'Delete note';
        remove.addEventListener('click', async () => {
          remove.disabled = true;
          try {
            const response = await fetch('/api/my/contacts/notes/' + encodeURIComponent(note.id), {
              method: 'DELETE', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ baseRevision: snapshot.listRevision })
            });
            if (!response.ok) throw new Error('Could not delete note.');
            await refreshPopoverNotes();
          } catch (error) { setStatus(error.message || 'Could not delete note.'); }
          finally { remove.disabled = false; }
        });
        item.append(remove);
      }
      (note.isPrivate ? privateSection : section).append(item);
    }
    if (privateSection.children.length > 1) section.append(privateSection);
    if (section.children.length) parent.append(section);
  }
  async function refreshPopoverNotes() {
    await loadSnapshot();
  }
  function render(preserveView = false) {
    if (quarantined || !snapshot) return;
    if (activeEditor || trashDialog || trashPending || trashBlocked) { renderPending = true; return; }
    renderPending = false;
    const openPopover = preserveView === true ? list.querySelector('.contact-popover:popover-open') : null;
    const openId = openPopover?.id;
    const focused = document.activeElement;
    const focusedIndex = openPopover && openPopover.contains(focused) ? Array.from(openPopover.querySelectorAll('button, input, select, textarea, a, summary')).indexOf(focused) : -1;
    const focusedTriggerId = preserveView === true && focused?.classList.contains('contact-trigger') ? focused.parentElement?.id : null;
    const privateOpen = Boolean(openPopover?.querySelector('.private-notes[open]'));
    const terms = search.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const selectedFields = Array.from(document.querySelectorAll('[data-search-field]:checked')).map(input => input.dataset.searchField);
    const groupFilter = document.getElementById('group-filter').value;
    const groups = new Map(snapshot.groups.map(group => [group.id, group.groupName]));
    const contacts = new Map(snapshot.contacts.map(contact => [contact.id, contact]));
    const matching = snapshot.contacts.filter(contact => {
      if (groupFilter && !contact.groupIds.includes(groupFilter)) return false;
      const groupNames = contact.groupIds.map(id => groups.get(id) || '');
      const friendNames = contact.friendIds.map(id => contacts.get(id)?.uniqueName || '');
      const values = {
        uniqueName: [contact.uniqueName],
        casualName: [contact.casualName || ''],
        birthdate: [contact.birthdate || ''],
        friends: friendNames,
        groups: groupNames,
        popoverNotes: [contact.otherNotes || '', ...(popoverNotes[contact.id] || []).map(note => note.body)]
      };
      const selectedValues = selectedFields.flatMap(field => values[field] || []).map(value => value.toLocaleLowerCase());
      return terms.every(term => selectedValues.some(value => value.includes(term)));
    });
    const groupSelect = document.getElementById('group-filter');
    const selectedGroup = groupSelect.value;
    groupSelect.replaceChildren(new Option('All groups', ''), ...snapshot.groups.map(group => new Option(group.groupName, group.id)));
    groupSelect.value = selectedGroup;
    list.replaceChildren();
    empty.textContent = snapshot.contacts.length ? 'No contacts match your filters.' : 'No contacts to display.';
    empty.hidden = matching.length !== 0;
    for (const contact of matching) {
      const article = document.createElement('article');
      article.className = 'contact';
      article.id = 'contact-' + contact.id;
      const trigger = makeText('button', contact.uniqueName);
      trigger.className = 'contact-trigger';
      trigger.type = 'button';
      trigger.setAttribute('popovertarget', 'contact-popover-' + contact.id);
      trigger.addEventListener('click', event => { event.preventDefault(); openContactPopover(contact.id, true); });
      article.append(trigger);
      const popover = document.createElement('div');
      popover.id = 'contact-popover-' + contact.id;
      popover.className = 'contact-popover';
      popover.setAttribute('popover', 'manual');
      popover.addEventListener('beforetoggle', event => {
        stateVersion += 1;
        if (event.newState === 'open' && activeEditor && !popover.contains(activeEditor.form)) {
          event.preventDefault();
          setStatus('Save or cancel your contact changes before leaving the editor.');
          return;
        }
        if (event.newState !== 'open' || popover.dataset.initialized) return;
        popover.dataset.initialized = 'true';
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'contact-popover-close';
      close.textContent = 'Close';
      let closeAction = () => popover.hidePopover();
      close.addEventListener('click', () => closeAction());
      popover.append(close, makeText('h2', contact.uniqueName));
      const body = document.createElement('div');
      body.className = 'contact-body';
      const readOnlyFields = [];
      if (contact.otherNotes) {
        const notesDisplay = document.createElement('div');
        appendContactNote(notesDisplay, contact.otherNotes, contacts);
        readOnlyFields.push(notesDisplay);
        body.append(notesDisplay);
      }
      const popoverNotesDisplay = document.createElement('div');
      renderPopoverNotes(popoverNotesDisplay, contact, contacts);
      readOnlyFields.push(popoverNotesDisplay);
      body.append(popoverNotesDisplay);
      const groupNames = contact.groupIds.map(id => groups.get(id)).filter(Boolean);
      let groupsDisplay = null;
      if (contact.friendIds.length) {
        const friends = document.createElement('p');
        friends.append(document.createTextNode('Friends: '));
        contact.friendIds.forEach((friendId, index) => {
          const friend = contacts.get(friendId);
          if (!friend) return;
          if (index) friends.append(document.createTextNode(', '));
          const friendButton = makeText('button', friend.uniqueName);
          friendButton.type = 'button';
          friendButton.className = 'contact-reference-button';
          friendButton.addEventListener('click', () => openContactPopover(friendId));
          friends.append(friendButton);
        });
        readOnlyFields.push(friends);
        body.append(friends);
      }
      if (groupNames.length) {
        groupsDisplay = makeText('p', 'Groups: ' + groupNames.join(', '));
        readOnlyFields.push(groupsDisplay);
        body.append(groupsDisplay);
      }
      let editorControls = null;
      if (canEdit || sampleEditor) {
        const friendPicker = document.createElement('fieldset');
        friendPicker.className = 'friend-picker';
        friendPicker.append(makeText('legend', 'Friends'));
        const friendSelectLabel = document.createElement('label');
        friendSelectLabel.className = 'friend-filter-label';
        friendSelectLabel.append(document.createTextNode('Filter available contacts'));
        const friendFilter = document.createElement('input');
        friendFilter.type = 'search';
        friendFilter.setAttribute('data-draft-ignore', '');
        friendSelectLabel.append(friendFilter);
        const friendOptions = document.createElement('div');
        friendOptions.className = 'friend-options';
        for (const candidate of snapshot.contacts) {
          if (candidate.id === contact.id) continue;
          const option = document.createElement('label');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.name = 'friendIds';
          checkbox.value = candidate.id;
          checkbox.checked = contact.friendIds.includes(candidate.id);
          option.dataset.search = (candidate.uniqueName + ' ' + (candidate.casualName || '')).toLocaleLowerCase();
          option.append(checkbox, document.createTextNode(candidate.uniqueName));
          friendOptions.append(option);
        }
        friendFilter.addEventListener('input', () => {
          const query = friendFilter.value.trim().toLocaleLowerCase();
          for (const option of friendOptions.children) option.hidden = !option.dataset.search.includes(query);
        });
        friendFilter.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
        friendOptions.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
        friendPicker.append(friendSelectLabel, friendOptions);
        const groupPicker = document.createElement('fieldset');
        groupPicker.className = 'friend-picker';
        groupPicker.append(makeText('legend', 'Groups'));
        const groupOptions = document.createElement('div');
        groupOptions.className = 'friend-options';
        for (const group of snapshot.groups) {
          const option = document.createElement('label');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox'; checkbox.name = 'groupIds'; checkbox.value = group.id;
          checkbox.checked = contact.groupIds.includes(group.id);
          option.append(checkbox, document.createTextNode(group.groupName));
          groupOptions.append(option);
        }
        groupPicker.append(groupOptions);
        const friendNameLabel = document.createElement('label');
        friendNameLabel.append(document.createTextNode('Add a name-only friend'));
        const friendName = document.createElement('input');
        friendName.maxLength = 200;
        friendNameLabel.append(friendName);
        const addFriend = document.createElement('button');
        addFriend.type = 'button'; addFriend.textContent = 'Add friend';
        const stagedFriends = document.createElement('div');
        addFriend.addEventListener('click', () => {
          const name = friendName.value.trim();
          if (!name) return;
          const row = document.createElement('div');
          const value = document.createElement('input');
          value.type = 'hidden'; value.name = 'newFriendNames'; value.value = name;
          const remove = document.createElement('button');
          remove.type = 'button'; remove.textContent = 'Remove';
          remove.setAttribute('aria-label', 'Remove ' + name);
          remove.addEventListener('click', () => row.remove());
          row.append(value, document.createTextNode(name + ' '), remove);
          stagedFriends.append(row);
          friendName.value = '';
        });
        friendName.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); addFriend.click(); } });
        friendPicker.append(friendNameLabel, addFriend, stagedFriends);
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.textContent = 'Edit contact';
        const editForm = document.createElement('form');
        editForm.hidden = true;
        editForm.className = 'friend-form contact-edit-form';
        const editFields = {};
        for (const [labelText, name, value, type] of [
          ['Unique Name', 'uniqueName', contact.uniqueName, 'text'],
          ['Casual Name', 'casualName', contact.casualName || '', 'text']
        ]) {
          const label = document.createElement('label');
          label.append(document.createTextNode(labelText + ' '));
          const control = document.createElement('input');
          control.name = name;
          control.type = type;
          control.maxLength = 200;
          control.value = value;
          control.required = name === 'uniqueName';
          editFields[name] = control;
          label.append(control);
          editForm.append(label);
        }
        const birthdateContainer = document.createElement('fieldset');
        birthdateContainer.className = 'birthdate-field';
        const birthdateLegend = document.createElement('legend'); birthdateLegend.textContent = 'Birthdate';
        birthdateContainer.append(birthdateLegend);
        editFields.birthdate = addBirthdateSelectors(birthdateContainer, contact.birthdate || '');
        editForm.append(birthdateContainer);
        editForm.append(groupPicker, friendPicker);
        const noteRows = document.createElement('div');
        noteRows.className = 'note-rows';
        editForm.append(noteRows);
        let originalNotes = new Map();
        function addNoteRow(note, existing = false) {
          const row = document.createElement('div');
          row.className = 'note-row';
          const label = document.createElement('label');
          label.append(document.createTextNode('Note'));
          const textarea = document.createElement('textarea');
          textarea.name = 'note';
          textarea.className = 'contact-note-editor';
          textarea.value = note.body;
          label.append(textarea);
          const privateLabel = document.createElement('label');
          const privateInput = document.createElement('input');
          privateInput.type = 'checkbox';
          privateInput.checked = note.isPrivate;
          privateLabel.append(privateInput, document.createTextNode(' Private'));
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.textContent = 'Remove note';
          remove.addEventListener('click', () => row.remove());
          row.append(label, privateLabel, remove);
          noteRows.append(row);
          setupReferenceEditor(textarea);
          row.getNote = () => ({ ...(note.id ? { id: note.id } : {}), body: textarea.value, isPrivate: privateInput.checked });
          row.isExistingNote = existing;
        }
        const addNote = document.createElement('button');
        addNote.type = 'button';
        addNote.textContent = 'Add new note';
        addNote.addEventListener('click', () => addNoteRow({ body: '', isPrivate: false }));
        noteRows.after(addNote);
        const saveButton = document.createElement('button');
        saveButton.type = 'submit';
        saveButton.textContent = 'Save changes';
        const cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.textContent = 'Cancel';
        const keepButton = document.createElement('button');
        keepButton.type = 'button';
        keepButton.textContent = 'Keep editing';
        keepButton.hidden = true;
        const leaseMessage = document.createElement('p');
        leaseMessage.setAttribute('role', 'status');
        const editorActions = document.createElement('div');
        editorActions.className = 'editor-actions';
        editorActions.append(saveButton, cancelButton, keepButton);
        editForm.append(leaseMessage, editorActions);
        const reservationUrl = '/api/my/contacts/contact/' + encodeURIComponent(contact.id) + '/reservation';
        let lease = null;
        let lastHeartbeat = 0;
        let renewing = false;
        let uncertainLease = false;
        let acquiring = false;
        let saving = false;
        let saveUncertain = false;
        let deleteButton = null;
        let leaseGeneration = 0;
        async function reservationRequest(method, leaseId, keepalive = false, reservationTabId) {
          if (sampleEditor) return new Response(JSON.stringify({ leaseId: 'sample-lease', revision: contact.revision, leaseUntil: 300000, serverNow: 0 }), { status: 200 });
          const controller = new AbortController();
          let timeout;
          const request = Promise.race([
            (async () => {
              const response = await fetch(reservationUrl, {
                method, keepalive, signal: controller.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ tabId: reservationTabId, ...(leaseId ? { leaseId } : {}) })
              });
              if (method !== 'DELETE') await response.clone().json();
              return response;
            })(),
            new Promise((resolve, reject) => { timeout = setTimeout(() => { controller.abort(); reject(new Error('Reservation request timed out. Your draft is still here.')); }, 15000); })
          ]).finally(() => clearTimeout(timeout));
          if (method === 'DELETE') {
            let releases = pendingReservationReleases.get(contact.id);
            if (!releases) pendingReservationReleases.set(contact.id, releases = new Set());
            const settled = request.then(() => {}, () => {});
            releases.add(settled);
            void settled.then(() => {
              releases.delete(settled);
              if (!releases.size) pendingReservationReleases.delete(contact.id);
            });
          }
          return request;
        }
        function timedLease(result, started, reservationTabId) {
          const remaining = result.leaseUntil - result.serverNow;
          if (typeof result.leaseId !== 'string' || !result.leaseId || !Number.isSafeInteger(result.revision) ||
              !Number.isFinite(result.serverNow) || !Number.isFinite(result.leaseUntil) || remaining <= 0 || remaining > 300000 ||
              performance.now() >= started + remaining) throw new Error('Reservation timing unavailable. Your draft is still here.');
          return { ...result, tabId: reservationTabId, deadline: started + remaining };
        }
        function updateLeaseControls() {
          const valid = lease && !uncertainLease && !acquiring && !saving && !saveUncertain && !trashBlocked && performance.now() < lease.deadline;
          saveButton.disabled = !valid;
          if (deleteButton) deleteButton.disabled = !valid || trashBlocked;
        }
        function lostLease(message) {
          lease = null;
          uncertainLease = false;
          updateLeaseControls();
          if (saveUncertain) return;
          keepButton.hidden = false;
          keepButton.textContent = 'Reacquire reservation';
          leaseMessage.textContent = (message || 'Reservation unavailable. Your draft is still here.') + ' Reacquire the reservation to continue editing.';
        }
        async function acquireLease(signal) {
          const generation = ++leaseGeneration;
          const editor = activeEditor;
          const identity = identityVersion;
          acquiring = true;
          updateLeaseControls();
          let finishAcquisition;
          try {
          while (pendingReservationAcquisitions.has(contact.id) || pendingReservationReleases.has(contact.id)) {
            if (signal?.aborted) return false;
            let abort;
            const cancelled = new Promise(resolve => { abort = resolve; signal?.addEventListener('abort', abort, { once: true }); });
            await Promise.race([Promise.all([pendingReservationAcquisitions.get(contact.id), ...(pendingReservationReleases.get(contact.id) || [])]), cancelled]);
            signal?.removeEventListener('abort', abort);
            if (signal?.aborted || generation !== leaseGeneration || editor !== activeEditor || identity !== identityVersion || quarantined) return false;
          }
          if (signal?.aborted || generation !== leaseGeneration || editor !== activeEditor || identity !== identityVersion || quarantined) return false;
          const pending = new Promise(resolve => { finishAcquisition = resolve; });
          pendingReservationAcquisitions.set(contact.id, pending);
          const reservationTabId = crypto.randomUUID();
          const started = performance.now();
          const response = await reservationRequest('POST', undefined, false, reservationTabId);
          const result = await response.json();
          if (!response.ok) throw new Error(result.error?.code === 'RESERVED_SAME_USER' ? 'Contact is being edited in another tab. Your draft is still here.' : 'Reservation unavailable. Your draft is still here.');
          if (generation !== leaseGeneration || editor !== activeEditor || identity !== identityVersion || quarantined) {
            try { await reservationRequest('DELETE', result.leaseId, true, reservationTabId); } catch {}
            return false;
          }
          if (result.revision !== contact.revision) {
            try { await reservationRequest('DELETE', result.leaseId, false, reservationTabId); } catch {}
            throw new Error('This contact changed. Copy your draft and reload to review the current version.');
          }
          try { lease = timedLease(result, started, reservationTabId); }
          catch (error) {
            if (typeof result.leaseId === 'string') void reservationRequest('DELETE', result.leaseId, true, reservationTabId).catch(() => {});
            throw error;
          }
          uncertainLease = false;
          lastHeartbeat = performance.now();
          keepButton.hidden = true;
          updateLeaseControls();
          leaseMessage.textContent = 'Editing enabled.';
          return true;
          } finally {
            if (finishAcquisition) {
              pendingReservationAcquisitions.delete(contact.id);
              finishAcquisition();
            }
            if (generation === leaseGeneration) { acquiring = false; updateLeaseControls(); }
          }
        }
        async function renewLease() {
          if (!lease || renewing || acquiring || saving || saveUncertain || trashBlocked || (quarantined && !document.hidden) || trashPending) return;
          if (performance.now() >= lease.deadline) { activeEditor?.tick(); return; }
          renewing = true;
          const renewingLease = lease;
          const renewingLeaseId = renewingLease.leaseId;
          try {
            const started = performance.now();
            const response = await reservationRequest('PUT', renewingLeaseId, false, renewingLease.tabId);
            if (lease !== renewingLease || saveUncertain) return;
            if (response.status === 409 || response.status === 404) { lostLease('Reservation unavailable. Your draft is still here.'); return; }
            if (!response.ok) throw new Error('Reservation renewal failed.');
            const result = await response.json();
            if (lease !== renewingLease || saveUncertain) return;
            if (result.revision !== contact.revision) { lostLease('This contact changed. Copy your draft and reload to review the current version.'); return; }
            if (result.leaseId !== renewingLeaseId) throw new Error('Invalid reservation.');
            lease = timedLease(result, started, renewingLease.tabId);
            uncertainLease = false;
            lastHeartbeat = performance.now();
            keepButton.hidden = true;
            updateLeaseControls();
            leaseMessage.textContent = 'Editing enabled.';
          } catch {
            if (lease === renewingLease && !saveUncertain) {
              uncertainLease = true;
              lastHeartbeat = performance.now();
              updateLeaseControls();
              keepButton.hidden = false;
              keepButton.textContent = 'Retry reservation';
              activeEditor?.tick();
            }
          }
          finally { renewing = false; }
        }
        async function closeEditor() {
          leaseGeneration += 1;
          acquiring = false;
          const previous = lease;
          lease = null;
          activeEditor = null;
          editForm.hidden = true;
          editButton.disabled = false;
          popover.hidePopover();
          render();
          if (previous) {
            try { await reservationRequest('DELETE', previous.leaseId, true, previous.tabId); } catch {}
          }
          retryDeferred();
        }
        editButton.addEventListener('click', async () => {
          if (activeEditor) { setStatus('Finish editing the open contact first.'); return; }
          editButton.disabled = true;
          let opening = true;
          let cancelled = false;
          const openingAbort = new AbortController();
          activeEditor = {
            form: editForm,
            hasDraft: () => !editForm.hidden && formDefaults.get(editForm) !== formValue(editForm),
            renew: renewLease,
            cancelOpening: () => { leaseGeneration += 1; acquiring = false; if (opening) { cancelled = true; openingAbort.abort(); } },
            tick: () => {
              if (!lease || acquiring || saving || saveUncertain || trashPending) return;
              const now = performance.now();
              const expiresAt = lease.deadline;
              if (now >= expiresAt) {
                if (quarantined || document.hidden) { updateLeaseControls(); return; }
                lostLease('Reservation expired. Your draft is still here.');
                if (!quarantined && !document.hidden) {
                  const editor = activeEditor;
                  const generation = leaseGeneration + 1;
                  keepButton.disabled = true;
                  void acquireLease().catch(error => {
                    if (editor === activeEditor && generation === leaseGeneration && !quarantined) lostLease(error.message || 'Reservation unavailable. Your draft is still here.');
                  }).finally(() => { keepButton.disabled = false; });
                }
                return;
              }
              if (uncertainLease || expiresAt - now <= 60000) {
                leaseMessage.textContent = (uncertainLease ? 'Reservation could not be renewed. Retry the reservation. ' : '') + 'Reservation expires in ' + Math.max(0, Math.ceil((expiresAt - now) / 1000)) + ' seconds. Your draft is still here.';
              }
              if (now - lastHeartbeat >= 120000) void renewLease();
            },
            release: () => {
              leaseGeneration += 1;
              acquiring = false;
              if (opening) {
                cancelled = true;
                openingAbort.abort();
              }
              if (lease) {
                const previous = lease;
                lostLease('Reservation released. Your draft is still here; reacquire the reservation to save.');
                void reservationRequest('DELETE', previous.leaseId, true, previous.tabId).catch(() => {});
              }
            }
          };
          const openingEditor = activeEditor;
          try {
            if (!await acquireLease(openingAbort.signal)) throw new Error('Editor opening cancelled.');
            if (cancelled) throw new Error('Editor opening cancelled.');
            if (!sampleEditor) {
              const response = await fetch('/api/my/contacts/notes', { signal: openingAbort.signal });
              if (!response.ok) throw new Error('Could not refresh notes.');
              const notes = await response.json();
              if (cancelled) throw new Error('Editor opening cancelled.');
              if (!notes || !notes.byTarget || typeof notes.byTarget !== 'object' || Array.isArray(notes.byTarget)) throw new Error('Could not refresh notes.');
              const currentNotes = Object.prototype.hasOwnProperty.call(notes.byTarget, contact.id) ? notes.byTarget[contact.id] : [];
              if (!Array.isArray(currentNotes) || currentNotes.some(note => !note || typeof note.id !== 'string' || !note.id || typeof note.body !== 'string' || typeof note.isPrivate !== 'boolean')) throw new Error('Could not refresh notes.');
              popoverNotes[contact.id] = currentNotes;
            }
            noteRows.replaceChildren();
            originalNotes = new Map((popoverNotes[contact.id] || []).map(note => [note.id, note]));
            if (contact.otherNotes) addNoteRow({ body: contact.otherNotes, isPrivate: false }, true);
            for (const note of popoverNotes[contact.id] || []) addNoteRow(note, true);
            rememberForm(editForm);
            for (const field of readOnlyFields) field.hidden = true;
            editButton.hidden = true;
            editForm.hidden = false;
            opening = false;
            editFields.uniqueName.focus();
          } catch (error) {
            const previous = lease;
            lease = null;
            if (previous) {
              try { await reservationRequest('DELETE', previous.leaseId, true, previous.tabId); } catch {}
            }
            if (activeEditor === openingEditor) activeEditor = null;
            if (!cancelled) setStatus(error.message || 'Could not reserve this contact.');
            editButton.disabled = false;
            if (renderPending) render();
            retryDeferred();
          }
        });
        function cancelEditor() {
          if (activeEditor?.hasDraft() && !confirm('Discard unsaved contact changes?')) return;
          activeEditor?.cancelOpening();
          void closeEditor();
        }
        closeAction = () => { if (activeEditor && popover.contains(activeEditor.form)) cancelEditor(); else popover.hidePopover(); };
        cancelButton.addEventListener('click', () => cancelEditor());
        keepButton.addEventListener('click', async () => {
          if (saveUncertain) return;
          if (lease) await renewLease();
          else {
            keepButton.disabled = true;
            const editor = activeEditor;
            const generation = leaseGeneration + 1;
            try { await acquireLease(); }
            catch (error) { if (editor === activeEditor && generation === leaseGeneration && !quarantined) lostLease(error.message); }
            finally { keepButton.disabled = false; }
          }
        });
        editForm.addEventListener('keydown', event => {
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
        });
        editForm.addEventListener('submit', async event => {
          event.preventDefault();
          if (saving || saveUncertain || quarantined || !lease || uncertainLease || acquiring || performance.now() >= lease.deadline) { activeEditor?.tick(); return; }
          if (friendName.value.trim()) {
            leaseMessage.textContent = 'Add or clear the name-only friend before saving.';
            friendName.focus();
            return;
          }
          if (sampleEditor) { setStatus('Sample edits are not saved.'); return; }
          saveButton.disabled = true;
          const fields = {
            'contact.unique-name': editFields.uniqueName.value,
            'contact.casual-name': editFields.casualName.value,
            'contact.birthdate': readBirthdate(editFields.birthdate),
            'contact.other-notes': ''
          };
          const rows = Array.from(noteRows.children, row => ({ note: row.getNote(), existing: row.isExistingNote }));
          const remainingIds = new Set(rows.map(row => row.note.id).filter(Boolean));
          const noteChanges = {
            upsert: rows.filter(row => {
              const original = originalNotes.get(row.note.id);
              return original ? row.note.body !== original.body || row.note.isPrivate !== original.isPrivate : row.existing || row.note.body !== '';
            }).map(row => row.note),
            deleteIds: Array.from(originalNotes.keys()).filter(id => !remainingIds.has(id))
          };
          const friendIds = Array.from(friendOptions.querySelectorAll('input[name="friendIds"]:checked'), input => input.value);
          friendIds.push(...contact.friendIds.filter(id => !contacts.has(id) || id === contact.id));
          const friendsChanged = friendIds.length !== contact.friendIds.length || friendIds.some(id => !contact.friendIds.includes(id));
          const newFriendNames = Array.from(stagedFriends.querySelectorAll('input[name="newFriendNames"]'), input => input.value);
          const groupIds = Array.from(groupOptions.querySelectorAll('input[name="groupIds"]:checked'), input => input.value);
          groupIds.push(...contact.groupIds.filter(id => !groups.has(id)));
          const groupsChanged = groupIds.length !== contact.groupIds.length || groupIds.some(id => !contact.groupIds.includes(id));
          editForm.inert = true;
          close.disabled = true;
          saving = true;
          let saved = false;
          let rejected = false;
          const saveIdentity = identityVersion;
          try {
            const response = await bounded(async signal => {
              const result = await fetch('/api/my/contacts/contact/' + encodeURIComponent(contact.id), {
                method: 'PUT', signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ baseRevision: contact.revision, leaseId: lease.leaseId, tabId: lease.tabId, fields, noteChanges, ...(groupsChanged ? { groupIds } : {}), ...(friendsChanged || newFriendNames.length ? { friendIds } : {}), ...(newFriendNames.length ? { newFriendNames } : {}) })
              });
              await result.clone().json().catch(() => null);
              return result;
            });
            if (response.status >= 400 && response.status < 500 && response.status !== 408) {
              const result = await response.json().catch(() => ({}));
              if (quarantined || saveIdentity !== identityVersion) throw new Error('Contacts verification changed.');
              rejected = true;
              if (result.error?.code === 'LEASE_EXPIRED') lostLease('Reservation lost. Your draft is still here.');
              const fieldErrors = Object.values(result.fieldErrors || {}).filter(value => typeof value === 'string');
              if (response.status === 413) throw new Error('Changes exceed the 4 MiB request limit. Save fewer note changes at a time; your draft is still here.');
              throw new Error(fieldErrors.join(' ') || result.error?.message || 'Could not save contact (error code ' + response.status + ').');
            }
            if (!response.ok) throw new Error('Save outcome unavailable.');
            await response.json();
            lease = null;
            try { await bounded(() => refreshPopoverNotes()); }
            catch (error) { loadSequence += 1; throw error; }
            if (quarantined || saveIdentity !== identityVersion) throw new Error('Contacts verification changed.');
            saved = true;
            activeEditor = null;
            render();
            setStatus('Contact updated.');
          } catch (error) {
            if (rejected) setStatus(error.message || 'Could not save contact.');
            else {
              saveUncertain = true;
              keepButton.hidden = true;
              cancelButton.disabled = true;
              leaseMessage.textContent = 'Your changes may have been saved. Copy your draft, then reload and compare it with the current contact before making changes. Another tab may also have updated this contact.';
            }
          }
          finally {
            saving = false;
            if (!saved) { editForm.inert = false; if (!saveUncertain) close.disabled = false; activeEditor?.tick(); }
            updateLeaseControls();
          }
        });
        if (canDeleteContacts) {
        deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.textContent = 'Move to Trash';
        let trashBaseRevision = snapshot.listRevision;
        deleteButton.addEventListener('click', async () => {
          if (saving || saveUncertain || quarantined || !lease || uncertainLease || acquiring || performance.now() >= lease.deadline) { activeEditor?.tick(); return; }
          if (trashPending || trashDialog || trashBlocked) return;
          const confirmationVersion = identityVersion;
          const message = activeEditor?.hasDraft()
            ? 'Discard unsaved changes and move this contact to Trash? It can be restored for one year.'
            : 'Move this contact to Trash? It can be restored for one year.';
          if (!await confirmTrash(popover, message)) return;
          if (quarantined || confirmationVersion !== identityVersion) {
            await waitForIdentity();
            leaseMessage.textContent = 'Account verification interrupted Trash. Review and try again. Your draft is still here.';
            return;
          }
          if (trashPending || trashBlocked || !lease || uncertainLease || acquiring || performance.now() >= lease.deadline) { activeEditor?.tick(); return; }
          trashPending = true;
          stateVersion += 1;
          editForm.inert = true;
          close.disabled = true;
          const previous = lease;
          lease = null;
          let deleted = false;
          try {
            const result = await moveToTrash(contact, trashBaseRevision, previous && (async () => {
              const released = await reservationRequest('DELETE', previous.leaseId, false, previous.tabId);
              if (!released.ok) throw new Error('Could not release the reservation.');
            }));
            deleted = true;
            activeEditor = null;
            trashPending = false;
            finishTrash(result);
          } catch (error) {
            if (error.listRevision != null) trashBaseRevision = error.listRevision;
            if (error.uncertain) {
              trashBlocked = true;
              saveUncertain = true;
              keepButton.hidden = true;
              cancelButton.disabled = true;
              leaseMessage.textContent = error.message + ' Your draft is still here.';
              updateLeaseControls();
              return;
            }
            if (activeEditor && popover.contains(activeEditor.form)) {
              try {
                if (quarantined) throw new Error('Reacquire the reservation after account verification.');
                if (!await acquireLease()) throw new Error('Reservation could not be restored.');
                leaseMessage.textContent = (error.message || 'Could not move contact to Trash.') + ' Your draft is still here.';
              } catch (reacquireError) {
                const original = error.message || 'Could not move contact to Trash.';
                const recovery = reacquireError.message && reacquireError.message !== original ? ' ' + reacquireError.message : '';
                lostLease(original + ' Your draft is still here.' + recovery);
              }
              setStatus('');
            }
          } finally {
            trashPending = false;
            stateVersion += 1;
            if (!deleted) { editForm.inert = false; if (!saveUncertain) close.disabled = false; }
            retryDeferred();
          }
        });
        editorActions.append(deleteButton);
        }
        editorControls = [editButton, editForm];
      }
      const footer = document.createElement('div');
      footer.className = 'contact-secondary-fields';
      readOnlyFields.push(footer);
      if (contact.casualName) footer.append(makeText('p', 'Casual Name: ' + contact.casualName));
      if (contact.birthdate) {
        footer.append(makeText('p', 'Birthdate: ' + formatBirthdate(contact.birthdate)));
      }
      if (footer.children.length) body.append(footer);
      if (editorControls) body.append(...editorControls);
      if (canDeleteContacts && !canEdit && !sampleEditor) {
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.textContent = 'Move to Trash';
        let trashBaseRevision = snapshot.listRevision;
        deleteButton.addEventListener('click', async () => {
          if (trashPending || trashDialog || trashBlocked) return;
          const confirmationVersion = identityVersion;
          if (!await confirmTrash(popover, 'Move this contact to Trash? It can be restored for one year.')) return;
          if (quarantined || confirmationVersion !== identityVersion) {
            await waitForIdentity();
            setStatus('Account verification interrupted Trash. Review and try again.');
            return;
          }
          if (trashPending || trashBlocked) return;
          trashPending = true;
          stateVersion += 1;
          deleteButton.disabled = true;
          let deleted = false;
          try {
            const result = await moveToTrash(contact, trashBaseRevision);
            deleted = true;
            trashPending = false;
            finishTrash(result);
          } catch (error) {
            if (error.listRevision != null) trashBaseRevision = error.listRevision;
            if (error.uncertain) trashBlocked = true;
            status.textContent = error.message || 'Could not move contact to Trash.';
            if (!error.uncertain) deleteButton.disabled = false;
          } finally {
            trashPending = false;
            stateVersion += 1;
            retryDeferred();
          }
        });
        body.append(deleteButton);
      }
      popover.append(body);
      popover.querySelectorAll('form').forEach(rememberForm);
      });
      article.append(popover);
      list.append(article);
    }
    if (openId) {
      const restored = document.getElementById(openId);
      if (restored) {
        restored.showPopover();
        if (privateOpen) { const details = restored.querySelector('.private-notes'); if (details) details.open = true; }
        if (focusedIndex >= 0) restored.querySelectorAll('button, input, select, textarea, a, summary')[focusedIndex]?.focus();
      }
    } else if (focusedTriggerId) document.getElementById(focusedTriggerId)?.querySelector('.contact-trigger')?.focus();
  }
  search.addEventListener('input', render);
  setInterval(() => { activeEditor?.tick(); }, 1000);
  if (!expectedOwner) {
    const resume = () => { if (activeEditor) void activeEditor.renew(); void revalidate(); };
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
  }
  window.addEventListener('pagehide', () => activeEditor?.release());
  document.querySelectorAll('[data-search-field]').forEach(input => input.addEventListener('change', render));
  document.getElementById('group-filter').addEventListener('change', render);
  const createForm = document.getElementById('contact-create-form');
  if (createForm) setupReferenceEditor(createForm.elements.otherNotes);
  const createBirthdateFields = createForm ? addBirthdateSelectors(document.getElementById('create-birthdate-selects'), '', 'birthdate-') : null;
  if (createForm) rememberForm(createForm);
  if (createForm) createForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = createForm.querySelector('button[type="submit"]');
    const message = document.getElementById('contact-form-message');
    submit.disabled = true;
    message.textContent = '';
    const formData = new FormData(createForm);
    const birthdate = readBirthdate(createBirthdateFields);
    const fields = { 'contact.unique-name': formData.get('uniqueName') };
    for (const [name, fieldId] of [['casualName', 'contact.casual-name'], ['otherNotes', 'contact.other-notes']]) {
      const value = formData.get(name);
      if (value) fields[fieldId] = value;
    }
    if (birthdate) fields['contact.birthdate'] = birthdate;
    if (!snapshot) { message.textContent = 'Contacts have not finished loading. Reload the page and try again.'; submit.disabled = false; return; }
    try {
      const response = await fetch('/api/my/contacts/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ baseRevision: snapshot.listRevision, fields })
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.fieldErrors) message.textContent = Object.values(result.fieldErrors).join(' ');
        else message.textContent = result.error?.message || 'Could not add contact.';
        return;
      }
      createForm.reset();
      await loadSnapshot();
      message.textContent = 'Contact added.';
    } catch { message.textContent = 'Could not add contact. Please try again.'; }
    finally { submit.disabled = false; }
  });
  const importSource = document.getElementById('contact-import-source');
  const importFile = document.getElementById('contact-import-file');
  const previewButton = document.getElementById('contact-import-preview');
  const confirmButton = document.getElementById('contact-import-confirm');
  const importResults = document.getElementById('contact-import-results');
  let validPreview = false;
  if (importFile) importFile.addEventListener('change', async () => {
    const file = importFile.files[0];
    if (!file) return;
    importSource.value = await file.text();
    validPreview = false;
    confirmButton.hidden = true;
  });
  if (previewButton) previewButton.addEventListener('click', async () => {
    previewButton.disabled = true;
    confirmButton.hidden = true;
    validPreview = false;
    importResults.replaceChildren();
    try {
      if (!snapshot) throw new Error('Contacts have not finished loading. Reload the page and try again.');
      const response = await fetch('/api/my/contacts/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ baseRevision: snapshot.listRevision, csv: importSource.value, confirm: false })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || 'Could not preview import.');
      validPreview = result.status === 'valid';
      const summary = document.createElement('p');
      summary.textContent = validPreview ? 'Ready to import ' + result.rows.length + ' contacts.' : 'Import has errors. Nothing has been added.';
      importResults.append(summary);
      for (const error of result.errors || []) {
        const line = document.createElement('p');
        line.textContent = 'Row ' + error.line + (error.column ? ', ' + error.column : '') + ': ' + error.message;
        importResults.append(line);
      }
      if (result.newGroups?.length) {
        const groups = document.createElement('p');
        groups.textContent = 'New groups: ' + result.newGroups.join(', ');
        importResults.append(groups);
      }
      confirmButton.hidden = !validPreview;
    } catch (error) {
      const message = document.createElement('p');
      message.textContent = error.message || 'Could not preview import.';
      importResults.append(message);
    } finally { previewButton.disabled = false; }
  });
  if (confirmButton) confirmButton.addEventListener('click', async () => {
    if (!validPreview) return;
    confirmButton.disabled = true;
    try {
      if (!snapshot) throw new Error('Contacts have not finished loading. Reload the page and try again.');
      const response = await fetch('/api/my/contacts/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ baseRevision: snapshot.listRevision, csv: importSource.value, confirm: true })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || 'Import could not be committed. Preview again.');
      importSource.value = '';
      importFile.value = '';
      importResults.replaceChildren();
      validPreview = false;
      confirmButton.hidden = true;
      await loadSnapshot();
      setStatus('Imported ' + result.count + ' contacts.');
    } catch (error) {
      const message = document.createElement('p');
      message.textContent = error.message || 'Import could not be committed. Preview again.';
      importResults.replaceChildren(message);
      confirmButton.hidden = true;
    } finally { confirmButton.disabled = false; }
  });
  const importTemplate = document.getElementById('contact-import-template');
  const copyTemplate = document.getElementById('contact-import-copy-template');
  if (copyTemplate && importTemplate) copyTemplate.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(importTemplate.value);
      copyTemplate.textContent = 'Copied';
      setTimeout(() => { copyTemplate.textContent = 'Copy template'; }, 1500);
    } catch {
      importTemplate.select();
      document.execCommand('copy');
      copyTemplate.textContent = 'Copied';
      setTimeout(() => { copyTemplate.textContent = 'Copy template'; }, 1500);
    }
  });
  loadSnapshot().catch(error => setStatus(error.message || 'Could not load Contacts.'));
})();
</script></body></html>`;
}

function contactPageGuardScript(ownerId: string, hasInitialLoad = true): string {
  return `
  const expectedOwner = ${safeJsonForHtml(ownerId)};
  let boundListId = null;
  let quarantined = false;
  let initialLoadComplete = false;
  let initialLoadVersion = null;
  const onShield = () => {};
  const onRestore = () => {
    if (${hasInitialLoad} && !initialLoadComplete && initialLoadVersion !== identityVersion) startInitialLoad();
    if (typeof resumeAfterVerification === 'function') resumeAfterVerification();
  };
  const onIdentityChanged = () => {};
  ${identityShieldScript()}
  function startInitialLoad() {
    const version = initialLoadVersion = identityVersion;
    load().then(() => { initialLoadComplete = true; }).catch(error => {
      if (!quarantined && version === identityVersion) status.textContent = error.message || 'Could not load Contacts.';
    });
  }
  function assertAvailable() { if (quarantined) throw new Error('Contacts are unavailable. Reload after signing in.'); }
  function bindList(id) {
    assertAvailable();
    if (!id || (boundListId && boundListId !== id)) { quarantine(); assertAvailable(); }
    boundListId = id;
  }
  const fetch = async (url, options = {}) => {
    assertAvailable();
    const requestVersion = identityVersion;
    const headers = new Headers(options.headers);
    if (expectedOwner) headers.set('X-Contacts-Owner', expectedOwner);
    if (boundListId) headers.set('X-Contacts-List', boundListId);
    const response = await window.fetch(url, { ...options, headers });
    if (requestVersion !== identityVersion) throw new Error('Contacts verification changed.');
    const identityError = (response.status === 409 || response.status === 404) && (await response.clone().json().catch(() => null))?.error?.code === 'IDENTITY_CHANGED';
    if (requestVersion !== identityVersion) throw new Error('Contacts verification changed.');
    if (response.status === 401 || response.status === 403 || identityError) quarantine(undefined, true);
    assertAvailable();
    for (const method of ['json', 'blob']) {
      const read = response[method].bind(response);
      response[method] = async () => {
        const body = await read();
        if (requestVersion !== identityVersion) throw new Error('Contacts verification changed.');
        return body;
      };
    }
    return response;
  };
`;
}

export function privateContactTrashPage(canRestore: boolean, ownerId = ''): string {
  return `<!doctype html><html lang="en"><head>${privateHead}<title>Contacts Trash | ServeWell.Net</title>
<style>
main { max-width: 70rem; }
.page-head { border-bottom: 1px solid #d5dce2; padding-bottom: .75rem; }
.trash-contact { border-bottom: 1px solid #d5dce2; padding: 1rem 0; }
.trash-contact h2 { font-size: 1.2rem; margin: 0; }
.trash-contact p { white-space: pre-wrap; overflow-wrap: anywhere; }
.restore-controls { display: flex; align-items: end; gap: .75rem; flex-wrap: wrap; }
.restore-controls label { flex: 1 1 18rem; }
.status { min-height: 1.5em; }
</style></head><body><main data-can-restore="${canRestore ? 'true' : 'false'}">
<header class="page-head" data-identity-safe-navigation><p><a href="/my/contacts/">Contacts</a> · <a id="contacts-export" href="/api/my/contacts/export.csv" download>Export&nbsp;CSV</a> · <a href="/my/">Account</a></p><h1>Contacts Trash</h1><p id="export-status" role="status" aria-live="polite"></p></header>
<p id="trash-status" class="status" role="status" aria-live="polite">Loading Trash…</p>
<p id="trash-empty" hidden></p><section id="trash-list" aria-label="Contact groups"></section>
</main><script src="/js/servewell-app-shell.js"></script><script>
(() => {
  const root = document.querySelector('main');
  const canRestore = root.dataset.canRestore === 'true';
  const list = document.getElementById('trash-list');
  const status = document.getElementById('trash-status');
  const empty = document.getElementById('trash-empty');
  ${contactPageGuardScript(ownerId)}
  ${contactsExportScript()}
  let restorePending = false;
  let restoreNeedsRefresh = false;
  let restoreContactId = null;
  function resumeAfterVerification() {
    if (!restoreNeedsRefresh || restorePending || quarantined) return;
    restoreNeedsRefresh = false;
    load().then(data => {
      if (data.contacts.some(contact => contact.id === restoreContactId)) {
        status.textContent += ' Restore was interrupted; try again.';
      } else {
        status.textContent += ' The contact is no longer in Trash.';
      }
    }).catch(() => {
      restoreNeedsRefresh = true;
      if (!quarantined) status.textContent = 'Could not refresh Trash. Reload to check whether the contact was restored.';
    });
  }
  async function load() {
    if (!boundListId) {
      const revision = await fetch('/api/my/contacts/revision');
      if (revision.status === 404) {
        list.replaceChildren();
        empty.hidden = false;
        status.textContent = '0 contacts in Trash';
        return { contacts: [] };
      }
      if (!revision.ok) throw new Error('Could not load Trash (error code ' + revision.status + ').');
      bindList((await revision.json()).id);
    }
    const response = await fetch('/api/my/contacts/trash');
    if (!response.ok) throw new Error('Could not load Trash (error code ' + response.status + ').');
    const data = await response.json();
    list.replaceChildren();
    empty.hidden = data.contacts.length !== 0;
    status.textContent = data.contacts.length + (data.contacts.length === 1 ? ' contact in Trash' : ' contacts in Trash');
    for (const contact of data.contacts) {
      const article = document.createElement('article');
      article.className = 'trash-contact';
      const heading = document.createElement('h2'); heading.textContent = contact.uniqueName;
      const deleted = document.createElement('p'); deleted.textContent = 'Deleted ' + new Date(contact.deletedAt).toLocaleDateString();
      article.append(heading, deleted);
      if (contact.casualName) { const casual = document.createElement('p'); casual.textContent = 'Casual Name: ' + contact.casualName; article.append(casual); }
      if (contact.birthdate) { const birthdate = document.createElement('p'); birthdate.textContent = 'Birthdate: ' + contact.birthdate; article.append(birthdate); }
      if (contact.otherNotes) { const notes = document.createElement('p'); notes.textContent = contact.otherNotes; article.append(notes); }
      for (const note of contact.popoverNotes || []) {
        const noteText = document.createElement('p'); noteText.textContent = (note.isPrivate ? 'Private Note: ' : 'Popover note: ') + note.body; article.append(noteText);
      }
      if (canRestore) {
        const controls = document.createElement('form'); controls.className = 'restore-controls';
        const label = document.createElement('label'); label.textContent = 'Unique Name ';
        const input = document.createElement('input'); input.maxLength = 200; input.required = true; input.value = contact.uniqueName;
        label.append(input);
        const button = document.createElement('button'); button.type = 'submit'; button.textContent = 'Restore';
        controls.append(label, button);
        controls.addEventListener('submit', async event => {
          event.preventDefault();
          if (quarantined) return;
          button.disabled = true;
          restorePending = true;
          restoreContactId = contact.id;
          let restored = false;
          try {
            const response = await fetch('/api/my/contacts/trash/' + encodeURIComponent(contact.id) + '/restore', {
              method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ baseRevision: data.listRevision, uniqueName: input.value })
            });
            if (response.status >= 500) throw new Error('Restore outcome is unknown.');
            const result = await response.json();
            if (!response.ok) throw new Error(result.error?.message || 'Could not restore contact.');
            restored = true;
            await load();
          } catch (error) {
            if (restored || quarantined || error.message === 'Contacts verification changed.' || error.message === 'Restore outcome is unknown.' || error instanceof TypeError || error instanceof SyntaxError || error.name === 'TimeoutError') {
              restoreNeedsRefresh = true;
            } else status.textContent = error.message || 'Could not restore contact.';
          }
          finally {
            restorePending = false;
            button.disabled = false;
            resumeAfterVerification();
          }
        });
        article.append(controls);
      }
      list.append(article);
    }
    return data;
  }
  startInitialLoad();
})();
</script></body></html>`;
}

export function privateContactGroupsPage(canEdit: boolean, ownerId = ''): string {
  return `<!doctype html><html lang="en"><head>${privateHead}<title>Contact groups | ServeWell.Net</title></head><body><main data-can-edit="${canEdit ? 'true' : 'false'}">
<h1>Contact groups</h1>
<p><a href="/my/contacts/">Contacts</a> · <a href="/my/">Account</a></p>
${canEdit ? `<form id="group-create-form" style="display: contents">
<label>New group <input name="groupName" maxlength="200" required></label> <button type="submit">Create group</button>
</form>` : ''}
<p id="group-status" class="status" role="status" aria-live="polite">Loading groups…</p>
<section id="group-list" aria-label="Contact groups"></section>
</main><script src="/js/servewell-app-shell.js"></script><script>
(() => {
  const root = document.querySelector('main');
  const canEdit = root.dataset.canEdit === 'true';
  const list = document.getElementById('group-list');
  const status = document.getElementById('group-status');
  ${contactPageGuardScript(ownerId)}
  let snapshot;
  async function load() {
    const response = await fetch('/api/my/contacts');
    if (!response.ok) throw new Error('Could not load groups (error code ' + response.status + ').');
    snapshot = await response.json();
    bindList(snapshot.id);
    render();
    status.textContent = snapshot.groups.length + (snapshot.groups.length === 1 ? ' group' : ' groups');
  }
  function render() {
    list.replaceChildren();
    for (const group of snapshot.groups) {
      const row = document.createElement('article');
      row.className = 'group-row';
      const label = document.createElement('label');
      label.textContent = 'Group name ';
      const input = document.createElement('input');
      input.value = group.groupName;
      input.maxLength = 200;
      input.disabled = !canEdit;
      label.append(input);
      row.append(label);
      const members = snapshot.contacts.filter(contact => contact.groupIds.includes(group.id)).length;
      const count = document.createElement('span');
      count.textContent = members + (members === 1 ? ' member' : ' members');
      row.append(count);
      if (canEdit) {
        const save = document.createElement('button');
        save.type = 'button'; save.textContent = 'Rename';
        save.addEventListener('click', async () => {
          save.disabled = true;
          try {
            const response = await fetch('/api/my/contacts/groups/' + encodeURIComponent(group.id), {
              method: 'PUT', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ baseRevision: snapshot.listRevision, groupName: input.value })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error?.message || 'Could not rename group.');
            await load();
          } catch (error) { if (!quarantined) status.textContent = error.message || 'Could not rename group.'; }
          finally { save.disabled = false; }
        });
        const remove = document.createElement('button');
        remove.type = 'button'; remove.textContent = 'Delete';
        remove.addEventListener('click', async () => {
          if (!confirm('Delete this group and remove it from its contacts?')) return;
          remove.disabled = true;
          try {
            const response = await fetch('/api/my/contacts/groups/' + encodeURIComponent(group.id), {
              method: 'DELETE', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ baseRevision: snapshot.listRevision })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error?.message || 'Could not delete group.');
            await load();
          } catch (error) { if (!quarantined) status.textContent = error.message || 'Could not delete group.'; }
          finally { remove.disabled = false; }
        });
        row.append(save, remove);
      }
      list.append(row);
    }
  }
  const createForm = document.getElementById('group-create-form');
  if (createForm) createForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = createForm.querySelector('button');
    button.disabled = true;
    try {
      const response = await fetch('/api/my/contacts/groups', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseRevision: snapshot.listRevision, groupName: new FormData(createForm).get('groupName') })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || 'Could not create group.');
      createForm.reset(); await load();
    } catch (error) { if (!quarantined) status.textContent = error.message || 'Could not create group.'; }
    finally { button.disabled = false; }
  });
  load();
})();
</script></body></html>`;
}

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] || character);
}

function describeType(type: FieldType): string {
  switch (type.kind) {
    case 'uniqueText': return 'Unique Text';
    case 'textLine': return 'Text Line';
    case 'textMultiline': return 'Text Multiline';
    case 'date': return `Date > ${type.format || ''}${type.unknownComponent === '?' ? ' (unknown components: ?)' : ''}`;
    case 'formField': return 'Form Field';
    case 'list': return type.items ? `List > ${describeType(type.items)}` : 'List';
    default: return type.kind;
  }
}

export function privateFieldsPage(fields: SchemaField[], version: number): string {
  const rows = fields.map(field => `<tr><th scope="row">${escapeText(field.label)}</th><td>${escapeText(describeType(field.type))}</td><td>${field.required ? 'Required' : 'Optional'}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head>${privateHead}<title>Contact fields | ServeWell.Net</title></head><body><main><h1>Contact fields</h1><p>Origin: <a href="/form-templates/contact/v${version}">Contact v${version}</a></p><table><thead><tr><th>Field</th><th>Type</th><th>Requirement</th></tr></thead><tbody>${rows}</tbody></table><p><a href="/my/">Account</a></p></main></body></html>`;
}

export function publicContactTemplatePage(fields: SchemaField[], version: number): string {
  const rows = fields.map(field => `<tr><th scope="row">${escapeText(field.label)}</th><td>${escapeText(describeType(field.type))}</td><td>${field.required ? 'Required' : 'Optional'}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head>${privateHead}<title>Contact template | ServeWell.Net</title></head><body><main><h1>Contact template v${version}</h1><table><thead><tr><th>Field</th><th>Type</th><th>Requirement</th></tr></thead><tbody>${rows}</tbody></table><p><a href="/">Home</a></p></main></body></html>`;
}

export function privateSignInPage(): string {
  return `<!doctype html>
<html lang="en">
<head>${privateHead}<title>Private area | ServeWell.Net</title></head>
<body><main>
<h1>Private area</h1>
<p>This is a private area. Sign in to access your pages and anything shared with you.</p>
<button type="button" id="sign-in">Sign in</button> <a href="/">Home</a>
<form id="sign-in-form" hidden><label>Email <input type="email" name="email" autocomplete="email" required></label> <button type="submit">Send sign-in link</button></form>
<p id="sign-in-message" role="status" aria-live="polite"></p>
</main>
<script>
const button = document.getElementById('sign-in');
const form = document.getElementById('sign-in-form');
const message = document.getElementById('sign-in-message');
button.addEventListener('click', () => { form.hidden = false; form.elements.email.focus(); });
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = form.querySelector('button');
  submit.disabled = true;
  try {
    const response = await fetch('/api/auth/request-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.elements.email.value, returnTo: location.pathname + location.search + location.hash }) });
    const result = await response.json();
    message.textContent = response.ok ? (result.dev_magic_link ? 'Development sign-in link: ' + result.dev_magic_link : 'Check your email for a sign-in link.') : (result.error || 'Could not request sign-in link.');
  } catch { message.textContent = 'Could not request sign-in link. Please try again.'; }
  finally { submit.disabled = false; }
});
</script></body></html>`;
}