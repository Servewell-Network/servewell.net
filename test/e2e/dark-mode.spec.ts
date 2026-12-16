import { expect, test } from '@playwright/test';

for (const path of ['/features', '/about']) {
  test(`${path} is already dark before the app shell script arrives`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: 'sw-theme', value: 'dark', url: baseURL! }]);
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/js/servewell-app-shell.js', async (route) => { await held; await route.continue(); });
    await page.goto(path, { waitUntil: 'commit' });
    await expect(page.locator('h1')).toBeVisible();
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(await page.locator('#app-shell-root').count()).toBe(0);
    expect(await background()).toBe('rgb(17, 19, 23)');

    release();
    await expect(page.locator('#app-shell-root')).toBeAttached();
    expect(await background()).toBe('rgb(17, 19, 23)');

    // Switching to light still works once the page is up.
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    expect(await background()).toBe('rgb(255, 255, 255)');
  });
}
