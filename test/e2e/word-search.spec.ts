/**
 * word-search.spec.ts
 *
 * End-to-end tests for the word search feature, verifying that known
 * phrases surface the expected Bible verses in the results panel.
 *
 * These tests require live internet access: the word search module
 * fetches its word index and per-word verse data from words.servewell.net
 * (Cloudflare R2). Allow up to 20 seconds per search for those fetches.
 *
 * Token-resolution summary (stop words filtered, then lemmatized):
 *   Q1 "the lord is my shepherd"  → ['lord', 'my', 'shepherd']  (resolved: all 3)
 *   Q2 "god so loved the world"   → ['god', 'loved', 'world']   (resolved: all 3 → 'love')
 *   Q3 "god so loved the world t" → ['god', 'loved', 'world', 't']
 *      't' is not in the index and prefix-matches 355 keys (> MAX_CANDIDATES=40)
 *      → ambiguous → silently dropped → effective query same as Q2.
 *      Per code analysis Q3 should pass; test.fail() reflects the user's
 *      observed behaviour until confirmed otherwise.
 */

import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { privateContactsPage } from '../../src/privateArea';

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

const SEARCH_BTN   = '#ws-search-topbar-btn';   // injected by app shell
const SEARCH_INPUT = '#ws-search-input';          // inside the search popover
const VERSE_REFS   = '#ws-search-results li[data-vr] .ws-sr-ref';

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

/** Open the search popover and fill the query. */
async function openAndSearch(page: Page, query: string): Promise<void> {
  // The search button is injected by servewell-app-shell.js — wait for it.
  await page.locator(SEARCH_BTN).waitFor({ state: 'visible', timeout: 10_000 });
  await page.locator(SEARCH_BTN).click();
  await expect(page.locator('#ws-search-popover')).toBeVisible();
  await page.locator(SEARCH_INPUT).fill(query);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('contacts search follows snapshot note updates', async ({ page }) => {
  const bundle = await build({ entryPoints: ['src/phasingScripts/phase2To3/browserEntry.ts'], bundle: true, platform: 'browser', format: 'iife', target: 'es2020', write: false });
  const snapshot = { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', groupIds: [], friendIds: [] }], groups: [] };
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner' } }));
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(false, { byTarget: { alice: [{ id: 'embedded', body: 'Embedded fern', isPrivate: false, createdAt: 1, updatedAt: 1 }] } }, false, false, snapshot) }));
  await page.goto('/my/contacts/');
  await expect(page.locator('#contacts-status')).toContainText('Sample data only');
  await expect(page.locator('#contact-sample-snapshot')).toHaveCount(1);
  await openAndSearch(page, 'fern');
  await expect(page.locator('#ws-search-status')).toHaveText('1 contact found.');
  await expect(page.locator('#ws-search-results')).toContainText('Embedded fern');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'owner', roles: [] } })));
  await expect(page.locator('#ws-search-results')).toContainText('Embedded fern');
  await page.locator(SEARCH_INPUT).fill('orchid');
  await page.evaluate(snapshot => window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', {
    detail: { snapshot, notes: { alice: [{ body: 'Private orchid', isPrivate: true }] } }
  })), snapshot);
  await expect(page.locator('#ws-search-results')).toContainText('Private orchid');
  await page.evaluate(snapshot => window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', {
    detail: { snapshot, notes: { byTarget: { alice: [{ body: 'Shared violet', isPrivate: false }] } } }
  })), snapshot);
  await expect(page.locator('#ws-search-results')).not.toContainText('Private orchid');
  await expect(page.locator('#ws-search-status')).toHaveText('No matching contacts.');
  await page.locator(SEARCH_INPUT).fill('violet');
  await expect(page.locator('#ws-search-results')).toContainText('Shared violet');
  await page.evaluate(snapshot => window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', {
    detail: { snapshot, notes: { alice: 'invalid' } }
  })), snapshot);
  await expect(page.locator('#ws-search-results')).toHaveText('');
  await expect(page.locator('#ws-search-status')).toHaveText('No matching contacts.');
});

