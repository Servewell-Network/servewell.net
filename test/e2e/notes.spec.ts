import { expect, test, type Page } from '@playwright/test';

// The server's side of notes is tested in test/notes-api.spec.ts. Here it is replaced with fixed answers.
const NOTE = { slug: 'how-god-loved', linkText: 'How God Loved', tags: ['Wisdom', '❤️'] };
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
  await expect(page.locator('.has-notes')).toHaveCount(1);
  await expect(word(page, 'loved').locator('xpath=..').locator('.word-interlinear')).toHaveText(/^1 \| /);
  await word(page, 'loved').click();
  const popover = page.locator('#word-popover-shared');
  await expect(popover.getByText('Notes (1)')).toBeVisible();
  await expect(popover.getByRole('link', { name: 'How God Loved' })).toHaveAttribute('href', '/notes-preview/how-god-loved');
  await popover.getByRole('button', { name: 'Add Note' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});

test('a note is written beside the chapter, on as many words as are tapped', async ({ page }) => {
  const { loved, sent } = await openChapter(page, true);
  await word(page, 'loved').click();
  await page.getByRole('button', { name: 'Add Note' }).click();
  await word(page, 'gave').click();
  await word(page, 'world').click();
  await word(page, 'world').click(); // and left out again
  await expect(page.locator('#word-popover-shared')).toBeHidden();
  const panel = page.locator('#note-panel');
  await expect(panel).toContainText('On: loved … gave');
  await panel.getByRole('button', { name: 'Save draft' }).click();
  await expect(panel.getByRole('status')).toHaveText('Write the note first.');
  await panel.getByRole('textbox', { name: 'Note', exact: true }).fill('He gave.');
  await panel.getByRole('textbox', { name: 'Link Text' }).fill('My Note');
  await panel.getByRole('checkbox', { name: 'Wisdom' }).check();
  await expect(panel.getByRole('checkbox', { name: /public domain/ })).not.toBeChecked();
  await panel.getByRole('checkbox', { name: /public domain/ }).check();
  await expect(panel.getByRole('button', { name: 'Save draft' })).toBeHidden();
  await panel.getByRole('button', { name: 'Submit' }).click();
  await expect(panel.getByRole('link', { name: 'My Note' })).toHaveAttribute('href', '/my/drafts/my-note');
  const gave = `Jhn3:16.${await word(page, 'gave').getAttribute('data-w')}`;
  expect(sent[0].body).toMatchObject({ linkText: 'My Note', body: 'He gave.', tags: ['Wisdom'], submit: true, consent: true, words: [loved, gave] });
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(word(page, 'loved').locator('xpath=..').locator('.word-note-count')).toHaveText('1 + 1');
  await word(page, 'loved').click();
  await expect(page.locator('#word-popover-shared')).toContainText('Visible only to you');
});
