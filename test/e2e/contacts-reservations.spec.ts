import { expect, test } from '@playwright/test';
import { privateContactsPage } from '../../src/privateArea';

test('keeps the editor attached when filtering while notes are loading', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let releaseNotes!: () => void;
  let notesRequested!: () => void;
  const notesGate = new Promise<void>(resolve => { releaseNotes = resolve; });
  const notesStarted = new Promise<void>(resolve => { notesRequested = resolve; });
  const requests: string[] = [];
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push(`${request.method()} ${path}`);
    if (path === '/api/my/contacts') {
      await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
    } else if (path === '/api/my/contacts/notes') {
      notesRequested();
      await notesGate;
      await route.fulfill({ json: { byTarget: { alice: [{ id: 'note', body: 'Fresh note', isPrivate: false }] } } });
    } else if (path.endsWith('/reservation')) {
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
    } else {
      await route.fulfill({ status: 404, json: {} });
    }
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await notesStarted;
  await page.getByLabel('Filter contacts').fill('Bob');
  releaseNotes();
  const popover = page.locator('#contact-popover-alice');
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Alice');
  await expect(popover.getByRole('textbox', { name: 'Note' })).toHaveValue('Fresh note');
  await popover.getByLabel('Unique Name').fill('Alice draft');
  await popover.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toHaveCount(0);
  await expect.poll(() => requests).toContain('DELETE /api/my/contacts/contact/alice/reservation');
});

for (const outcome of ['cancel', 'failure'] as const) {
  test(`clears a pending editor after ${outcome} while filtering`, async ({ page }) => {
    const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
    let releaseNotes!: () => void;
    let notesRequested!: () => void;
    const notesGate = new Promise<void>(resolve => { releaseNotes = resolve; });
    const notesStarted = new Promise<void>(resolve => { notesRequested = resolve; });
    let notesRequests = 0;
    let releases = 0;
    await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
    await page.route('**/api/my/contacts**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/api/my/contacts') {
        await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
      } else if (path === '/api/my/contacts/notes') {
        notesRequests += 1;
        if (notesRequests === 1) {
          notesRequested();
          await notesGate;
          await route.fulfill({ status: 503, json: {} }).catch(() => {});
        } else {
          await route.fulfill({ json: { byTarget: {} } });
        }
      } else if (path.endsWith('/reservation')) {
        if (request.method() === 'DELETE') releases += 1;
        await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
      } else {
        await route.fulfill({ status: 404, json: {} });
      }
    });
    await page.goto('/my/contacts/');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await notesStarted;
    await page.getByLabel('Filter contacts').fill('Bob');
    if (outcome === 'cancel') {
      await page.locator('#contact-popover-alice').getByRole('button', { name: 'Close', exact: true }).click();
    }
    releaseNotes();
    await expect.poll(() => releases).toBe(1);
    await expect(page.getByRole('button', { name: 'Alice', exact: true })).toHaveCount(0);
    if (outcome === 'failure') await expect(page.locator('#contacts-status')).toContainText('Could not refresh notes.');
    await page.getByLabel('Filter contacts').fill('');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await page.getByRole('button', { name: 'Edit contact' }).click();
    await expect(page.locator('#contact-popover-alice').getByLabel('Unique Name')).toHaveValue('Alice');
    await page.locator('#contact-popover-alice').getByRole('button', { name: 'Cancel' }).click();
  });
}

test('releases a reservation acquired after the pending editor is closed', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let releaseReservation!: () => void;
  let reservationRequested!: () => void;
  const reservationGate = new Promise<void>(resolve => { releaseReservation = resolve; });
  const reservationStarted = new Promise<void>(resolve => { reservationRequested = resolve; });
  const requests: string[] = [];
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push(`${request.method()} ${path}`);
    if (path === '/api/my/contacts') {
      await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
    } else if (path.endsWith('/reservation')) {
      if (request.method() === 'POST') {
        reservationRequested();
        await reservationGate;
      }
      await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
    } else {
      await route.fulfill({ status: 404, json: {} });
    }
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await reservationStarted;
  await page.getByLabel('Filter contacts').fill('Bob');
  await page.locator('#contact-popover-alice').getByRole('button', { name: 'Close', exact: true }).click();
  releaseReservation();
  await expect.poll(() => requests).toContain('DELETE /api/my/contacts/contact/alice/reservation');
  await expect(page.getByRole('button', { name: 'Alice', exact: true })).toHaveCount(0);
  expect(requests).not.toContain('GET /api/my/contacts/notes');
});

