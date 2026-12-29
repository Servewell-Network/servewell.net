import { expect, test, type Page } from '@playwright/test';

// The server's side of notes is tested in test/notes-api.spec.ts. Here it is replaced with fixed answers.
const NOTE = { slug: 'how-god-loved', linkText: 'How God Loved', tags: ['Law of Love', 'Inspiration'] };
const word = (page: Page, text: string) => page.locator('article[data-verse="Jhn3:16"] .traditional-pane .word-token').filter({ hasText: new RegExp(`^${text}$`) }).first();

async function openChapter(page: Page, signedIn: boolean) {
  await page.goto('/-/John/3');
  const loved = `Jhn3:16.${await word(page, 'loved').getAttribute('data-w')}`;
  const sent: { method: string; body: Record<string, unknown> }[] = [];
  await page.route('**/notes-preview/_index/**', route => route.request().url().endsWith('/Jhn3.json')
    ? route.fulfill({ json: { page: 'Jhn3', notes: [{ ...NOTE, words: [loved] }] } }) : route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: signedIn ? { authenticated: true, userId: 'u1', email: 'reader@example.com', roles: [] } : { authenticated: false } }));
  await page.route('**/api/my/notes', route => {
    const saved = { id: 'n-1', slug: 'my-note', linkText: 'My Note', tags: [], correction: false, agreement: false, status: 'proposed', publishAfter: null, live: false, revision: 1, moderationNotes: null, words: [loved], imported: false };
    if (route.request().method() === 'GET') return route.fulfill({ json: { moderator: false, notes: sent.length ? [saved] : [], links: [] } });
    sent.push({ method: route.request().method(), body: route.request().postDataJSON() });
    return route.fulfill({ json: { note: saved } });
  });
  await page.reload();
  return { loved, sent };
}

