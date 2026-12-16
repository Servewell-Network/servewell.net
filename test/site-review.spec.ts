import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleSiteReview, recordSiteHistory, sectionOf, type SiteHistory } from '../src/siteReview';
import { workerFetch } from './helpers';

const NOW = Date.parse('2027-01-02T02:01:00Z');
const PERIODS = '?start=2026-10-01&end=2027-01-01&previousStart=2026-07-01&previousEnd=2026-10-01';
const withToken = { ...env, SITE_REVIEW_CF_TOKEN: 'token', SITE_REVIEW_KEY: 'key' } as typeof env & { SITE_REVIEW_CF_TOKEN: string; SITE_REVIEW_KEY: string };
const ask = (bindings: object, key?: string, query = PERIODS) => {
  const url = new URL(`http://localhost/api/site-review${query}`);
  return handleSiteReview(new Request(url, key ? { headers: { Authorization: `Bearer ${key}` } } : {}), bindings as typeof withToken, url);
};

function fakeCloudflare(datasets: Record<string, unknown[]>, failing: string[] = []) {
  vi.stubGlobal('fetch', vi.fn(async (address: string, init?: RequestInit) => {
    if (address.includes('/zones?')) return Response.json({ result: [{ id: 'zone', account: { id: 'account' } }] });
    if (address.includes('/billing/history')) {
      return Response.json({ result: [
        { occurred_at: '2026-11-03T00:00:00Z', amount: 5, currency: 'USD', type: 'charge', description: 'Workers', hosted_invoice_url: 'https://private.example' },
        { occurred_at: '2026-01-03T00:00:00Z', amount: 9, currency: 'USD', type: 'charge', description: 'Old' },
      ] });
    }
    const { query } = JSON.parse(String(init?.body)) as { query: string };
    const dataset = query.match(/data: (\w+)/)![1];
    if (failing.includes(dataset)) return Response.json({ data: null, errors: [{ message: 'no access' }] });
    return Response.json({ data: { viewer: { [query.includes('zones(') ? 'zones' : 'accounts']: [{ data: datasets[dataset] || [] }] } }, errors: null });
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe('daily site totals', () => {
  beforeEach(() => env.RECOVERY_LOG.delete('site-history'));

  it('adds the days Cloudflare returns to the days already saved', async () => {
    await env.RECOVERY_LOG.put('site-history', JSON.stringify({ days: { '2026-11-01': { pageViews: 7 }, '2027-01-01': { sections: { Home: 3 } } } }));
    fakeCloudflare({
      httpRequests1dGroups: [{ dimensions: { date: '2027-01-01' }, uniq: { uniques: 4 }, sum: { requests: 100, bytes: 5000, pageViews: 20, threats: 0, responseStatusMap: [{ edgeResponseStatus: 404, requests: 6 }, { edgeResponseStatus: 503, requests: 2 }] } }],
      r2StorageAdaptiveGroups: [
        { dimensions: { date: '2027-01-01' }, max: { payloadSize: 100, metadataSize: 1 } },
        { dimensions: { date: '2027-01-01' }, max: { payloadSize: 200, metadataSize: 2 } },
      ],
      httpRequestsAdaptiveGroups: [
        { count: 5, dimensions: { clientRequestHTTPHost: 'servewell.net', clientRequestPath: '/-/John/3' } },
        { count: 2, dimensions: { clientRequestHTTPHost: 'words.servewell.net', clientRequestPath: '/grace' } },
        { count: 1, dimensions: { clientRequestHTTPHost: 'servewell.net', clientRequestPath: '/-/Acts/2' } },
      ],
    }, ['kvStorageAdaptiveGroups']);
    await recordSiteHistory(withToken, NOW);
    const history = await env.RECOVERY_LOG.get<SiteHistory>('site-history', 'json');
    expect(history?.days['2026-11-01']).toEqual({ pageViews: 7 });
    expect(history?.days['2027-01-01']).toEqual({
      requests: 100, bytes: 5000, pageViews: 20, threats: 0, visitors: 4, notFound: 6, serverErrors: 2, r2Bytes: 303,
      sections: { 'Bible chapters': 6, 'Word studies': 2 },
    });
    expect(history?.problems).toEqual(['kvStorageAdaptiveGroups: no access']);
  });

  it('does nothing without a token', async () => {
    vi.stubGlobal('fetch', vi.fn());
    await recordSiteHistory({ ...env, SITE_REVIEW_CF_TOKEN: '' }, NOW);
    expect(fetch).not.toHaveBeenCalled();
    expect(await env.RECOVERY_LOG.get('site-history')).toBeNull();
  });

  it('names the parts of the site', () => {
    expect(sectionOf('servewell.net', '/')).toBe('Home');
    expect(sectionOf('servewell.net', '/features')).toContain('Features');
    expect(sectionOf('servewell.net', '/my/contacts')).toContain('Contacts');
    expect(sectionOf('servewell.net', '/nothing')).toBe('Other');
  });
});

describe('GET /api/site-review', () => {
  it('looks missing unless the key is set and matches', async () => {
    expect((await workerFetch(`/api/site-review${PERIODS}`)).status).toBe(404);
    expect((await ask({ ...env, SITE_REVIEW_KEY: '' }, '')).status).toBe(404);
    expect((await ask(withToken)).status).toBe(404);
    expect((await ask(withToken, 'wrong')).status).toBe(404);
    expect((await ask(withToken, 'key', '?start=x')).status).toBe(400);
  });

  it('returns counts and charges, and nothing about a person', async () => {
    fakeCloudflare({});
    await workerFetch('/api/auth/me'); // makes sure the Worker has started
    const { AUTH_DB } = env;
    await workerFetch('/api/auth/request-link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'tables@example.com' }) });
    const add = async (id: string, created: string, seen: string) => {
      await AUTH_DB.prepare('INSERT INTO auth_users (id, email, created_at) VALUES (?, ?, ?)').bind(id, `${id}@private.example`, Date.parse(created)).run();
      await AUTH_DB.prepare('INSERT INTO auth_sessions (id, user_id, session_hash, created_at, last_seen_at, expires_at, absolute_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(`s-${id}`, id, `h-${id}`, Date.parse(created), Date.parse(seen), 0, 0).run();
    };
    await add('early', '2026-08-01', '2026-08-20');
    await add('both', '2026-09-20', '2026-10-05');
    await add('late', '2026-12-31T23:00:00Z', '2026-12-31T23:30:00Z');
    await add('after', '2027-01-01', '2027-01-01');
    const response = await ask(withToken, 'key');
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const text = await response.text();
    expect(text).not.toContain('private.example');
    const review = JSON.parse(text);
    expect(review.people.current).toMatchObject({ accounts: 3, newAccounts: 1, activeAccounts: 2 });
    expect(review.people.previous).toMatchObject({ accounts: 2, newAccounts: 2, activeAccounts: 2 });
    expect(review.charges).toEqual([{ date: '2026-11-03', amount: 5, currency: 'USD', type: 'charge', description: 'Workers' }]);
  });
});
