import { expect, test, type Page } from '@playwright/test';
import { privateContactsPage, privateContactGroupsPage, privateContactTrashPage, privateIndexPage } from '../../src/privateArea';

for (const stalledCheck of ['auth', 'revision'] as const) {
  test(`times out a stalled ${stalledCheck} check and restores the group draft on retry`, async ({ page }) => {
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    let stalled = false;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.addInitScript(() => {
      const timeout = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = () => timeout(100);
    });
    await page.route('**/my/contact-groups/', route => route.fulfill({ contentType: 'text/html', body: privateContactGroupsPage(true, 'owner-a') }));
    await page.route('**/api/auth/me', async route => {
      if (stalled && stalledCheck === 'auth') await gate;
      await route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }).catch(() => {});
    });
    await page.route('**/api/my/contacts**', async route => {
      if (new URL(route.request().url()).pathname.endsWith('/revision')) {
        if (stalled && stalledCheck === 'revision') await gate;
        await route.fulfill({ json: { id: 'list-a', listRevision: 1 } }).catch(() => {});
      } else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [{ id: 'g', groupName: 'Private group' }] } });
    });
    await page.goto('/my/contact-groups/');
    const draft = page.locator('#group-create-form input');
    await expect(page.locator('.group-row input')).toHaveValue('Private group');
    await draft.fill('Sensitive draft');
    stalled = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('main')).toContainText('unavailable');
    await expect(page.locator('main')).not.toContainText('Private group');
    stalled = false;
    await page.getByRole('button', { name: /retry account/i }).click();
    await expect(draft).toHaveValue('Sensitive draft');
    release();
  });
}

test('shows empty Trash when the owner has no Contacts list', async ({ page }) => {
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/trash/', route => route.fulfill({ contentType: 'text/html', body: privateContactTrashPage(true, 'owner-a') }));
  await page.route('**/api/my/contacts/revision', route => route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } }));
  await page.goto('/my/contacts/trash/');
  await expect(page.locator('#trash-empty')).toBeEmpty();
  await expect(page.locator('#trash-status')).toContainText('0 contacts in Trash');
});

test('creates, renames, and deletes groups with the bound identity', async ({ page }) => {
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  let groups: { id: string; groupName: string }[] = [];
  const methods: string[] = [];
  await page.route('**/my/contact-groups/', route => route.fulfill({ contentType: 'text/html', body: privateContactGroupsPage(true, 'owner-a') }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    expect(request.headers()['x-contacts-owner']).toBe('owner-a');
    if (request.method() === 'GET') {
      await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups } });
      return;
    }
    expect(request.headers()['x-contacts-list']).toBe('list-a');
    methods.push(request.method());
    if (request.method() === 'POST') groups = [{ id: 'g', groupName: request.postDataJSON().groupName }];
    if (request.method() === 'PUT') groups = [{ id: 'g', groupName: request.postDataJSON().groupName }];
    if (request.method() === 'DELETE') groups = [];
    await route.fulfill({ json: {} });
  });
  await page.goto('/my/contact-groups/');
  await expect(page.locator('#group-status')).toHaveText('0 groups');
  await page.locator('#group-create-form input').fill('Friends');
  await page.getByRole('button', { name: 'Create group' }).click();
  const name = page.locator('.group-row input');
  await expect(name).toHaveValue('Friends');
  await name.fill('Family');
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(name).toHaveValue('Family');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#group-status')).toHaveText('0 groups');
  expect(methods).toEqual(['POST', 'PUT', 'DELETE']);
});

test('refreshes Trash after a restore completes during account verification', async ({ page }) => {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const pending = new Promise<void>(resolve => { started = resolve; });
  let restored = false;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/trash/', route => route.fulfill({ contentType: 'text/html', body: privateContactTrashPage(true, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: restored ? 2 : 1 } });
    else if (request.method() === 'POST') { started(); await gate; restored = true; await route.fulfill({ json: { listRevision: 2 } }); }
    else await route.fulfill({ json: { listRevision: restored ? 2 : 1, contacts: restored ? [] : [{ id: 'a', uniqueName: 'Synthetic Alice', deletedAt: Date.now() }] } });
  });
  await page.goto('/my/contacts/trash/');
  await expect(page.locator('#trash-status')).toHaveText('1 contact in Trash');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await pending;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { status: 'pending' } })));
  release();
  await page.getByRole('button', { name: 'Retry account verification' }).click();
  await expect(page.locator('#trash-status')).toContainText('0 contacts in Trash');
  await expect(page.locator('#trash-status')).toContainText('no longer in Trash');
  await expect(page.locator('.trash-contact')).toHaveCount(0);
});

for (const committed of [false, true]) {
  test(`checks Trash after an uncertain restore response (committed: ${committed})`, async ({ page }) => {
    let writes = 0;
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/trash/', route => route.fulfill({ contentType: 'text/html', body: privateContactTrashPage(true, 'owner-a') }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
      else if (request.method() === 'POST') { writes += 1; await route.fulfill({ status: 500, body: 'Server error' }); }
      else await route.fulfill({ json: { listRevision: 1, contacts: committed && writes ? [] : [{ id: 'a', uniqueName: 'Synthetic Alice', deletedAt: Date.now() }] } });
    });
    await page.goto('/my/contacts/trash/');
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.locator('#trash-status')).toContainText(committed ? 'no longer in Trash' : 'Restore was interrupted; try again.');
    expect(writes).toBe(1);
  });
}

test('a Contacts link click survives verification when the page regains focus', async ({ page }) => {
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/trash/', route => route.fulfill({ contentType: 'text/html', body: privateContactTrashPage(true, 'owner-a') }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: '<h1>Synthetic Contacts</h1>' }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts/revision', route => route.fulfill({ json: { id: 'list-a', listRevision: 1 } }));
  await page.route('**/api/my/contacts/trash', route => route.fulfill({ json: { listRevision: 1, contacts: [] } }));
  await page.goto('/my/contacts/trash/');
  await expect(page.locator('#trash-status')).toHaveText('0 contacts in Trash');
  const link = page.getByRole('link', { name: 'Contacts', exact: true });
  await link.evaluate(element => element.addEventListener('pointerdown', () => window.dispatchEvent(new Event('focus')), { once: true }));
  await link.click();
  await expect(page.getByRole('heading', { name: 'Synthetic Contacts' })).toBeVisible();
});

test('restores a trashed contact with the bound identity', async ({ page }) => {
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  let restored = false;
  await page.route('**/my/contacts/trash/', route => route.fulfill({ contentType: 'text/html', body: privateContactTrashPage(true, 'owner-a') }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    expect(request.headers()['x-contacts-owner']).toBe('owner-a');
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
    else {
      expect(request.headers()['x-contacts-list']).toBe('list-a');
      if (request.method() === 'POST') {
        expect(path).toBe('/api/my/contacts/trash/a/restore');
        expect(request.postDataJSON()).toEqual({ baseRevision: 1, uniqueName: 'Restored Alice' });
        restored = true;
        await route.fulfill({ json: {} });
      } else await route.fulfill({ json: { listRevision: 1, contacts: restored ? [] : [{ id: 'a', uniqueName: 'Alice', deletedAt: Date.now() }] } });
    }
  });
  await page.goto('/my/contacts/trash/');
  await page.locator('.restore-controls input').fill('Restored Alice');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.locator('#trash-status')).toHaveText('0 contacts in Trash');
  expect(restored).toBe(true);
});

for (const view of ['groups', 'trash'] as const) {
  test(`${view} uses the shared dark theme`, async ({ page }) => {
    const path = view === 'groups' ? '/my/contact-groups/' : '/my/contacts/trash/';
    await page.route('**' + path, route => route.fulfill({ contentType: 'text/html', body: view === 'groups' ? privateContactGroupsPage(true, 'owner-a') : privateContactTrashPage(true, 'owner-a') }));
    await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a', roles: [] } }));
    await page.route('**/api/my/contacts**', route => route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [] } }));
    await page.goto(path);
    await expect(page.locator('.app-bottombar')).toBeAttached();
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 19, 23)');
    await expect(page.locator('main a').first()).toHaveCSS('color', 'rgb(138, 180, 255)');
  });
}

test('shields and restores a draft after temporary identity verification failure', async ({ page }) => {
  let release!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  let unavailable = true;
  let writes = 0;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', async route => {
    if (unavailable) { requested(); await gate; await route.fulfill({ status: 503, json: {} }); }
    else await route.fulfill({ json: { authenticated: true, userId: 'owner-a' } });
  });
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    if (request.method() !== 'GET') writes++;
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await expect(page.locator('#contacts-status')).toContainText('0 contacts');
  const draft = page.locator('#contact-create-form input[name="uniqueName"]');
  await draft.fill('Sensitive draft');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await started;
  await expect(draft).toBeHidden();
  release();
  await expect(page.getByRole('button', { name: /retry/i })).toBeVisible();
  expect(writes).toBe(0);
  unavailable = false;
  await page.getByRole('button', { name: /retry/i }).click();
  await expect(draft).toBeVisible();
  await expect(draft).toHaveValue('Sensitive draft');
});

for (const changedAccount of [null, 'owner-b'] as const) {
  test(`recovers an editor draft after ${changedAccount ? 'an account switch' : 'signout'}`, async ({ page }) => {
    let account: string | null = 'owner-a';
    let writes = 0;
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
    await page.route('**/api/auth/me', route => route.fulfill({ json: account ? { authenticated: true, userId: account } : { authenticated: false } }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() !== 'GET' && !path.endsWith('/reservation')) writes++;
      if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease-a', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Private Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Private Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await page.locator('.contact-edit-form').getByLabel('Unique Name').fill('Sensitive draft');
    account = changedAccount;
    await page.evaluate(detail => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail })), account ? { authenticated: true, userId: account } : { authenticated: false });
    await expect(page.locator('main')).not.toContainText('Private Alice');
    await expect(page.locator('.contact-edit-form')).toHaveCount(0);
    await page.getByRole('button', { name: /retry account/i }).click();
    await expect(page.locator('main')).toContainText(account ? 'different account' : 'signed out');
    expect(writes).toBe(0);
    account = 'owner-a';
    await page.getByRole('button', { name: /retry account/i }).click();
    await expect(page.locator('.contact-edit-form').getByLabel('Unique Name')).toHaveValue('Sensitive draft');
    await expect(page.getByRole('button', { name: 'Reacquire reservation' })).toBeVisible();
  });
}

for (const view of ['groups', 'trash'] as const) {
  test(`shields ${view} while offline and restores its draft for the same owner`, async ({ page }) => {
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    let offline = true;
    let writes = 0;
    const path = view === 'groups' ? '/my/contact-groups/' : '/my/contacts/trash/';
    await page.route('**' + path, route => route.fulfill({ contentType: 'text/html', body: view === 'groups' ? privateContactGroupsPage(true, 'owner-a') : privateContactTrashPage(true, 'owner-a') }));
    await page.route('**/api/auth/me', route => offline ? route.abort('internetdisconnected') : route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      if (request.method() !== 'GET') writes++;
      const apiPath = new URL(request.url()).pathname;
      if (apiPath.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
      else if (view === 'groups') await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [{ id: 'g', groupName: 'Private group' }] } });
      else await route.fulfill({ json: { listRevision: 1, contacts: [{ id: 'a', uniqueName: 'Private contact', deletedAt: Date.now() }] } });
    });
    await page.goto(path);
    const input = view === 'groups' ? page.locator('#group-create-form input') : page.locator('.restore-controls input');
    await input.fill('Sensitive draft');
    await input.evaluate(element => { (window as any).detachedForm = element.closest('form'); });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('main')).toContainText('unavailable');
    await expect(input).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(view === 'groups' ? 'Private group' : 'Private contact');
    await page.evaluate(() => (window as any).detachedForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(writes).toBe(0);
    offline = false;
    await page.getByRole('button', { name: /retry account/i }).click();
    await expect(input).toHaveValue('Sensitive draft');
  });
}

test('ignores a stale same-owner verification after a newer account change', async ({ page }) => {
  let release!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', async route => { requested(); await gate; await route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }); });
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await expect(page.locator('#contacts-status')).toContainText('0 contacts');
  await page.locator('#contact-create-form input[name="uniqueName"]').fill('Sensitive draft');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await started;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner-b' } })));
  release();
  await expect(page.locator('main')).toContainText('account has changed');
  await expect(page.locator('#contact-create-form')).toHaveCount(0);
});

test('keeps the original draft hidden until list access is restored', async ({ page }) => {
  let allowed = true;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) {
      expect(route.request().headers()['x-contacts-owner']).toBe('owner-a');
      await route.fulfill(allowed ? { json: { id: 'list-a', listRevision: 1 } } : { status: 403, json: {} });
    } else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await expect(page.locator('#contacts-status')).toContainText('0 contacts');
  await page.locator('#contact-create-form input[name="uniqueName"]').fill('Sensitive draft');
  allowed = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('main')).toContainText('Contacts access has changed');
  await expect(page.locator('#contact-create-form')).toHaveCount(0);
  await page.getByRole('button', { name: /retry account/i }).click();
  await expect(page.locator('main')).toContainText('Contacts access has changed');
  allowed = true;
  await page.getByRole('button', { name: /retry account/i }).click();
  await expect(page.locator('#contact-create-form input[name="uniqueName"]')).toHaveValue('Sensitive draft');
});

test('the real shell reports transient auth failure without losing a Contacts draft', async ({ page }) => {
  let unavailable = false;
  await page.addInitScript(() => {
    (window as any).authEvents = [];
    window.addEventListener('servewell-auth-changed', event => (window as any).authEvents.push((event as CustomEvent).detail));
  });
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => unavailable ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { authenticated: true, userId: 'owner-a', roles: ['ambassador'] } }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await expect(page.locator('#contacts-status')).toContainText('0 contacts');
  await expect.poll(() => page.evaluate(() => (window as any).authEvents.some((event: any) => event.status === 'confirmed' && event.userId === 'owner-a'))).toBe(true);
  await page.locator('#contact-create-form input[name="uniqueName"]').fill('Sensitive draft');
  unavailable = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => page.evaluate(() => (window as any).authEvents.some((event: any) => event.status === 'unavailable' && event.source !== 'contacts-shield'))).toBe(true);
  await expect(page.locator('#contact-create-form')).toHaveCount(0);
  unavailable = false;
  await page.getByRole('button', { name: /retry account/i }).click();
  await expect(page.locator('#contact-create-form input[name="uniqueName"]')).toHaveValue('Sensitive draft');
});

test('the real shell ignores an older auth response after a newer account confirmation', async ({ page }) => {
  let release!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  let delayNext = false;
  await page.addInitScript(() => {
    (window as any).authEvents = [];
    window.addEventListener('servewell-auth-changed', event => (window as any).authEvents.push((event as CustomEvent).detail));
  });
  await page.route('**/shell-auth-test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><script src="/js/servewell-app-shell.js"></script></body></html>' }));
  await page.route('**/api/auth/me', async route => {
    const delayed = delayNext;
    delayNext = false;
    if (delayed) { requested(); await gate; }
    await route.fulfill({ json: { authenticated: true, userId: delayed ? 'owner-a' : 'owner-b', roles: [] } });
  });
  await page.goto('/shell-auth-test');
  await expect.poll(() => page.evaluate(() => (window as any).authEvents.some((event: any) => event.status === 'confirmed'))).toBe(true);
  const confirmedBefore = await page.evaluate(() => (window as any).authEvents.filter((event: any) => event.status === 'confirmed').length);
  delayNext = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await started;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => page.evaluate(() => (window as any).authEvents.filter((event: any) => event.status === 'confirmed').length)).toBe(confirmedBefore + 1);
  const oldResponse = page.waitForResponse(response => response.url().endsWith('/api/auth/me') && response.request().method() === 'GET');
  release();
  await oldResponse;
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)));
  const confirmed = await page.evaluate(() => (window as any).authEvents.filter((event: any) => event.status === 'confirmed'));
  expect(confirmed).toHaveLength(confirmedBefore + 1);
  expect(confirmed.at(-1).userId).toBe('owner-b');
});