test('a word with notes has a stripe, a number, and links to them', async ({ page }) => {
  await openChapter(page, false);
  await expect(word(page, 'loved')).toHaveClass(/has-notes/);
  // "loved", and LOVED in the Literal text
  await expect(page.locator('.has-notes')).toHaveCount(2);
  await expect(word(page, 'loved').locator('xpath=..').locator('.word-interlinear')).toHaveText(/^1 \| /);
  await word(page, 'loved').click();
  const popover = page.locator('#word-popover-shared');
  await expect(popover.getByText('Notes (1)')).toBeVisible();
  await expect(popover.getByRole('link', { name: 'How God Loved' })).toHaveAttribute('href', '/notes-preview/how-god-loved');
  await popover.getByRole('button', { name: 'Add Note' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});

test('a Literal word shows the notes of the Traditional word it is translated by, and their number', async ({ page }) => {
  await openChapter(page, false);
  const literal = page.locator('article[data-verse="Jhn3:16"] .literal-pane .word-token').filter({ hasText: /^LOVED$/ }).first();
  await expect(literal).toHaveClass(/has-notes/);
  await expect(literal.locator('xpath=..').locator('.word-interlinear')).toHaveText(/^1 \| /);
  // Show the Literal column; the first tap on the page is on it.
  await page.evaluate(() => {
    const toggle = document.querySelector<HTMLInputElement>('#column-toggle-literal')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await literal.click();
  const popover = page.locator('#word-popover-shared');
  await expect(popover.getByText('Notes (1)')).toBeVisible();
  await expect(popover.getByRole('link', { name: 'How God Loved' })).toBeVisible();
  // A Literal word without notes doesn't keep the last word's notes.
  await page.keyboard.press('Escape');
  await page.locator('article[data-verse="Jhn3:16"] .literal-pane .word-token').filter({ hasText: /^WORLD,$/ }).first().click();
  await expect(popover).toBeVisible();
  await expect(popover.getByText('Notes (1)')).toHaveCount(0);
});

test('a Traditional word that translates two original words shows the notes of both, and links the root of the second', async ({ page }) => {
  // "except" in John 3:13 translates ei (ONLY) and mē (EXCEPT); the note is on EXCEPT, its second.
  await page.route('**/notes-preview/_index/**', route => route.request().url().endsWith('/Jhn3.json')
    ? route.fulfill({ json: { page: 'Jhn3', notes: [{ ...NOTE, words: ['Jhn3:13.08'] }] } }) : route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: false } }));
  await page.goto('/-/John/3');
  const except = page.locator('article[data-verse="Jhn3:13"] .traditional-pane .word-token').filter({ hasText: /^except$/ });
  await expect(except).toHaveClass(/has-notes/);
  await except.click();
  const popover = page.locator('#word-popover-shared');
  await expect(popover.getByText('Notes (1)')).toBeVisible();
  // The second original word is named by its root, linked to its study page like Root, then its id, above Language.
  const rows = popover.locator('.word-meta-row');
  const otherRoot = rows.filter({ hasText: 'Other Root' }).getByRole('link', { name: 'mē — not' });
  await expect(otherRoot).toHaveAttribute('href', /^https:\/\/words\.servewell\.net\/[^#]+#grammar=PRT-N&document=John$/);
  const labels = await rows.locator('.word-meta-label').allTextContents();
  expect(labels.indexOf('Other Root')).toBe(labels.indexOf('Language') - 2);
  expect(labels.indexOf('Other ID')).toBe(labels.indexOf('Language') - 1);
  await expect(rows.filter({ hasText: 'Other ID' }).locator('.word-meta-value')).toHaveText('Jhn3:13.08');
});

test('a note can be on Literal words too, and the panel shows words as the reader sees them', async ({ page }) => {
  const { loved, sent } = await openChapter(page, true);
  await page.evaluate(() => {
    const toggle = document.querySelector<HTMLInputElement>('#column-toggle-literal')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const literal = (text: RegExp) => page.locator('article[data-verse="Jhn3:16"] .literal-pane .word-token').filter({ hasText: text }).first();
  await word(page, 'loved').click();
  await page.getByRole('button', { name: 'Add Note' }).click();
  await literal(/^WORLD,$/).click();
  // "He" is capitalized only out of reverence, which this reader has turned off.
  await word(page, 'He').click();
  const panel = page.locator('#note-panel');
  await expect(panel).toContainText('On: loved … he · WORLD,');
  await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('The world.');
  await panel.getByRole('textbox', { name: 'Link Text' }).fill('My Note');
  await panel.getByRole('button', { name: 'Save draft' }).click();
  await expect(panel.getByRole('link', { name: 'My Note' })).toBeVisible();
  const world = await literal(/^WORLD,$/).getAttribute('data-m');
  const mid = new URLSearchParams(world!).get('mid');
  expect(mid).toMatch(/^Jhn3:16\.\d+$/);
  expect(sent[0].body.words).toEqual([loved, mid, expect.stringMatching(/^Jhn3:16\.t/)]);
});

test('a note is written beside the chapter, on as many words as are tapped', async ({ page }) => {
  const { loved, sent } = await openChapter(page, true);
  await word(page, 'loved').click();
  await page.getByRole('button', { name: 'Add Note' }).click();
  await word(page, 'gave').click();
  await word(page, 'world').click();
  await word(page, 'world').click(); // and left out again
  await word(page, 'so').click(); // next to "loved", so no "…" between them
  await expect(page.locator('#word-popover-shared')).toBeHidden();
  const panel = page.locator('#note-panel');
  await expect(panel).toContainText('On: so loved … gave');
  await panel.getByRole('button', { name: 'Save draft' }).click();
  await expect(panel.getByRole('status')).toHaveText('Write the note first.');
  await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('He gave.');
  await panel.getByRole('textbox', { name: 'Link Text' }).fill('My Note');
  await panel.getByRole('checkbox', { name: 'Law of Love' }).check();
  // Correcting or agreeing is for comments on a note page, not for notes on the Bible's words.
  await expect(panel.getByRole('radio', { name: 'Neither' })).toBeHidden();
  await expect(panel.getByRole('checkbox', { name: /public domain/ })).not.toBeChecked();
  await panel.getByRole('checkbox', { name: /public domain/ }).check();
  await expect(panel.getByRole('button', { name: 'Save draft' })).toBeHidden();
  await panel.getByRole('button', { name: 'Submit' }).click();
  await expect(panel.getByRole('link', { name: 'My Note' })).toHaveAttribute('href', '/my/drafts/my-note');
  const gave = `Jhn3:16.${await word(page, 'gave').getAttribute('data-w')}`;
  expect(sent[0].body).toMatchObject({ linkText: 'My Note', body: 'He gave.', tags: ['Law of Love'], correction: false, agreement: false, submit: true, consent: true, words: [loved, gave, expect.stringMatching(/^Jhn3:16\.t/)] });
  // Saved: the panel no longer asks for words, and a tap on a word opens its popover again.
  await expect(panel.getByText('Tap more words to include them')).toBeHidden();
  await expect(panel.locator('.note-chosen')).toBeHidden();
  await word(page, 'gave').click();
  await expect(page.locator('#word-popover-shared')).toBeVisible();
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(word(page, 'loved').locator('xpath=..').locator('.word-note-count')).toHaveText('1 + 1');
  await word(page, 'loved').click();
  await expect(page.locator('#word-popover-shared')).toContainText('Notes visible only to you');
});

test('what is typed in the note panel comes back after the page is reloaded, until it is closed', async ({ page }) => {
  await openChapter(page, true);
  await word(page, 'loved').click();
  await page.getByRole('button', { name: 'Add Note' }).click();
  await word(page, 'gave').click();
  const panel = page.locator('#note-panel');
  await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('The Parthians lived east of Tehran.');
  await panel.getByRole('checkbox', { name: 'History' }).check();
  // As when the browser unloads a tab to save memory and loads it again.
  await page.reload();
  await expect(panel).toContainText('On: loved … gave');
  await expect(panel.getByRole('textbox', { name: 'Note', exact: true })).toHaveValue('The Parthians lived east of Tehran.');
  await expect(panel.getByRole('checkbox', { name: 'History' })).toBeChecked();
  await panel.getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect(word(page, 'loved')).toBeVisible();
  await expect(panel).toHaveCount(0);
});

test('a moderator reviews imported notes one at a time, with keys', async ({ page }) => {
  const imported = ['First', 'Second'].map((linkText, index) => ({ id: `n-${index}`, slug: linkText.toLowerCase(), linkText, tags: ['Law of Love'], correction: false, agreement: false, status: 'proposed', publishAfter: null, live: false, revision: 1, moderationNotes: null, words: [], imported: true }));
  const decided: Record<string, unknown>[] = [];
  await page.route('**/my/note-moderation/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><main data-notes-page="moderation"><div data-notes-content></div></main><script src="/js/servewell-app-shell.js"></script></body></html>' }));
  await page.route('**/api/moderation/notes**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/notes')) return route.fulfill({ json: { notes: [], links: [], imported: 2 } });
    if (path.endsWith('/imported')) return route.fulfill({ json: { notes: imported } });
    const note = imported.find(each => path.endsWith(each.id))!;
    if (route.request().method() === 'POST') { decided.push({ id: note.id, ...route.request().postDataJSON() }); return route.fulfill({ json: { note } }); }
    return route.fulfill({ json: { note: { ...note, body: '', attribution: 'Adapted from a commentary', html: `<p>The note called ${note.linkText}.</p>` } } });
  });
  await page.goto('/my/note-moderation/');
  await page.getByRole('link', { name: 'Review the 2 imported notes one at a time' }).click();
  await expect(page.getByText('Imported note 1 of 2')).toBeVisible();
  await expect(page.getByText('The note called First.')).toBeVisible();
  await page.keyboard.press('a');
  await expect(page.getByText('Imported note 2 of 2 · 1 approved, 0 rejected, 0 skipped')).toBeVisible();
  await page.getByRole('button', { name: 'Reject (R)' }).click();
  await expect(page.getByText('That was all of them: 1 approved, 1 rejected, 0 skipped.')).toBeVisible();
  expect(decided).toMatchObject([{ id: 'n-0', decision: 'approve', hours: 0, revision: 1 }, { id: 'n-1', decision: 'reject' }]);
});

