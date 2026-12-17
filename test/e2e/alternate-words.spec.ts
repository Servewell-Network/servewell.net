import { expect, test, type Page } from '@playwright/test';

const toggle = async (page: Page, id: string, on: boolean) => {
  await page.locator('button[data-action="menu-open"]:visible').first().click();
  await page.locator(`input[data-module-id="${id}"]`).setChecked(on);
  await page.locator('.app-sidepanel button[data-action="menu-close"]').click();
};
/** The colored area of each word of a verse: its color, its text, and the kinds of text in it. */
const areas = (page: Page, verse: string, pane: string) => page.locator(`article.snippet-row[id="${verse}"] .${pane} .word-wrap`).evaluateAll(words => words.map(word => {
  const area = word.querySelector<HTMLElement>('.word-interlinear');
  return { word: word.querySelector('button')!.textContent, color: area?.style.background, text: area?.textContent?.trim(), kinds: [...(area?.children ?? [])].map(part => part.className).join() };
}));

test('alternate words and transliteration are on by default and share a line whose colors never change', async ({ page }) => {
  await page.goto('/-/Malachi/4');
  const both = await areas(page, '1', 'traditional-pane');
  const literal = await areas(page, '1', 'literal-pane');
  expect(both.find(area => area.word === 'furnace,')).toMatchObject({ text: 'oven | ta.Nur', kinds: 'word-alternate,word-translit' });
  expect(both.find(area => area.word === 'burning')).toMatchObject({ kinds: 'word-translit' });

  await toggle(page, 'transliteration', false);
  const alternates = await areas(page, '1', 'traditional-pane');
  expect(alternates.find(area => area.word === 'furnace,')!.text).toBe('oven');
  expect(alternates.find(area => area.word === 'burning')).toMatchObject({ text: '', kinds: '' }); // keeps its colored area
  const colors = (found: typeof both) => found.map(area => area.color);
  expect(colors(alternates)).toEqual(colors(both));
  // The Literal text has no alternates, so it shows its transliteration either way.
  expect(await areas(page, '1', 'literal-pane')).toEqual(literal);

  await toggle(page, 'alternate-words', false);
  await expect(page.locator('.word-interlinear')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('main.chapter-page')).toBeVisible();
  await expect(page.locator('.word-interlinear')).toHaveCount(0); // the choice is remembered

  await toggle(page, 'transliteration', true);
  const transliterated = await areas(page, '1', 'traditional-pane');
  expect(transliterated.find(area => area.word === 'furnace,')!.text).toBe('ta.Nur');
  expect(colors(transliterated)).toEqual(colors(both));
});

test('the Traditional popover lists every alternate in one row', async ({ page }) => {
  await page.goto('/-/Psalms/23');
  await page.locator('article.snippet-row[id="1"] .traditional-pane').getByRole('button', { name: 'Show metadata for LORD' }).click();
  await expect(page.locator('.word-meta-row', { has: page.getByText('Alternates', { exact: true }) })).toContainText('Yahweh (WEB), Jehovah (ASV)');
});

test('the Traditional popover names the translation, and links to what an alternate is', async ({ page }) => {
  await page.goto('/-/Judges/1');
  const verse = page.locator('article.snippet-row[id="28"] .traditional-pane');
  for (const word of ['forced', 'labor']) {
    await verse.getByRole('button', { name: `Show metadata for ${word}` }).click();
    const row = page.locator('.word-meta-row', { has: page.getByText('Alternates', { exact: true }) });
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