for (const view of ['my', 'contacts', 'trash'] as const) {
  for (const outcome of ['success', 'failure', 'switched-request', 'switched-response', 'switched-auth', 'expired-auth'] as const) {
    test(`exports from ${view} with ${outcome}`, async ({ page }) => {
      const path = view === 'my' ? '/my/' : view === 'contacts' ? '/my/contacts/' : '/my/contacts/trash/';
      let unblock!: () => void;
      let requested!: () => void;
      const gate = new Promise<void>(resolve => { unblock = resolve; });
      const started = new Promise<void>(resolve => { requested = resolve; });
      let account = 'owner-a';
      let exportHeaders: Record<string, string> | undefined;
      await page.addInitScript(() => {
        const original = URL.createObjectURL;
        (window as Window & { exportBlobs?: number }).exportBlobs = 0;
        URL.createObjectURL = blob => {
          (window as Window & { exportBlobs: number }).exportBlobs++;
          return original.call(URL, blob);
        };
      });
      await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
      await page.route('**/api/auth/me', route => outcome === 'expired-auth' ? route.fulfill({ status: 401, json: {} }) : route.fulfill({ json: { authenticated: true, userId: account } }));
      await page.route('**/api/my/notifications', route => route.fulfill({ json: { notifications: [] } }));
      await page.route('**' + path, route => route.fulfill({ contentType: 'text/html', body: view === 'my' ? privateIndexPage(true, true, false, 'Owner', 'owner-a') : view === 'contacts' ? privateContactsPage(false, undefined, true, true, undefined, false, 'owner-a') : privateContactTrashPage(false, 'owner-a') }));
      await page.route('**/api/my/contacts**', async route => {
        const request = route.request();
        const apiPath = new URL(request.url()).pathname;
        if (apiPath.endsWith('/export.csv')) {
          exportHeaders = request.headers();
          requested();
          if (outcome === 'switched-response' || outcome === 'switched-auth') await gate;
          if (outcome === 'switched-request') await route.fulfill({ status: 409, json: { error: { code: 'IDENTITY_CHANGED' } } });
          else if (outcome === 'failure') await route.fulfill({ status: 503, json: { error: { message: 'Unavailable' } } });
          else await route.fulfill({ contentType: 'text/csv', body: 'Unique Name\nPrivate Alice\n' });
        } else if (apiPath.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
        else if (apiPath.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
        else if (apiPath.endsWith('/trash')) await route.fulfill({ json: { contacts: [], listRevision: 1 } });
        else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [] } });
      });
      await page.goto(path);
      if (view === 'contacts') await expect(page.locator('#contacts-status')).toContainText('0 contacts');
      if (view === 'trash') await expect(page.locator('#trash-status')).toContainText('0 contacts');
      const downloadPromise = outcome === 'success' ? page.waitForEvent('download') : null;
      await page.locator('#contacts-export').click();
      await started;
      expect(exportHeaders).toMatchObject({ 'x-contacts-owner': 'owner-a', 'x-contacts-list': 'list-a' });
      if (outcome === 'switched-response') {
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner-b' } })));
        unblock();
      } else if (outcome === 'switched-auth') {
        account = 'owner-b';
        unblock();
      }
      if (downloadPromise) {
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe('contacts.csv');
        const stream = await download.createReadStream();
        let contents = '';
        for await (const chunk of stream!) contents += chunk.toString();
        expect(contents).toContain('Private Alice');
        await expect(page.locator('#export-status')).toBeEmpty();
      } else if (outcome === 'failure') {
        await expect(page.locator('#export-status')).toContainText('Could not export Contacts');
      } else {
        await expect(page.locator('main')).toContainText('privacy');
      }
      if (!downloadPromise) expect(await page.evaluate(() => (window as Window & { exportBlobs: number }).exportBlobs)).toBe(0);
    });
  }
}

test('discards an initial response after the account changes while loading', async ({ page }) => {
  let unblock!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/my/contacts**', async route => {
    expect(route.request().headers()['x-contacts-owner']).toBe('owner-a');
    requested();
    await gate;
    await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Private Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await started;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner-b' } })));
  unblock();
  await expect(page.locator('#contacts-status')).toContainText('privacy');
  await expect(page.locator('main')).not.toContainText('Private Alice');
  await expect(page.locator('main input, main textarea')).toHaveCount(0);
});

test('checks the account on focus while initial loading is pending', async ({ page }) => {
  let unblock!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-b' } }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/my/contacts**', async route => {
    requested();
    await gate;
    await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Private Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await started;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('#contacts-status')).toContainText('privacy');
  unblock();
  await expect(page.locator('main')).not.toContainText('Private Alice');
});

test('quarantines a draft when the server rejects an account-switched write', async ({ page }) => {
  let writeHeaders: Record<string, string> | undefined;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/contact') && request.method() === 'POST') {
      writeHeaders = request.headers();
      await route.fulfill({ status: 409, json: { error: { code: 'IDENTITY_CHANGED' } } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await expect(page.locator('#contacts-status')).toContainText('0 contacts');
  await page.locator('#contact-create-form input[name="uniqueName"]').fill('Sensitive draft');
  await page.getByRole('button', { name: 'Add contact', exact: true }).click();
  await expect(page.locator('#contacts-status')).toContainText('privacy');
  await expect(page.locator('main input, main textarea')).toHaveCount(0);
  expect(writeHeaders).toMatchObject({ 'x-contacts-owner': 'owner-a', 'x-contacts-list': 'list-a' });
});

test('initializes a new list with the page owner identity', async ({ page }) => {
  let initialized = false;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    expect(request.headers()['x-contacts-owner']).toBe('owner-a');
    if (path === '/api/my/contacts' && request.method() === 'POST') { initialized = true; await route.fulfill({ json: { id: 'list-a', listRevision: 0 } }); }
    else if (!initialized) await route.fulfill({ status: 404, json: {} });
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 0 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 0, contacts: [], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await expect(page.locator('#contacts-status')).toContainText('0 contacts');
  await page.locator('#contact-create-form input[name="uniqueName"]').fill('Sensitive draft');
  initialized = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('main')).toContainText('Contacts access has changed');
  await expect(page.locator('#contact-create-form')).toHaveCount(0);
  await page.getByRole('button', { name: /retry account/i }).click();
  await expect(page.locator('main')).toContainText('Contacts access has changed');
  initialized = true;
  await page.getByRole('button', { name: /retry account/i }).click();
  await expect(page.locator('#contact-create-form input[name="uniqueName"]')).toHaveValue('Sensitive draft');
});

for (const view of ['groups', 'trash'] as const) {
  for (const releaseBeforeRestore of [true, false]) {
    test(`retries interrupted initial ${view} read when the stale response settles ${releaseBeforeRestore ? 'before' : 'after'} identity restore`, async ({ page }) => {
      await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
      let release!: () => void;
      let requested!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      const started = new Promise<void>(resolve => { requested = resolve; });
      let account = 'owner-b';
      let reads = 0;
      let firstRequest: import('@playwright/test').Request;
      const path = view === 'groups' ? '/my/contact-groups/' : '/my/contacts/trash/';
      await page.route('**' + path, route => route.fulfill({ contentType: 'text/html', body: view === 'groups' ? privateContactGroupsPage(true, 'owner-a') : privateContactTrashPage(true, 'owner-a') }));
      await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: account } }));
      await page.route('**/api/my/contacts**', async route => {
        const request = route.request();
        expect(request.headers()['x-contacts-owner']).toBe('owner-a');
        if (new URL(request.url()).pathname.endsWith('/revision')) {
          await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
          return;
        }
        const read = ++reads;
        if (read === 1) { firstRequest = request; requested(); await gate; }
        const name = read === 1 ? 'Stale private item' : 'Current private item';
        await route.fulfill({ json: view === 'groups'
          ? { id: 'list-a', listRevision: 1, contacts: [], groups: [{ id: 'g', groupName: name }] }
          : { listRevision: 1, contacts: [{ id: 'a', uniqueName: name, deletedAt: Date.now() }] } });
      });
      await page.goto(path);
      await started;
      if (view === 'groups') await page.locator('#group-create-form input').fill('Create draft');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(page.locator('main')).toContainText('different account');
      const staleResponse = page.waitForResponse(response => response.request() === firstRequest);
      if (releaseBeforeRestore) { release(); await staleResponse; }
      expect(reads).toBe(1);
      account = 'owner-a';
      await page.getByRole('button', { name: /retry account/i }).click();
      const input = view === 'groups' ? page.locator('.group-row input') : page.locator('.restore-controls input');
      await expect(input).toHaveValue('Current private item');
      if (view === 'groups') await expect(page.locator('#group-create-form input')).toHaveValue('Create draft');
      await input.fill('Sensitive draft');
      if (!releaseBeforeRestore) { release(); await staleResponse; }
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(input).toHaveValue('Sensitive draft');
      await expect(page.locator('main')).not.toContainText('Stale private item');
      expect(reads).toBe(2);
    });
  }
}

for (const view of ['groups', 'trash'] as const) {
  test(`quarantines ${view} on auth change during a delayed read`, async ({ page }) => {
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    let unblock!: () => void;
    let requested!: () => void;
    const gate = new Promise<void>(resolve => { unblock = resolve; });
    const started = new Promise<void>(resolve => { requested = resolve; });
    const path = view === 'groups' ? '/my/contact-groups/' : '/my/contacts/trash/';
    await page.route('**' + path, route => route.fulfill({ contentType: 'text/html', body: view === 'groups' ? privateContactGroupsPage(true, 'owner-a') : privateContactTrashPage(true, 'owner-a') }));
    await page.route('**/api/my/contacts**', async route => {
      expect(route.request().headers()['x-contacts-owner']).toBe('owner-a');
      if (new URL(route.request().url()).pathname.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
      else {
        requested(); await gate;
        await route.fulfill({ json: view === 'groups' ? { id: 'list-a', listRevision: 1, contacts: [], groups: [{ id: 'g', groupName: 'Private group' }] } : { listRevision: 1, contacts: [{ id: 'a', uniqueName: 'Private contact', deletedAt: Date.now() }] } });
      }
    });
    await page.goto(path);
    await started;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: false } })));
    unblock();
    await expect(page.locator('main')).toContainText('privacy');
    await expect(page.locator('main')).not.toContainText('Private group');
    await expect(page.locator('main')).not.toContainText('Private contact');
  });
}

for (const auth of [{ authenticated: false }, { authenticated: true, userId: 'owner-b' }]) {
  test(`quarantines the editor and releases its lease on ${auth.authenticated ? 'account switch' : 'signout'}`, async ({ page }) => {
    const contact = { id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] };
    const releases: { owner: string | undefined; list: string | undefined; body: unknown }[] = [];
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/reservation') && request.method() === 'DELETE') {
        releases.push({ owner: request.headers()['x-contacts-owner'], list: request.headers()['x-contacts-list'], body: request.postDataJSON() });
        await route.fulfill({ json: {} });
      } else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease-a', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [contact], groups: [] } });
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await page.locator('.contact-edit-form').getByLabel('Unique Name').fill('Sensitive draft');
    await page.evaluate(detail => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail })), auth);
    await expect(page.locator('#contacts-status')).toContainText('privacy');
    await expect(page.locator('main input, main textarea')).toHaveCount(0);
    await expect.poll(() => releases.length).toBe(1);
    expect(releases[0]).toMatchObject({ owner: 'owner-a', list: 'list-a', body: { leaseId: 'lease-a' } });
  });
}

test('releases a reservation acquired after quarantine while the editor is opening', async ({ page }) => {
  let unblock!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  let released = false;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation') && request.method() === 'POST') { requested(); await gate; await route.fulfill({ json: { leaseId: 'late-lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } }); }
    else if (path.endsWith('/reservation') && request.method() === 'DELETE') { released = request.headers()['x-contacts-list'] === 'list-a' && request.postDataJSON().leaseId === 'late-lease'; await route.fulfill({ json: {} }); }
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await started;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: false } })));
  unblock();
  await expect.poll(() => released).toBe(true);
  await expect(page.locator('main')).not.toContainText('Alice');
});

for (const outcome of ['account', 'unauthorized', 'forbidden', 'missing'] as const) {
  for (const draft of ['create', 'editor'] as const) {
    test(`quarantines ${draft} drafts on ${outcome}`, async ({ page }) => {
      const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: 'Private detail', revision: 0, groupIds: [], friendIds: [] };
      let switched = false;
      await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
      await page.route('**/api/my/contacts**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/revision')) {
          if (switched && outcome !== 'account') await route.fulfill({ status: outcome === 'unauthorized' ? 401 : outcome === 'forbidden' ? 403 : 404, json: {} });
          else await route.fulfill({ json: { id: switched ? 'other-list' : 'list', listRevision: 1 } });
        } else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
        else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: 'Private note', isPrivate: true }] } } });
        else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
        else await route.fulfill({ status: 404, json: {} });
      });
      await page.goto('/my/contacts/');
      await page.getByRole('button', { name: 'Alice', exact: true }).click();
      if (draft === 'editor') {
        await page.getByRole('button', { name: 'Edit contact' }).click();
        await page.locator('.contact-edit-form').getByLabel('Unique Name').fill('Sensitive draft');
      } else await page.locator('#contact-create-form input[name="uniqueName"]').fill('Sensitive draft');
      if (draft === 'create' && outcome === 'account') {
        await page.evaluate(() => {
          window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner' } }));
          const scope = document.querySelector<HTMLInputElement>('input[name="ws-search-scope"][value="contacts"]')!;
          scope.checked = true;
          scope.dispatchEvent(new Event('change', { bubbles: true }));
          const input = document.querySelector<HTMLInputElement>('#ws-search-input')!;
          input.value = 'Private';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await expect(page.locator('#ws-search-results')).toContainText('Alice');
      }
      switched = true;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(page.locator('#contacts-status')).toContainText('privacy');
      await expect(page.locator('main')).not.toContainText('Alice');
      await expect(page.locator('main')).not.toContainText('Private');
      await expect(page.locator('main input, main textarea, #contact-popover-notes')).toHaveCount(0);
      if (draft === 'create' && outcome === 'account') {
        await expect(page.locator('#ws-search-input')).toHaveValue('');
        await expect(page.locator('#ws-search-results')).not.toContainText('Alice');
      }
    });
  }
}

test('does not apply an old refresh after the account changes during a delayed notes read', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let revision = 1;
  let switched = false;
  let noteReads = 0;
  let unblock!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: switched ? 'other-list' : 'list', listRevision: revision } });
    else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: revision, contacts: [{ ...contact, uniqueName: revision === 1 ? 'Alice' : 'Stale Alice' }], groups: [] } });
    else if (path.endsWith('/notes')) {
      if (++noteReads === 2) { requested(); await gate; }
      await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: 'Private note', isPrivate: false }] } } });
    } else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
  revision = 2;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await started;
  switched = true;
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')); });
  unblock();
  await expect(page.locator('#contacts-status')).toContainText('privacy');
  await expect(page.locator('main')).not.toContainText('Alice');
});