test('a change being made on a draft’s page comes back after the page is reloaded, until it is saved', async ({ page }) => {
  const note = { id: 'n-7', slug: 'parthians', linkText: 'Parthians', tags: ['History'], correction: false, agreement: false, status: 'draft', publishAfter: null, live: false, revision: 1, moderationNotes: null, words: ['Act2:9.t3'], imported: false };
  const saved: Record<string, unknown>[] = [];
  await page.route('**/my/drafts/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><main data-notes-page="drafts"><h1>Draft</h1><div data-notes-content></div></main><script src="/js/servewell-app-shell.js"></script></body></html>' }));
  await page.route('**/api/my/notes**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/notes')) return route.fulfill({ json: { moderator: false, notes: [note], links: [] } });
    if (route.request().method() === 'PUT') { saved.push(route.request().postDataJSON()); return route.fulfill({ json: { note: { ...note, revision: 2 } } }); }
    return route.fulfill({ json: { note: { ...note, body: 'They lived east of Teheran.', attribution: null, html: '<p>They lived east of Teheran.</p>' } } });
  });
  await page.goto('/my/drafts/parthians');
  const body = page.getByRole('textbox', { name: 'Note', exact: true });
  await body.fill('They lived east of Tehran.');
  await page.reload();
  await expect(body).toHaveValue('They lived east of Tehran.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ body: 'They lived east of Tehran.' });
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('servewell-note-unsaved')))).toBe(false);
  await page.reload();
  await expect(body).toHaveValue('They lived east of Teheran.');
});