test('contacts search clears private results on sign out and ignores later snapshots', async ({ page }) => {
  const bundle = await build({ entryPoints: ['src/phasingScripts/phase2To3/browserEntry.ts'], bundle: true, platform: 'browser', format: 'iife', target: 'es2020', write: false });
  const snapshot = { id: 'list', listRevision: 1, contacts: [{ id: 'alice', uniqueName: 'Alice', groupIds: [], friendIds: [] }], groups: [] };
  let signedOut = false;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner' } }));
  await page.route('**/api/my/contacts**', route => {
    if (signedOut) return route.fulfill({ status: 401 });
    if (new URL(route.request().url()).pathname.endsWith('/notes')) return route.fulfill({ json: { byTarget: { alice: [{ body: 'New account violet', isPrivate: true }] } } });
    return route.fulfill({ json: snapshot });
  });
  await page.route('**/my/contacts/', route => route.fulfill({ contentType: 'text/html', body: privateContactsPage(false) }));
  await page.goto('/my/contacts/');
  await expect(page.locator('[data-auth-button]').first()).toHaveAttribute('aria-label', 'Sign out');
  await openAndSearch(page, 'orchid');
  const detail = { snapshot, notes: { alice: [{ body: 'Private orchid', isPrivate: true }] } };
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail })), detail);
  await expect(page.locator('#ws-search-results')).toContainText('Private orchid');
  signedOut = true;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: false } })));
  await expect(page.locator('#ws-search-results')).not.toContainText('Private orchid');
  await page.evaluate(detail => window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', { detail })), detail);
  await page.locator(SEARCH_INPUT).fill('orchid again');
  await expect(page.locator('#ws-search-results')).not.toContainText('Private orchid');
  await expect(page.locator('#ws-search-status')).toContainText('Sign in');
  signedOut = false;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: true, userId: 'other-owner' } })));
  await page.locator(SEARCH_INPUT).fill('violet');
  await expect(page.locator('#ws-search-results')).toContainText('New account violet');
  await expect(page.locator('#ws-search-results')).not.toContainText('Private orchid');
});

test('contacts search keeps newer event notes when a fetch finishes later', async ({ page }) => {
  const bundle = await build({ entryPoints: ['src/phasingScripts/phase2To3/browserEntry.ts'], bundle: true, platform: 'browser', format: 'iife', target: 'es2020', write: false });
  const snapshot = { contacts: [{ id: 'alice', uniqueName: 'Alice', groupIds: [], friendIds: [] }], groups: [] };
  let releaseNotes!: () => void;
  let notesRequested!: () => void;
  const notesGate = new Promise<void>(resolve => { releaseNotes = resolve; });
  const notesStarted = new Promise<void>(resolve => { notesRequested = resolve; });
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner' } }));
  await page.route('**/api/my/contacts**', async route => {
    if (new URL(route.request().url()).pathname.endsWith('/notes')) {
      notesRequested();
      await notesGate;
      await route.fulfill({ json: { byTarget: { alice: [{ body: 'Old orchid', isPrivate: true }] } } });
    } else await route.fulfill({ json: snapshot });
  });
  await page.goto('/-/Genesis/1');
  await expect(page.locator('[data-auth-button]').first()).toHaveAttribute('aria-label', 'Sign out');
  await openAndSearch(page, 'orchid');
  await page.locator('input[name="ws-search-scope"][value="contacts"]').check();
  await notesStarted;
  await page.evaluate(snapshot => window.dispatchEvent(new CustomEvent('servewell-contacts-snapshot', {
    detail: { snapshot, notes: { alice: [{ body: 'New orchid', isPrivate: true }] } }
  })), snapshot);
  await expect(page.locator('#ws-search-results')).toContainText('New orchid');
  const notesResponse = page.waitForResponse(response => response.url().endsWith('/api/my/contacts/notes'));
  releaseNotes();
  await notesResponse;
  await page.locator(SEARCH_INPUT).fill('orchid ');
  await expect(page.locator('#ws-search-results')).toContainText('New orchid');
  await expect(page.locator('#ws-search-results')).not.toContainText('Old orchid');
});