test('loads current notes after reserving and preserves note drafts on reacquisition', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: 'Legacy note', revision: 3, groupIds: [], friendIds: [] };
  const staleNote = { id: 'old', body: 'Old note', isPrivate: false, createdAt: 1, updatedAt: 1 };
  const freshNote = { id: 'new', body: 'New private note', isPrivate: true, createdAt: 2, updatedAt: 2 };
  const requests: string[] = [];
  let loseLease = false;
  let payload: { noteChanges: { upsert: { id?: string; body: string; isPrivate: boolean }[]; deleteIds: string[] } } | null = null;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, { byTarget: { alice: [staleNote] } }) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push(`${request.method()} ${path}`);
    if (path === '/api/my/contacts') {
      await route.fulfill({ json: { id: 'list', listRevision: 4, contacts: [contact], groups: [] } });
    } else if (path === '/api/my/contacts/notes') {
      await route.fulfill({ json: { byTarget: { alice: [staleNote, freshNote] } } });
    } else if (path.endsWith('/reservation')) {
      if (request.method() === 'PUT' && loseLease) {
        await route.fulfill({ status: 409, json: { error: { code: 'LEASE_EXPIRED' } } });
      } else {
        await route.fulfill({ json: { leaseId: 'lease', revision: 3, leaseUntil: Date.now() + 300000 } });
      }
    } else if (path.endsWith('/contact/alice') && request.method() === 'PUT') {
      payload = request.postDataJSON();
      await route.fulfill({ json: contact });
    } else {
      await route.fulfill({ status: 404, json: {} });
    }
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  const rows = popover.locator('.note-row');
  await expect(rows).toHaveCount(3);
  expect(requests.indexOf('POST /api/my/contacts/contact/alice/reservation')).toBeLessThan(requests.indexOf('GET /api/my/contacts/notes'));
  await expect(rows.nth(2).getByRole('textbox')).toHaveValue('New private note');
  await expect(rows.nth(2).getByRole('checkbox', { name: 'Private' })).toBeChecked();
  await popover.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(popover.locator('details.private-notes')).toHaveCount(1);
  await expect(popover.getByText('New private note')).toBeHidden();
  await popover.locator('details.private-notes summary').click();
  await expect(popover.getByText('New private note')).toBeVisible();
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await expect(rows).toHaveCount(3);
  await rows.nth(1).getByRole('textbox').fill('Edited draft');
  loseLease = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(popover.getByRole('button', { name: 'Reacquire reservation' })).toBeVisible();
  loseLease = false;
  await popover.getByRole('button', { name: 'Reacquire reservation' }).click();
  await expect(popover.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await expect(rows.nth(1).getByRole('textbox')).toHaveValue('Edited draft');
  expect(requests.filter(request => request === 'GET /api/my/contacts/notes')).toHaveLength(2);
  await popover.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Contact updated.');
  expect(payload).toMatchObject({ noteChanges: { upsert: [
    { body: 'Legacy note', isPrivate: false },
    { id: 'old', body: 'Edited draft', isPrivate: false }
  ], deleteIds: [] } });
});