async function openNotePage(page: Page, moderator: boolean) {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  await page.route('**/notes-preview/_index/**', route => route.request().url().endsWith('/Jhn3.json')
    ? route.fulfill({ json: { page: 'Jhn3', notes: [{ ...NOTE, words: ['Jhn3:16.t4'] }] } }) : route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'u1', email: 'reader@example.com', roles: moderator ? ['moderator'] : [] } }));
  await page.route('**/api/my/notes', route => route.fulfill({ json: { moderator, notes: [], links: [] } }));
  await page.route('**/api/my/notes/n-1/published', route => route.fulfill({ json: {
    note: { id: 'n-1', slug: 'how-god-loved', revision: 3, linkText: 'How God Loved', body: 'He gave.', tags: ['Inspiration'], correction: false, agreement: true },
    pending: false, mine: false, moderator } }));
  await page.route(/\/api\/(my|moderation)\/notes\/n-1(\/suggest)?$/, route => {
    sent.push({ url: route.request().url(), body: route.request().postDataJSON() });
    return route.fulfill({ json: { ok: true } });
  });
  await page.route('**/notes-preview/how-god-loved', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body>
<main class="note-page" data-note-page="n-1"><h1>How God Loved</h1>
<section class="note-context"><blockquote><span class="note-word" data-id="Jhn3:16.t4">loved</span></blockquote></section>
<article class="note-body"><p><span class="note-word" data-w="w1">He</span> <span class="note-word" data-w="w2">gave.</span></p></article>
<p class="note-legal">The text of this note is in the public domain.</p></main>
<script src="/js/servewell-app-shell.js"></script></body></html>` }));
  await page.goto('/notes-preview/how-god-loved');
  return sent;
}

test('on a note’s page, anyone signed in suggests an improvement to its text, and its quotation has no numbers', async ({ page }) => {
  const sent = await openNotePage(page, false);
  const quoted = page.locator('.note-context .note-word');
  await expect(quoted).toHaveAttribute('data-notes', '1');
  expect(await quoted.evaluate(word => getComputedStyle(word, '::after').content)).toBe('none');
  await page.getByRole('button', { name: 'Suggest an improvement' }).click();
  const panel = page.locator('#note-panel');
  await expect(panel.getByRole('textbox', { name: 'Note', exact: true })).toHaveValue('He gave.');
  await expect(panel.getByRole('textbox', { name: 'Link Text' })).toHaveValue('How God Loved');
  await expect(panel.getByRole('checkbox', { name: 'Inspiration' })).toBeChecked();
  await expect(panel.getByRole('radio', { name: 'This agrees with the words it is on' })).toBeChecked();
  await expect(panel.getByRole('button', { name: 'Save draft' })).toHaveCount(0);
  await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('He gave his Son.');
  await expect(panel.getByRole('button', { name: 'Send suggestion' })).toBeHidden();
  await expect(panel.getByRole('link', { name: 'public domain' })).toHaveAttribute('href', 'https://creativecommons.org/publicdomain/zero/1.0/');
  await panel.getByRole('textbox', { name: 'Comment for moderators only' }).fill('A typo.');
  await panel.getByRole('checkbox', { name: /public domain/ }).check();
  await panel.getByRole('button', { name: 'Send suggestion' }).click();
  await expect(panel).toContainText('Your suggestion was sent to the moderators.');
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toContain('/api/my/notes/n-1/suggest');
  expect(sent[0].body).toMatchObject({ body: 'He gave his Son.', linkText: 'How God Loved', agreement: true, consent: true, comment: 'A typo.' });
});

test('on a note’s page, a comment on its words can correct or agree with them', async ({ page }) => {
  await openNotePage(page, false);
  await page.locator('.note-body .note-word').filter({ hasText: 'He' }).click();
  await page.getByRole('button', { name: 'Add Note' }).click();
  await expect(page.locator('#note-panel').getByRole('radio', { name: 'This corrects the words it is on' })).toBeVisible();
});

test('on a note’s page, a moderator changes the published note directly', async ({ page }) => {
  const sent = await openNotePage(page, true);
  await expect(page.getByRole('button', { name: 'Change this note' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Suggest an improvement' }).click();
  await expect(page.locator('#note-panel').getByRole('textbox', { name: 'Comment for moderators only' })).toHaveCount(0);
  const panel = page.locator('#note-panel');
  await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('He gave his Son.');
  await expect(panel.getByRole('button', { name: 'Publish changes' })).toBeHidden();
  await panel.getByRole('checkbox', { name: /public domain/ }).check();
  await expect(panel.getByRole('spinbutton')).toHaveValue('0');
  await panel.getByRole('button', { name: 'Publish changes' }).click();
  await expect(panel).toContainText('Published.');
  expect(sent[0].url).toContain('/api/moderation/notes/n-1');
  expect(sent[0].body).toMatchObject({ decision: 'edit', revision: 3, body: 'He gave his Son.', hours: '0' });
});

test('the Bible picker shows the current book and chapter, on chapter pages and on note pages', async ({ page }) => {
  await page.goto('/-/John/3');
  await page.locator('#bible-nav-btns .nav-ref-btn').first().click();
  const picker = page.locator('#bible-nav-popover');
  await expect(picker.locator('.nav-book-btn--current')).toHaveText('Jhn');
  await picker.locator('.nav-book-btn--current').click();
  await expect(picker.locator('[aria-current="page"]')).toHaveText('3');

  // A note's page has no Bible text of its own: the chapter it quotes is current.
  await page.route('https://servewell.net/-/Genesis/1', route => route.fulfill({ path: 'public/-/Genesis/1.html', contentType: 'text/html' }));
  await page.route('**/notes-preview/on-love', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body>
<main class="note-page" data-note-page="n-2"><h1>On Love</h1>
<section class="note-context"><blockquote><span class="note-word" data-id="Mat5:44.t5">love</span></blockquote></section>
<article class="note-body"><p>Love them.</p></article></main>
<script src="/js/servewell-app-shell.js"></script></body></html>` }));
  await page.goto('/notes-preview/on-love');
  await page.locator('#bible-nav-btns .nav-ref-btn').first().click();
  await expect(picker.locator('.nav-book-btn--current')).toHaveText('Mat');
  await picker.locator('.nav-book-btn--current').click();
  await expect(picker.locator('[aria-current="page"]')).toHaveText('5');
  await expect(picker.locator('[aria-current="page"]')).toHaveAttribute('href', 'https://servewell.net/-/Matthew/5');
});

