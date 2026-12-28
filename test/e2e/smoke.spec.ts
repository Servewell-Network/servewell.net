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

test('prepared preview slides retain their content and return keyboard navigation', async ({ page }) => {
  await page.route('**/-/Genesis/1', route => route.fulfill({ contentType: 'text/html', body: '<button id="ws-search-topbar-btn" onclick="document.querySelector(\'#ws-search-input\').focus()">Search</button><input id="ws-search-input">' }));
  await page.route('**/features', route => route.fulfill({ contentType: 'text/html', body: '<button id="suggestButton" onclick="document.querySelector(\'#suggestion\').hidden=false;document.querySelector(\'#suggestion input\').focus()">Suggest</button><div id="suggestion" hidden><input></div>' }));
  const sample = privateContactsPage(false, { byTarget: {} }, false, false, {
    id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema',
    contacts: [{ id: 'alice', uniqueName: 'Alice', revision: 0, groupIds: [], friendIds: [] }], groups: []
  }, true);
  await page.route('**/my/contacts/preview/**', route => route.fulfill({ contentType: 'text/html', body: sample }));
  await page.goto('/visual-test-preview.html');
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.evaluate(() => { eval("index = slides.findIndex(slide => slide.title === 'Search Popover: Chapter page - Narrow'); render(true)"); });
  await expect(page.frameLocator('#previewFrame').locator('#ws-search-input')).toHaveValue('love');
  await expect(page.getByRole('button', { name: 'Next' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#slideTitle')).toContainText('Word Study: aaron');
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.evaluate(() => { eval("index = slides.findIndex(slide => slide.title === 'Suggestion: Features page with Make a suggestion button'); render(true)"); });
  await expect(page.frameLocator('#previewFrame').locator('#suggestion')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#slideTitle')).toContainText('Suggestion: Notification Settings page');
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.evaluate(() => { eval("index = slides.findIndex(slide => slide.title === 'Contacts editor sample - Narrow'); render(true)"); });
  await expect(page.frameLocator('#previewFrame').getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#slideTitle')).toContainText('Contacts reference: Open Sam - Wide');
});

test('visual preview recovers navigation when a frame does not finish loading', async ({ page }) => {
  await page.route('**/test-r2/aaron', async route => {
    await new Promise(resolve => setTimeout(resolve, 15000));
    await route.abort();
  });
  await page.goto('/visual-test-preview.html');
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.evaluate(() => { eval("index = slides.findIndex(slide => slide.title === 'Word Study: aaron (Hebrew proper noun, merged slots)'); render(true)"); });
  await expect(page.locator('#slideDetail')).toContainText('failed:', { timeout: 12000 });
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Previous' })).toBeEnabled();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideTitle')).toContainText('Word Study: aaron - Narrow');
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
});

test('synthetic Contacts editor never writes to the Contacts API', async ({ page }) => {
  const sampleNote = 'Great at helping new choir members feel welcome. More info: https://example.org/choir';
  const legacy = 'Coordinates the Thursday choir rehearsal.\nPrefers email in the afternoon.';
  const sample = privateContactsPage(false, { byTarget: { 'sample-alice': [{ id: 'sample-popover-public', body: sampleNote, isPrivate: false, createdAt: 1, updatedAt: 1 }] } }, false, false, {
    id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema',
    contacts: [{ id: 'sample-alice', uniqueName: 'Alice', otherNotes: legacy, revision: 0, groupIds: [], friendIds: [] }], groups: []
  }, true);
  const apiRequests: string[] = [];
  await page.route('**/my/contacts/preview/**', route => route.fulfill({ contentType: 'text/html', body: sample }));
  await page.route('**/api/my/contacts**', route => { apiRequests.push(route.request().url()); return route.abort(); });
  await page.goto('/my/contacts/preview/?state=editor');
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save changes', includeHidden: true })).toBeHidden();
  await page.getByRole('button', { name: 'Edit contact' }).click();
  const notes = page.locator('#contact-popover-sample-alice').getByRole('textbox', { name: 'Note', exact: true });
  await expect(notes).toHaveCount(2);
  await expect(notes.nth(0)).toHaveValue(legacy);
  await expect(notes.nth(1)).toHaveValue(sampleNote);
  await notes.nth(1).fill('Synthetic note draft');
  await page.locator('#contact-sample-alice input[name="uniqueName"][type="text"]').fill('Synthetic change');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('#contacts-status')).toHaveText('Sample edits are not saved.');
  await expect(page.locator('#contact-sample-alice input[name="uniqueName"][type="text"]')).toHaveValue('Synthetic change');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Alice', exact: true }).click();
  await expect(page.getByText(sampleNote)).toBeVisible();
  expect(apiRequests).toEqual([]);
});

test('contact note references handle escaped fallback brackets and preserve safe text', async ({ page }) => {
  const aliceId = '11111111-1111-4111-8111-111111111111';
  const missingId = '22222222-2222-4222-8222-222222222222';
  const note = [
    `[Ann \\[A\\]](#contact-${aliceId})`,
    `[Missing \\[A\\]](#contact-${missingId})`,
    `\\[Escaped](#contact-${aliceId})`,
    `\\\\[Even](#contact-${aliceId})`,
    `[Escaped closing\\](#contact-${aliceId})`,
    `[Multiline\nlabel](#contact-${aliceId})`,
    'https://example.org/guide. javascript:alert(1) <img src=x>'
  ].join(' | ');
  const fixture = {
    id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema',
    contacts: [
      { id: aliceId, uniqueName: 'Current Alice', revision: 0, groupIds: [], friendIds: [] },
      { id: 'owner', uniqueName: 'Owner', otherNotes: note, revision: 0, groupIds: [], friendIds: [] }
    ], groups: []
  };
  await page.route('**/my/contacts/preview/**', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(false, { byTarget: {} }, false, false, fixture) }));
  await page.goto('/my/contacts/preview/');
  await page.getByRole('button', { name: 'Owner', exact: true }).click();
  const popover = page.locator('#contact-popover-owner');
  const rendered = popover.locator('.contact-body > div').first();
  await expect(rendered.getByRole('button', { name: '@Current Alice' })).toHaveCount(2);
  await expect(rendered.getByRole('button', { name: '@Unavailable contact' })).toBeDisabled();
  await expect(rendered).toContainText(`\\[Escaped](#contact-${aliceId})`);
  await expect(rendered).toContainText('\\\\@Current Alice');
  await expect(rendered).toContainText(`[Escaped closing\\](#contact-${aliceId})`);
  await expect(rendered).toContainText(`[Multiline\nlabel](#contact-${aliceId})`);
  await expect(rendered.getByRole('link', { name: 'https://example.org/guide' })).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(rendered.locator('a')).toHaveCount(1);
  await expect(rendered.locator('img')).toHaveCount(0);
  await rendered.getByRole('button', { name: '@Current Alice' }).first().click();
  await expect(page.locator(`#contact-popover-${aliceId}`)).toBeVisible();
});