for (const failure of ['http error', 'malformed response', 'revision mismatch']) {
test(`releases the reservation when opening fails with ${failure}`, async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  const requests: string[] = [];
  let release: { tabId: string; leaseId: string } | null = null;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push(`${request.method()} ${path}`);
    if (path === '/api/my/contacts') {
      await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
    } else if (path === '/api/my/contacts/notes') {
      await route.fulfill({ status: failure === 'http error' ? 503 : 200, json: {} });
    } else if (path.endsWith('/reservation')) {
      if (request.method() === 'DELETE') release = request.postDataJSON();
      await route.fulfill({ json: { leaseId: 'lease', revision: failure === 'revision mismatch' ? 1 : 0, leaseUntil: Date.now() + 300000 } });
    } else {
      await route.fulfill({ status: 404, json: {} });
    }
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await expect(page.locator('#contacts-status')).toContainText(failure === 'revision mismatch' ? 'This contact changed.' : 'Could not refresh notes.');
  await expect(popover.locator('form.contact-edit-form')).toBeHidden();
  await expect(popover.getByRole('button', { name: 'Edit contact' })).toBeEnabled();
  expect(requests).toContain('DELETE /api/my/contacts/contact/alice/reservation');
  expect(release).toMatchObject({ leaseId: 'lease', tabId: expect.any(String) });
  if (failure === 'revision mismatch') expect(requests).not.toContain('GET /api/my/contacts/notes');
});
}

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
    if (url.pathname === '/api/my/contacts/notes' && request.method() === 'GET') {
      await route.fulfill({ json: { byTarget: {} } });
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
    } else if (new URL(request.url()).pathname === '/api/my/contacts/notes') {
      await route.fulfill({ json: notes });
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
  await expect(popover.getByText('Separate popover note')).toBeVisible();
  await expect(popover.getByText('Casual Name: Al')).toBeVisible();
  await expect(popover.getByText('Birthdate: April 15 1990')).toBeVisible();
  await expect(popover.getByText('Groups: Choir')).toBeVisible();
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  await expect(popover.getByLabel('Unique Name')).toHaveValue('Alice');
  await expect(popover.getByText('Contact details', { exact: true })).toBeHidden();
  await expect(popover.getByText('Casual Name: Al')).toBeHidden();
  await expect(popover.getByText('Birthdate: April 15 1990')).toBeHidden();
  await expect(popover.getByText('Groups: Choir')).toBeHidden();
  await expect(popover.getByText('Separate popover note')).toBeHidden();
  const editor = popover.locator('form.contact-edit-form');
  const notesFields = editor.getByRole('textbox', { name: 'Note' });
  await expect(notesFields).toHaveCount(2);
  await expect(notesFields.nth(0)).toHaveValue('Contact details');
  await expect(notesFields.nth(1)).toHaveValue('Separate popover note');
  const layout = await editor.evaluate(form => {
    const textarea = form.querySelector('textarea[name="note"]')!;
    const date = form.querySelector('fieldset')!;
    const referenceInput = form.querySelector('input[name="uniqueName"]')!;
    const formWidth = form.getBoundingClientRect().width;
    return {
      formWidth,
      notesWidth: textarea.getBoundingClientRect().width,
      dateWidth: date.getBoundingClientRect().width,
      notesFont: getComputedStyle(textarea).fontFamily,
      inputFont: getComputedStyle(referenceInput).fontFamily,
      notesFontSize: getComputedStyle(textarea).fontSize,
      inputFontSize: getComputedStyle(referenceInput).fontSize
    };
  });
  expect(layout.notesWidth).toBeGreaterThan(layout.formWidth - 3);
  expect(layout.dateWidth).toBeLessThanOrEqual(layout.formWidth);
  expect(layout.notesFont).toBe(layout.inputFont);
  expect(layout.notesFontSize).toBe(layout.inputFontSize);
  await popover.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(popover.getByText('Contact details')).toBeVisible();
  await expect(popover.getByText('Separate popover note')).toBeVisible();
  await expect(popover.getByText('Casual Name: Al')).toBeVisible();
  await expect(popover.getByRole('button', { name: 'Edit contact' })).toBeVisible();
});

