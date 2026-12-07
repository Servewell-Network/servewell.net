import { expect, test } from '@playwright/test';
import { privateContactsPage } from '../../src/privateArea';

test('preserves a draft across duplicate tabs and lease loss', async ({ context, page }) => {
  await page.clock.install();
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let reservation: { leaseId: string; tabId: string; revision: number; leaseUntil: number } | null = null;
  let expireHeartbeat = false;
  let savedPayload: Record<string, unknown> | null = null;
  let groupsPayload: Record<string, unknown> | null = null;
  await context.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await context.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/my/contacts' && request.method() === 'GET') {
      await route.fulfill({ json: { id: 'list', listRevision: contact.revision + 1, contacts: [contact], groups: [] } });
      return;
    }
    if (url.pathname.endsWith('/reservation')) {
      const payload = request.postDataJSON() as { tabId: string; leaseId?: string };
      if (request.method() === 'POST') {
        if (reservation && reservation.tabId !== payload.tabId) {
          await route.fulfill({ status: 409, json: { error: { code: 'RESERVED_SAME_USER', message: 'Contact is being edited in another tab' } } });
          return;
        }
        reservation = { leaseId: 'lease-' + Math.random(), tabId: payload.tabId, revision: contact.revision, leaseUntil: Date.now() + 300000 };
        await route.fulfill({ json: reservation });
        return;
      }
      if (request.method() === 'PUT') {
        if (expireHeartbeat || !reservation || reservation.leaseId !== payload.leaseId) {
          reservation = null;
          await route.fulfill({ status: 409, json: { error: { code: 'LEASE_EXPIRED' } } });
          return;
        }
        await route.fulfill({ json: reservation });
        return;
      }
      reservation = null;
      await route.fulfill({ json: { status: 'released' } });
      return;
    }
    if (url.pathname.endsWith('/contact/alice') && request.method() === 'PUT') {
      savedPayload = request.postDataJSON() as Record<string, unknown>;
      contact.uniqueName = (savedPayload.fields as Record<string, string>)['contact.unique-name'];
      contact.revision += 1;
      reservation = null;
      await route.fulfill({ json: contact });
      return;
    }
    if (url.pathname.endsWith('/contact/alice/groups') && request.method() === 'PUT') {
      groupsPayload = request.postDataJSON() as Record<string, unknown>;
      contact.revision += 1;
      reservation = null;
      await route.fulfill({ json: { groups: [], listRevision: contact.revision + 1 } });
      return;
    }
    await route.fulfill({ status: 404, json: {} });
  });

  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await page.locator('#contact-alice input[name="uniqueName"][type="text"]').fill('Alice draft');
  await page.clock.fastForward(241000);
  await expect(page.getByText(/Reservation expires in (5[0-9]|60) seconds/)).toBeVisible();

  const other = await context.newPage();
  await other.goto('/my/contacts/');
  await other.getByRole('button', { name: 'Alice', exact: true }).click();
  await other.getByRole('button', { name: 'Edit contact' }).click();
  await expect(other.locator('#contacts-status')).toContainText('being edited in another tab');

  expireHeartbeat = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Reservation lost. Your draft is still here.')).toBeVisible();
  await expect(page.locator('#contact-alice input[name="uniqueName"][type="text"]')).toHaveValue('Alice draft');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expireHeartbeat = false;
  await page.getByRole('button', { name: 'Reacquire reservation' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Contact updated.');
  expect(savedPayload).toMatchObject({ baseRevision: 0, leaseId: expect.any(String), tabId: expect.any(String), fields: { 'contact.unique-name': 'Alice draft' } });
  await page.getByRole('button', { name: 'Alice draft', exact: true }).click();
  await page.getByLabel('Groups (comma-separated)').fill('Choir');
  await page.getByRole('button', { name: 'Save groups' }).click();
  await expect.poll(() => groupsPayload).toMatchObject({ baseRevision: 1, leaseId: expect.any(String), tabId: expect.any(String), groupNames: ['Choir'] });
});

test('shows editable fields instead of duplicate read-only values while editing', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: 'Al', birthdate: '1990-04-15', otherNotes: 'Contact details', revision: 0, groupIds: ['choir'], friendIds: ['bob'] };
  const friend = { id: 'bob', uniqueName: 'Bob', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: ['alice'] };
  const notes = { byTarget: { alice: [{ id: 'note', body: 'Separate popover note', isPrivate: false, createdAt: 1, updatedAt: 1 }] } };
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, notes) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    if (new URL(request.url()).pathname === '/api/my/contacts') {
      await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact, friend], groups: [{ id: 'choir', groupName: 'Choir' }] } });
    } else if (request.url().endsWith('/reservation')) {
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
    } else {
      await route.fulfill({ status: 404, json: {} });
    }
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await expect(popover.getByText('Contact details')).toBeVisible();
  await expect(popover.getByText('Casual Name: Al')).toBeVisible();
  await expect(popover.getByText('Birthdate: April 15 1990')).toBeVisible();
  await expect(popover.getByText('Groups: Choir')).toBeVisible();
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Alice');
  await expect(popover.getByText('Contact details', { exact: true })).toBeHidden();
  await expect(popover.getByText('Casual Name: Al')).toBeHidden();
  await expect(popover.getByText('Birthdate: April 15 1990')).toBeHidden();
  await expect(popover.getByText('Groups: Choir')).toBeHidden();
  await expect(popover.getByText('Separate popover note')).toBeVisible();
  await popover.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(popover.getByText('Contact details')).toBeVisible();
  await expect(popover.getByText('Casual Name: Al')).toBeVisible();
  await expect(popover.getByRole('button', { name: 'Edit contact' })).toBeVisible();
});

test('edits partially known birthdates without changing unknown components', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: '1800-??-??', otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  const payloads: Record<string, unknown>[] = [];
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/my/contacts' && request.method() === 'GET') {
      await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
    } else if (url.pathname.endsWith('/reservation')) {
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
    } else if (request.method() === 'POST' && url.pathname.endsWith('/contact')) {
      payloads.push(request.postDataJSON() as Record<string, unknown>);
      await route.fulfill({ status: 201, json: { id: 'created' } });
    } else if (request.method() === 'PUT' && url.pathname.endsWith('/contact/alice')) {
      payloads.push(request.postDataJSON() as Record<string, unknown>);
      await route.fulfill({ json: contact });
    } else {
      await route.fulfill({ status: 404, json: {} });
    }
  });
  await page.goto('/my/contacts/');
  const createForm = page.locator('#contact-create-form');
  await expect(createForm.getByLabel('Year')).toHaveValue('');
  await expect(createForm.getByLabel('Month').locator('option:checked')).toHaveText('Unknown');
  await createForm.getByLabel('Unique Name').fill('Bob');
  await createForm.getByLabel('Year').selectOption('1990');
  await createForm.getByRole('button', { name: 'Add contact' }).click();
  await expect.poll(() => payloads[0]).toMatchObject({ fields: { 'contact.birthdate': '1990-??-??' } });
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(page.getByText('Birthdate: 1800')).toBeVisible();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  const editor = page.locator('#contact-alice form').filter({ has: page.getByRole('button', { name: 'Save changes' }) });
  await expect(editor.getByLabel('Year')).toHaveValue('1800');
  await expect(editor.getByLabel('Month')).toHaveValue('');
  await editor.getByLabel('Year').selectOption('');
  await editor.getByLabel('Month').selectOption('02');
  await editor.getByLabel('Day').selectOption('29');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => payloads[1]).toMatchObject({ fields: { 'contact.birthdate': '????-02-29' } });
});