test('quarantines when the list disappears while opening the editor', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: 'Private detail', revision: 0, groupIds: [], friendIds: [] };
  let noteReads = 0;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
    else if (path.endsWith('/notes')) await route.fulfill(++noteReads === 1 ? { json: { byTarget: {} } } : { status: 404, json: {} });
    else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await expect(page.locator('#contacts-status')).toContainText('privacy');
  await expect(page.locator('main')).not.toContainText('Alice');
  await expect(page.locator('main')).not.toContainText('Private detail');
});

test('refreshes after a draft clears and keeps a read-only popover open with an unavailable reference', async ({ page }) => {
  const missing = '22222222-2222-4222-8222-222222222222';
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: `See [missing](#contact-${missing})`, revision: 0, groupIds: [], friendIds: [] };
  let revision = 1;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: revision } });
    else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: revision, contacts: [contact], groups: [] } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: revision === 1 ? 'Old note' : 'New note ' + revision, isPrivate: false }] } } });
    else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(page.getByRole('button', { name: '@Unavailable contact' })).toBeDisabled();
  const draft = page.locator('#contact-create-form input[name="uniqueName"]');
  await draft.fill('Draft');
  revision = 2;
  const checked = page.waitForResponse(response => response.url().endsWith('/revision'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await checked;
  await expect(page.getByText('Old note')).toBeVisible();
  await draft.fill('');
  await expect(page.getByText('New note 2', { exact: true })).toBeVisible();
  await expect(page.locator('#contact-popover-alice')).toBeVisible();
  const close = page.locator('#contact-popover-alice').getByRole('button', { name: 'Close', exact: true });
  await close.focus();
  revision = 3;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('New note 3', { exact: true })).toBeVisible();
  await expect(close).toBeFocused();
});

test('retries a failed in-flight check after a draft is cleared', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let revision = 1;
  let delayRevision = false;
  let unblock!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) {
      if (delayRevision) { delayRevision = false; requested(); await gate; await route.fulfill({ status: 503, json: {} }); }
      else await route.fulfill({ json: { id: 'list', listRevision: revision } });
    } else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: revision, contacts: [{ ...contact, uniqueName: revision === 1 ? 'Alice' : 'Alicia' }], groups: [] } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
  revision = 2;
  delayRevision = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await started;
  const draft = page.locator('#contact-create-form input[name="uniqueName"]');
  await draft.fill('Draft');
  const failed = page.waitForResponse(response => response.url().endsWith('/revision') && response.status() === 503);
  unblock();
  await failed;
  await draft.fill('');
  await expect(page.getByRole('button', { name: 'Alicia', exact: true })).toBeVisible();
});

test('initial load confirms the snapshot and current notes at the same revision', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let revision = 1;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, { byTarget: { alice: [{ id: 'old', body: 'Stale embedded note', isPrivate: false, createdAt: 0, updatedAt: 0 }] } }) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: revision } });
    else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: revision, contacts: [contact], groups: [] } });
    else if (path.endsWith('/notes')) { revision = 2; await route.fulfill({ json: { byTarget: { alice: [{ id: 'new', body: 'Current note', isPrivate: false }] } } }); }
    else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(page.getByText('Current note')).toBeVisible();
  await expect(page.getByText('Stale embedded note')).toHaveCount(0);
});

test('revalidates ordinary contacts and refreshes changed snapshots with notes', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let revision = 1;
  const requests: string[] = [];
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === '/api/my/contacts/revision') await route.fulfill({ json: { id: 'list', listRevision: revision } });
    else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: revision, contacts: [{ ...contact, uniqueName: revision === 1 ? 'Alice' : 'Alicia' }], groups: [] } });
    else if (path === '/api/my/contacts/notes') await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: 'Fresh note', isPrivate: false }] } } });
    else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
  const initialRevisions = requests.filter(path => path.endsWith('/revision')).length;
  const initialSnapshots = requests.filter(path => path === '/api/my/contacts').length;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => requests.filter(path => path.endsWith('/revision')).length).toBe(initialRevisions + 1);
  expect(requests.filter(path => path === '/api/my/contacts').length).toBe(initialSnapshots);
  revision = 2;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByRole('button', { name: 'Alicia', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Alicia', exact: true }).click();
  await expect(page.getByText('Fresh note')).toBeVisible();
  expect(requests.filter(path => path.endsWith('/revision')).length).toBe(initialRevisions + 4);
});

for (const draft of ['create', 'friend', 'group', 'add', 'import'] as const) {
  test(`skips ordinary revalidation while the ${draft} form is dirty`, async ({ page }) => {
    const contacts = ['Alice', 'Bob'].map(name => ({ id: name.toLowerCase(), uniqueName: name, casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] }));
    let revisionRequests = 0;
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
    await page.route('**/api/my/contacts**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/revision')) { revisionRequests += 1; await route.fulfill({ json: { id: 'list', listRevision: 1 } }); }
      else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: 1, contacts, groups: [{ id: 'choir', groupName: 'Choir' }] } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      else await route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/my/contacts/');
    await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
    const popover = page.locator('#contact-popover-alice');
    if (draft !== 'create' && draft !== 'import') await page.getByRole('button', { name: 'Alice', exact: true }).click();
    if (draft === 'friend' || draft === 'group' || draft === 'add') await popover.getByRole('button', { name: 'Edit contact' }).click();
    const field = draft === 'create' ? page.locator('#contact-create-form input[name="uniqueName"]')
      : draft === 'friend' ? popover.getByRole('checkbox', { name: 'Bob' })
      : draft === 'group' ? popover.getByRole('checkbox', { name: 'Choir' })
      : draft === 'add' ? popover.getByLabel('Add a name-only friend')
      : page.locator('#contact-import-source');
    if (draft === 'friend' || draft === 'group') await field.check();
    else await field.fill('Unsaved draft');
    const before = revisionRequests;
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange')); });
    await expect.poll(() => revisionRequests).toBeGreaterThan(before);
    if (draft === 'friend' || draft === 'group') await expect(field).toBeChecked();
    else await expect(field).toHaveValue('Unsaved draft');
    if (draft === 'friend' || draft === 'group' || draft === 'add') {
      page.once('dialog', dialog => dialog.accept());
      await popover.getByRole('button', { name: 'Cancel' }).click();
    }
    else await field.fill('');
    await expect.poll(() => revisionRequests).toBeGreaterThan(before + 1);
  });
}

test('preserves active editors instead of revalidating the ordinary view', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let revisionRequests = 0;
  let renewals = 0;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) { revisionRequests += 1; await route.fulfill({ json: { id: 'list', listRevision: 1 } }); }
    else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else if (path.endsWith('/reservation')) {
      if (route.request().method() === 'PUT') renewals += 1;
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    } else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  const editor = page.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('Editor draft');
  const before = renewals;
  const revisionsBefore = revisionRequests;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => renewals).toBeGreaterThan(before);
  await expect.poll(() => revisionRequests).toBeGreaterThan(revisionsBefore);
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Editor draft');
});

test('discards an in-flight refresh when a draft appears and coalesces resume events', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let revision = 1;
  let revisionRequests = 0;
  let snapshotRequests = 0;
  let releaseSnapshot!: () => void;
  const snapshotGate = new Promise<void>(resolve => { releaseSnapshot = resolve; });
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) { revisionRequests += 1; await route.fulfill({ json: { id: 'list', listRevision: revision } }); }
    else if (path === '/api/my/contacts') {
      snapshotRequests += 1;
      if (snapshotRequests === 3) await snapshotGate;
      await route.fulfill({ json: { id: 'list', listRevision: revision, contacts: [{ ...contact, uniqueName: revision === 1 ? 'Alice' : 'Alicia' }], groups: [] } });
    } else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
  revision = 2;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => snapshotRequests).toBe(3);
  await page.evaluate(() => { window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange')); });
  const draft = page.locator('#contact-create-form input[name="uniqueName"]');
  await draft.fill('Draft while loading');
  const delayedResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/my/contacts');
  releaseSnapshot();
  await delayedResponse;
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)));
  await expect(draft).toHaveValue('Draft while loading');
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
  await draft.fill('');
  await expect(page.getByRole('button', { name: 'Alicia', exact: true })).toBeVisible();
  expect(revisionRequests).toBeLessThanOrEqual(9);
});

test('rejects mismatched revisions and authorization failures without applying partial data', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let mode: 'initial' | 'mismatch' | 'unauthorized-notes' = 'initial';
  let mismatchRevisions = 0;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) {
      const current = mode === 'initial' ? 1 : mode === 'mismatch' && ++mismatchRevisions > 1 && mismatchRevisions % 2 === 1 ? 3 : 2;
      await route.fulfill({ json: { id: 'list', listRevision: current } });
    } else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: mode === 'initial' ? 1 : 2, contacts: [{ ...contact, uniqueName: mode === 'initial' ? 'Alice' : 'Alicia' }], groups: [] } });
    else if (path.endsWith('/notes')) {
      if (mode === 'unauthorized-notes') await route.fulfill({ status: 401, json: {} });
      else await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: mode === 'initial' ? 'Old note' : 'New note', isPrivate: false }] } } });
    }
    else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
  mode = 'mismatch';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#contacts-status')).toContainText('changed while loading');
  expect(mismatchRevisions).toBe(7);
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(page.getByText('Old note', { exact: true })).toBeVisible();
  mode = 'unauthorized-notes';
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#contacts-status')).toContainText('privacy');
  await expect(page.getByText('Old note', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toHaveCount(0);
});

async function setupFriendEditor(page: Page, ownerId = '') {
  const contacts = ['Alice', 'Bob', 'Carol'].map(name => ({
    id: name.toLowerCase(), uniqueName: name, revision: 3,
    groupIds: name === 'Alice' ? ['group'] : [], friendIds: name === 'Alice' ? ['bob'] : []
  }));
  const state: { puts: Record<string, unknown>[]; releases: string[]; status: number; code: string; message: string; fieldErrors?: Record<string, string> } = {
    puts: [], releases: [], status: 200, code: '', message: ''
  };
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, ownerId) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) {
      if (request.method() === 'DELETE') state.releases.push(request.postDataJSON().leaseId);
      await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    }
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 7 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: 'Original note', isPrivate: false }] } } });
    else if (path === '/api/my/contacts/contact/alice' && request.method() === 'PUT') {
      state.puts.push(request.postDataJSON());
      await route.fulfill({ status: state.status, json: state.status === 200 ? {} : { error: { code: state.code, message: state.message }, fieldErrors: state.fieldErrors } });
    } else if (path === '/api/my/contacts' && request.method() === 'GET') {
      await route.fulfill({ json: { id: 'list', listRevision: 7, contacts, groups: [{ id: 'group', groupName: 'Choir' }, { id: 'family', groupName: 'Family' }] } });
    } else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  return state;
}

test('unified editor cancel discards group and friend changes', async ({ page }) => {
  const state = await setupFriendEditor(page);
  const popover = page.locator('#contact-popover-alice');
  const editor = popover.locator('.contact-edit-form');
  const groups = popover.getByText('Groups: Choir', { exact: true });
  await expect(groups).toBeVisible();
  await expect(editor).toBeHidden();
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await expect(editor).toBeVisible();
  await expect(groups).toBeHidden();
  await expect(popover.getByText('Original note', { exact: true })).toBeHidden();
  await editor.getByLabel('Unique Name').fill('Draft Alice');
  await editor.getByRole('checkbox', { name: 'Choir' }).uncheck();
  await editor.getByRole('checkbox', { name: 'Family' }).check();
  await editor.getByRole('checkbox', { name: 'Bob' }).uncheck();
  await editor.getByRole('checkbox', { name: 'Carol' }).check();
  await editor.getByLabel('Add a name-only friend').fill('Dana');
  await editor.getByRole('button', { name: 'Add friend' }).click();
  page.once('dialog', dialog => dialog.accept());
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
  expect(state.puts).toEqual([]);
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.locator('#contact-popover-alice').getByRole('button', { name: 'Edit contact' }).click();
  await expect(page.locator('#contact-popover-alice').getByLabel('Unique Name')).toHaveValue('Alice');
  await expect(page.locator('#contact-popover-alice').getByRole('checkbox', { name: 'Bob' })).toBeChecked();
  await expect(page.locator('#contact-popover-alice').getByRole('checkbox', { name: 'Carol' })).not.toBeChecked();
  await expect(editor.getByRole('checkbox', { name: 'Choir' })).toBeChecked();
  await expect(editor.getByRole('checkbox', { name: 'Family' })).not.toBeChecked();
  await expect(editor.getByRole('button', { name: 'Remove Dana' })).toHaveCount(0);
});

test('editor Close confirms discarding and preserves a declined draft', async ({ page }) => {
  const state = await setupFriendEditor(page);
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Draft Alice');
  let confirmed = false;
  page.once('dialog', async dialog => { confirmed = true; await dialog.dismiss(); });
  await popover.getByRole('button', { name: 'Close', exact: true }).click();
  expect(confirmed).toBe(true);
  await expect(popover).toBeVisible();
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  expect(state.releases).toEqual([]);
  page.once('dialog', dialog => dialog.accept());
  await popover.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(popover).toBeHidden();
  await expect.poll(() => state.releases).toEqual(['lease']);
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.locator('#contact-popover-alice').getByRole('button', { name: 'Edit contact' }).click();
  await expect(page.locator('#contact-popover-alice').getByLabel('Unique Name')).toHaveValue('Alice');
});

test('manual popovers dismiss outside or with Escape and switch through references', async ({ page }) => {
  await setupFriendEditor(page);
  const alice = page.locator('#contact-popover-alice');
  const bob = page.locator('#contact-popover-bob');
  await alice.getByRole('button', { name: 'Bob', exact: true }).click();
  await expect(alice).toBeHidden();
  await expect(bob).toBeVisible();
  await bob.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(bob).toBeHidden();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.locator('#contacts-search').click();
  await expect(alice).toBeHidden();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.locator('#contact-bob').getByRole('button', { name: 'Bob', exact: true }).click();
  await expect(alice).toBeHidden();
  await expect(bob).toBeVisible();
  await expect(page.locator('.contact-popover:popover-open')).toHaveCount(1);
});

test('Escape restores the contact trigger without stealing focus from a newly opened contact', async ({ page }) => {
  await setupFriendEditor(page);
  const alice = page.locator('#contact-popover-alice');
  const aliceTrigger = page.locator('#contact-alice .contact-trigger');
  await alice.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(alice).toBeHidden();
  await expect(aliceTrigger).toBeFocused();

  await aliceTrigger.click();
  await alice.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.evaluate(() => document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      (document.querySelector('#contact-bob .contact-trigger') as HTMLButtonElement).click();
      (document.querySelector('#contact-popover-bob .contact-popover-close') as HTMLButtonElement).focus();
    }
  }, { once: true }));
  await page.keyboard.press('Escape');
  await expect(page.locator('#contact-popover-bob')).toBeVisible();
  await expect(page.locator('#contact-popover-bob .contact-popover-close')).toBeFocused();
});

for (const closeMethod of ['Cancel', 'Close'] as const) for (const draft of [false, true]) {
  test(`delayed release after editor ${closeMethod} preserves a newly opened ${draft ? 'draft' : 'popover'}`, async ({ page }) => {
    await setupFriendEditor(page);
    let release!: () => void;
    let requested!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { requested = resolve; });
    await page.route('**/api/my/contacts/contact/alice/reservation', async route => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      requested();
      await gate;
      await route.fulfill({ json: {} });
    });
    const alice = page.locator('#contact-popover-alice');
    await alice.getByRole('button', { name: 'Edit contact' }).click();
    await alice.getByRole('button', { name: closeMethod, exact: true }).click();
    await started;
    try {
      await page.locator('#contact-bob .contact-trigger').click();
      const bob = page.locator('#contact-popover-bob');
      if (draft) {
        await bob.getByRole('button', { name: 'Edit contact' }).click();
        await bob.getByLabel('Unique Name').fill('Bob draft');
      }
      const response = page.waitForResponse(response => response.url().endsWith('/contact/alice/reservation') && response.request().method() === 'DELETE');
      release();
      await response;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await expect(bob).toBeVisible();
      if (draft) {
        await expect(bob.getByLabel('Unique Name')).toHaveValue('Bob draft');
        await expect(bob.locator('.contact-edit-form')).toBeVisible();
      }
    } finally { release(); }
  });
}