for (const viewport of [{ width: 375, height: 700 }, { width: 1220, height: 700 }]) {
  test(`contact editor fits the popover at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const apiRequests: string[] = [];
    page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/my/contacts')) apiRequests.push(request.url()); });
    const sample = privateContactsPage(false, { byTarget: { alice: [{ id: 'note', body: 'Separate note', isPrivate: false, createdAt: 1, updatedAt: 1 }] } }, false, false, {
      id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema',
      contacts: [{ id: 'alice', uniqueName: 'Alice', casualName: 'Al', birthdate: '1992-04-17', otherNotes: 'Contact details', revision: 0, groupIds: [], friendIds: [] }], groups: []
    }, true);
    await page.route('**/my/contacts/preview/**', route => route.fulfill({ contentType: 'text/html', body: sample }));
    await page.goto('/my/contacts/preview/?state=editor');
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    const popover = page.locator('#contact-popover-alice');
    await popover.getByRole('button', { name: 'Edit contact' }).click();
    const editor = popover.locator('form.contact-edit-form');
    await expect(popover.getByText('Separate note')).toBeHidden();
    const noteFields = editor.getByRole('textbox', { name: 'Note', exact: true });
    await expect(noteFields).toHaveCount(2);
    await expect(noteFields.nth(0)).toHaveValue('Contact details');
    await expect(noteFields.nth(1)).toHaveValue('Separate note');
    const dimensions = await editor.evaluate(form => {
      const bounds = form.getBoundingClientRect();
      const date = form.querySelector('fieldset')!.getBoundingClientRect();
      const notes = form.querySelector('textarea[name="note"]')!.getBoundingClientRect();
      const popoverElement = form.closest('.contact-popover')!;
      return { formWidth: bounds.width, dateWidth: date.width, notesWidth: notes.width, scrollWidth: popoverElement.scrollWidth, clientWidth: popoverElement.clientWidth };
    });
    expect(dimensions.notesWidth).toBeGreaterThan(dimensions.formWidth - 3);
    expect(dimensions.dateWidth).toBeLessThanOrEqual(dimensions.formWidth);
    if (viewport.width > 600) expect(dimensions.dateWidth).toBeLessThan(dimensions.formWidth * 0.9);
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
    await noteFields.nth(1).fill('Sample draft');
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.locator('#contacts-status')).toContainText('Sample edits are not saved.');
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Alice', exact: true }).click();
    await expect(popover.getByText('Separate note')).toBeVisible();
    expect(apiRequests).toEqual([]);
  });
}

test('replaces notes atomically, preserves drafts on failure, and converts legacy references', async ({ page }) => {
  const bobId = '22222222-2222-4222-8222-222222222222';
  const legacy = `Visit https://example.org/guide. [Bob](#contact-${bobId}) <img src=x>`;
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: legacy, revision: 0, groupIds: [], friendIds: [] };
  const bob = { id: bobId, uniqueName: 'Bob', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let notes = [
    { id: 'public', body: 'Public note', isPrivate: false, createdAt: 1, updatedAt: 1 },
    { id: 'private-one', body: 'Private one', isPrivate: true, createdAt: 2, updatedAt: 2 },
    { id: 'private-two', body: 'Private two', isPrivate: true, createdAt: 3, updatedAt: 3 }
  ];
  const requests: string[] = [];
  const payloads: { fields: Record<string, string>; noteChanges: { upsert: { id?: string; body: string; isPrivate: boolean }[]; deleteIds: string[] } }[] = [];
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, { byTarget: { alice: notes } }) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push(`${request.method()} ${path}`);
    if (path === '/api/my/contacts' && request.method() === 'GET') {
      await route.fulfill({ json: { id: 'list', listRevision: contact.revision + 1, contacts: [contact, bob], groups: [] } });
    } else if (path === '/api/my/contacts/notes' && request.method() === 'GET') {
      await route.fulfill({ json: { byTarget: { alice: notes } } });
    } else if (path.endsWith('/reservation')) {
      await route.fulfill({ json: { leaseId: 'lease', revision: contact.revision, leaseUntil: Date.now() + 300000 } });
    } else if (path.endsWith('/contact/alice') && request.method() === 'PUT') {
      const payload = request.postDataJSON() as typeof payloads[number];
      payloads.push(payload);
      if (payload.noteChanges.upsert.some(note => note.body === '')) {
        await route.fulfill({ status: 400, json: { error: { code: 'VALIDATION_FAILED', message: 'Review the highlighted fields' }, fieldErrors: { notes: 'Note body is required.' } } });
        return;
      }
      contact.otherNotes = payload.fields['contact.other-notes'];
      contact.revision += 1;
      notes = notes.filter(note => !payload.noteChanges.deleteIds.includes(note.id));
      for (const [index, note] of payload.noteChanges.upsert.entries()) {
        const existing = notes.find(item => item.id === note.id);
        if (existing) Object.assign(existing, note);
        else notes.push({ ...note, id: `new-${index}`, createdAt: index, updatedAt: index });
      }
      await route.fulfill({ json: contact });
    } else {
      await route.fulfill({ status: 404, json: {} });
    }
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  const disclosure = popover.locator('details.private-notes');
  await expect(disclosure).toHaveCount(1);
  await expect(disclosure).not.toHaveAttribute('open', '');
  await expect(disclosure.locator('article')).toHaveCount(2);
  await expect(popover.getByText('Private one')).toBeHidden();
  await disclosure.locator('summary').click();
  await expect(popover.getByText('Private one')).toBeVisible();
  await expect(popover.getByText('Private two')).toBeVisible();
  await expect(popover.getByRole('button', { name: 'Edit note' })).toHaveCount(0);
  await expect(popover.getByRole('button', { name: 'Add note', exact: true })).toHaveCount(0);
  await expect(popover.getByRole('link', { name: 'https://example.org/guide' })).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(popover.locator('img')).toHaveCount(0);
  await popover.getByRole('button', { name: '@Bob' }).click();
  await expect(page.locator(`#contact-popover-${bobId}`)).toBeVisible();
  await page.locator(`#contact-popover-${bobId}`).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  let editor = popover.locator('form.contact-edit-form');
  let rows = editor.locator('.note-row');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0).getByRole('textbox')).toHaveValue(legacy);
  await expect(rows.nth(0).getByRole('checkbox', { name: 'Private' })).not.toBeChecked();
  await expect(rows.nth(2).getByRole('checkbox', { name: 'Private' })).toBeChecked();
  await rows.nth(0).getByRole('textbox').fill('Cancelled draft');
  await rows.nth(2).getByRole('button', { name: 'Remove note' }).click();
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  editor = popover.locator('form.contact-edit-form');
  rows = editor.locator('.note-row');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0).getByRole('textbox')).toHaveValue(legacy);
  await rows.nth(1).getByRole('textbox').fill('');
  await rows.nth(2).getByRole('textbox').fill('Edited private');
  await rows.nth(2).getByRole('checkbox', { name: 'Private' }).uncheck();
  await rows.nth(3).getByRole('button', { name: 'Remove note' }).click();
  await editor.getByRole('button', { name: 'Add new note' }).click();
  await rows.nth(3).getByRole('textbox').fill('@Contacts.Bob');
  await rows.nth(3).getByRole('option', { name: 'Bob' }).click();
  await expect(rows.nth(3).getByRole('textbox')).toHaveValue(`[Bob](#contact-${bobId})`);
  await rows.nth(3).getByRole('checkbox', { name: 'Private' }).check();
  await editor.getByRole('button', { name: 'Add new note' }).click();
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Note body is required.');
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(2).getByRole('textbox')).toHaveValue('Edited private');
  expect(payloads[0].noteChanges.upsert).toContainEqual({ id: 'public', body: '', isPrivate: false });
  expect(payloads[0].noteChanges.upsert).toHaveLength(4);
  await rows.nth(1).getByRole('button', { name: 'Remove note' }).click();
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Contact updated.');
  expect(payloads[1]).toMatchObject({ fields: { 'contact.other-notes': '' }, noteChanges: { upsert: [
    { body: legacy, isPrivate: false },
    { id: 'private-one', body: 'Edited private', isPrivate: false },
    { body: `[Bob](#contact-${bobId})`, isPrivate: true }
  ], deleteIds: ['public', 'private-two'] } });
  const saveIndex = requests.lastIndexOf('PUT /api/my/contacts/contact/alice');
  expect(requests.slice(saveIndex + 1, saveIndex + 3)).toEqual(['GET /api/my/contacts/notes', 'GET /api/my/contacts']);
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(popover.getByRole('link', { name: 'https://example.org/guide' })).toHaveAttribute('href', 'https://example.org/guide');
  await expect(popover.locator('img')).toHaveCount(0);
  await popover.getByRole('button', { name: '@Bob', exact: true }).click();
  await expect(page.locator(`#contact-popover-${bobId}`)).toBeVisible();
  await page.locator(`#contact-popover-${bobId}`).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  editor = popover.locator('form.contact-edit-form');
  rows = editor.locator('.note-row');
  await expect(editor).toBeVisible();
  await expect(rows).toHaveCount(3);
  while (await rows.count()) await rows.first().getByRole('button', { name: 'Remove note' }).click();
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Contact updated.');
  expect(payloads[2].noteChanges).toEqual({ upsert: [], deleteIds: expect.arrayContaining(['new-0', 'private-one', 'new-2']) });
});