test('contacts search discards an in-flight notes response after sign out', async ({ page }) => {
  const bundle = await build({ entryPoints: ['src/phasingScripts/phase2To3/browserEntry.ts'], bundle: true, platform: 'browser', format: 'iife', target: 'es2020', write: false });
  const snapshot = { contacts: [{ id: 'alice', uniqueName: 'Alice', groupIds: [], friendIds: [] }], groups: [] };
  let releaseNotes!: () => void;
  let notesRequested!: () => void;
  const notesGate = new Promise<void>(resolve => { releaseNotes = resolve; });
  const notesStarted = new Promise<void>(resolve => { notesRequested = resolve; });
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner' } }));
  await page.route('**/api/my/contacts**', async route => {
    if (new URL(route.request().url()).pathname.endsWith('/notes')) {
      notesRequested();
      await notesGate;
      await route.fulfill({ json: { byTarget: { alice: [{ body: 'Private orchid', isPrivate: true }] } } });
    } else await route.fulfill({ json: snapshot });
  });
  await page.goto('/-/Genesis/1');
  await expect(page.locator('[data-auth-button]').first()).toHaveAttribute('aria-label', 'Sign out');
  await openAndSearch(page, 'orchid');
  await page.locator('input[name="ws-search-scope"][value="contacts"]').check();
  await notesStarted;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('servewell-auth-changed', { detail: { authenticated: false } })));
  const notesResponse = page.waitForResponse(response => response.url().endsWith('/api/my/contacts/notes'));
  releaseNotes();
  await notesResponse;
  await page.locator(SEARCH_INPUT).fill('orchid ');
  await expect(page.locator('#ws-search-status')).toContainText('Sign in');
  await expect(page.locator('#ws-search-results')).toHaveText('');
});

test('contacts search does not cache contacts when notes access is denied', async ({ page }) => {
  const bundle = await build({ entryPoints: ['src/phasingScripts/phase2To3/browserEntry.ts'], bundle: true, platform: 'browser', format: 'iife', target: 'es2020', write: false });
  const snapshot = { contacts: [{ id: 'alice', uniqueName: 'Alice', groupIds: [], friendIds: [] }], groups: [] };
  let notesAllowed = false;
  await page.route('**/js/servewell-app-shell.js', route => route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { authenticated: true, userId: 'owner' } }));
  await page.route('**/api/my/contacts**', route => {
    if (!new URL(route.request().url()).pathname.endsWith('/notes')) return route.fulfill({ json: snapshot });
    return notesAllowed ? route.fulfill({ json: { byTarget: { alice: [{ body: 'Private orchid', isPrivate: true }] } } }) : route.fulfill({ status: 403 });
  });
  await page.goto('/-/Genesis/1');
  await expect(page.locator('[data-auth-button]').first()).toHaveAttribute('aria-label', 'Sign out');
  await openAndSearch(page, 'Alice');
  await page.locator('input[name="ws-search-scope"][value="contacts"]').check();
  await expect(page.locator('#ws-search-status')).toContainText('not available');
  await expect(page.locator('#ws-search-results')).toHaveText('');
  notesAllowed = true;
  await page.locator(SEARCH_INPUT).fill('orchid');
  await expect(page.locator('#ws-search-results')).toContainText('Private orchid');
});

test.describe('word search — known phrase results', () => {
  test.beforeEach(async ({ page }) => {
    // Use a stable, short chapter page as the host for all three searches.
    await page.goto('/-/Genesis/1');
  });

  test('"the lord is my shepherd" — Psalms 23:1 is the first result', async ({ page }) => {
    await openAndSearch(page, 'the lord is my shepherd');
    // Resolved: 'lord' (13 files), 'my' (6 files), 'shepherd' (4 files).
    // Primary (rarest) = 'shepherd'. Canonical order places Psalms 23:1 first
    // in the intersection because no earlier verse has all three lemmas together.
    await expect(
      page.locator(VERSE_REFS).first()
    ).toContainText('Psalms 23:1', { timeout: 20_000 });
  });

  test('"god so loved the world" — John 3:16 appears in the results', async ({ page }) => {
    await openAndSearch(page, 'god so loved the world');
    // Stop words "so" and "the" are filtered; 'loved' lemmatises to 'love'.
    // Resolved: 'world' (5 files), 'love' (11 files), 'god'. Intersection
    // over the full corpus includes John 3:16.
    await expect(
      page.locator(VERSE_REFS).filter({ hasText: 'John 3:16' })
    ).toBeVisible({ timeout: 20_000 });
  });

  // The trailing "t" resolves as ambiguous (not unresolved), so it is silently
  // excluded from the resolved lemma set and from the trad-text expansion
  // patterns. The effective search is identical to the query above and surfaces
  // John 3:16.
  test('"god so loved the world t" — trailing partial token does not block John 3:16', async ({ page }) => {
    await openAndSearch(page, 'god so loved the world t');
    await expect(
      page.locator(VERSE_REFS).filter({ hasText: 'John 3:16' })
    ).toBeVisible({ timeout: 20_000 });
  });
});