test('visual preview opens synthetic reference and narrow editor states', async ({ page }) => {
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
  await page.evaluate(() => { eval("index = slides.findIndex(slide => slide.title === 'Contacts reference: Open Sam - Wide'); render(true)"); });
  await expect(page.frameLocator('#previewFrame').locator('#contact-popover-44444444-4444-4444-8444-444444444444').getByRole('button', { name: '@Alice' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideTitle')).toContainText('Contacts editor sample - Narrow');
  await expect(page.frameLocator('#previewFrame').getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
  expect(apiRequests).toEqual([]);
});

test('the Moderator Page starts with what is waiting, each kind with its count', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'moderator', roles: ['moderator'] } }));
  await page.route('**/api/moderation/suggestions/queue', route => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/moderation/ambassador-requests', route => route.fulfill({ json: { requests: [] } }));
  await page.route('**/api/moderation/count', route => route.fulfill({ json: { count: 3, notes: 2, noteChanges: 1, links: 0, suggestions: 0, ambassadorRequests: 0, imported: 21, scheduled: 1 } }));
  await page.goto('/moderator-page');
  const waiting = page.locator('#waiting-list');
  await expect(waiting.locator('li')).toHaveText(['2Notes from people', '1Suggested changes to notes', '0Links to existing notes', '0Suggestions about the site', '0Requests for Ambassador access', '1Notes that will be published by themselves']);
  await expect(waiting.getByRole('link', { name: 'Notes from people' })).toHaveAttribute('href', '/my/note-moderation/');
  await expect(page.locator('#imported-line')).toHaveText('21 imported notes are waiting. Review them one at a time');
  await expect(page.getByRole('heading', { name: 'Tools' })).toBeVisible();
});