test('on a word page, the Bible picker shows the chapter read last', async ({ page }) => {
  await page.goto('/-/Psalms/23');
  await expect(page.locator('#bible-nav-btns')).toBeVisible();
  await page.route('https://servewell.net/-/Genesis/1', route => route.fulfill({ path: 'public/-/Genesis/1.html', contentType: 'text/html' }));
  await page.goto('/test-r2/aaron');
  await page.locator('#bible-nav-btns .nav-ref-btn').first().click();
  const picker = page.locator('#bible-nav-popover');
  await expect(picker.locator('.nav-book-btn--current')).toHaveText('Psa');
  await picker.locator('.nav-book-btn--current').click();
  await expect(picker.locator('[aria-current="page"]')).toHaveText('23');
});

test('bookmarks show on word pages too, shared by a cookie rather than one site\'s storage', async ({ page }) => {
  await page.goto('/-/Psalms/23');
  await page.locator('#bible-nav-btns .nav-ref-btn').first().click();
  await page.locator('#nav-bookmark-chk').check();
  await page.goto('/-/John/3');
  // Another subdomain has none of this site's localStorage.
  await page.evaluate(() => localStorage.clear());
  await page.goto('/test-r2/aaron');
  const nav = page.locator('#bible-nav-btns');
  await expect(nav.locator('.nav-ref-btn').first()).toHaveText('Bible');
  // The page has no list of books, and none is fetched: the bookmark's page name comes with it.
  await expect(nav.getByRole('link', { name: /Psa.23/ })).toHaveAttribute('href', 'https://servewell.net/-/Psalms/23');
});