test('note references switch manual popovers and modal Escape stays with the modal', async ({ page }) => {
  const bobId = '22222222-2222-4222-8222-222222222222';
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [
      { id: 'alice', uniqueName: 'Alice', revision: 1, groupIds: [], friendIds: [], otherNotes: `See [Bob](#contact-${bobId})` },
      { id: bobId, uniqueName: 'Bob', revision: 1, groupIds: [], friendIds: [] }
    ], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: '@Bob' }).click();
  const bob = page.locator('#contact-popover-' + bobId);
  await expect(bob).toBeVisible();
  await expect(page.locator('.contact-popover:popover-open')).toHaveCount(1);
  await page.evaluate(() => {
    const modal = document.createElement('dialog');
    modal.id = 'test-modal';
    modal.textContent = 'Confirmation';
    document.body.append(modal);
    modal.showModal();
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('#test-modal')).toBeHidden();
  await expect(bob).toBeVisible();
});

test('real shell focus verification immediately shields and restores an editor popover', async ({ page }) => {
  let gateAuth = false;
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const requested = new Promise<void>(resolve => { started = resolve; });
  await page.addInitScript(() => {
    (window as any).authEvents = [];
    window.addEventListener('servewell-auth-changed', event => (window as any).authEvents.push((event as CustomEvent).detail));
  });
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', async route => {
    if (gateAuth) { started(); await gate; }
    await route.fulfill({ json: { authenticated: true, userId: 'owner-a', roles: ['ambassador'] } });
  });
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 1, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Private Alice', revision: 1, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await expect.poll(() => page.evaluate(() => (window as any).authEvents.some((event: any) => event.status === 'confirmed' && event.userId === 'owner-a'))).toBe(true);
  await page.getByRole('button', { name: 'Private Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Sensitive draft');
  gateAuth = true;
  const hiddenImmediately = await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    return !document.querySelector('main .contact-popover') && !document.querySelector('main')!.textContent!.includes('Private Alice');
  });
  expect(hiddenImmediately).toBe(true);
  await requested;
  await expect(page.locator('main')).not.toContainText('Sensitive draft');
  gateAuth = false;
  release();
  await expect(popover).toBeVisible();
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Sensitive draft');
});

test('Close during reservation acquisition releases the late lease without disturbing another editor', async ({ page }) => {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const requested = new Promise<void>(resolve => { started = resolve; });
  const released: string[] = [];
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation') && request.method() === 'POST') {
      if (path.includes('/alice/')) { started(); await gate; }
      await route.fulfill({ json: { leaseId: path.includes('/alice/') ? 'alice-lease' : 'bob-lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    } else if (path.endsWith('/reservation') && request.method() === 'DELETE') {
      released.push(request.postDataJSON().leaseId);
      await route.fulfill({ json: {} });
    } else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'bob-lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 7 } });
    else await route.fulfill({ json: { id: 'list', listRevision: 7, contacts: ['Alice', 'Bob'].map(name => ({ id: name.toLowerCase(), uniqueName: name, revision: 3, groupIds: [], friendIds: [] })), groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await requested;
  await page.locator('#contact-popover-alice').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Bob', exact: true }).click();
  const bob = page.locator('#contact-popover-bob');
  await bob.getByRole('button', { name: 'Edit contact' }).click();
  await bob.getByLabel('Unique Name').fill('Bob draft');
  release();
  await expect.poll(() => released).toContain('alice-lease');
  await page.locator('#contacts-search').click();
  await expect(bob).toBeVisible();
  await expect(bob.getByLabel('Unique Name')).toHaveValue('Bob draft');
  page.once('dialog', dialog => dialog.accept());
  await bob.getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => released).toContain('bob-lease');
});

for (const outcome of ['released', 'release failed', 'POST failed', 'account switch'] as const) {
test(`same-contact reopen waits for canceled reservation POST and delayed cleanup (${outcome})`, async ({ page }) => {
  let releasePost!: () => void;
  let releaseCleanup!: () => void;
  let postStarted!: () => void;
  let cleanupStarted!: () => void;
  const postGate = new Promise<void>(resolve => { releasePost = resolve; });
  const cleanupGate = new Promise<void>(resolve => { releaseCleanup = resolve; });
  const postWaiting = new Promise<void>(resolve => { postStarted = resolve; });
  const cleanupWaiting = new Promise<void>(resolve => { cleanupStarted = resolve; });
  let alicePosts = 0;
  let aliceReleases = 0;
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => window.addEventListener('unhandledrejection', event => { throw event.reason; }));
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/alice/reservation') && request.method() === 'POST') {
      alicePosts++;
      if (alicePosts === 1) {
        postStarted(); await postGate;
        if (outcome === 'POST failed') { await route.abort('failed'); return; }
      }
      await route.fulfill({ json: { leaseId: 'alice-lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    } else if (path.endsWith('/alice/reservation') && request.method() === 'DELETE') {
      aliceReleases++; cleanupStarted(); await cleanupGate;
      if (outcome === 'release failed') await route.abort('failed');
      else await route.fulfill({ json: {} });
    } else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'bob-lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 7 } });
    else await route.fulfill({ json: { id: 'list', listRevision: 7, contacts: ['Alice', 'Bob'].map(name => ({ id: name.toLowerCase(), uniqueName: name, revision: 3, groupIds: [], friendIds: [] })), groups: [] } });
  });
  try {
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    let alice = page.locator('#contact-popover-alice');
    await alice.getByRole('button', { name: 'Edit contact' }).click();
    await postWaiting;
    await alice.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Bob', exact: true }).click();
    const bob = page.locator('#contact-popover-bob');
    await bob.getByRole('button', { name: 'Edit contact' }).click();
    await expect(bob.getByLabel('Unique Name')).toBeVisible();
    await bob.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    alice = page.locator('#contact-popover-alice');
    await alice.getByRole('button', { name: 'Edit contact' }).click();
    expect(alicePosts).toBe(1);
    await alice.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    alice = page.locator('#contact-popover-alice');
    await alice.getByRole('button', { name: 'Edit contact' }).click();
    expect(alicePosts).toBe(1);
    if (outcome === 'account switch') {
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner-b' } })));
      await expect(page.locator('#contacts-status')).toContainText('privacy');
      await page.getByRole('button', { name: 'Retry account verification' }).click();
      await alice.getByRole('button', { name: 'Edit contact' }).click();
      expect(alicePosts).toBe(1);
    }
    releasePost();
    if (outcome !== 'POST failed') {
      await cleanupWaiting;
      expect(alicePosts).toBe(1);
      releaseCleanup();
    }
    await expect(alice.getByLabel('Unique Name')).toBeVisible();
    expect(alicePosts).toBe(2);
    expect(aliceReleases).toBe(outcome === 'POST failed' ? 0 : 1);
    await expect(alice.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    expect(errors).toEqual([]);
  } finally { releasePost(); releaseCleanup(); }
});
}

test('unified editor drafts survive close attempts and rerenders', async ({ page }) => {
  const state = await setupFriendEditor(page);
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.evaluate(element => {
    (element as any).transitions = [];
    element.addEventListener('beforetoggle', event => (element as any).transitions.push((event as ToggleEvent).newState));
  });
  const groupInput = popover.getByRole('checkbox', { name: 'Family' });
  await groupInput.check();
  page.once('dialog', dialog => dialog.dismiss());
  await popover.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(popover).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popover).toBeVisible();
  await page.locator('#contacts-search').click();
  await page.locator('#contact-bob').getByRole('button', { name: 'Bob', exact: true }).click();
  await expect(popover).toBeVisible();
  await expect(page.locator('#contact-popover-bob')).toBeHidden();
  await page.evaluate(() => {
    const search = document.querySelector<HTMLInputElement>('#contacts-search')!;
    search.value = 'Alice';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(groupInput).toBeVisible();
  await expect(groupInput).toBeChecked();
  await expect(page.locator('#contacts-status')).toContainText('Save or cancel');
  expect(await popover.evaluate(element => (element as any).transitions)).toEqual([]);
  expect(state.releases).toEqual([]);
});

test('unified editor saves filtered selections and new friends in one contact PUT', async ({ page }) => {
  const state = await setupFriendEditor(page);
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByRole('checkbox', { name: 'Choir' }).uncheck();
  await popover.getByRole('checkbox', { name: 'Family' }).check();
  await popover.getByRole('checkbox', { name: 'Carol' }).check();
  await popover.getByLabel('Filter available contacts').fill('Carol');
  await expect(popover.getByRole('checkbox', { name: 'Bob' })).toBeHidden();
  await popover.getByLabel('Add a name-only friend').fill(' Dana ');
  await popover.getByRole('button', { name: 'Add friend' }).click();
  await popover.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => state.puts.length).toBe(1);
  expect(state.puts[0]).toMatchObject({ baseRevision: 3, leaseId: 'lease', groupIds: ['family'], friendIds: ['bob', 'carol'], newFriendNames: ['Dana'] });
  await expect(page.locator('#contacts-status')).toHaveText('Contact updated.');
  await expect(popover).toBeHidden();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(page.locator('#contact-popover-alice').getByRole('button', { name: 'Edit contact' })).toBeVisible();
});

test('Enter in the friend filter does not save the contact', async ({ page }) => {
  const state = await setupFriendEditor(page);
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Draft Alice');
  const filter = popover.getByLabel('Filter available contacts');
  await filter.fill('Carol');
  await filter.press('Enter');
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  await expect(popover.getByRole('checkbox', { name: 'Carol' })).toBeVisible();
  expect(state.puts).toEqual([]);
});

test('Enter on a focused friend checkbox never submits while Space toggles it', async ({ page }) => {
  const state = await setupFriendEditor(page);
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Draft Alice');
  const editor = popover.locator('.contact-edit-form');
  await editor.evaluate(form => {
    form.setAttribute('data-submit-count', '0');
    form.addEventListener('submit', () => form.setAttribute('data-submit-count', String(Number(form.getAttribute('data-submit-count')) + 1)));
  });
  const carol = popover.getByRole('checkbox', { name: 'Carol' });
  await carol.focus();
  await expect(carol).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(carol).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(carol).toBeChecked();
  await page.keyboard.press('Enter');
  await expect(carol).toBeChecked();
  await page.keyboard.press('Space');
  await expect(carol).not.toBeChecked();
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  await expect(editor).toHaveAttribute('data-submit-count', '0');
  expect(state.puts).toEqual([]);
});

test('waits for the same contact release before reopening while other contacts remain responsive', async ({ page }) => {
  let unblock!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const releaseStarted = new Promise<void>(resolve => { requested = resolve; });
  const events: string[] = [];
  const leases = new Map<string, string>();
  const saves: Record<string, unknown>[] = [];
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const contacts = ['Alice', 'Bob'].map(name => ({ id: name.toLowerCase(), uniqueName: name, revision: 0, groupIds: [], friendIds: [] }));
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const match = path.match(/\/contact\/([^/]+)\/reservation$/);
    if (match) {
      const id = match[1];
      if (request.method() === 'POST') {
        events.push(id + ':post');
        const leaseId = leases.get(id) || id + '-lease';
        leases.set(id, leaseId);
        await route.fulfill({ json: { leaseId, revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      } else if (request.method() === 'DELETE') {
        events.push(id + ':delete-start');
        if (id === 'alice') { requested(); await gate; }
        if (leases.get(id) === request.postDataJSON().leaseId) leases.delete(id);
        events.push(id + ':delete-end');
        await route.fulfill({ json: {} });
      } else await route.fulfill({ json: { leaseId: leases.get(id), revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    } else if (path === '/api/my/contacts/contact/alice' && request.method() === 'PUT') {
      const body = request.postDataJSON();
      saves.push(body);
      if (leases.get('alice') !== body.leaseId) await route.fulfill({ status: 409, json: { error: { code: 'LEASE_EXPIRED' } } });
      else if (saves.length === 1) await route.fulfill({ status: 409, json: { error: { message: 'Please retry' } } });
      else await route.fulfill({ json: {} });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts, groups: [] } });
  });
  await page.goto('/my/contacts/');
  try {
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await page.locator('.contact-edit-form:visible').getByRole('button', { name: 'Cancel' }).click();
    await releaseStarted;
    await page.getByRole('button', { name: 'Bob', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await expect(page.locator('.contact-edit-form:visible').getByLabel('Unique Name')).toHaveValue('Bob');
    await page.locator('.contact-edit-form:visible').getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await page.waitForTimeout(300);
    expect(events.filter(event => event === 'alice:post')).toHaveLength(1);
  } finally { unblock(); }
  const editor = page.locator('.contact-edit-form:visible');
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Alice');
  expect(events.indexOf('alice:delete-end')).toBeLessThan(events.lastIndexOf('alice:post'));
  await editor.getByLabel('Unique Name').fill('Draft Alice');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Please retry');
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toHaveText('Contact updated.');
  expect(saves).toHaveLength(2);
  expect(saves[1]).toMatchObject({ leaseId: 'alice-lease', fields: { 'contact.unique-name': 'Draft Alice' } });
  expect(errors).toEqual([]);
});

test('cancels a waiting reopen on account switch and recovers after a failed release', async ({ page }) => {
  let unblock!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const releaseStarted = new Promise<void>(resolve => { requested = resolve; });
  const errors: string[] = [];
  let acquisitions = 0;
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => window.addEventListener('unhandledrejection', event => { throw event.reason; }));
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation') && request.method() === 'POST') {
      acquisitions++;
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    } else if (path.endsWith('/reservation') && request.method() === 'DELETE') {
      requested();
      await gate;
      await route.abort('failed');
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  try {
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await page.locator('.contact-edit-form:visible').getByRole('button', { name: 'Cancel' }).click();
    await releaseStarted;
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner-b' } })));
    await expect(page.locator('#contacts-status')).toContainText('privacy');
    await page.getByRole('button', { name: 'Retry account verification' }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    expect(acquisitions).toBe(1);
  } finally { unblock(); }
  const editor = page.locator('.contact-edit-form:visible');
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Alice');
  await editor.getByLabel('Unique Name').fill('Recovered draft');
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Recovered draft');
  expect(acquisitions).toBe(2);
  expect(errors).toEqual([]);
});

test('pending contact save blocks editing and closing and restores drafts after a 409', async ({ page }) => {
  const state = await setupFriendEditor(page);
  let releasePut!: () => void;
  const gate = new Promise<void>(resolve => { releasePut = resolve; });
  const puts: Record<string, unknown>[] = [];
  await page.route('**/api/my/contacts/contact/alice', async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    puts.push(route.request().postDataJSON());
    await gate;
    await route.fulfill({ status: 409, json: { error: { code: 'RESERVED_SAME_USER', message: 'A related contact is being edited in another tab' } } });
  });
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  const editor = popover.locator('.contact-edit-form');
  const name = editor.getByLabel('Unique Name');
  const note = editor.getByLabel('Note', { exact: true });
  const carol = editor.getByRole('checkbox', { name: 'Carol' });
  const cancel = editor.getByRole('button', { name: 'Cancel' });
  const close = popover.getByRole('button', { name: 'Close', exact: true });
  await name.fill('Draft Alice');
  await note.fill('Draft note');
  await carol.check();
  await editor.getByRole('button', { name: 'Save changes' }).click();
  try {
    await expect.poll(() => puts.length).toBe(1);
    await expect(editor).toHaveAttribute('inert', '');
    await expect(close).toBeDisabled();
    for (const control of [name, note, carol, cancel, close]) {
      await control.scrollIntoViewIfNeeded();
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
      if (control === name || control === note) await page.keyboard.type(' changed');
    }
    await expect(editor).toBeVisible();
    await expect(name).toHaveValue('Draft Alice');
    await expect(note).toHaveValue('Draft note');
    await expect(carol).toBeChecked();
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ baseRevision: 3, leaseId: 'lease', fields: { 'contact.unique-name': 'Draft Alice' }, friendIds: ['bob', 'carol'], noteChanges: { upsert: [{ id: 'note', body: 'Draft note', isPrivate: false }] } });
  } finally {
    releasePut();
  }
  await expect(page.locator('#contacts-status')).toContainText('A related contact is being edited in another tab');
  await expect(editor).not.toHaveAttribute('inert', '');
  await expect(close).toBeEnabled();
  await expect(name).toHaveValue('Draft Alice');
  await expect(note).toHaveValue('Draft note');
  await expect(carol).toBeChecked();
  await name.fill('Revised draft');
  await note.fill('Revised note');
  await carol.uncheck();
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  page.once('dialog', dialog => dialog.accept());
  await cancel.click();
  await expect(editor).toBeHidden();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await close.click();
  await expect(popover).toBeHidden();
  expect(puts).toHaveLength(1);
  expect(state.puts).toEqual([]);
});

for (const outcome of ['connection abort', 'server 500'] as const) {
  test(`ambiguous contact save after ${outcome} preserves the draft and blocks writes`, async ({ page }) => {
    await setupFriendEditor(page);
    let committed = false;
    let puts = 0;
    let committedName = '';
    let committedNote = '';
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/my/contacts/contact/alice', async route => {
      if (route.request().method() !== 'PUT') return route.fallback();
      puts += 1;
      const body = route.request().postDataJSON();
      committedName = body.fields['contact.unique-name'];
      committedNote = body.noteChanges.upsert[0].body;
      committed = true;
      await gate;
      if (outcome === 'connection abort') await route.abort('failed');
      else await route.fulfill({ status: 500, json: { error: { message: 'Internal error' } } });
    });
    const popover = page.locator('#contact-popover-alice');
    await popover.getByRole('button', { name: 'Edit contact' }).click();
    const editor = popover.locator('.contact-edit-form');
    await editor.getByLabel('Unique Name').fill('Draft Alice');
    await editor.getByLabel('Note', { exact: true }).fill('Draft note');
    await editor.getByRole('checkbox', { name: 'Carol' }).check();
    await editor.getByRole('button', { name: 'Save changes' }).click();
    try {
      await expect.poll(() => committed).toBe(true);
      await expect(editor).toHaveAttribute('inert', '');
      await expect(popover.getByRole('button', { name: 'Close', exact: true })).toBeDisabled();
    } finally { release(); }
    await expect(editor.getByRole('status')).toContainText('may have been saved');
    await expect(editor.getByRole('status')).toContainText('Copy your draft');
    await expect(editor.getByRole('status')).toContainText('reload');
    await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
    await expect(editor.getByLabel('Note', { exact: true })).toHaveValue('Draft note');
    await expect(editor.getByRole('checkbox', { name: 'Carol' })).toBeChecked();
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(puts).toBe(1);
    expect(committedName).toBe('Draft Alice');
    expect(committedNote).toBe('Draft note');
    await page.route('**/api/my/contacts**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 8 } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: committedNote, isPrivate: false }] } } });
      else await route.fulfill({ json: { id: 'list', listRevision: 8, contacts: [{ id: 'alice', uniqueName: committedName, revision: 4, groupIds: [], friendIds: [] }], groups: [] } });
    });
    page.once('dialog', dialog => dialog.accept());
    await page.reload();
    await expect(page.getByRole('button', { name: 'Draft Alice', exact: true })).toBeVisible();
    await expect(page.locator('#contacts-status')).not.toContainText('Contact updated');
    expect(puts).toBe(1);
  });
}

test('a late reservation renewal cannot replace an ambiguous contact save warning', async ({ page }) => {
  await setupFriendEditor(page);
  let release!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  await page.route('**/api/my/contacts/contact/alice/reservation', async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    requested();
    await gate;
    await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
  });
  await page.route('**/api/my/contacts/contact/alice', route => route.fulfill({ status: 500, json: {} }));
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  const editor = popover.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('Draft Alice');
  const renewed = page.waitForResponse(response => response.url().endsWith('/alice/reservation') && response.request().method() === 'PUT');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  try {
    await started;
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(editor.getByRole('status')).toContainText('may have been saved');
  } finally { release(); }
  await renewed;
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)));
  await expect(editor.getByRole('status')).toContainText('may have been saved');
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

