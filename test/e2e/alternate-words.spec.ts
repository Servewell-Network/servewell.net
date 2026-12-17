import { expect, test, type Page } from '@playwright/test';

const toggle = async (page: Page, id: string, on: boolean) => {
  await page.locator('button[data-action="menu-open"]:visible').first().click();
  await page.locator(`input[data-module-id="${id}"]`).setChecked(on);
  await page.locator('.app-sidepanel button[data-action="menu-close"]').click();
};
/** The colored area of each Traditional word of a verse: its color and the rows in it. */
const areas = (page: Page, verse: string, pane: string) => page.locator(`article.snippet-row[id="${verse}"] .${pane} .word-wrap`).evaluateAll(words => words.map(word => {
  const area = word.querySelector<HTMLElement>('.word-interlinear');
  return { word: word.querySelector('button')!.textContent, color: area?.style.background, rows: [...(area?.children ?? [])].map(row => [row.className, row.textContent!.trim()]) };
}));

test('alternate words and transliteration share colored areas whose colors never change', async ({ page }) => {
  await page.goto('/-/Genesis/1');
  expect((await areas(page, '20', 'traditional-pane')).every(area => !area.rows.length)).toBe(true);

  await toggle(page, 'transliteration', true);
  const transliterated = await areas(page, '20', 'traditional-pane');
  const literal = await areas(page, '20', 'literal-pane');

  await toggle(page, 'alternate-words', true);
  const both = await areas(page, '20', 'traditional-pane');
  expect(both.filter(area => area.rows.length).every(area => area.rows.map(([name]) => name).join() === 'word-translit,word-alternate')).toBe(true);

  await toggle(page, 'transliteration', false);
  const alternates = await areas(page, '20', 'traditional-pane');
  const texts = alternates.flatMap(area => area.rows.map(([, text]) => text));
  expect(alternates.flatMap(area => area.rows).every(([name]) => name === 'word-alternate')).toBe(true);
  expect(texts.some(Boolean)).toBe(true);
  expect(texts.some(text => !text)).toBe(true); // a word without an alternate keeps its colored area

  const colors = (found: typeof both) => found.map(area => area.color);
  expect(colors(both)).toEqual(colors(transliterated));
  expect(colors(alternates)).toEqual(colors(transliterated));
  // The Literal text has no alternates, so it shows its transliteration either way.
  expect(await areas(page, '20', 'literal-pane')).toEqual(literal);

  await page.reload();
  await expect(page.locator('article.snippet-row[id="20"] .traditional-pane .word-alternate').first()).toBeVisible();
  await toggle(page, 'alternate-words', false);
  await expect(page.locator('.word-interlinear')).toHaveCount(0);
});

test('the Traditional popover names the translation, and links to what an alternate is', async ({ page }) => {
  await page.goto('/-/Judges/1');
  const verse = page.locator('article.snippet-row[id="28"] .traditional-pane');
  for (const word of ['forced', 'labor']) {
    await verse.getByRole('button', { name: `Show metadata for ${word}` }).click();
    const row = page.locator('.word-meta-row', { has: page.getByText('Alternate', { exact: true }) });
    await expect(row).toContainText('taskwork (ASV) for “forced labor”');
    await page.keyboard.press('Escape');
  }
  await verse.getByRole('button', { name: 'Show metadata for labor' }).click();
  await expect(page.getByRole('link', { name: 'About alternate words' })).toHaveAttribute('href', '/features#need-alternate-words');
  await page.goto('/features#need-alternate-words');
  await page.waitForLoadState();
  await page.locator('#need-alternate-words .task-name').click();
  await expect(page.locator('#popoverContent')).toContainText('not just a synonym');
});
