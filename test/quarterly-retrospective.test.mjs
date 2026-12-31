import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { composeRetrospective, notices, reviewPeriods } from '../scripts/quarterly-retrospective.mjs';
import { composeUpstreamEmail } from '../scripts/send-upstream-report-email.mjs';

test('reviews the quarter that just ended, or the current one so far', () => {
  assert.deepEqual(reviewPeriods(Date.parse('2027-01-01T14:00:00Z')),
    { name: '2026 Q4', start: '2026-10-01', end: '2027-01-01', previousStart: '2026-07-01', previousEnd: '2026-10-01' });
  assert.deepEqual(reviewPeriods(Date.parse('2027-02-10T14:00:00Z')),
    { name: '2027 Q1 so far', start: '2027-01-01', end: '2027-02-10', previousStart: '2026-10-01', previousEnd: '2026-11-10' });
  // Q2 has 91 days and Q1 has 90, so the comparison stops where Q2 begins.
  assert.equal(reviewPeriods(Date.parse('2027-07-01T14:00:00Z')).previousEnd, '2027-04-01');
});

const periods = reviewPeriods(Date.parse('2027-01-01T14:00:00Z'));
const people = { accounts: 12, newAccounts: 4, activeAccounts: 6, contactLists: 2, signInEmails: 9, suggestions: 1, comments: 0 };
const site = {
  people: { current: people, previous: { ...people, accounts: 8, newAccounts: 2, comments: null } },
  history: { days: {
    '2026-09-30': { pageViews: 100, visitors: 10, sections: { 'Bible chapters': 80 } },
    '2026-12-30': { pageViews: 150, visitors: 10, requests: 1000, serverErrors: 50, workerRequests: 80_000, d1Bytes: 2e6, sections: { 'Bible chapters': 100, 'Word studies': 50 } },
    '2026-12-31': { pageViews: 250, visitors: 20, requests: 1000, serverErrors: 0, workerRequests: 400, d1Bytes: 3e6, sections: { 'Bible chapters': 100, 'Word studies': 50 } },
    '2027-01-01': { pageViews: 9999 },
  } },
  charges: [{ date: '2026-08-01', amount: 5, description: 'Workers' }, { date: '2026-11-01', amount: 7.5, description: 'Workers' }],
};
const pages = [{ url: 'https://servewell.net/', ms: 2500, bytes: 4000 }];
const notice = { id: 'GHSA-1', package: 'vite', title: 'Reads <files>', severity: 'high', url: 'https://example.test/GHSA-1' };
const software = { open: [notice], openOnSite: [], atStart: [notice, { ...notice, id: 'GHSA-2' }], knownAttacks: [notice], knownAttacksProblem: '', updated: [], behind: ['vite 1.0.0 → 2.0.0'], compatibilityDate: '2025-07-02' };

test('compares the quarter with the one before and lists what needs attention', () => {
  const text = composeRetrospective({ periods, site, pages, software });
  assert.ok(text.includes('| Page views a day | 200 | 100 | +100% |'));
  assert.ok(text.includes('| Bible chapters | 100 | 80 | +25% |'));
  assert.ok(text.includes('| Word studies | 50 | 0 | new |'));
  assert.ok(text.includes('for 2 of 92 days this quarter and 1 of 92'));
  assert.ok(text.includes('| Accounts | 12 | 8 | +50% |'));
  assert.ok(text.includes('| Verse comments sent | 0 | not known |  |'));
  assert.ok(text.includes('| Cloudflare charges | $7.50 | $5.00 | +50% |'));
  assert.ok(text.includes('| Worker requests, busiest day | 80,000 | 100,000 | 80% |'));
  assert.ok(text.includes('| Database size | 3.0 MB | 5.0 GB | under 1% |'));
  assert.ok(text.includes('| Applied at the start of the quarter and fixed since | 1 |'));
  const attention = text.slice(text.indexOf('## Needs attention'), text.indexOf('## How the site is used'));
  for (const expected of ['80% of what the free plan includes', 'took 2.5 seconds', '2.5% of requests', 'Used in real attacks', 'went up from $5.00 to $7.50', 'more than a year old', 'No packages were updated']) {
    assert.ok(attention.includes(expected), expected);
  }
});

test('says what could not be read instead of stopping', () => {
  const text = composeRetrospective({ periods, site: { problem: 'HTTP 500' }, pages: { problem: 'offline' }, software: { problem: 'npm failed' } });
  for (const expected of ['could not be read: HTTP 500', 'could not be measured: offline', 'did not finish: npm failed']) assert.ok(text.includes(expected), expected);
  const early = composeRetrospective({ periods, site: { people: null, history: null, charges: null, chargesProblem: 'SITE_REVIEW_CF_TOKEN is not set' }, pages, software });
  assert.ok(early.includes('No traffic numbers have been saved'));
});

test('lists a Cloudflare charge that has no amount instead of stopping', () => {
  const charges = [...site.charges, { date: '2026-12-01', type: 'charge' }, { date: '2026-12-02', amount: null, description: 'Workers Paid' }];
  const text = composeRetrospective({ periods, site: { ...site, charges }, pages, software });
  assert.ok(text.includes('| Cloudflare charges | $7.50 | $5.00 | +50% |'));
  assert.ok(text.includes('- 2026-12-01: amount not given charge'));
  assert.ok(text.includes('- 2026-12-02: amount not given Workers Paid'));
});

test('lists each security notice once', () => {
  const via = { name: 'vite', title: 'x', severity: 'high', url: 'https://github.com/advisories/GHSA-1' };
  assert.deepEqual(notices({ vulnerabilities: { vite: { via: [via] }, vitest: { via: ['vite', via] } } }).map(item => item.id), ['GHSA-1']);
});

test('the email shows the retrospective with safe HTML', () => {
  const retrospective = composeRetrospective({ periods, site, pages, software });
  const email = composeUpstreamEmail({ jobStatus: 'success', changed: 'false', reviewItems: '0', report: 'report', retrospective });
  assert.match(email.subject, /quarterly review/);
  assert.ok(email.text.includes('| Accounts | 12 | 8 | +50% |'));
  assert.ok(email.html.includes('<h3>People</h3>'));
  assert.ok(/<td [^>]*>Accounts<\/td><td [^>]*>12<\/td>/.test(email.html));
  assert.ok(!email.html.includes('<files>'));
});

test('the workflow keeps the retrospective out of everything public', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/bible-upstream-update.yml', import.meta.url), 'utf8');
  const upload = workflow.slice(workflow.indexOf('Upload report and logs'), workflow.indexOf('Write the retrospective'));
  assert.ok(upload.length > 0 && !upload.includes('retrospective'));
  assert.ok(workflow.indexOf('Open pull request') < workflow.indexOf('Write the retrospective'));
});
