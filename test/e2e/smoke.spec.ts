import { expect, test } from '@playwright/test';
import { privateContactsPage } from '../../src/privateArea';

test('features page loads and contains table rows', async ({ page }) => {
  await page.goto('/features');
  await expect(page.locator('h1')).toContainText('Features');
  const rowCount = await page.locator('.features-table tbody tr').count();
  expect(rowCount).toBeGreaterThan(0);

  const ids = await page.locator('.features-table tbody tr').evaluateAll((rows) =>
    rows.map((row) => row.id).filter((id) => id.startsWith('need-'))
  );
  expect(ids.length).toBeGreaterThan(0);
  expect(ids.some((id) => id.startsWith('feat-'))).toBe(false);
});

test('whats-next page loads and contains table rows', async ({ page }) => {
  await page.goto('/whats-next');
  await expect(page.locator('h1')).toContainText("What's Next");
  const rowCount = await page.locator('.features-table tbody tr').count();
  expect(rowCount).toBeGreaterThan(0);
});

test('visual preview page advances slides', async ({ page }) => {
  await page.goto('/visual-test-preview.html');
  await expect(page.locator('h1')).toContainText('Visual Pre-Deploy Preview');
  await expect(page.locator('#slideCounter')).toContainText('Slide 1');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideCounter')).toContainText('Slide 2');
});

