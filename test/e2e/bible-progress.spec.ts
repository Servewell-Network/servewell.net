import { expect, test, type Page } from '@playwright/test';

// A real account on the local server: signs in with the link that the local server shows.
async function signIn(page: Page) {
  const origin = new URL(page.url()).origin;
  const link = await (await page.request.post('/api/auth/request-link', { data: { email: `reader-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com` } })).json() as { dev_magic_link: string };
  await page.request.post('/api/auth/consume', { headers: { origin }, data: { token: new URL(link.dev_magic_link).searchParams.get('token') } });
}

const box = (page: Page, chapter: string) => page.locator(`input[data-progress-chapter="${chapter}"]`);
const saved = (page: Page) => page.waitForResponse(response => response.url().includes('/api/my/bible-progress') && response.request().method() !== 'GET');

test('a chapter completed on its page is checked in the tracker, and the other way round', async ({ page }) => {
  await page.goto('/-/Matthew/2');
  await signIn(page);
  await page.reload();
  // Going on at once must not lose the change.
  await page.getByLabel('I completed Matthew 2').check();
  await page.locator('.chapter-nav-next-link').click();
  await expect(page).toHaveURL(/\/-\/Matthew\/3$/);

  await page.goto('/my/');
  await page.getByRole('link', { name: 'Bible Progress Tracker' }).click();
  await expect(page).toHaveURL(/\/my\/Bible-progress$/);
  await expect(box(page, 'Mat2')).toBeChecked();
  await expect(page.getByText('1 of 1189 chapters completed')).toBeVisible();
  await Promise.all([saved(page), box(page, 'Mat3').check()]);
  await expect(page.getByText('2 of 1189 chapters completed')).toBeVisible();

  await page.getByRole('link', { name: 'Matthew 3', exact: true }).click();
  await expect(page.getByLabel('I completed Matthew 3')).toBeChecked();
});

test('"Clear all" asks first', async ({ page }) => {
  await page.goto('/my/');
  await signIn(page);
  await page.goto('/my/Bible-progress');
  const clear = page.locator('[data-action="progress-clear"]');
  await expect(clear).toBeDisabled();
  await Promise.all([saved(page), box(page, 'Gen1').check()]);

  await clear.click();
  const dialog = page.getByRole('dialog', { name: 'Clear all completed chapters' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(box(page, 'Gen1')).toBeChecked();

  await clear.click();
  await dialog.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.getByText('All chapters cleared.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('0 of 1189 chapters completed')).toBeVisible();
  await expect(box(page, 'Gen1')).not.toBeChecked();
});

test('a change that cannot be saved is taken back', async ({ page }) => {
  await page.goto('/my/');
  await signIn(page);
  await page.goto('/my/Bible-progress');
  await page.route('**/api/my/bible-progress/*', route => route.fulfill({ status: 503, json: {} }));
  await box(page, 'Gen1').click();
  await expect(page.getByText('Your change could not be saved. Please try again.')).toBeVisible();
  await expect(box(page, 'Gen1')).not.toBeChecked();
});

test('someone who is signed out is asked to sign in', async ({ page }) => {
  await page.goto('/-/Matthew/2');
  const completed = page.getByLabel('I completed Matthew 2');
  await completed.click();
  await expect(completed).not.toBeChecked();
  await page.locator('[data-progress-status]').getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/my\/Bible-progress$/);
  await expect(page.getByText('This is a private area.')).toBeVisible();
});