for (const status of [400, 408] as const) {
  test(`contact save HTTP ${status} ${status === 400 ? 'is recoverable despite an unreadable error body' : 'remains uncertain'}`, async ({ page }) => {
    await setupFriendEditor(page);
    await page.route('**/api/my/contacts/contact/alice', route => route.fulfill({ status, body: 'not json' }));
    const popover = page.locator('#contact-popover-alice');
    await popover.getByRole('button', { name: 'Edit contact' }).click();
    const editor = popover.locator('.contact-edit-form');
    await editor.getByLabel('Unique Name').fill('Draft Alice');
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
    if (status === 400) {
      await expect(page.locator('#contacts-status')).toContainText('Could not save contact (error code 400)');
      await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
      await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeEnabled();
    } else {
      await expect(editor.getByRole('status')).toContainText('may have been saved');
      await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
      await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
    }
  });
}

test('preserves the draft when refresh fails after a successful contact save', async ({ page }) => {
  await setupFriendEditor(page);
  let committedName = '';
  let puts = 0;
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  const editor = popover.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('Saved Alice');
  await page.route('**/api/my/contacts/contact/alice', route => {
    puts += 1;
    committedName = route.request().postDataJSON().fields['contact.unique-name'];
    return route.fulfill({ json: {} });
  });
  await page.route('**/api/my/contacts/notes', route => route.fulfill({ status: 500, json: {} }));
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(editor.getByRole('status')).toContainText('may have been saved');
  await expect(editor.getByRole('status')).toContainText('Copy your draft');
  await expect(editor).not.toHaveAttribute('inert', '');
  await expect(popover.getByRole('button', { name: 'Close', exact: true })).toBeDisabled();
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Saved Alice');
  expect(committedName).toBe('Saved Alice');
  expect(puts).toBe(1);
});

test('shields an ambiguous contact save across an account change', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await setupFriendEditor(page, 'owner-a');
  let release!: () => void;
  let requested!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { requested = resolve; });
  let puts = 0;
  await page.route('**/api/my/contacts/contact/alice', async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    puts += 1;
    requested();
    await gate;
    await route.fulfill({ json: {} });
  });
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  const editor = popover.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('Sensitive draft');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  try {
    await started;
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner-b' } })));
    await expect(page.locator('main')).not.toContainText('Sensitive draft');
  } finally { release(); }
  await page.getByRole('button', { name: 'Retry account verification' }).click();
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Sensitive draft');
  await expect(editor.getByRole('status')).toContainText('may have been saved');
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
  expect(puts).toBe(1);
});