test('moderator queue follows the active color theme', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'moderator', roles: ['moderator'] } }));
  await page.route('**/api/moderation/suggestions/queue', route => route.fulfill({ json: { items: [{ id: 'sample', title: 'Sample suggestion', description: 'Sample', createdAt: 1 }] } }));
  for (const darkMode of [false, true]) {
    await page.goto('/list-to-moderate');
    await expect(page).toHaveURL(/\/moderator-page\/?$/);
    await page.evaluate(dark => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, darkMode);
    await expect(page.locator('.queue-card')).toBeVisible();
    await expect(page.locator('#ambassador-invitation-form')).toBeVisible();
    await expect(page.locator('#invitation-status')).toBeHidden();
    const colors = await page.evaluate(() => {
      const status = document.querySelector('#suggestions-status')!;
      const card = document.querySelector('.queue-card')!;
      const input = document.querySelector('#ambassador-invitation-form input[type="email"]')!;
      const sample = document.createElement('span');
      sample.style.color = 'var(--fg)';
      sample.style.backgroundColor = 'var(--bar)';
      document.body.append(sample);
      const foreground = getComputedStyle(sample).color;
      const bar = getComputedStyle(sample).backgroundColor;
      sample.style.backgroundColor = 'var(--panel)';
      const panel = getComputedStyle(sample).backgroundColor;
      sample.remove();
      return {
        foreground,
        background: getComputedStyle(status).backgroundColor,
        bar,
        card: getComputedStyle(card).backgroundColor,
        cardText: getComputedStyle(card.querySelector('.queue-link')!).color,
        input: getComputedStyle(input).backgroundColor,
        inputText: getComputedStyle(input).color,
        panel
      };
    });
    expect(colors.background).toBe(colors.bar);
    expect(colors.card).toBe(colors.panel);
    expect(colors.cardText).toBe(colors.foreground);
    expect(colors.input).toBe(colors.panel);
    expect(colors.inputText).toBe(colors.foreground);
    await page.locator('#suggestions-status').evaluate(element => { element.textContent = ''; });
    await expect(page.locator('#suggestions-status')).toBeHidden();
    await page.locator('#suggestions-status').evaluate(element => { element.textContent = 'Queue status'; });
    await expect(page.locator('#suggestions-status')).toBeVisible();
  }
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
  await expect(versePopover.getByRole('button', { name: 'Link' })).toBeVisible();

  await versePopover.getByRole('button', { name: 'Link' }).click();
  await expect(page.locator('#verse-link-copied-popover')).toContainText('link copied');
});

test('a verse shown from the chapter before has its own address in the verse box', async ({ page }) => {
  await page.goto('/-/Revelation/22');
  await page.locator('article#prev-27 button.verse-num:visible').first().click();
  const versePopover = page.locator('#verse-number-popover');
  await expect(versePopover).toContainText(/ 21:27/);
  await expect(versePopover.getByRole('button', { name: 'Link' })).toHaveAttribute('data-verse-copy-link', /\/-\/Revelation\/21#27$/);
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
      body: JSON.stringify({ authenticated: true, userId: 'mvp', email: 'mvp@example.com', roles: [] })
    });
  });
  await page.goto('/features');
  await expect.poll(() => authRequestIntercepted).toBe(true);
  await expect(page.locator('[data-auth-panel-status] [data-auth-panel-status-text]')).toHaveText('Signed in as mvp@example.com');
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

test('side-panel Account line shows the same notification badge', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'sample-owner', email: 'owner@example.com', roles: [] } }));
  await page.route('**/api/my/notifications', route => route.fulfill({ json: { count: 1, notifications: [] } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.locator('[data-menu-notification-badge]')).toContainText('1');
  await expect(page.locator('.app-sidepanel-auth-status-row [data-account-notification-badge]')).toContainText('1');
  await expect(page.locator('.app-sidepanel-auth-status-row [data-account-notification-badge]')).toHaveAttribute('data-active', 'true');
  await expect(page.locator('a.app-sidepanel-auth-status-row')).toHaveAttribute('href', '/my/');
  await expect(page.locator('a.app-sidepanel-auth-status-row [data-auth-panel-status-text]')).toContainText('Signed in');
});

test('visual preview shows Add Note on a word and the note panel', async ({ page }) => {
  await page.goto('/visual-test-preview.html');
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.evaluate(() => { eval("index = slides.findIndex(slide => slide.title.startsWith('Notes: John 3:16')); render(true)"); });
  const frame = page.frameLocator('#previewFrame');
  await expect(frame.locator('#word-popover-shared .note-add')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(frame.locator('#note-panel').getByRole('link', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(frame.locator('#note-panel .note-chosen')).toContainText('loved … gave');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('#slideTitle')).toContainText('Notes: Add Note panel - Narrow');
  await expect(frame.locator('#note-panel')).toBeVisible();
  await expect(page.locator('#slideDetail')).not.toContainText('failed');
});