test('sends small note changes for large collections and preserves drafts after 413', async ({ page }) => {
  test.setTimeout(60000);
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  const largeBody = '😀'.repeat(20000);
  let notes = Array.from({ length: 54 }, (_, index) => ({ id: `note-${index}`, body: largeBody, isPrivate: index % 2 === 0, createdAt: index, updatedAt: index }));
  const payloads: { fields: Record<string, string>; noteChanges: { upsert: { id?: string; body: string; isPrivate: boolean }[]; deleteIds: string[] } }[] = [];
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true, { byTarget: { alice: notes } }) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/my/contacts' && request.method() === 'GET') await route.fulfill({ json: { id: 'list', listRevision: contact.revision, contacts: [contact], groups: [] } });
    else if (path === '/api/my/contacts/notes') await route.fulfill({ json: { byTarget: { alice: notes } } });
    else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: contact.revision, leaseUntil: Date.now() + 300000 } });
    else if (path.endsWith('/contact/alice') && request.method() === 'PUT') {
      const payload = request.postDataJSON() as typeof payloads[number];
      payloads.push(payload);
      if (Buffer.byteLength(request.postData() || '', 'utf8') > 4 * 1024 * 1024) {
        await route.fulfill({ status: 413, body: 'too large' });
        return;
      }
      notes = notes.filter(note => !payload.noteChanges.deleteIds.includes(note.id));
      for (const note of payload.noteChanges.upsert) {
        const existing = notes.find(item => item.id === note.id);
        if (existing) Object.assign(existing, note);
        else notes.push({ ...note, id: 'added', createdAt: 100, updatedAt: 100 });
      }
      contact.uniqueName = payload.fields['contact.unique-name'];
      contact.revision++;
      await route.fulfill({ json: contact });
    } else await route.fulfill({ status: 404 });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  const popover = page.locator('#contact-popover-alice');
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  let editor = popover.locator('form.contact-edit-form');
  let rows = editor.locator('.note-row');
  await expect(rows).toHaveCount(54);
  await rows.nth(1).getByRole('textbox').fill('Edited');
  await rows.nth(2).getByRole('button', { name: 'Remove note' }).click();
  await editor.getByRole('button', { name: 'Add new note' }).click();
  await rows.last().getByRole('textbox').fill('Added');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Contact updated.');
  expect(payloads[0].noteChanges).toEqual({ upsert: [{ id: 'note-1', body: 'Edited', isPrivate: false }, { body: 'Added', isPrivate: false }], deleteIds: ['note-2'] });
  expect(notes.find(note => note.id === 'note-0')).toMatchObject({ body: largeBody, isPrivate: true });
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await popover.getByRole('button', { name: 'Edit contact' }).click();
  editor = popover.locator('form.contact-edit-form');
  rows = editor.locator('.note-row');
  await expect(rows).toHaveCount(54);
  await editor.locator('textarea[name="note"]').evaluateAll((textareas, body) => {
    for (const textarea of textareas) (textarea as HTMLTextAreaElement).value = body;
  }, '🚀'.repeat(20000));
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('4 MiB request limit');
  await expect(editor).toBeVisible();
  await expect(rows.first().getByRole('textbox')).toHaveValue('🚀'.repeat(20000));
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  expect(payloads[1].noteChanges.upsert).toHaveLength(54);
  expect(contact.revision).toBe(1);
});