test('an ambiguous save requires manual comparison with another tab update after reload', async ({ page }) => {
  await setupFriendEditor(page);
  let puts = 0;
  await page.route('**/api/my/contacts/contact/alice', async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    puts += 1;
    await route.abort('failed');
  });
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  const editor = popover.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('My draft');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(editor.getByRole('status')).toContainText('Another tab may also have updated');
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 8 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 8, contacts: [{ id: 'alice', uniqueName: 'Another tab', revision: 4, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await expect(editor.getByLabel('Unique Name')).toHaveValue('My draft');
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  await expect(page.getByRole('button', { name: 'Another tab', exact: true })).toBeVisible();
  await expect(page.locator('#contacts-status')).not.toContainText('Contact updated');
  expect(puts).toBe(1);
});

for (const canEdit of [true, false]) {
  test(`successful Trash with failed refresh blocks stale ${canEdit ? 'editor' : 'read-only'} actions`, async ({ page }) => {
    let deleted = false;
    let failRefresh = true;
    let deletes = 0;
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(canEdit, undefined, true, true) }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/api/my/contacts/contact/alice' && request.method() === 'DELETE') {
        deletes += 1;
        deleted = true;
        await route.fulfill({ json: {} });
      } else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      else if (deleted && failRefresh && path === '/api/my/contacts') await route.fulfill({ status: 500, json: {} });
      else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: deleted ? 8 : 7 } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else await route.fulfill({ json: { id: 'list', listRevision: deleted ? 8 : 7, contacts: deleted ? [] : [{ id: 'alice', uniqueName: 'Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    const popover = page.locator('#contact-popover-alice');
    if (canEdit) {
      await popover.getByRole('button', { name: 'Edit contact' }).click();
      await popover.getByLabel('Unique Name').fill('Discarded draft');
    }
    await popover.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
    if (canEdit) {
      await expect(popover.getByRole('status')).toContainText('Could not confirm whether the contact was moved');
      await expect(popover.locator('.contact-edit-form')).not.toHaveAttribute('inert', '');
      await expect(popover.getByLabel('Unique Name')).toHaveValue('Discarded draft');
      await expect(popover.getByRole('button', { name: 'Close', exact: true })).toBeDisabled();
      await expect(popover.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    } else {
      await expect(page.locator('#contacts-status')).toContainText('Could not confirm whether the contact was moved');
      await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
    }
    expect(deletes).toBe(1);
    await page.locator('#contacts-search').fill('Alice');
    if (canEdit) await expect(popover.getByLabel('Unique Name')).toHaveValue('Discarded draft');
    failRefresh = false;
    if (canEdit) page.once('dialog', dialog => dialog.accept());
    await page.reload();
    await expect(page.locator('#contacts-status')).toHaveText('0 contacts');
    await expect(page.locator('#contact-alice')).toHaveCount(0);
  });
}

for (const scenario of ['save request', 'save refresh', 'Trash request', 'Trash refresh', 'Trash 500'] as const) {
  test(`bounded ${scenario} preserves the original draft and blocks unsafe retry`, async ({ page }) => {
    await page.addInitScript(() => {
      const original = window.setTimeout;
      window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) =>
        original(handler, delay === 15000 ? 150 : delay, ...args)) as typeof window.setTimeout;
    });
    await setupFriendEditor(page);
    let writes = 0;
    let attempted = false;
    let readsAfterFailure = 0;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const trash = scenario.startsWith('Trash');
    await page.route('**/api/my/contacts/contact/alice', async route => {
      if (route.request().method() !== (trash ? 'DELETE' : 'PUT')) return route.fallback();
      writes += 1;
      attempted = true;
      if (scenario.endsWith('request')) {
        await gate;
        await route.fulfill({ json: {} }).catch(() => {});
      } else if (scenario === 'Trash 500') await route.fulfill({ status: 500, json: { error: { message: 'Internal error' } } });
      else await route.fulfill({ json: {} });
    });
    await page.route('**/api/my/contacts', async route => {
      if (attempted && scenario === 'Trash 500') {
        readsAfterFailure += 1;
        return route.fulfill({ json: { id: 'list', listRevision: 8, contacts: [], groups: [] } });
      }
      if (!attempted || !scenario.endsWith('refresh')) return route.fallback();
      await gate;
      await route.fulfill({ json: { id: 'list', listRevision: 8, contacts: [], groups: [] } }).catch(() => {});
    });
    const popover = page.locator('#contact-popover-alice');
    await popover.getByRole('button', { name: 'Edit contact' }).click();
    const editor = popover.locator('.contact-edit-form');
    await editor.getByLabel('Unique Name').fill('Original unsaved name');
    await editor.getByLabel('Note', { exact: true }).fill('Original unsaved note');
    await editor.getByRole('checkbox', { name: 'Carol' }).check();
    try {
      await editor.getByRole('button', { name: trash ? 'Move to Trash' : 'Save changes' }).click();
      if (trash) await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
      await expect(editor.getByRole('status')).toContainText(trash ? 'Could not confirm whether the contact was moved' : 'may have been saved');
      await expect(editor.getByRole('status')).toContainText('Copy');
      await expect(editor).not.toHaveAttribute('inert', '');
      await expect(editor.getByLabel('Unique Name')).toHaveValue('Original unsaved name');
      await expect(editor.getByLabel('Note', { exact: true })).toHaveValue('Original unsaved note');
      await expect(editor.getByRole('checkbox', { name: 'Carol' })).toBeChecked();
      await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
      await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
      await page.locator('#contacts-search').fill('Alice');
      await expect(editor.getByLabel('Unique Name')).toHaveValue('Original unsaved name');
      if (scenario === 'Trash 500') {
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await expect(editor.getByRole('status')).toContainText('Could not confirm');
        expect(readsAfterFailure).toBe(0);
      }
      expect(writes).toBe(1);
    } finally { release(); }
  });
}

test('hidden shielded editor renews only with its bound owner and list while timers run', async ({ page }) => {
  await page.clock.install();
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await setupFriendEditor(page, 'owner-a');
  const heartbeats: { owner: string | undefined; list: string | undefined; lease: string }[] = [];
  let deny = false;
  await page.route('**/api/my/contacts/contact/alice/reservation', async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    heartbeats.push({ owner: route.request().headers()['x-contacts-owner'], list: route.request().headers()['x-contacts-list'], lease: route.request().postDataJSON().leaseId });
    if (deny) await route.fulfill({ status: 409, json: { error: { code: 'IDENTITY_CHANGED' } } });
    else await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
  });
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Private draft');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('main')).not.toContainText('Private draft');
  await page.clock.fastForward(121000);
  await expect.poll(() => heartbeats.length).toBe(1);
  expect(heartbeats[0]).toEqual({ owner: 'owner-a', list: 'list', lease: 'lease' });
  deny = true;
  await page.clock.fastForward(121000);
  await expect.poll(() => heartbeats.length).toBe(2);
  await page.clock.fastForward(121000);
  expect(heartbeats).toHaveLength(2);
  await expect(page.locator('main')).not.toContainText('Private draft');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Private draft');
  await expect(popover.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

test('keeps a failed heartbeat draft with an expiry countdown and retries on reconnect', async ({ page }) => {
  let heartbeats = 0;
  let fail = true;
  await page.clock.install();
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) {
      if (request.method() === 'PUT') {
        heartbeats++;
        if (fail) { await route.fulfill({ status: 503, json: {} }); return; }
      }
      const now = await page.evaluate(() => Date.now());
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: now + 300000, serverNow: now } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  const editor = page.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('Draft Alice');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(editor.getByRole('status')).toContainText('expires in 300 seconds');
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
  await page.clock.runFor(30000);
  await expect(editor.getByRole('status')).toContainText(/expires in (26[5-9]|27[0-2]) seconds/);
  expect(await editor.evaluate(element => {
    const note = element.querySelector('[role="status"]');
    const button = Array.from(element.querySelectorAll('button')).find(item => item.textContent === 'Retry reservation');
    return !!note && !!button && Boolean(note.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);
  fail = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => heartbeats).toBeGreaterThanOrEqual(2);
  await expect(editor.getByRole('status')).toHaveText('Editing enabled.');
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeEnabled();
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
});

test('preserves the draft when expired reacquisition conflicts or finds a changed revision', async ({ page }) => {
  let unblock!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const waiting = new Promise<void>(resolve => { started = resolve; });
  let acquisitions = 0;
  let revision = 0;
  const releases: string[] = [];
  await page.clock.install();
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) {
      if (request.method() === 'DELETE') { releases.push(request.postDataJSON().leaseId); await route.fulfill({ json: {} }); return; }
      if (request.method() === 'POST' && ++acquisitions === 2) {
        started(); await gate;
        await route.fulfill({ status: 409, json: { error: { message: 'Someone requested their turn.' } } });
        return;
      }
      const now = await page.evaluate(() => Date.now());
      await route.fulfill({ json: { leaseId: 'lease-' + acquisitions, revision, leaseUntil: now + 300000, serverNow: now } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  try {
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    const editor = page.locator('.contact-edit-form');
    await editor.getByLabel('Unique Name').fill('Draft Alice');
    await page.clock.fastForward(301000);
    await waiting;
    const reacquire = editor.getByRole('button', { name: 'Reacquire reservation' });
    await expect(reacquire).toBeDisabled();
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
    unblock();
    await expect(reacquire).toBeEnabled();
    await expect(editor.getByRole('status')).toContainText('Reacquire the reservation');
    await expect(editor.getByRole('status')).not.toContainText('turn');
    expect(await editor.evaluate(element => {
      const note = element.querySelector('[role="status"]');
      const button = Array.from(element.querySelectorAll('button')).find(item => item.textContent === 'Reacquire reservation');
      return !!note && !!button && Boolean(note.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING);
    })).toBe(true);
    revision = 1;
    await reacquire.click();
    await expect(editor.getByRole('status')).toContainText('contact changed');
    await expect.poll(() => releases).toContain('lease-3');
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
    await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
    revision = 0;
    await reacquire.click();
    await expect(editor.getByRole('status')).toHaveText('Editing enabled.');
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeEnabled();
    await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  } finally { unblock(); }
});

test('warns near actual expiry and reacquires an unchanged contact after a long pause', async ({ page }) => {
  let releaseHeartbeat!: () => void;
  let heartbeatStarted!: () => void;
  let heartbeatFinished!: () => void;
  const gate = new Promise<void>(resolve => { releaseHeartbeat = resolve; });
  const waiting = new Promise<void>(resolve => { heartbeatStarted = resolve; });
  const finished = new Promise<void>(resolve => { heartbeatFinished = resolve; });
  let heartbeatPending = false;
  let acquisitions = 0;
  let releases = 0;
  await page.clock.install();
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) {
      if (request.method() === 'POST') acquisitions++;
      if (request.method() === 'DELETE') releases++;
      if (request.method() === 'PUT') {
        heartbeatPending = true;
        heartbeatStarted();
        await gate;
        await route.fulfill({ json: { leaseId: 'stale-lease', revision: 0, leaseUntil: 0 } }).catch(() => {});
        heartbeatFinished();
        return;
      }
      const now = await page.evaluate(() => Date.now());
      await route.fulfill({ json: { leaseId: 'lease-' + acquisitions, revision: 0, leaseUntil: now + 300000, serverNow: now } }).catch(() => {});
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  try {
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    const editor = page.locator('.contact-edit-form');
    await editor.getByLabel('Unique Name').fill('Draft Alice');
    await page.clock.fastForward(245000);
    await waiting;
    await expect(editor.getByRole('status')).toContainText(/expires in 5[0-9] seconds/);
    expect(acquisitions).toBe(1);
    await page.clock.fastForward(60000);
    await expect.poll(() => acquisitions).toBe(2);
    await expect(editor.getByRole('status')).toHaveText('Editing enabled.');
    releaseHeartbeat();
    await finished;
    await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeEnabled();
    expect(releases).toBe(0);
  } finally { releaseHeartbeat(); if (heartbeatPending) await finished; }
});

for (const offset of [-86400000, 86400000]) {
  test(`renews an idle draft when the device clock is ${offset < 0 ? 'behind' : 'ahead'}`, async ({ page }) => {
    let heartbeats = 0;
    await page.clock.install();
    await page.addInitScript(skew => { const now = Date.now; Date.now = () => now() + skew; }, offset);
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/reservation')) {
        if (request.method() === 'PUT') heartbeats++;
        const serverNow = Date.now();
        await route.fulfill({ json: { leaseId: 'lease', revision: 0, serverNow, leaseUntil: serverNow + 300000 } });
      } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    const editor = page.locator('.contact-edit-form');
    await editor.getByLabel('Unique Name').fill('Draft Alice');
    for (let count = 1; count <= 3; count++) {
      await page.clock.runFor(121000);
      await expect.poll(() => heartbeats).toBeGreaterThanOrEqual(count);
      await expect(editor.getByRole('status')).toHaveText('Editing enabled.');
    }
    await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });
}

for (const timing of ['missing', 'invalid'] as const) {
  test(`fails closed when reservation server timing is ${timing}`, async ({ page }) => {
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
    await page.route('**/api/my/contacts**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: 9999999999999, ...(timing === 'invalid' ? { serverNow: 0 } : {}) } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await expect(page.locator('#contacts-status')).toContainText('Reservation timing unavailable');
    await expect(page.locator('.contact-edit-form')).toBeHidden();
  });
}

test('preserves the draft and duplicate-tab message during automatic reacquisition', async ({ page }) => {
  let acquisitions = 0;
  await page.clock.install();
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation') && request.method() === 'POST' && ++acquisitions > 1) {
      await route.fulfill({ status: 409, json: { error: { code: 'RESERVED_SAME_USER' } } });
    } else if (path.endsWith('/reservation')) {
      const serverNow = Date.now();
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, serverNow, leaseUntil: serverNow + 300000 } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  const editor = page.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('Draft Alice');
  await page.clock.fastForward(301000);
  await expect(editor.getByRole('status')).toContainText('being edited in another tab');
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

test('preserves the duplicate-tab reservation message', async ({ page }) => {
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/reservation')) await route.fulfill({ status: 409, json: { error: { code: 'RESERVED_SAME_USER', message: 'Contact is being edited in another tab' } } });
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await expect(page.locator('#contacts-status')).toContainText('being edited in another tab');
  await expect(page.locator('#contacts-status')).not.toContainText('queued');
});

for (const hungMethod of ['POST', 'DELETE'] as const) {
  test(`recovers from a hung reservation ${hungMethod} without reusing its identity`, async ({ page }) => {
    let unblock!: () => void;
    let started!: () => void;
    const gate = new Promise<void>(resolve => { unblock = resolve; });
    const waiting = new Promise<void>(resolve => { started = resolve; });
    const acquisitions: string[] = [];
    let block = true;
    await page.clock.install();
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/reservation')) {
        if (request.method() === 'POST') acquisitions.push(request.postDataJSON().tabId);
        if (request.method() === hungMethod && block) { block = false; started(); await gate; }
        const serverNow = Date.now();
        await route.fulfill({ json: { leaseId: 'lease-' + acquisitions.length, revision: 0, serverNow, leaseUntil: serverNow + 300000 } }).catch(() => {});
      } else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
    });
    try {
      await page.goto('/my/contacts/');
      await page.getByRole('button', { name: 'Alice', exact: true }).click();
      await page.getByRole('button', { name: 'Edit contact' }).click();
      if (hungMethod === 'DELETE') {
        await page.locator('.contact-edit-form').getByRole('button', { name: 'Cancel' }).click();
      }
      await waiting;
      await page.clock.runFor(16000);
      if (hungMethod === 'POST') await expect(page.locator('#contacts-status')).toContainText('timed out');
      else await page.getByRole('button', { name: 'Alice', exact: true }).click();
      await page.getByRole('button', { name: 'Edit contact' }).click();
      const editor = page.locator('.contact-edit-form');
      await expect(editor.getByLabel('Unique Name')).toBeVisible();
      await editor.getByLabel('Unique Name').fill('Draft Alice');
      expect(acquisitions).toHaveLength(2);
      expect(acquisitions[0]).not.toBe(acquisitions[1]);
      unblock();
      await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
      await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
    } finally { unblock(); }
  });
}

test('preserves the draft when the release before Trash times out', async ({ page }) => {
  let unblock!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const waiting = new Promise<void>(resolve => { started = resolve; });
  let acquisitions = 0;
  let trashWrites = 0;
  await page.clock.install();
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation') && request.method() === 'DELETE') {
      started(); await gate; await route.fulfill({ json: {} }).catch(() => {});
    } else if (path.endsWith('/reservation') && request.method() === 'POST' && ++acquisitions > 1) {
      await route.fulfill({ status: 409, json: { error: { code: 'RESERVED_SAME_USER' } } });
    } else if (path.endsWith('/reservation')) {
      const serverNow = Date.now();
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, serverNow, leaseUntil: serverNow + 300000 } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else if (path.endsWith('/contact/alice') && request.method() === 'DELETE') { trashWrites++; await route.fulfill({ json: {} }); }
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  try {
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    const editor = page.locator('.contact-edit-form');
    await editor.getByLabel('Unique Name').fill('Draft Alice');
    await editor.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
    await waiting;
    await page.clock.runFor(16000);
    await expect(editor.getByRole('status')).toContainText('being edited in another tab');
    await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
    await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(trashWrites).toBe(0);
  } finally { unblock(); }
});

test('renews an idle editor beyond five minutes without losing its draft', async ({ page }) => {
  let heartbeats = 0;
  await page.clock.install();
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) {
      if (request.method() === 'PUT') heartbeats++;
      const now = await page.evaluate(() => Date.now());
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: now + 300000, serverNow: now } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  const editor = page.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('Draft Alice');
  for (let count = 1; count <= 3; count++) {
    await editor.getByRole('status').evaluate(element => { element.textContent = ''; });
    await page.clock.runFor(121000);
    await expect.poll(() => heartbeats).toBeGreaterThanOrEqual(count);
    await expect(editor.getByRole('status')).toHaveText('Editing enabled.');
  }
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeEnabled();
});

for (const interruption of ['cancel', 'account switch'] as const) {
  test(`releases a reservation acquired after reacquisition is interrupted by ${interruption}`, async ({ page }) => {
    let unblock!: () => void;
    let requested!: () => void;
    const gate = new Promise<void>(resolve => { unblock = resolve; });
    const started = new Promise<void>(resolve => { requested = resolve; });
    const releases: { owner: string | undefined; list: string | undefined; leaseId: string }[] = [];
    let acquisitions = 0;
    await page.clock.install();
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/reservation') && request.method() === 'POST') {
        acquisitions++;
        if (acquisitions > 1) { requested(); await gate; }
        await route.fulfill({ json: { leaseId: acquisitions > 1 ? 'late-lease' : 'initial-lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      } else if (path.endsWith('/reservation') && request.method() === 'PUT') {
        await route.fulfill({ status: 409, json: { error: { code: 'LEASE_EXPIRED' } } });
      } else if (path.endsWith('/reservation') && request.method() === 'DELETE') {
        releases.push({ owner: request.headers()['x-contacts-owner'], list: request.headers()['x-contacts-list'], leaseId: request.postDataJSON().leaseId });
        await route.fulfill({ json: {} });
      } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 1 } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else await route.fulfill({ json: { id: 'list-a', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: [] } });
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    const editor = page.locator('.contact-edit-form');
    await editor.getByLabel('Unique Name').fill('Draft Alice');
    await page.clock.runFor(121000);
    await editor.getByRole('button', { name: 'Reacquire reservation' }).click();
    await started;
    if (interruption === 'cancel') {
      page.once('dialog', dialog => dialog.accept());
      await editor.getByRole('button', { name: 'Cancel' }).click();
    } else {
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner-b' } })));
      await expect(page.locator('#contacts-status')).toContainText('privacy');
    }
    unblock();
    await expect.poll(() => releases).toContainEqual({ owner: 'owner-a', list: 'list-a', leaseId: 'late-lease' });
  });
}

test('friend editor omits unchanged friendIds from the contact save', async ({ page }) => {
  const state = await setupFriendEditor(page);
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Alice updated');
  await popover.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => state.puts.length).toBe(1);
  expect(state.puts[0]).toMatchObject({ baseRevision: 3, leaseId: 'lease', fields: { 'contact.unique-name': 'Alice updated' } });
  expect(state.puts[0]).not.toHaveProperty('friendIds');
});

test('friend editor preserves drafts after rejected saves including a reserved conflict', async ({ page }) => {
  const state = await setupFriendEditor(page);
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Draft Alice');
  await popover.getByLabel('Note', { exact: true }).fill('Draft note');
  await popover.getByRole('checkbox', { name: 'Carol' }).check();
  await popover.getByRole('checkbox', { name: 'Family' }).check();
  await popover.getByLabel('Add a name-only friend').fill('Bob');
  await popover.getByRole('button', { name: 'Add friend' }).click();
  state.status = 400;
  state.code = 'VALIDATION_ERROR';
  state.message = 'Invalid contact';
  state.fieldErrors = { 'contact.friends': 'A contact with this name already exists' };
  await popover.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('A contact with this name already exists');
  await expect(popover.getByRole('button', { name: 'Remove Bob' })).toBeVisible();
  await expect(popover.getByRole('checkbox', { name: 'Family' })).toBeChecked();
  state.fieldErrors = undefined;
  state.status = 409;
  state.code = 'RESERVED_SAME_USER';
  state.message = 'A related contact is being edited in another tab';
  await popover.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText(state.message);
  expect(state.puts).toHaveLength(2);
  for (const payload of state.puts) {
    expect(payload).toMatchObject({ baseRevision: 3, leaseId: 'lease', fields: { 'contact.unique-name': 'Draft Alice' }, groupIds: ['group', 'family'], friendIds: ['bob', 'carol'], newFriendNames: ['Bob'], noteChanges: { upsert: [{ id: 'note', body: 'Draft note', isPrivate: false }] } });
  }
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  await expect(popover.getByLabel('Note', { exact: true })).toHaveValue('Draft note');
  await expect(popover.getByRole('checkbox', { name: 'Bob' })).toBeChecked();
  await expect(popover.getByRole('checkbox', { name: 'Carol' })).toBeChecked();
  await expect(popover.getByRole('checkbox', { name: 'Family' })).toBeChecked();
  await expect(popover.getByRole('button', { name: 'Remove Bob' })).toBeVisible();
  await expect(popover.getByRole('button', { name: 'Save changes' })).toBeEnabled();
});

for (const canEdit of [true, false]) {
  test(`moves a contact to Trash ${canEdit ? 'from the editor' : 'as a former ambassador with delete-only access'}`, async ({ page }) => {
    const writes: { path: string; method: string; body: Record<string, unknown> }[] = [];
    let deleted = false;
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(canEdit, { byTarget: {} }, false, true) }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() !== 'GET') writes.push({ path, method: request.method(), body: request.postDataJSON() });
      if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: deleted ? 8 : 7 } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else if (path === '/api/my/contacts/contact/alice' && request.method() === 'DELETE') {
        deleted = true;
        await route.fulfill({ json: {} });
      } else if (path === '/api/my/contacts' && request.method() === 'GET') {
        await route.fulfill({ json: { id: 'list', listRevision: deleted ? 8 : 7, contacts: deleted ? [] : [{ id: 'alice', uniqueName: 'Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
      } else await route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    const popover = page.locator('#contact-popover-alice');
    if (canEdit) {
      await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeHidden();
      await popover.getByRole('button', { name: 'Edit contact' }).click();
      await popover.getByLabel('Unique Name').fill('Unsaved Alice');
    } else await expect(popover.getByRole('button', { name: 'Edit contact' })).toHaveCount(0);
    const trash = popover.getByRole('button', { name: 'Move to Trash' });
    await trash.click();
    const confirmation = page.getByRole('dialog', { name: 'Move contact to Trash' });
    await expect(confirmation).toContainText(canEdit ? 'Discard unsaved changes' : 'Move this contact to Trash');
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
    expect(writes.filter(write => write.path === '/api/my/contacts/contact/alice')).toEqual([]);
    if (canEdit) await expect(popover.getByLabel('Unique Name')).toHaveValue('Unsaved Alice');
    await trash.click();
    await confirmation.getByRole('button', { name: 'Move to Trash' }).click();
    await expect(page.getByRole('button', { name: 'Alice', exact: true })).toHaveCount(0);
    const deleteIndex = writes.findIndex(write => write.path === '/api/my/contacts/contact/alice' && write.method === 'DELETE');
    expect(deleteIndex).toBeGreaterThanOrEqual(0);
    expect(writes[deleteIndex].body).toEqual({ baseRevision: 7, expectedContactRevision: 3 });
    expect(writes.filter(write => write.path === '/api/my/contacts/contact/alice')).toHaveLength(1);
    if (canEdit) expect(writes.slice(0, deleteIndex).some(write => write.path.endsWith('/reservation') && write.method === 'DELETE')).toBe(true);
    else expect(writes.some(write => write.path.endsWith('/reservation'))).toBe(false);
  });
}

test('real shell closes the Trash confirmation on focus verification without writing', async ({ page }) => {
  let releaseAuth!: () => void;
  let authStarted!: () => void;
  const gate = new Promise<void>(resolve => { releaseAuth = resolve; });
  const waiting = new Promise<void>(resolve => { authStarted = resolve; });
  let gateAuth = false;
  let deletes = 0;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', async route => {
    if (gateAuth) { authStarted(); await gate; }
    await route.fulfill({ json: { authenticated: true, userId: 'owner-a', roles: ['ambassador'] } });
  });
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 7 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else if (request.method() === 'DELETE') { deletes++; await route.fulfill({ json: {} }); }
    else await route.fulfill({ json: { id: 'list-a', listRevision: 7, contacts: [{ id: 'alice', uniqueName: 'Private Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
  });
  try {
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Private Alice', exact: true }).click();
    const popover = page.locator('#contact-popover-alice');
    await popover.getByRole('button', { name: 'Edit contact' }).click();
    await popover.getByLabel('Unique Name').fill('Sensitive draft');
    await popover.getByRole('button', { name: 'Move to Trash' }).click();
    await expect(page.getByRole('dialog', { name: 'Move contact to Trash' })).toBeVisible();
    gateAuth = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await waiting;
    await expect(page.getByRole('dialog', { name: 'Move contact to Trash' })).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('Sensitive draft');
    gateAuth = false;
    releaseAuth();
    await expect(popover.getByLabel('Unique Name')).toHaveValue('Sensitive draft');
    expect(deletes).toBe(0);
  } finally { releaseAuth(); }
});

for (const settleBeforeRestore of [true, false]) {
  test(`real shell cancels Trash before DELETE when reservation release settles ${settleBeforeRestore ? 'during' : 'after'} verification`, async ({ page }) => {
    let releaseReservation!: () => void;
    let releaseAuth!: () => void;
    let reservationStarted!: () => void;
    let authStarted!: () => void;
    const reservationGate = new Promise<void>(resolve => { releaseReservation = resolve; });
    const authGate = new Promise<void>(resolve => { releaseAuth = resolve; });
    const reservationWaiting = new Promise<void>(resolve => { reservationStarted = resolve; });
    const authWaiting = new Promise<void>(resolve => { authStarted = resolve; });
    let gateAuth = false;
    let deletes = 0;
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
    await page.route('**/api/auth/me', async route => {
      if (gateAuth) { authStarted(); await authGate; }
      await route.fulfill({ json: { authenticated: true, userId: 'owner-a', roles: ['ambassador'] } });
    });
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/reservation') && request.method() === 'DELETE') {
        reservationStarted(); await reservationGate; await route.fulfill({ json: {} });
      } else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 7 } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else if (request.method() === 'DELETE') { deletes++; await route.fulfill({ json: {} }); }
      else await route.fulfill({ json: { id: 'list-a', listRevision: 7, contacts: [{ id: 'alice', uniqueName: 'Private Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
    });
    try {
      await page.goto('/my/contacts/');
      await page.getByRole('button', { name: 'Private Alice', exact: true }).click();
      const popover = page.locator('#contact-popover-alice');
      await popover.getByRole('button', { name: 'Edit contact' }).click();
      await popover.getByLabel('Unique Name').fill('Sensitive draft');
      await popover.getByRole('button', { name: 'Move to Trash' }).click();
      await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
      await reservationWaiting;
      gateAuth = true;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await authWaiting;
      await expect(page.locator('main')).not.toContainText('Sensitive draft');
      if (settleBeforeRestore) releaseReservation();
      gateAuth = false;
      releaseAuth();
      await expect(popover).toBeVisible();
      if (!settleBeforeRestore) {
        await expect(popover.locator('.contact-edit-form')).toHaveAttribute('inert', '');
        releaseReservation();
      }
      await expect(popover.getByRole('status')).toContainText('interrupted Trash before');
      await expect(popover.getByLabel('Unique Name')).toHaveValue('Sensitive draft');
      await expect(popover.locator('.contact-edit-form')).not.toHaveAttribute('inert', '');
      expect(deletes).toBe(0);
    } finally { releaseReservation(); releaseAuth(); }
  });
}

for (const canEdit of [true, false]) {
  for (const committed of [true, false]) {
    for (const settleBeforeRestore of [true, false]) {
      test(`real shell reconciles ${canEdit ? 'editor' : 'read-only'} Trash ${committed ? 'committed' : 'changed target'} response ${settleBeforeRestore ? 'during' : 'after'} verification`, async ({ page }) => {
        let releaseDelete!: () => void;
        let releaseAuth!: () => void;
        let deleteStarted!: () => void;
        let authStarted!: () => void;
        const deleteGate = new Promise<void>(resolve => { releaseDelete = resolve; });
        const authGate = new Promise<void>(resolve => { releaseAuth = resolve; });
        const deleteWaiting = new Promise<void>(resolve => { deleteStarted = resolve; });
        const authWaiting = new Promise<void>(resolve => { authStarted = resolve; });
        let gateAuth = false;
        let changed = false;
        const deletes: Record<string, unknown>[] = [];
        await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(canEdit, undefined, true, true, undefined, false, 'owner-a') }));
        await page.route('**/api/auth/me', async route => {
          if (gateAuth) { authStarted(); await authGate; }
          await route.fulfill({ json: { authenticated: true, userId: 'owner-a', roles: ['ambassador'] } });
        });
        await page.route('**/api/my/contacts**', async route => {
          const request = route.request();
          const path = new URL(request.url()).pathname;
          if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: changed ? 4 : 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
          else if (path === '/api/my/contacts/contact/alice' && request.method() === 'DELETE') {
            expect(request.headers()['x-contacts-owner']).toBe('owner-a');
            expect(request.headers()['x-contacts-list']).toBe('list-a');
            deletes.push(request.postDataJSON());
            changed = true;
            deleteStarted();
            await deleteGate;
            await route.fulfill(committed ? { json: { deleted: true, listRevision: 8 } } : { status: 409, json: { error: { code: 'STALE_REVISION' } } });
          } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: changed ? 8 : 7 } });
          else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
          else await route.fulfill({ json: { id: 'list-a', listRevision: changed ? 8 : 7, contacts: changed && committed ? [] : [{ id: 'alice', uniqueName: changed ? 'Changed Alice' : 'Private Alice', revision: changed ? 4 : 3, groupIds: [], friendIds: [] }], groups: [] } });
        });
        try {
          await page.goto('/my/contacts/');
          await page.getByRole('button', { name: 'Private Alice', exact: true }).click();
          const popover = page.locator('#contact-popover-alice');
          if (canEdit) {
            await popover.getByRole('button', { name: 'Edit contact' }).click();
            await popover.getByLabel('Unique Name').fill('Sensitive draft');
          }
          await popover.getByRole('button', { name: 'Move to Trash' }).click();
          const dialog = page.getByRole('dialog', { name: 'Move contact to Trash' });
          await expect(dialog).toBeVisible();
          await dialog.getByRole('button', { name: 'Move to Trash' }).click();
          await deleteWaiting;
          gateAuth = true;
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          await authWaiting;
          await expect(page.locator('main')).not.toContainText('Private Alice');
          await expect(page.locator('main')).not.toContainText('Sensitive draft');
          if (settleBeforeRestore) releaseDelete();
          gateAuth = false;
          releaseAuth();
          if (!settleBeforeRestore) {
            await expect(popover).toBeVisible();
            if (canEdit) await expect(popover.locator('.contact-edit-form')).toHaveAttribute('inert', '');
            else await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
            releaseDelete();
          }
          if (committed) {
            await expect(popover).toHaveCount(0);
            await expect(page.locator('#contacts-status')).toHaveText('0 contacts');
          } else {
            const message = canEdit ? popover.getByRole('status') : page.locator('#contacts-status');
            await expect(message).toContainText('Could not confirm whether the contact was moved');
            await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
            if (canEdit) await expect(popover.getByLabel('Unique Name')).toHaveValue('Sensitive draft');
          }
          expect(deletes).toEqual([{ baseRevision: 7, expectedContactRevision: 3 }]);
        } finally { releaseDelete(); releaseAuth(); }
      });
    }
  }
}

test('real shell keeps an uncertain Trash result private across an account switch until the owner returns', async ({ page }) => {
  let releaseDelete!: () => void;
  let deleteStarted!: () => void;
  const gate = new Promise<void>(resolve => { releaseDelete = resolve; });
  const waiting = new Promise<void>(resolve => { deleteStarted = resolve; });
  let owner = 'owner-a';
  let deleted = false;
  let deletes = 0;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: owner, roles: ['ambassador'] } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path === '/api/my/contacts/contact/alice' && request.method() === 'DELETE') {
      deletes++; deleted = true; deleteStarted(); await gate; await route.fulfill({ json: { deleted: true, listRevision: 8 } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: deleted ? 8 : 7 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: deleted ? 8 : 7, contacts: deleted ? [] : [{ id: 'alice', uniqueName: 'Private Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
  });
  try {
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Private Alice', exact: true }).click();
    const popover = page.locator('#contact-popover-alice');
    await popover.getByRole('button', { name: 'Edit contact' }).click();
    await popover.getByLabel('Unique Name').fill('Sensitive draft');
    await popover.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
    await waiting;
    owner = 'owner-b';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('main')).toContainText(/different account|account has changed/i);
    releaseDelete();
    await expect(page.locator('main')).not.toContainText('Sensitive draft');
    await expect(page.locator('main')).not.toContainText('Private Alice');
    owner = 'owner-a';
    await page.getByRole('button', { name: 'Retry account verification' }).click();
    await expect(popover).toHaveCount(0);
    await expect(page.locator('#contacts-status')).toHaveText('0 contacts');
    expect(deletes).toBe(1);
  } finally { releaseDelete(); }
});

for (const outcome of ['lost', 'success'] as const) {
test(`delayed Trash ${outcome} response when the contact disappears`, async ({ page }) => {
  let releaseDelete!: () => void;
  let deleteStarted!: () => void;
  const gate = new Promise<void>(resolve => { releaseDelete = resolve; });
  const waiting = new Promise<void>(resolve => { deleteStarted = resolve; });
  let missing = false;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path === '/api/my/contacts/contact/alice' && request.method() === 'DELETE') {
      deleteStarted(); await gate;
      if (outcome === 'lost') await route.abort('failed');
      else await route.fulfill({ json: { deleted: true, listRevision: 8 } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: missing ? 8 : 7 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: missing ? 8 : 7, contacts: missing ? [] : [{ id: 'alice', uniqueName: 'Private Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
  });
  try {
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Private Alice', exact: true }).click();
    const popover = page.locator('#contact-popover-alice');
    await popover.getByRole('button', { name: 'Edit contact' }).click();
    await popover.getByLabel('Unique Name').fill('Sensitive draft');
    await popover.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
    await waiting;
    missing = true;
    releaseDelete();
    if (outcome === 'lost') {
      await expect(popover.getByRole('status')).toContainText('Could not confirm whether the contact was moved');
      await expect(popover.getByLabel('Unique Name')).toHaveValue('Sensitive draft');
      await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
    } else {
      await expect(popover).toHaveCount(0);
      await expect(page.locator('#contacts-status')).toHaveText('0 contacts');
    }
  } finally { releaseDelete(); }
});
}

test('real shell preserves the draft and blocks retry when an uncertain Trash result cannot be reconciled', async ({ page }) => {
  let deleteAttempted = false;
  let deletes = 0;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, undefined, true, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a', roles: ['ambassador'] } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path === '/api/my/contacts/contact/alice' && request.method() === 'DELETE') { deletes++; deleteAttempted = true; await route.abort('failed'); }
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list-a', listRevision: 7 } });
    else if (path.endsWith('/notes')) await route.fulfill(deleteAttempted ? { status: 500, json: {} } : { json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list-a', listRevision: 7, contacts: [{ id: 'alice', uniqueName: 'Private Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Private Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Sensitive draft');
  await popover.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
  await expect(popover.getByRole('status')).toContainText('Could not confirm whether the contact was moved');
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Sensitive draft');
  await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
  await page.locator('#contacts-search').fill('Private');
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Sensitive draft');
  expect(deletes).toBe(1);
});

test('a rejected Trash request keeps the editor usable and explains the original error', async ({ page }) => {
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, { byTarget: {} }, false, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 7 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else if (request.method() === 'DELETE') await route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN', message: 'Request origin not allowed' } } });
    else await route.fulfill({ json: { id: 'list', listRevision: 7, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Draft Alice');
  await popover.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  await expect(popover.getByRole('status')).toContainText('Request origin not allowed');
  await expect(popover.getByRole('button', { name: 'Reacquire reservation' })).toBeHidden();
  page.once('dialog', dialog => dialog.accept());
  await popover.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(popover.getByRole('button', { name: 'Edit contact' })).toBeVisible();
});

test('verification during Trash keeps the draft recoverable without reopening a closed editor', async ({ page }) => {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const waiting = new Promise<void>(resolve => { started = resolve; });
  let reservationPosts = 0;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, { byTarget: {} }, false, true, undefined, false, 'owner-a') }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a' } }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/reservation') && (request.method() === 'POST' || request.method() === 'PUT')) {
      if (request.method() === 'POST') reservationPosts += 1;
      await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    } else if (path.endsWith('/reservation') && request.method() === 'DELETE') {
      started();
      await gate;
      await route.fulfill({ json: {} });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 7 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 7, contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 3, groupIds: [], friendIds: [] }], groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await popover.getByLabel('Unique Name').fill('Draft Alice');
  await popover.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
  await waiting;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { status: 'pending' } })));
  release();
  await expect(page.getByRole('button', { name: 'Retry account verification' })).toBeVisible();
  await expect.poll(() => reservationPosts).toBe(1);
  await page.getByRole('button', { name: 'Retry account verification' }).click();
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Draft Alice');
  page.once('dialog', dialog => dialog.accept());
  await popover.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(popover.getByRole('button', { name: 'Edit contact' })).toBeVisible();
  await popover.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(popover).toBeHidden();
});

