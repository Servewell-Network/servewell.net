const privateHead = `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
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
  const links = [showContacts ? '<li><a href="/my/contacts/">Contacts</a></li>' : '', showTrash ? '<li><a href="/my/contacts/trash/">Contacts Trash</a></li>' : '', showTrash ? '<li><a id="contacts-export" href="/api/my/contacts/export.csv" download>Export Contacts CSV</a></li>' : '', '<li><a href="/my/contacts/preview/">Preview sample Contacts</a></li>'].join('');
  const safeDisplayName = escapeText(displayName.split('|')[0].trim() || 'My');
  return `<!doctype html><html lang="en"><head>${privateHead}<title>${safeDisplayName} | ServeWell.Net</title>
<style>
.notice { border-left: 4px solid #d98419; padding: .7rem .9rem; margin: .75rem 0; background: #fff8eb; }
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

function safeJsonForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, character => ({ '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' })[character] || character);
}

function identityShieldScript(): string {
  return `
  let identityVersion = 0;
  let privateContent = null;
  let openPrivatePopover = null;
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
      while (root.firstChild) privateContent.append(root.firstChild);
      root.append(shieldStatus, retryIdentity);
      onShield();
    }
    if (confirmed) onIdentityChanged();
    shieldStatus.textContent = message || 'Account verification is unavailable. Your private information is hidden for privacy; unsaved changes remain in this tab.';
  }
  async function checkAccount() {
    if (!expectedOwner) return;
    quarantine('Checking your account. Your private information is hidden for privacy; unsaved changes remain in this tab.');
    const version = identityVersion;
    try {
      const response = await window.fetch('/api/auth/me', { cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
      const auth = response.ok ? await response.json() : null;
      if (version !== identityVersion) return;
      if (response.status === 401 || response.status === 403 || (response.ok && auth?.authenticated === false)) {
        onIdentityChanged();
        shieldStatus.textContent = 'You are signed out. Your information is hidden for privacy. Sign in to the original account and retry to recover unsaved changes in this tab.';
      } else if (response.ok && auth?.authenticated === true && typeof auth.userId === 'string') {
        if (auth.userId !== expectedOwner) {
          onIdentityChanged();
          shieldStatus.textContent = 'A different account is signed in. Your private information is hidden for privacy. Sign in to the original account and retry to recover unsaved changes in this tab.';
        } else {
          if (boundListId) {
            const access = await window.fetch('/api/my/contacts/revision', { cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json', 'X-Contacts-Owner': expectedOwner, 'X-Contacts-List': boundListId } });
            const revision = access.ok ? await access.json() : null;
            if (version !== identityVersion) return;
            if ([401, 403, 404, 409].includes(access.status) || (access.ok && revision?.id !== boundListId)) {
              onIdentityChanged();
              shieldStatus.textContent = 'Contacts access has changed. Your information is hidden for privacy; unsaved changes remain in this tab. Restore access and retry.';
              return;
            }
            if (!access.ok) throw new Error('Contacts access unavailable');
          }
          root.replaceChildren(privateContent);
          privateContent = null;
          quarantined = false;
          if (openPrivatePopover?.isConnected) openPrivatePopover.showPopover();
          openPrivatePopover = null;
          onRestore(auth);
          return true;
        }
      } else throw new Error('Identity unavailable');
    } catch {
      if (version === identityVersion) shieldStatus.textContent = 'Account verification is unavailable. Your private information is hidden for privacy; unsaved changes remain in this tab. Retry when connected.';
    }
  }
  window.addEventListener('servewell-auth-changed', event => {
    if (!expectedOwner || event.detail?.source === 'contacts-shield') return;
    if (event.detail?.status === 'pending' || event.detail?.status === 'unavailable') quarantine();
    else if (event.detail?.authenticated === false || (event.detail?.authenticated === true && event.detail.userId !== expectedOwner)) {
      quarantine('Your session or account has changed. Your private information is hidden for privacy. Sign in to the original account and retry to recover unsaved changes in this tab.', true);
    }
    else if (quarantined && event.detail?.authenticated === true && event.detail.userId === expectedOwner) void checkAccount();
  });
  window.addEventListener('focus', checkAccount);
  window.addEventListener('online', checkAccount);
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
      if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().startsWith('text/csv')) throw new Error('Could not export Contacts (' + response.status + ').');
      const blob = await response.blob();
      if (quarantined) return;
      if (!await checkAccount() || quarantined) return;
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
.contact-popover { width: min(34rem, calc(100vw - 2rem)); max-height: min(75vh, 42rem); overflow: auto; padding: 1rem; border: 1px solid var(--border, #aeb8c2); border-radius: .35rem; background: var(--panel, #fff); color: var(--fg, #24292f); box-shadow: 0 8px 28px rgba(0,0,0,.24); color-scheme: light dark; }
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
form.contact-edit-form:not([hidden]) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: none; gap: .75rem; align-items: start; }
.contact-edit-form label { max-width: none; min-width: 0; }
.contact-edit-form .birthdate-field { grid-column: 1 / -1; width: fit-content; max-width: 100%; min-width: 0; box-sizing: border-box; }
.contact-edit-form .birthdate-selects { display: flex; flex-wrap: wrap; gap: .5rem; }
.contact-edit-form .birthdate-selects label { flex: 0 1 auto; }
.contact-edit-form select { font: inherit; max-width: 100%; }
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
.importer textarea { display: block; width: 100%; min-height: 10rem; box-sizing: border-box; margin-top: .25rem; font: inherit; padding: .5rem; border: 1px solid #687785; border-radius: .25rem; }
.import-results { margin: .75rem 0; }
.import-results p { margin: .35rem 0; }
.full-row { grid-column: 1 / -1; }
.status { min-height: 1.5em; }
@media (max-width: 40rem) { .create-panel form { grid-template-columns: 1fr; } .create-panel label:last-of-type, .full-row { grid-column: auto; } }
</style></head><body><main data-can-edit="${canEdit ? 'true' : 'false'}" data-can-delete-notes="${canDeleteNotes ? 'true' : 'false'}" data-can-delete-contacts="${canDeleteContacts ? 'true' : 'false'}">
<header class="page-head"><h1>Contacts</h1><a href="/my/">Account</a>${isSample ? '' : '<nav><a href="/my/contact-groups/">Groups</a> · <a href="/my/contacts/trash/">Trash</a> · <a id="contacts-export" href="/api/my/contacts/export.csv" download>Export&nbsp;CSV</a> · <a href="#contact-importer">Import&nbsp;CSV</a> · <a href="/my/contacts/_fields">Contact&nbsp;fields</a></nav><p id="export-status" role="status" aria-live="polite"></p>'}</header>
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
</form><section class="importer" id="contact-importer"><h2>Import contacts</h2>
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
  const onShield = () => {
    stateVersion += 1;
    activeEditor?.cancelOpening();
    if (document.querySelector('input[name="ws-search-scope"][value="contacts"]:checked')) {
      const sharedSearch = document.getElementById('ws-search-input');
      if (sharedSearch) sharedSearch.value = '';
    }
    window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: false, status: 'unavailable', source: 'contacts-shield' } }));
  };
  const onRestore = auth => {
    window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: expectedOwner, roles: Array.isArray(auth.roles) ? auth.roles : [], source: 'contacts-shield' } }));
    if (snapshot) window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail: { snapshot, notes: popoverNotes, ownerId: expectedOwner } }));
    if (activeEditor) void activeEditor.renew();
    if (snapshot) void revalidate();
    else void loadSnapshot().catch(error => setStatus(error.message || 'Could not load Contacts.'));
  };
  const onIdentityChanged = () => activeEditor?.release();
  ${isSample ? 'let identityVersion = 0; const quarantine = () => {};' : identityShieldScript()}
  const fetch = async (...args) => {
    if (sampleMode) throw new Error('Sample data cannot be saved.');
    const releasing = args[1]?.method === 'DELETE' && String(args[0]).endsWith('/reservation');
    if (quarantined && !releasing) throw new Error('Contacts are unavailable. Reload after signing in.');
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
      if (requestVersion !== identityVersion) {
        if (response.ok && args[1]?.method === 'POST' && String(args[0]).endsWith('/reservation')) return response;
        throw new Error('Contacts verification changed.');
      }
      const identityError = (response.status === 409 || response.status === 404) && (await response.clone().json().catch(() => null))?.error?.code === 'IDENTITY_CHANGED';
      if (requestVersion !== identityVersion) throw new Error('Contacts verification changed.');
      if (identityError) quarantine('The signed-in account has changed. Your information is hidden for privacy; sign in to the original account and retry.', true);
      if (response.status === 401 || response.status === 403) quarantine('Your session or access has changed. Your information is hidden for privacy; sign in to the original account and retry.', true);
      if (response.status === 404 && snapshot && !writing && ['/api/my/contacts', '/api/my/contacts/revision', '/api/my/contacts/notes'].includes(args[0])) {
        quarantine('Contacts are not available for the signed-in account. Your information is hidden for privacy.', true);
      }
      if (quarantined && !(args[1]?.method === 'POST' && String(args[0]).endsWith('/reservation'))) throw new Error('Contacts are unavailable. Reload after signing in.');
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
  const tabId = crypto.randomUUID();
  let activeEditor = null;
  let renderPending = false;
  let snapshot = null;
  let loadSequence = 0;
  let popoverNotes = Object.create(null);
  if (!sampleMode) document.getElementById('contact-popover-notes')?.remove();
  const formDefaults = new WeakMap();
  const formValue = form => JSON.stringify(Array.from(form.elements, control => {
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
  ${isSample ? '' : contactsExportScript()}
  function retryDeferred() {
    if (refreshDeferred && !quarantined && !activeEditor && !pendingWrites && !pendingLoads && !hasDraft()) {
      refreshDeferred = false;
      void revalidate();
    }
  }
  async function readContacts(url) {
    const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!response.ok) throw new Error('Could not refresh Contacts (' + response.status + ').');
    return response.json();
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
      if (!initialized.ok) throw new Error('Could not initialize Contacts (' + initialized.status + ').');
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
    if (sampleMode || quarantined || !snapshot) return;
    if (revalidating) { revalidateAgain = true; return; }
    revalidating = true;
    const version = stateVersion;
    const currentSnapshot = snapshot;
    const safe = () => stateVersion === version && snapshot === currentSnapshot && !activeEditor && !pendingWrites && !pendingLoads && !hasDraft();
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
  function openContactPopover(contactId) {
    let target = document.getElementById('contact-popover-' + contactId);
    if (!target) {
      search.value = '';
      document.getElementById('group-filter').value = '';
      render();
      target = document.getElementById('contact-popover-' + contactId);
    }
    if (target && typeof target.showPopover === 'function') target.showPopover();
  }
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
    if (activeEditor) { renderPending = true; return; }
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
    empty.hidden = matching.length !== 0;
    for (const contact of matching) {
      const article = document.createElement('article');
      article.className = 'contact';
      article.id = 'contact-' + contact.id;
      const trigger = makeText('button', contact.uniqueName);
      trigger.className = 'contact-trigger';
      trigger.type = 'button';
      trigger.setAttribute('popovertarget', 'contact-popover-' + contact.id);
      article.append(trigger);
      const popover = document.createElement('div');
      popover.id = 'contact-popover-' + contact.id;
      popover.className = 'contact-popover';
      popover.setAttribute('popover', 'auto');
      popover.addEventListener('beforetoggle', event => {
        stateVersion += 1;
        if (event.newState !== 'open' || popover.dataset.initialized) return;
        popover.dataset.initialized = 'true';
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'contact-popover-close';
      close.textContent = 'Close';
      close.setAttribute('popovertarget', popover.id);
      close.setAttribute('popovertargetaction', 'hide');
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
        const groupsDisplay = makeText('p', 'Groups: ' + groupNames.join(', '));
        readOnlyFields.push(groupsDisplay);
        body.append(groupsDisplay);
      }
      if (canEdit || sampleEditor) {
        if (canEdit) {
        const friendSelectForm = document.createElement('form');
        friendSelectForm.className = 'friend-form';
        const friendSelectLabel = document.createElement('label');
        friendSelectLabel.append(document.createTextNode('Friends '));
        const friendSelect = document.createElement('select');
        friendSelect.name = 'friendIds';
        friendSelect.multiple = true;
        friendSelect.size = Math.min(5, Math.max(2, snapshot.contacts.length - 1));
        for (const candidate of snapshot.contacts) {
          if (candidate.id === contact.id) continue;
          const option = new Option(candidate.uniqueName, candidate.id);
          option.selected = contact.friendIds.includes(candidate.id);
          friendSelect.append(option);
        }
        friendSelectLabel.append(friendSelect);
        const friendSave = document.createElement('button');
        friendSave.type = 'submit';
        friendSave.textContent = 'Save Friends';
        friendSelectForm.append(friendSelectLabel, friendSave);
        friendSelectForm.addEventListener('submit', async event => {
          event.preventDefault();
          friendSave.disabled = true;
          try {
            const response = await fetch('/api/my/contacts/contact/' + encodeURIComponent(contact.id) + '/friends', {
              method: 'PUT', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ baseRevision: snapshot.listRevision, friendIds: Array.from(friendSelect.selectedOptions, option => option.value) })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error?.message || 'Could not save Friends.');
            await loadSnapshot();
          } catch (error) { setStatus(error.message || 'Could not save Friends.'); }
          finally { friendSave.disabled = false; }
        });
        body.append(friendSelectForm);
        const groupForm = document.createElement('form');
        groupForm.className = 'friend-form';
        const groupLabel = document.createElement('label');
        groupLabel.append(document.createTextNode('Groups (comma-separated) '));
        const groupInput = document.createElement('input');
        groupInput.name = 'groupNames';
        groupInput.value = groupNames.join(', ');
        groupLabel.append(groupInput);
        const groupButton = document.createElement('button');
        groupButton.type = 'submit';
        groupButton.textContent = 'Save groups';
        groupForm.append(groupLabel, groupButton);
        groupForm.addEventListener('submit', async event => {
          event.preventDefault();
          if (activeEditor) { setStatus('Finish editing the open contact first.'); return; }
          groupButton.disabled = true;
          const names = groupInput.value.split(',').map(name => name.trim()).filter(Boolean);
          const reservationUrl = '/api/my/contacts/contact/' + encodeURIComponent(contact.id) + '/reservation';
          let groupLease = null;
          try {
            const reserved = await fetch(reservationUrl, {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tabId })
            });
            const reservation = await reserved.json();
            if (!reserved.ok) throw new Error(reservation.error?.message || 'Could not reserve this contact.');
            groupLease = reservation.leaseId;
            if (reservation.revision !== contact.revision) throw new Error('This contact changed. Reload before saving groups.');
            const response = await fetch('/api/my/contacts/contact/' + encodeURIComponent(contact.id) + '/groups', {
              method: 'PUT', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ baseRevision: contact.revision, leaseId: groupLease, tabId, groupNames: names })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error?.message || 'Could not save groups.');
            groupLease = null;
            await loadSnapshot();
          } catch (error) { setStatus(error.message || 'Could not save groups.'); }
          finally {
            if (groupLease) {
              try { await fetch(reservationUrl, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tabId, leaseId: groupLease }) }); } catch {}
            }
            groupButton.disabled = false;
          }
        });
        body.append(groupForm);
        }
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
        editForm.append(editorActions, leaseMessage);
        const reservationUrl = '/api/my/contacts/contact/' + encodeURIComponent(contact.id) + '/reservation';
        let lease = null;
        let lastActivity = 0;
        let lastHeartbeat = 0;
        let renewing = false;
        async function reservationRequest(method, leaseId, keepalive = false) {
          if (sampleEditor) return new Response(JSON.stringify({ leaseId: 'sample-lease', revision: contact.revision, leaseUntil: Date.now() + 300000 }), { status: 200 });
          return fetch(reservationUrl, {
            method, keepalive, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ tabId, ...(leaseId ? { leaseId } : {}) })
          });
        }
        function lostLease(message) {
          lease = null;
          saveButton.disabled = true;
          keepButton.hidden = false;
          keepButton.textContent = 'Reacquire reservation';
          leaseMessage.textContent = message || 'Reservation lost. Your draft is still here.';
        }
        async function acquireLease() {
          const response = await reservationRequest('POST');
          const result = await response.json();
          if (!response.ok) throw new Error(result.error?.message || 'Could not reserve this contact.');
          if (result.revision !== contact.revision) {
            try { await reservationRequest('DELETE', result.leaseId); } catch {}
            throw new Error('This contact changed. Copy your draft and reload to review the current version.');
          }
          lease = result;
          lastActivity = lastHeartbeat = Date.now();
          saveButton.disabled = false;
          keepButton.hidden = true;
          leaseMessage.textContent = '';
        }
        async function renewLease() {
          if (!lease || renewing) return;
          renewing = true;
          const renewingLeaseId = lease.leaseId;
          try {
            const response = await reservationRequest('PUT', renewingLeaseId);
            if (!lease || lease.leaseId !== renewingLeaseId) return;
            if (!response.ok) throw new Error('Reservation lost. Your draft is still here.');
            const result = await response.json();
            if (!lease || lease.leaseId !== renewingLeaseId) return;
            if (result.revision !== contact.revision) throw new Error('This contact changed. Copy your draft and reload to review the current version.');
            lease = result;
            lastHeartbeat = Date.now();
            keepButton.hidden = true;
            leaseMessage.textContent = '';
          } catch (error) { if (lease?.leaseId === renewingLeaseId) lostLease(error.message); }
          finally { renewing = false; }
        }
        async function closeEditor() {
          const previous = lease;
          lease = null;
          activeEditor = null;
          editForm.hidden = true;
          editButton.disabled = false;
          if (previous) {
            try { await reservationRequest('DELETE', previous.leaseId, true); } catch {}
          }
          render();
          retryDeferred();
        }
        editButton.addEventListener('click', async () => {
          if (activeEditor) { setStatus('Finish editing the open contact first.'); return; }
          editButton.disabled = true;
          let opening = true;
          let cancelled = false;
          const openingAbort = new AbortController();
          activeEditor = {
            renew: renewLease,
            cancelOpening: () => { if (opening) { cancelled = true; openingAbort.abort(); } },
            tick: () => {
              if (!lease) return;
              const now = Date.now();
              const expiresAt = Math.min(lease.leaseUntil, lastActivity + 300000);
              if (now >= expiresAt) {
                const expiredLease = lease.leaseId;
                lostLease('Reservation expired. Your draft is still here.');
                void reservationRequest('DELETE', expiredLease, true).catch(() => {});
                return;
              }
              if (now - lastActivity >= 240000) {
                keepButton.hidden = false;
                keepButton.textContent = 'Keep editing';
                leaseMessage.textContent = 'Reservation expires in ' + Math.max(0, Math.ceil((expiresAt - now) / 1000)) + ' seconds.';
              } else if (lastActivity > lastHeartbeat && now - lastHeartbeat >= 120000) void renewLease();
            },
            release: () => {
              if (opening) {
                cancelled = true;
                openingAbort.abort();
              }
              if (lease) {
                const previous = lease;
                lostLease('Reservation released. Your draft is still here; reacquire the reservation to save.');
                void reservationRequest('DELETE', previous.leaseId, true).catch(() => {});
              }
            }
          };
          try {
            await acquireLease();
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
            for (const field of readOnlyFields) field.hidden = true;
            editButton.hidden = true;
            editForm.hidden = false;
            opening = false;
            editFields.uniqueName.focus();
          } catch (error) {
            const previous = lease;
            lease = null;
            if (previous) {
              try { await reservationRequest('DELETE', previous.leaseId, true); } catch {}
            }
            activeEditor = null;
            if (!cancelled) setStatus(error.message || 'Could not reserve this contact.');
            editButton.disabled = false;
            if (renderPending) render();
            retryDeferred();
          }
        });
        close.addEventListener('click', () => {
          if (editButton.disabled && editForm.hidden && activeEditor) activeEditor.release();
        });
        cancelButton.addEventListener('click', () => { void closeEditor(); });
        keepButton.addEventListener('click', async () => {
          lastActivity = Date.now();
          if (lease) await renewLease();
          else {
            try { await acquireLease(); } catch (error) { lostLease(error.message); }
          }
        });
        editForm.addEventListener('input', () => {
          lastActivity = Date.now();
          if (lease) void renewLease();
        });
        editForm.addEventListener('submit', async event => {
          event.preventDefault();
          if (!lease) return;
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
          try {
            const response = await fetch('/api/my/contacts/contact/' + encodeURIComponent(contact.id), {
              method: 'PUT', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ baseRevision: contact.revision, leaseId: lease.leaseId, tabId, fields, noteChanges })
            });
            if (response.status === 413) throw new Error('Changes exceed the 4 MiB request limit. Save fewer note changes at a time; your draft is still here.');
            const result = await response.json();
            if (!response.ok) {
              if (result.error?.code === 'LEASE_EXPIRED') lostLease('Reservation lost. Your draft is still here.');
              const fieldErrors = Object.values(result.fieldErrors || {}).filter(value => typeof value === 'string');
              throw new Error(fieldErrors.join(' ') || result.error?.message || 'Could not save contact (' + response.status + ').');
            }
            lease = null;
            activeEditor = null;
            try { await refreshPopoverNotes(); }
            catch { throw new Error('Contact saved, but contacts could not be refreshed. Reload the page.'); }
            setStatus('Contact updated.');
          } catch (error) { setStatus(error.message || 'Could not save contact.'); }
          finally { saveButton.disabled = !lease; }
        });
        body.append(editButton, editForm);
        if (canEdit) {

        const form = document.createElement('form');
        form.className = 'friend-form';
        const label = document.createElement('label');
        label.append(document.createTextNode('Add a name-only Friend '));
        const input = document.createElement('input');
        input.name = 'uniqueName';
        input.maxLength = 200;
        input.required = true;
        label.append(input);
        const button = document.createElement('button');
        button.type = 'submit';
        button.textContent = 'Add Friend';
        form.append(label, button);
        form.addEventListener('submit', async event => {
          event.preventDefault();
          button.disabled = true;
          try {
            const response = await fetch('/api/my/contacts/contact/' + encodeURIComponent(contact.id) + '/friends', {
              method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ baseRevision: snapshot.listRevision, uniqueName: input.value })
            });
            if (!response.ok) {
              const result = await response.json();
              throw new Error(result.error?.message || 'Could not add Friend (' + response.status + ').');
            }
            await loadSnapshot();
          } catch (error) { setStatus(error.message || 'Could not add Friend.'); }
          finally { button.disabled = false; }
        });
        body.append(form);
        }
      }
      if (canDeleteContacts) {
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.textContent = 'Move to Trash';
        deleteButton.addEventListener('click', async () => {
          if (!confirm('Move this contact to Trash? It can be restored for one year.')) return;
          deleteButton.disabled = true;
          try {
            const response = await fetch('/api/my/contacts/contact/' + encodeURIComponent(contact.id), {
              method: 'DELETE', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ baseRevision: snapshot.listRevision })
            });
                  if (!response.ok) {
                    const result = await response.json();
                    throw new Error(result.error?.message || 'Could not move contact to Trash.');
                  }
            await loadSnapshot();
          } catch (error) { setStatus(error.message || 'Could not move contact to Trash.'); }
          finally { deleteButton.disabled = false; }
        });
        body.append(deleteButton);
      }
      const footer = document.createElement('div');
      footer.className = 'contact-secondary-fields';
      readOnlyFields.push(footer);
      if (contact.casualName) footer.append(makeText('p', 'Casual Name: ' + contact.casualName));
      if (contact.birthdate) {
        footer.append(makeText('p', 'Birthdate: ' + formatBirthdate(contact.birthdate)));
      }
      if (footer.children.length) body.append(footer);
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
  setInterval(() => { if (!quarantined) activeEditor?.tick(); }, 1000);
  if (!expectedOwner) {
    const resume = () => { if (activeEditor) void activeEditor.renew(); void revalidate(); };
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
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
<header class="page-head"><p><a href="/my/contacts/">Contacts</a> · <a id="contacts-export" href="/api/my/contacts/export.csv" download>Export&nbsp;CSV</a> · <a href="/my/">Account</a></p><h1>Contacts Trash</h1><p id="export-status" role="status" aria-live="polite"></p></header>
<p id="trash-status" class="status" role="status" aria-live="polite">Loading Trash…</p>
<p id="trash-empty" hidden>Trash is empty.</p><section id="trash-list"></section>
</main><script src="/js/servewell-app-shell.js"></script><script>
(() => {
  const root = document.querySelector('main');
  const canRestore = root.dataset.canRestore === 'true';
  const list = document.getElementById('trash-list');
  const status = document.getElementById('trash-status');
  const empty = document.getElementById('trash-empty');
  ${contactPageGuardScript(ownerId)}
  ${contactsExportScript()}
  async function load() {
    if (!boundListId) {
      const revision = await fetch('/api/my/contacts/revision');
      if (revision.status === 404) {
        list.replaceChildren();
        empty.hidden = false;
        status.textContent = '0 contacts in Trash';
        return;
      }
      if (!revision.ok) throw new Error('Could not load Trash (' + revision.status + ').');
      bindList((await revision.json()).id);
    }
    const response = await fetch('/api/my/contacts/trash');
    if (!response.ok) throw new Error('Could not load Trash (' + response.status + ').');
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
          event.preventDefault(); button.disabled = true;
          try {
            const response = await fetch('/api/my/contacts/trash/' + encodeURIComponent(contact.id) + '/restore', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ baseRevision: data.listRevision, uniqueName: input.value })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error?.message || 'Could not restore contact.');
            await load();
          } catch (error) { if (!quarantined) status.textContent = error.message || 'Could not restore contact.'; }
          finally { button.disabled = false; }
        });
        article.append(controls);
      }
      list.append(article);
    }
  }
  startInitialLoad();
})();
</script></body></html>`;
}

