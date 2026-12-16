import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Word data comes from the pages built here (dist/words, made by `npm run phasing`), not from the live site.
async function search(page: Page, query: string) {
  await page.locator('#ws-search-topbar-btn').click();
  await page.locator('#ws-search-input').fill(query);
}
const result = (page: Page, verse: string) => page.locator(`#ws-search-results li[data-vr="${verse}"]`);

test.beforeEach(async ({ page }) => {
  test.skip(!fs.existsSync('dist/words/curse.html'), 'run npm run phasing first');
  await page.route('https://words.servewell.net/**', route => {
    const file = `dist/words/${decodeURIComponent(new URL(route.request().url()).pathname.slice(1))}.html`;
    return fs.existsSync(file) ? route.fulfill({ path: file, contentType: 'text/html', headers: { 'Access-Control-Allow-Origin': '*' } }) : route.fulfill({ status: 404 });
  });
  await page.goto('/-/Matthew/5');
});

test('search finds wording that only the Majority text has, and shows it', async ({ page }) => {
  await search(page, 'bless curse mistreat');
  const verse = result(page, 'Mat5:44');
  await expect(verse).toBeVisible();
  await page.locator('#ws-show-trad').check();
  await expect(verse.locator('.ws-sr-trad > div')).toHaveCount(2);
  await expect(verse.locator('.ws-sr-trad > div').nth(1)).toContainText('Majority: But I tell you, love your enemies, bless those who curse you');
});

test('search knows words that only the Majority text has', async ({ page }) => {
  await search(page, 'courteous');
  await expect(result(page, '1Pe3:8')).toBeVisible();
  await expect(page.locator('#ws-search-status')).toContainText('1 verse translated "courteous"');
});

test('with the Majority text chosen, results show it without a label', async ({ page }) => {
  await page.evaluate(() => document.documentElement.classList.add('nt-common'));
  await search(page, 'curse mistreat');
  await page.locator('#ws-show-trad').check();
  const text = result(page, 'Mat5:44').locator('.ws-sr-trad');
  await expect(text).toContainText('bless those who curse you');
  await expect(text).not.toContainText('Majority:');
});

test('search suggests similar words, and a click searches for one', async ({ page }) => {
  await search(page, 'boat');
  await page.getByRole('button', { name: 'Search for ship instead of boat' }).click();
  await expect(page.locator('#ws-search-input')).toHaveValue('ship');
  await expect(page.locator('#ws-search-status')).toContainText('verses for "ship"');
  await page.locator('#ws-search-input').fill('');
  await expect(page.locator('#ws-similar-words')).toBeHidden();
});
