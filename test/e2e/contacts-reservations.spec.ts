import { expect, test } from '@playwright/test';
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
  await expect(page.locator('#trash-empty')).toBeVisible();
  await expect(page.locator('#trash-status')).toHaveText('0 contacts in Trash');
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
  await expect(page.locator('#trash-empty')).toBeVisible();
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
      if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease-a', revision: 0, leaseUntil: Date.now() + 300000 } });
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
      } else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease-a', revision: 0, leaseUntil: Date.now() + 300000 } });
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
    if (path.endsWith('/reservation') && request.method() === 'POST') { requested(); await gate; await route.fulfill({ json: { leaseId: 'late-lease', revision: 0, leaseUntil: Date.now() + 300000 } }); }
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
        else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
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
    else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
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
    else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: 'Private note', isPrivate: true }] } } });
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
      else if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: 1, contacts, groups: [] } });
      else if (path.endsWith('/notes')) await route.fulfill({ json: { byTarget: {} } });
      else await route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/my/contacts/');
    await expect(page.getByRole('button', { name: 'Alice', exact: true })).toBeVisible();
    const popover = page.locator('#contact-popover-alice');
    if (draft !== 'create' && draft !== 'import') await page.getByRole('button', { name: 'Alice', exact: true }).click();
    const field = draft === 'create' ? page.locator('#contact-create-form input[name="uniqueName"]')
      : draft === 'friend' ? popover.locator('select[name="friendIds"]')
      : draft === 'group' ? popover.locator('input[name="groupNames"]')
      : draft === 'add' ? popover.getByLabel('Add a name-only Friend')
      : page.locator('#contact-import-source');
    if (draft === 'friend') await field.selectOption('bob');
    else await field.fill('Unsaved draft');
    const before = revisionRequests;
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')); document.dispatchEvent(new Event('visibilitychange')); });
    await expect.poll(() => revisionRequests).toBeGreaterThan(before);
    if (draft === 'friend') await expect(field).toHaveValues(['bob']);
    else await expect(field).toHaveValue('Unsaved draft');
    if (draft === 'friend') await field.selectOption([]);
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
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
    } else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  const editor = page.locator('.contact-edit-form');
  await editor.getByLabel('Unique Name').fill('Editor draft');
  await expect.poll(() => renewals).toBeGreaterThan(0);
  const before = renewals;
  const revisionsBefore = revisionRequests;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => renewals).toBeGreaterThan(before);
  await expect.poll(() => revisionRequests).toBeGreaterThan(revisionsBefore);
  await expect(editor.getByLabel('Unique Name')).toHaveValue('Editor draft');
});

test('discards an in-flight refresh when a draft appears and coalesces resume events', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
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
    else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
    else if (path.endsWith('/friends') && request.method() === 'PUT') {
      friendsPayload = request.postDataJSON();
      await route.fulfill({ json: {} });
    } else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await expect(page.locator('.contact')).toHaveCount(1000);
  const counts = () => page.evaluate(() => ({
    elements: document.querySelectorAll('#contact-list *').length,
    friendOptions: document.querySelectorAll('#contact-list select[name="friendIds"] option').length,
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
  await first.locator('select[name="friendIds"]').selectOption([secondId, contacts[2].id]);
  await first.getByRole('button', { name: 'Save Friends' }).click();
  await expect.poll(() => friendsPayload).toEqual({ baseRevision: 7, friendIds: [secondId, contacts[2].id] });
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
  await second.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.contact')).toHaveCount(0);
});

test('lazily opens a large synthetic editor preview without API calls', async ({ page }) => {
  const contacts = Array.from({ length: 120 }, (_, index) => ({
    id: `sample-${index}`, uniqueName: `Sample ${index}`, casualName: '', birthdate: null,
    otherNotes: '', revision: 0, groupIds: [], friendIds: []
  }));
  const snapshot = { id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema', contacts: [], groups: [] };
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
  await expect(editor.getByLabel('Casual Name')).toHaveValue('Sample 0');
  await expect(editor.getByLabel('Birthdate')).toHaveValue('');
  await expect(editor.getByLabel('Groups')).toHaveValue('');
  await expect(editor.getByLabel('Other Notes')).toHaveValue('');
});

test('imports expose a copyable tab-separated header template', async ({ page, context }) => {
  const base = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8791';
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