export function privateContactGroupsPage(canEdit: boolean, ownerId = ''): string {
  return `<!doctype html><html lang="en"><head>${privateHead}<title>Contact groups | ServeWell.Net</title>
<style>
main { max-width: 58rem; }
.page-head { border-bottom: 1px solid #d5dce2; padding-bottom: .75rem; }
.group-row { display: flex; gap: .75rem; align-items: end; flex-wrap: wrap; padding: .8rem 0; border-bottom: 1px solid #d5dce2; }
.group-row label { flex: 1 1 18rem; }
.group-row form { display: contents; }
.group-row form input { width: 100%; box-sizing: border-box; }
.status { min-height: 1.5em; }
</style></head><body><main data-can-edit="${canEdit ? 'true' : 'false'}">
<header class="page-head"><p><a href="/my/contacts/">Contacts</a> · <a href="/my/">Account</a></p><h1>Contact groups</h1></header>
<p id="group-status" class="status" role="status" aria-live="polite">Loading groups…</p>
${canEdit ? `<form id="group-create-form"><label>New group <input name="groupName" maxlength="200" required></label> <button type="submit">Create group</button></form>` : ''}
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
    if (!response.ok) throw new Error('Could not load groups (' + response.status + ').');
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
  startInitialLoad();
})();
</script></body></html>`;
}

type FieldType = { kind: string; format?: string; unknownComponent?: string; items?: FieldType };
type SchemaField = { fieldId: string; label: string; required: boolean; type: FieldType };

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