test('retains note deletion for a former ambassador', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  const notes = { byTarget: { alice: [{ id: 'note', body: 'Private note', isPrivate: true, createdAt: 1, updatedAt: 1 }] } };
  let deleted = false;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(false, notes, true, true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
    else if (path === '/api/my/contacts/notes/note' && request.method() === 'DELETE') { deleted = true; await route.fulfill({ json: {} }); }
    else if (path === '/api/my/contacts/notes') await route.fulfill({ json: { byTarget: {} } });
    else await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.locator('details.private-notes summary').click();
  await page.getByRole('button', { name: 'Delete note' }).click();
  await expect.poll(() => deleted).toBe(true);
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(page.locator('details.private-notes')).toHaveCount(0);
});

test('reports a saved contact separately from a failed note refresh', async ({ page }) => {
  const contact = { id: 'alice', uniqueName: 'Alice', casualName: '', birthdate: null, otherNotes: '', revision: 0, groupIds: [], friendIds: [] };
  let noteReads = 0;
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(true) }));
  await page.route('**/api/my/contacts**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/my/contacts') await route.fulfill({ json: { id: 'list', listRevision: 1, contacts: [contact], groups: [] } });
    else if (path === '/api/my/contacts/notes' && ++noteReads === 1) await route.fulfill({ json: { byTarget: {} } });
    else if (path.endsWith('/reservation')) await route.fulfill({ json: { leaseId: 'lease', revision: 0, leaseUntil: Date.now() + 300000 } });
    else if (path.endsWith('/contact/alice') && request.method() === 'PUT') await route.fulfill({ json: contact });
    else await route.fulfill({ status: 503, json: {} });
  });
  await page.goto('/my/contacts/');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toContainText('Contact saved, but contacts could not be refreshed. Reload the page.');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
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
    } else if (url.pathname === '/api/my/contacts/notes' && request.method() === 'GET') {
      await route.fulfill({ json: { byTarget: {} } });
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