for (const changedTarget of [false, true]) {
  test(`Trash preserves drafts after ${changedTarget ? 'a lost reservation and target change' : 'an unrelated list update'}`, async ({ page }) => {
    let listRevision = 7;
    let contactRevision = 3;
    let loseReservation = false;
    let deleted = false;
    const deletes: Record<string, unknown>[] = [];
    const contacts = [{ id: 'alice', uniqueName: 'Alice', revision: 3, groupIds: [], friendIds: [] }];
    await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, { byTarget: {} }, false, true) }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/reservation')) {
        if (request.method() === 'PUT' && loseReservation) await route.fulfill({ status: 409, json: { error: { code: 'LEASE_EXPIRED' } } });
        else await route.fulfill({ json: { leaseId: 'lease', revision: contactRevision, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
      } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: 'Original', isPrivate: false }] } } });
      else if (path === '/api/my/contacts/contact/alice' && request.method() === 'DELETE') {
        const body = request.postDataJSON();
        deletes.push(body);
        if (body.baseRevision !== listRevision || body.expectedContactRevision !== contactRevision) {
          await route.fulfill({ status: 409, json: { error: { code: 'STALE_REVISION', message: 'Contacts changed' } } });
        } else {
          deleted = true;
          listRevision += 1;
          await route.fulfill({ json: { deleted: true, listRevision } });
        }
      } else if (path === '/api/my/contacts' && request.method() === 'GET') {
        await route.fulfill({ json: { id: 'list', listRevision, contacts: deleted ? [] : contacts, groups: [] } });
      } else await route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    const editor = page.locator('#contact-popover-alice .contact-edit-form');
    await page.locator('#contact-popover-alice').getByRole('button', { name: 'Edit contact' }).click();
    await editor.getByLabel('Unique Name').fill('Draft Alice');
    await editor.getByLabel('Note', { exact: true }).fill('Draft note');
    listRevision = 8;
    if (changedTarget) {
      contactRevision = 4;
      loseReservation = true;
      await editor.getByLabel('Unique Name').fill('Draft Alice retained');
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect(editor.getByRole('button', { name: 'Reacquire reservation' })).toBeVisible();
      await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
      await editor.getByRole('button', { name: 'Reacquire reservation' }).click();
      await expect(editor.getByRole('status')).toContainText('contact changed');
      await expect(editor.getByRole('button', { name: 'Move to Trash' })).toBeDisabled();
      await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
      await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice retained');
      await expect(editor.getByLabel('Note', { exact: true })).toHaveValue('Draft note');
      expect(deletes).toEqual([]);
      return;
    }
    await editor.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
    await expect.poll(() => deletes.length).toBe(1);
    await expect(editor.getByRole('status')).toContainText('Your draft is still here');
    expect(deletes).toEqual([{ baseRevision: 7, expectedContactRevision: 3 }]);
    await expect(editor.getByLabel('Unique Name')).toHaveValue(changedTarget ? 'Draft Alice retained' : 'Draft Alice');
    await expect(editor.getByLabel('Note', { exact: true })).toHaveValue('Draft note');
    if (changedTarget) await expect(editor.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await editor.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('dialog', { name: 'Move contact to Trash' }).getByRole('button', { name: 'Move to Trash' }).click();
    await expect.poll(() => deletes.length).toBe(2);
    expect(deletes[1]).toEqual({ baseRevision: 8, expectedContactRevision: 3 });
    if (changedTarget) {
      await expect(editor.getByRole('status')).toContainText('This contact changed');
      await expect(editor.getByLabel('Unique Name')).toHaveValue('Draft Alice retained');
      await expect(editor.getByLabel('Note', { exact: true })).toHaveValue('Draft note');
      expect(deleted).toBe(false);
    } else await expect(page.getByRole('button', { name: 'Alice', exact: true })).toHaveCount(0);
  });
}

