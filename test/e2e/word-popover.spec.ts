import { expect, test } from '@playwright/test';

test('the Root value in a word popover links to the word study page', async ({ page }) => {
  await page.goto('/-/Genesis/1');
  await page.locator('input[data-column-toggle="literal"]').evaluate((toggle: HTMLInputElement) => { if (!toggle.checked) toggle.click(); });
  for (const pane of ['.literal-pane', '.traditional-pane']) {
    await page.locator(`article.snippet-row[id="1"] ${pane} .word-token`).filter({ hasText: /created/i }).first().click();
    const popover = page.locator('#word-popover-shared');
    const root = popover.locator('.word-meta-row').filter({ has: page.locator('.word-meta-label', { hasText: /^Root$/ }) });
    await expect(root.getByRole('link')).toHaveAttribute('href', /^https:\/\/words\.servewell\.net\/create[^#]*#grammar=.+&document=Genesis$/);
    await expect(root.getByRole('link')).toContainText('create');
    await expect(popover).not.toContainText('Occurrences');
    await expect(popover).not.toContainText('See all instances');
    await popover.getByRole('button', { name: 'Close' }).click();
  }
});