test('visual preview checks authentication for both Contacts sample slides', async ({ page }) => {
  let signedIn = false;
  const sample = privateContactsPage(false, { byTarget: {} }, false, false, {
    id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema',
    contacts: [{ id: 'sample-alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: []
  });
  const emptySample = privateContactsPage(false, { byTarget: {} }, false, false, {
    id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema', contacts: [], groups: []
  });
  await page.route('**/my/contacts/preview/**', async route => {
    const empty = new URL(route.request().url()).searchParams.get('state') === 'empty';
    await route.fulfill({ contentType: 'text/html', body: signedIn ? (empty ? emptySample : sample) : '<!doctype html><h1>Sign in</h1>' });
  });
  await page.goto('/visual-test-preview.html');
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.evaluate(() => { eval("index = slides.findIndex(slide => slide.title === 'Contacts sample - Wide'); render(true)"); });
  await expect(page.locator('#slideTitle')).toContainText('Contacts sample - Wide');
  await expect(page.locator('#slideDetail')).toContainText('failed: Contacts sample unavailable');
  signedIn = true;
  await page.getByRole('button', { name: 'Reload Frame' }).click();
  await expect(page.locator('#slideDetail')).not.toContainText('failed');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideDetail')).toContainText('complete');
  await expect(page.frameLocator('#previewFrame').locator('#contact-popover-sample-alice')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideTitle')).toContainText('Contacts sample - Narrow');
  await expect(page.locator('#previewFrame')).toHaveAttribute('width', '375');
  await expect(page.locator('#slideDetail')).not.toContainText('failed');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideDetail')).toContainText('complete');
  await expect(page.frameLocator('#previewFrame').locator('#contact-popover-sample-alice')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideTitle')).toContainText('Contacts empty sample - Wide');
  await expect(page.frameLocator('#previewFrame').locator('#contacts-empty')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideTitle')).toContainText('Contacts empty sample - Narrow');
  await expect(page.frameLocator('#previewFrame').locator('#contacts-empty')).toBeVisible();
});

test('synthetic Contacts editor never writes to the Contacts API', async ({ page }) => {
  const sample = privateContactsPage(false, { byTarget: {} }, false, false, {
    id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema',
    contacts: [{ id: 'sample-alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: []
  }, true);
  const apiRequests: string[] = [];
  await page.route('**/my/contacts/preview/**', route => route.fulfill({ contentType: 'text/html', body: sample }));
  await page.route('**/api/my/contacts**', route => { apiRequests.push(route.request().url()); return route.abort(); });
  await page.goto('/my/contacts/preview/?state=editor');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  await page.locator('#contact-sample-alice input[name="uniqueName"][type="text"]').fill('Synthetic change');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toHaveText('Sample edits are not saved.');
  await expect(page.locator('#contact-sample-alice input[name="uniqueName"][type="text"]')).toHaveValue('Synthetic change');
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(apiRequests).toEqual([]);
});

test('visual preview opens synthetic reference and editor states at both widths', async ({ page }) => {
  const fixture = {
    id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema',
    contacts: [
      { id: '11111111-1111-4111-8111-111111111111', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] },
      { id: '44444444-4444-4444-8444-444444444444', uniqueName: 'Sam Rivera', revision: 0, groupIds: [], friendIds: [], otherNotes: '[Alice](#contact-11111111-1111-4111-8111-111111111111)' }
    ], groups: []
  };
  const apiRequests: string[] = [];
  await page.route('**/api/my/contacts**', route => { apiRequests.push(route.request().url()); return route.abort(); });
  await page.route('**/my/contacts/preview/**', route => {
    const editor = new URL(route.request().url()).searchParams.get('state') === 'editor';
    return route.fulfill({ contentType: 'text/html', body: privateContactsPage(false, { byTarget: {} }, false, false, fixture, editor) });
  });
  await page.goto('/visual-test-preview.html');
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.evaluate(() => { eval("index = slides.findIndex(slide => slide.title === 'Contacts reference sample - Wide'); render(true)"); });
  for (const width of ['Wide', 'Narrow']) {
    await expect(page.locator('#slideTitle')).toContainText('Contacts reference sample - ' + width);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('#slideDetail')).toContainText('complete');
    await expect(page.frameLocator('#previewFrame').locator('#contact-popover-44444444-4444-4444-8444-444444444444').getByRole('button', { name: '@Alice' })).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
  }
  for (const width of ['Wide', 'Narrow']) {
    await expect(page.locator('#slideTitle')).toContainText('Contacts editor sample - ' + width);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('#slideDetail')).toContainText('complete');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('#slideDetail')).toContainText('complete');
    await expect(page.frameLocator('#previewFrame').getByRole('button', { name: 'Save changes' })).toBeVisible();
    if (width === 'Wide') await page.getByRole('button', { name: 'Next' }).click();
  }
  expect(apiRequests).toEqual([]);
});

test('task popover opens from feature name click', async ({ page }) => {
  await page.goto('/features');
  const firstTask = page.locator('.task-name').first();
  await firstTask.click();
  await expect(page.locator('#popoverPanel')).toBeVisible();
  await expect(page.locator('#popoverTitle')).not.toHaveText('');
});

test('vote popover renders vote controls and accepts click', async ({ page }) => {
  await page.goto('/features');
  const firstVotesCell = page.locator('.votes-cell').first();
  await firstVotesCell.click();

  const upBtn = page.locator('#voteUpBtn');
  const downBtn = page.locator('#voteDownBtn');
  await expect(upBtn).toBeVisible();
  await expect(downBtn).toBeVisible();

  const voteResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/api/vote/') && response.request().method() === 'POST'
  );
  await upBtn.click();
  const voteResponse = await voteResponsePromise;
  expect([200, 400]).toContain(voteResponse.status());
  if (voteResponse.status() === 400) {
    const body = await voteResponse.json() as { error?: string };
    const errorText = body.error || '';
    expect(errorText).toContain('already voted');
    await expect(page.locator('#voteFeedbackPopover')).toContainText(errorText);
  }

  await expect(firstVotesCell.locator('.votes-unverified')).toBeVisible();
});

test('verse number popover shows link action and copy feedback', async ({ page }) => {
  await page.goto('/-/Revelation/22');

  const verseButton = page.locator('button.verse-num:visible').first();
  await verseButton.click();

  const versePopover = page.locator('#verse-number-popover');
  await expect(versePopover).toBeVisible();
  await expect(versePopover).toContainText('More content is expected here in the future.');

  await versePopover.getByRole('button', { name: 'Link' }).click();
  await expect(page.locator('#verse-link-copied-popover')).toContainText('link copied');
});

test('auth modal opens from auth button', async ({ page }) => {
  await page.goto('/features');
  await page.evaluate(() => {
    const button = document.querySelector('[data-auth-button]') as HTMLButtonElement | null;
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await expect(page.locator('[data-auth-modal]')).toBeVisible();
  await expect(page.locator('[data-auth-modal] [data-auth-email]')).toBeVisible();
});

test('signed-in menu status links to the My page', async ({ page }) => {
  let authRequestIntercepted = false;
  await page.route('**/api/auth/me**', (route) => {
    authRequestIntercepted = true;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ authenticated: true, email: 'mvp@example.com', roles: [] })
    });
  });
  await page.goto('/features');
  await expect.poll(() => authRequestIntercepted).toBe(true);
  await expect(page.locator('[data-auth-panel-status]')).toHaveText('Signed in as mvp@example.com');
  await page.getByRole('button', { name: 'Open menu' }).first().click();

  const signedInLink = page.locator('[data-auth-panel-status]');
  await expect(signedInLink).toHaveAttribute('href', '/my/');
  await signedInLink.click();
  await expect(page).toHaveURL(/\/my\/$/);
});

test('responsive layouts keep key interactions usable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto('/features');
  await expect(page.locator('h1')).toContainText('Features');
  await expect(page.locator('.task-name').first()).toBeVisible();
  await page.locator('.task-name').first().click();
  await expect(page.locator('#popoverPanel')).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/whats-next');
  await expect(page.locator('h1')).toContainText("What's Next");
  await expect(page.locator('.task-name').first()).toBeVisible();
  await page.locator('.task-name').first().click();
  await expect(page.locator('#popoverPanel')).toBeVisible();
});