test('contact edit consolidates Groups, friends and deletion controls', async ({ page }) => {
  const contacts = [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: ['choir'], friendIds: [] }, { id: 'bob', uniqueName: 'Bob', revision: 0, groupIds: [], friendIds: [] }];
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts, groups: [{ id: 'choir', groupName: 'Choir' }, { id: 'youth', groupName: 'Youth' }] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await expect(popover.getByText('Groups: Choir')).toBeVisible();
  await expect(popover.getByRole('checkbox', { name: 'Choir' })).toBeHidden();
  await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeHidden();
  await expect(popover.getByRole('button', { name: 'Edit groups' })).toHaveCount(0);
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await expect(popover.getByText('Groups: Choir')).toBeHidden();
  await expect(popover.getByRole('checkbox', { name: 'Choir' })).toBeChecked();
  await expect(popover.getByRole('checkbox', { name: 'Youth' })).not.toBeChecked();
  await expect(popover.getByLabel('Add a name-only friend')).toBeVisible();
  await expect(popover.getByRole('button', { name: 'Move to Trash' })).toBeVisible();
  await expect(popover.getByRole('button', { name: 'Save groups' })).toHaveCount(0);
});

test('toggles and filters friends on a phone-sized screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const contacts = ['Alice', 'Bob', 'Carol', 'David'].map(name => ({ id: name.toLowerCase(), uniqueName: name, revision: 0, groupIds: [], friendIds: [] }));
  let saved: unknown;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/my/contacts/contact/alice' && request.method() === 'PUT') {
      saved = request.postDataJSON();
      await route.fulfill({ json: {} });
    } else if (path.endsWith('/reservation')) {
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    } else if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: 1 } });
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ json: { id: 'list', listRevision: 1, contacts, groups: [] } });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  const dimensions = await page.evaluate(() => {
    const box = document.querySelector('#contact-popover-alice')!.getBoundingClientRect();
    return { documentWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth, left: box.left, right: box.right };
  });
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  expect(dimensions.left).toBeGreaterThanOrEqual(0);
  expect(dimensions.right).toBeLessThanOrEqual(dimensions.viewportWidth);
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  const bob = popover.getByRole('checkbox', { name: 'Bob' });
  const carol = popover.getByRole('checkbox', { name: 'Carol' });
  await bob.check();
  await carol.check();
  await expect(bob).toBeChecked();
  await expect(carol).toBeChecked();
  const filter = popover.getByRole('searchbox', { name: 'Filter available contacts' });
  await filter.fill('car');
  await expect(bob).toBeHidden();
  await expect(carol).toBeChecked();
  await filter.clear();
  await expect(bob).toBeChecked();
  await carol.uncheck();
  await popover.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => saved).toMatchObject({ baseRevision: 0, leaseId: 'lease', friendIds: ['bob'] });
});

test('constructs large contact popovers only when opened', async ({ page }) => {
  const firstId = '11111111-1111-4111-8111-111111111111';
  const secondId = '22222222-2222-4222-8222-222222222222';
  const contacts = Array.from({ length: 1000 }, (_, index) => ({
    id: index === 0 ? firstId : index === 1 ? secondId : `contact-${index}`,
    uniqueName: `Contact ${String(index).padStart(4, '0')}`,
    casualName: '', birthdate: index === 0 ? '1990-04-15' : null,
    otherNotes: index === 0 ? `Find [second](#contact-${secondId})` : '',
    revision: 0, groupIds: index === 0 ? ['group'] : [], friendIds: index === 0 ? [secondId] : []
  }));
  const snapshot = { id: 'list', listRevision: 7, contacts, groups: [{ id: 'group', groupName: 'Choir' }] };
  let friendsPayload: unknown;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/revision')) await route.fulfill({ json: { id: 'list', listRevision: snapshot.listRevision } });
    else if (path === '/api/my/contacts') await route.fulfill({ json: snapshot });
    else if (path === '/api/my/contacts/notes') await route.fulfill({ json: { byTarget: {} } });
    else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000, serverNow: Date.now() } });
    else if (path === `/api/my/contacts/contact/${firstId}` && request.method() === 'PUT') {
      friendsPayload = request.postDataJSON();
      await route.fulfill({ json: {} });
    } else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await expect(page.locator('.contact')).toHaveCount(1000);
  const counts = () => page.evaluate(() => ({
    elements: document.querySelectorAll('#contact-list *').length,
    friendOptions: document.querySelectorAll('#contact-list input[name="friendIds"]').length,
    dateOptions: document.querySelectorAll('#contact-list .birthdate-selects option').length,
    editors: document.querySelectorAll('#contact-list .contact-edit-form').length
  }));
  const initial = await counts();
  expect(initial).toEqual({ elements: 3000, friendOptions: 0, dateOptions: 0, editors: 0 });
  const first = page.locator(`#contact-popover-${firstId}`);
  await page.getByRole('button', { name: 'Contact 0000', exact: true }).click();
  await expect(first.getByText('Birthdate: April 15 1990')).toBeVisible();
  await expect(first.getByText('Groups: Choir')).toBeVisible();
  const opened = await counts();
  expect(opened.friendOptions).toBe(999);
  expect(opened.dateOptions).toBe(176);
  expect(opened.editors).toBe(1);
  console.log('1000-contact DOM counts:', JSON.stringify({ initial, opened }));
  await first.getByRole('button', { name: 'Edit contact' }).click();
  await expect(first.getByRole('checkbox', { name: 'Contact 0001' })).toBeChecked();
  await first.getByRole('checkbox', { name: 'Contact 0002' }).check();
  await first.getByRole('searchbox', { name: 'Filter available contacts' }).fill('0002');
  await expect(first.getByRole('checkbox', { name: 'Contact 0001' })).toBeHidden();
  await expect(first.getByRole('checkbox', { name: 'Contact 0002' })).toBeChecked();
  await first.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => friendsPayload).toMatchObject({ baseRevision: 0, leaseId: 'lease', friendIds: [secondId, contacts[2].id] });
  await expect(page.locator('.contact')).toHaveCount(1000);
  await page.getByLabel('Filter contacts').fill('Find');
  await expect(page.locator('.contact')).toHaveCount(1);
  await page.getByRole('button', { name: 'Contact 0000', exact: true }).click();
  await first.getByRole('button', { name: '@Contact 0001' }).click();
  const second = page.locator(`#contact-popover-${secondId}`);
  await expect(second.getByRole('heading', { name: 'Contact 0001' })).toBeVisible();
  await expect(page.getByLabel('Filter contacts')).toHaveValue('');
  await second.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Contact 0000', exact: true }).click();
  await first.getByRole('button', { name: 'Contact 0001', exact: true }).click();
  await expect(second.getByRole('heading', { name: 'Contact 0001' })).toBeVisible();
  expect((await counts()).friendOptions).toBe(1998);
  await second.getByRole('button', { name: 'Edit contact' }).click();
  await second.getByLabel('Unique Name').fill('Draft at scale');
  await page.getByLabel('Filter contacts').fill('no match');
  await expect(second.getByLabel('Unique Name')).toHaveValue('Draft at scale');
  page.once('dialog', dialog => dialog.accept());
  await second.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.contact')).toHaveCount(0);
});

test('lazily opens a large synthetic editor preview without API calls', async ({ page }) => {
  const contacts = Array.from({ length: 120 }, (_, index) => ({
    id: `sample-${index}`, uniqueName: `Sample ${index}`, casualName: '', birthdate: null,
    otherNotes: '', revision: 0, groupIds: [], friendIds: []
  }));
  const snapshot = { id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema', contacts, groups: [{ id: 'sample-group', groupName: 'Sample group' }] };
  const requests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/my/contacts')) requests.push(request.url()); });
  await page.route('**/my/contacts/preview/**', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(false, { byTarget: {} }, false, false, snapshot, true) }));
  await page.goto('/my/contacts/preview/');
  await expect(page.locator('.contact')).toHaveCount(120);
  await expect(page.locator('.contact-edit-form')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sample 0', exact: true }).click();
  await expect(page.locator('.contact-edit-form')).toHaveCount(1);
  await page.getByRole('button', { name: 'Edit contact' }).click();
  const editor = page.locator('.contact-edit-form');
  await expect(page.locator('.contact-edit-form')).toBeVisible();
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Sample 0');
  await expect(editor.getByLabel('Casual Name')).toHaveValue('');
  await editor.getByRole('checkbox', { name: 'Sample group' }).check();
  await editor.getByRole('checkbox', { name: 'Sample 1', exact: true }).check();
  await editor.getByLabel('Add a name-only friend').fill('New sample');
  await editor.getByRole('button', { name: 'Add friend' }).click();
  await expect(editor.getByRole('button', { name: 'Move to Trash' })).toHaveCount(0);
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Sample edits are not saved');
  await expect(editor.getByRole('checkbox', { name: 'Sample group' })).toBeChecked();
  await expect(editor.getByRole('button', { name: 'Remove New sample' })).toBeVisible();
  expect(requests).toEqual([]);
});

test('imports expose a copyable tab-separated header template', async ({ page, context }) => {
  const base = process.env.PLAYWRIGHT_BASE_URL || `http://localhost:${process.env.PLAYWRIGHT_PORT || '8787'}`;
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const sample = privateContactsPage(true, { byTarget: {} }, true, true, undefined, false, 'owner-a');
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a', email: 'owner@example.com', roles: [] } }));
  await page.route('**/api/my/contacts/revision', route => route.fulfill({ json: { id: 'list-a', listRevision: 1 } }));
  await page.route('**/api/my/contacts/notes', route => route.fulfill({ json: { byTarget: {} } }));
  await page.route('**/api/my/contacts', route => route.fulfill({ json: { id: 'list-a', listRevision: 1, templateVersion: 1, schemaId: 'sample-schema', contacts: [], groups: [] } }));
  await page.route('**/my/contacts/**', route => route.fulfill({ contentType: 'text/html', body: sample }));
  await page.goto('/my/contacts/');
  const template = page.locator('#contact-import-template');
  await expect(template).toHaveValue('Unique Name\tCasual Name\tBirthdate\tGroups\tOther Notes');
  await page.getByRole('button', { name: 'Copy template' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Unique Name\tCasual Name\tBirthdate\tGroups\tOther Notes');
});

test('private Contacts links and surfaces follow dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner-a', email: 'owner@example.com', roles: [] } }));
  await page.route('**/api/my/contacts/revision', route => route.fulfill({ json: { id: 'list-a', listRevision: 1 } }));
  await page.route('**/api/my/contacts/notes', route => route.fulfill({ json: { byTarget: {} } }));
  await page.route('**/api/my/contacts', route => route.fulfill({ json: { id: 'list-a', listRevision: 1, templateVersion: 1, schemaId: 'sample-schema', contacts: [], groups: [] } }));
  await page.route('**/my/contacts/**', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, { byTarget: {} }, true, true, undefined, false, 'owner-a') }));
  await page.goto('/my/contacts/');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const colors = await page.evaluate(() => {
    const link = document.querySelector('main a[href="/my/"]') || document.querySelector('main a');
    const body = getComputedStyle(document.body);
    const linkStyle = link ? getComputedStyle(link) : null;
    return { background: body.backgroundColor, color: body.color, link: linkStyle?.color };
  });
  expect(colors.background).not.toBe('rgb(255, 255, 255)');
  expect(colors.link).toBe('rgb(138, 180, 255)');
  for (const selector of ['main button', 'main input[type="text"]', 'main textarea', 'main select', '.app-bottombar button']) {
    const control = page.locator(selector).first();
    const style = await control.evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }));
    expect(style.background, selector).toBe('rgb(23, 26, 32)');
    expect(style.color, selector).toBe('rgb(241, 243, 245)');
  }
  await expect(page.locator('.app-bottombar button').first()).toBeVisible();
  await expect(page.locator('main select').first()).toHaveCSS('color-scheme', 'dark');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  for (const selector of ['main button', 'main input[type="text"]', 'main textarea', 'main select', '.app-bottombar button']) {
    const style = await page.locator(selector).first().evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }));
    expect(style.background, selector).toBe('rgb(255, 255, 255)');
    expect(style.color, selector).toBe('rgb(23, 23, 23)');
  }
});