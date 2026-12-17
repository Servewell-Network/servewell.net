import { expect, test } from '@playwright/test';

test('the New Testament text can be Eclectic, Majority, or both, and the choice is kept', async ({ page }) => {
  // Without the interlinears, so that the verse reads as plain text.
  await page.addInitScript(() => ['transliteration', 'alternate-words'].forEach(id => localStorage.setItem(`servewell-module-${id}`, '0')));
  await page.goto('/-/Matthew/5');
  const verse = page.locator('article.snippet-row[id="44"] .traditional-pane');
  const choose = async (label: RegExp) => {
    await page.locator('button[data-action="menu-open"]:visible').first().click();
    await page.getByRole('radio', { name: label }).check();
    await page.locator('.app-sidepanel button[data-action="menu-close"]').click();
  };

  await expect(verse).toContainText('love your enemies and pray', { useInnerText: true });

  await choose(/^Majority/);
  await expect(verse).toContainText('love your enemies, bless those who curse you', { useInnerText: true });
  await expect(verse).not.toContainText('⟦', { useInnerText: true });

  await page.reload();
  await expect(verse).toContainText('love your enemies, bless those who curse you', { useInnerText: true });

  await choose(/^Both/);
  await expect(verse).toContainText('love your enemies ⟦bless those who curse you', { useInnerText: true });

  // "heavenly Father" is "Father in heaven" in the Majority Text. Only "heavenly" is missing from the common
  // manuscripts, so only it is gray, and only in "Both".
  const reworded = page.locator('article.snippet-row[id="48"] .traditional-pane').getByRole('button', { name: /heavenly/ });
  const usual = page.locator('article.snippet-row[id="48"] .traditional-pane').getByRole('button', { name: /perfect/ }).first();
  const color = (word: typeof reworded) => word.evaluate(node => getComputedStyle(node).color);
  const inBoth = page.locator('article.snippet-row[id="48"] .traditional-pane').getByRole('button', { name: /father/i }).first();
  expect(await color(reworded)).not.toBe(await color(usual));
  expect(await color(inBoth)).toBe(await color(usual));
  await choose(/^Eclectic/);
  expect(await color(reworded)).toBe(await color(usual));

  await choose(/^Both/);
  await page.locator('button[data-action="menu-open"]:visible').first().click();
  await page.getByRole('link', { name: 'Open details for New Testament text' }).click();
  await expect(page).toHaveURL(/\/features#need-nt-text$/);
  await page.waitForLoadState(); // the click does nothing until the page's script has run
  // A real click fails if the sticky header covers the row.
  await page.locator('#need-nt-text .task-name').click({ timeout: 5000 });
  await expect(page.locator('#popoverContent')).toContainText('Gray words without brackets');

  await page.goto('/-/Matthew/6');
  await expect(page.locator('article.snippet-row[id="13"] .traditional-pane')).toContainText('⟦‘For', { useInnerText: true });
});
