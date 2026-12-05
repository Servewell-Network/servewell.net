import { expect, test } from '@playwright/test';

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`private sign-in preserves the destination at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    let requestBody: { email?: string; returnTo?: string } | undefined;
    await page.route('**/api/auth/request-link', async route => {
      requestBody = route.request().postDataJSON();
      await route.fulfill({ status: 200, json: { success: true } });
    });

    await page.goto('/my/contacts/?view=all#contact-example');
    await expect(page.getByText('This is a private area. Sign in to access your pages and anything shared with you.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const email = page.getByLabel('Email');
    await expect(email).toBeFocused();
    await email.fill('test@example.com');
    await page.getByRole('button', { name: 'Send sign-in link' }).click();
    await expect(page.getByRole('status')).toHaveText('Check your email for a sign-in link.');
    expect(requestBody).toEqual({ email: 'test@example.com', returnTo: '/my/contacts/?view=all#contact-example' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}