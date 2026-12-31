// Writes the quarterly retrospective: use, people, cost, storage, speed, and security, compared with the quarter before.
// Run by .github/workflows/bible-upstream-update.yml, which puts it in the quarterly email. This repository is public, so
// the retrospective goes only into that email: never into the log, the pull request, or the uploaded report.
// Setup and what each part means: docs/quarterly-review.md
//   SITE_REVIEW_KEY  the same value as the Worker's secret of that name
//   SITE_URL         optional; defaults to https://servewell.net
//   GITHUB_TOKEN     optional; used to look up known attacks for each security notice
//   RETROSPECTIVE_FILE  where to write
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = time => new Date(time).toISOString().slice(0, 10);
const PAGES = ['https://servewell.net/', 'https://servewell.net/-/John/3', 'https://servewell.net/-/Psalms/119', 'https://servewell.net/features', 'https://words.servewell.net/grace'];

// What Cloudflare's free plans include (checked December 2026). Paid plans include more.
const FREE_LIMITS = [
  { label: 'Worker requests, busiest day', limit: 100_000, value: days => peak(days, 'workerRequests') },
  { label: 'Database rows read, busiest day', limit: 5_000_000, value: days => peak(days, 'd1RowsRead') },
  { label: 'Database size', limit: 5e9, bytes: true, value: days => latest(days, 'd1Bytes') },
  { label: 'Word pages storage (R2)', limit: 10e9, bytes: true, value: days => latest(days, 'r2Bytes') },
  { label: 'Word pages reads and writes, a month (R2)', limit: 10_000_000, value: days => { const mean = average(days, 'r2Requests'); return mean === null ? null : mean * 30.4; } },
  { label: 'Votes and settings storage (KV)', limit: 1e9, bytes: true, value: days => latest(days, 'kvBytes') },
];

const having = (days, field) => days.filter(day => typeof day[field] === 'number');
const sum = (days, field) => having(days, field).length ? having(days, field).reduce((total, day) => total + day[field], 0) : null;
const average = (days, field) => having(days, field).length ? sum(days, field) / having(days, field).length : null;
const peak = (days, field) => having(days, field).length ? Math.max(...having(days, field).map(day => day[field])) : null;
const latest = (days, field) => having(days, field).at(-1)?.[field] ?? null;

/** The quarter that yesterday is in, up to yesterday, and the same number of days from the start of the quarter before. */
export function reviewPeriods(now) {
  const yesterday = new Date(now - DAY_MS);
  const quarterMonth = Math.floor(yesterday.getUTCMonth() / 3) * 3;
  const start = Date.UTC(yesterday.getUTCFullYear(), quarterMonth, 1);
  const end = Date.parse(isoDay(now));
  const previousStart = Date.UTC(yesterday.getUTCFullYear(), quarterMonth - 3, 1);
  const previousEnd = Math.min(previousStart + (end - start), start);
  const nextQuarter = Date.UTC(yesterday.getUTCFullYear(), quarterMonth + 3, 1);
  return {
    name: `${yesterday.getUTCFullYear()} Q${quarterMonth / 3 + 1}${end < nextQuarter ? ' so far' : ''}`,
    start: isoDay(start), end: isoDay(end), previousStart: isoDay(previousStart), previousEnd: isoDay(previousEnd),
  };
}

const daysIn = (history, start, end) => Object.entries(history?.days || {})
  .filter(([date]) => date >= start && date < end)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([date, day]) => ({ date, ...day }));

const number = value => value === null || value === undefined ? 'not known' : Math.round(value).toLocaleString('en-US');
const size = value => value === null || value === undefined ? 'not known' : value >= 1e9 ? `${(value / 1e9).toFixed(1)} GB` : `${(value / 1e6).toFixed(1)} MB`;
const milliseconds = value => value === null || value === undefined ? 'not known' : `${value.toFixed(1)} ms`;

function change(current, previous) {
  if (typeof current !== 'number' || typeof previous !== 'number') return '';
  if (previous === 0) return current === 0 ? 'same' : 'new';
  const percent = Math.round((current - previous) / previous * 100);
  return percent === 0 ? 'same' : `${percent > 0 ? '+' : ''}${percent}%`;
}

const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(row => `| ${row.join(' | ')} |`)].join('\n');
const compared = (label, current, previous, format = number) => [label, format(current), format(previous), change(current, previous)];

/** `site`, `pages`, and `software` may each be { problem } when they could not be read. */
export function composeRetrospective({ periods, site, pages, software }) {
  const attention = [];
  const parts = [];
  const history = site.problem ? null : site.history;
  const current = daysIn(history, periods.start, periods.end);
  const previous = daysIn(history, periods.previousStart, periods.previousEnd);
  const head = ['', 'This quarter', 'Quarter before', 'Change'];
  if (site.problem) attention.push(`The site's own numbers could not be read: ${site.problem}`);
  else if (!current.length) attention.push('No traffic numbers have been saved. Check SITE_REVIEW_CF_TOKEN (docs/quarterly-review.md).');
  for (const problem of history?.problems || []) attention.push(`Cloudflare did not give one kind of number: ${problem}`);

  const usage = [];
  if (current.length) {
    const length = Math.round((Date.parse(periods.end) - Date.parse(periods.start)) / DAY_MS);
    const previousLength = Math.round((Date.parse(periods.previousEnd) - Date.parse(periods.previousStart)) / DAY_MS);
    usage.push(table(head, [
      compared('Visitors a day', average(current, 'visitors'), average(previous, 'visitors')),
      compared('Page views a day', average(current, 'pageViews'), average(previous, 'pageViews')),
      compared('Busiest day, page views', peak(current, 'pageViews'), peak(previous, 'pageViews')),
      compared('Pages not found, a day', average(current, 'notFound'), average(previous, 'notFound')),
    ]));
    const sections = days => {
      const withSections = days.filter(day => day.sections);
      const totals = {};
      for (const day of withSections) for (const [name, views] of Object.entries(day.sections)) totals[name] = (totals[name] || 0) + views / withSections.length;
      return totals;
    };
    const now = sections(current);
    const before = sections(previous);
    const names = [...new Set([...Object.keys(now), ...Object.keys(before)])].sort((a, b) => (now[b] || 0) - (now[a] || 0));
    if (names.length) {
      usage.push(table(['Page views a day, by part of the site', ...head.slice(1)],
        names.map(name => compared(name, now[name] ?? 0, Object.keys(before).length ? before[name] ?? 0 : null))));
    }
    usage.push(`Numbers exist for ${current.length} of ${length} days this quarter and ${previous.length} of ${previousLength} the quarter before. Automated visits, such as search engines, are included.`);
  } else usage.push('Not known.');
  parts.push(['How the site is used', usage]);

  const people = site.problem ? null : site.people;
  if (people) {
    const rows = [['Accounts', 'accounts'], ['New accounts', 'newAccounts'], ['Accounts that signed in or stayed signed in', 'activeAccounts'], ['Contact lists', 'contactLists'],
      ['Suggestions sent', 'suggestions'], ['Verse comments sent', 'comments'], ['Sign-in emails', 'signInEmails']];
    parts.push(['People', [table(head, rows.map(([label, field]) => compared(label, people.current[field], people.previous[field])))]]);
  } else parts.push(['People', ['Not known.']]);

  if (!site.problem && site.charges) {
    // Cloudflare's billing history doesn't always give an amount; those count as nothing and say so.
    const amountOf = item => (Number.isFinite(Number(item.amount)) && item.amount !== null && item.amount !== '' ? Number(item.amount) : null);
    const paid = (start, end) => site.charges.filter(item => item.date >= start && item.date < end).reduce((total, item) => total + (amountOf(item) ?? 0), 0);
    const dollars = value => (value === null ? 'amount not given' : `$${value.toFixed(2)}`);
    const now = paid(periods.start, periods.end);
    const before = paid(periods.previousStart, periods.previousEnd);
    parts.push(['Cost', [
      table(head, [compared('Cloudflare charges', now, before, dollars)]),
      ...site.charges.filter(item => item.date >= periods.start && item.date < periods.end).map(item => `- ${item.date}: ${dollars(amountOf(item))} ${item.description || item.type || ''}`.trimEnd()),
      'Only Cloudflare is counted. Email (Resend) and anything billed elsewhere are not.']]);
    if (now > before) attention.push(`Cloudflare charges went up from ${dollars(before)} to ${dollars(now)}.`);
  } else parts.push(['Cost', [`Not known${site.chargesProblem ? `: ${site.chargesProblem}` : '.'}`]]);

  const storage = [];
  if (current.length) {
    storage.push(table(['', 'Now', 'Free plan includes', 'Used'], FREE_LIMITS.map(({ label, limit, bytes, value }) => {
      const used = value(current);
      const share = used === null ? null : used / limit;
      if (share !== null && share >= 0.7) attention.push(`${label}: ${Math.round(share * 100)}% of what the free plan includes.`);
      return [label, (bytes ? size : number)(used), (bytes ? size : number)(limit), share === null ? '' : share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`];
    })));
    storage.push(table(head, [compared('Data sent to visitors', sum(current, 'bytes'), previous.length ? sum(previous, 'bytes') : null, size)]));
    storage.push('Cloudflare does not limit or charge for data sent to visitors.');
  } else storage.push('Not known.');
  parts.push(['Storage and bandwidth', storage]);

  const performance = [];
  if (pages.problem) attention.push(`Page speed could not be measured: ${pages.problem}`);
  else {
    performance.push(table(['Page', 'Time to load', 'Size before compression'], pages.map(page => [page.url.replace('https://', ''), page.problem || `${Math.round(page.ms)} ms`, page.problem ? '' : `${Math.round(page.bytes / 1000)} KB`])));
    performance.push('Measured just now from GitHub’s computers: the page itself, without its scripts and pictures. To compare, see last quarter’s email.');
    for (const page of pages) {
      if (page.problem) attention.push(`${page.url} did not load: ${page.problem}`);
      else if (page.ms > 2000) attention.push(`${page.url} took ${(page.ms / 1000).toFixed(1)} seconds to load.`);
    }
  }
  if (current.length) {
    performance.push(table(head, [
      compared('Server work for a typical request', average(current, 'cpuMsMedian'), average(previous, 'cpuMsMedian'), milliseconds),
      compared('Server work for the slowest 1%', average(current, 'cpuMsP99'), average(previous, 'cpuMsP99'), milliseconds),
      compared('Server errors, total', sum(current, 'serverErrors'), sum(previous, 'serverErrors')),
      compared('Failed Worker runs, total', sum(current, 'workerErrors'), sum(previous, 'workerErrors')),
    ]));
    const errors = sum(current, 'serverErrors');
    const requests = sum(current, 'requests');
    if (requests && errors / requests > 0.005) attention.push(`${(errors / requests * 100).toFixed(1)}% of requests ended in a server error.`);
  }
  parts.push(['Speed and errors', performance]);

  const security = [];
  if (software.problem) {
    security.push('Not known.');
    attention.push(`The security check did not finish: ${software.problem}`);
  } else {
    const { open, openOnSite, atStart, knownAttacks, knownAttacksProblem, updated, behind, compatibilityDate } = software;
    const severe = list => list.filter(item => ['critical', 'high'].includes(item.severity));
    const fixed = atStart ? atStart.filter(item => !open.some(other => other.id === item.id)).length : null;
    security.push(table(['Security notices about our packages', 'Count'], [
      ['Open now', `${open.length} (${severe(open).length} high or critical)`],
      ['Open now in packages the site itself uses', `${openOnSite.length} (${severe(openOnSite).length} high or critical)`],
      ['Applied at the start of the quarter and fixed since', number(fixed)],
      ['Open now and known to be used in attacks', knownAttacksProblem ? `not known: ${knownAttacksProblem}` : number(knownAttacks.length)],
    ]));
    security.push('Packages outside the site itself run only on your computer and in GitHub’s checks, so their notices matter less.');
    if (knownAttacks?.length) attention.push(`Used in real attacks, so fix first: ${knownAttacks.map(item => `${item.package} (${item.title}, ${item.url})`).join('; ')}`);
    if (openOnSite.length) attention.push(`Packages the site itself uses have open notices: ${[...new Set(openOnSite.map(item => item.package))].join(', ')}.`);
    const severePackages = [...new Set(severe(open).map(item => item.package))].sort();
    if (severePackages.length) security.push(`High or critical: ${severePackages.join(', ')}. \`npm audit\` lists them, and \`npm audit fix\` fixes those that need no bigger change.`);
    security.push(updated.length ? `Updated this quarter: ${updated.join(', ')}.` : 'None of the packages we chose ourselves were updated this quarter.');
    security.push(behind.length ? `Newer versions exist: ${behind.join(', ')}.` : 'All the packages we chose ourselves are up to date.');
    if (!updated.length && behind.length) attention.push('No packages were updated this quarter, and newer versions exist.');
    security.push(`Cloudflare runtime version: ${compatibilityDate || 'not known'} (\`compatibility_date\` in wrangler.jsonc).`);
    if (compatibilityDate && Date.parse(periods.end) - Date.parse(compatibilityDate) > 365 * DAY_MS) attention.push(`The Cloudflare runtime version is more than a year old (${compatibilityDate}).`);
  }
  parts.push(['Security and upkeep', security]);

  return [
    `# Retrospective: ${periods.name}`,
    `${periods.start} to ${isoDay(Date.parse(periods.end) - DAY_MS)}, compared with the same number of days from ${periods.previousStart}.`,
    '## Needs attention', attention.length ? attention.map(item => `- ${item}`).join('\n') : 'Nothing stood out.',
    ...parts.flatMap(([title, blocks]) => [`## ${title}`, joinBlocks(blocks)]),
  ].join('\n\n') + '\n';
}

// Keeps list lines together and leaves an empty line between everything else.
const joinBlocks = blocks => blocks.reduce((text, block, index) => index === 0 ? block : text + (block.startsWith('- ') && blocks[index - 1].startsWith('- ') ? '\n' : '\n\n') + block, '');

async function readSite(periods) {
  const key = (process.env.SITE_REVIEW_KEY || '').trim();
  if (!key) throw new Error('SITE_REVIEW_KEY is not set (docs/quarterly-review.md)');
  const { start, end, previousStart, previousEnd } = periods;
  const response = await fetch(`${process.env.SITE_URL || 'https://servewell.net'}/api/site-review?${new URLSearchParams({ start, end, previousStart, previousEnd })}`,
    { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(60_000) });
  if (response.status === 404) throw new Error('the site does not accept SITE_REVIEW_KEY; set the same value in both places and deploy');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function measurePages() {
  const results = [];
  for (const url of PAGES) {
    try {
      const tries = [];
      let bytes = 0;
      for (let i = 0; i < 5; i += 1) {
        const started = performance.now();
        const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
        const body = await response.arrayBuffer();
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        tries.push(performance.now() - started);
        bytes = body.byteLength;
      }
      results.push({ url, ms: tries.sort((a, b) => a - b)[2], bytes });
    } catch (error) {
      results.push({ url, problem: error.message });
    }
  }
  return results;
}

// npm ends with an error code when it finds something, so the output is read either way.
function npmJson(args, cwd = process.cwd()) {
  let output;
  try {
    output = execFileSync('npm', [...args, '--json'], { cwd, encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (error) {
    output = error.stdout;
  }
  const result = JSON.parse(output || '{}');
  if (result.error) throw new Error(result.error.summary || result.message || `npm ${args[0]} failed`);
  return result;
}

/** One item per security notice, from `npm audit --json`. */
export function notices(audit) {
  const found = new Map();
  for (const vulnerability of Object.values(audit.vulnerabilities || {})) {
    for (const via of vulnerability.via) {
      if (typeof via === 'object') found.set(via.url, { id: via.url.split('/').pop(), package: via.name, title: via.title, severity: via.severity, url: via.url });
    }
  }
  return [...found.values()];
}

const directVersions = (manifest, lock) => Object.fromEntries(Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
  .map(name => [name, lock.packages[`node_modules/${name}`]?.version]));

/** Security notices among `open` whose CVE number is on CISA's list of vulnerabilities used in attacks. */
async function usedInAttacks(open) {
  const response = await fetch('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`CISA list: HTTP ${response.status}`);
  const attacked = new Set((await response.json()).vulnerabilities.map(item => item.cveID));
  const found = [];
  for (const item of open) {
    const advisory = await fetch(`https://api.github.com/advisories/${item.id}`, {
      headers: { Accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) },
      signal: AbortSignal.timeout(30_000),
    });
    if (!advisory.ok) throw new Error(`GitHub notice ${item.id}: HTTP ${advisory.status}`);
    if (attacked.has((await advisory.json()).cve_id)) found.push(item);
  }
  return found;
}

async function readSoftware(periods) {
  const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const versions = directVersions(manifest, JSON.parse(fs.readFileSync('package-lock.json', 'utf8')));
  const open = notices(npmJson(['audit', '--package-lock-only']));
  const openOnSite = notices(npmJson(['audit', '--package-lock-only', '--omit=dev']));

  // The packages as they were when the quarter began, checked against what is known today.
  let atStart = null;
  let updated = [];
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const commit = git('rev-list', '-1', `--before=${periods.start}T00:00:00Z`, 'HEAD');
  if (commit) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'quarter-start-'));
    try {
      for (const file of ['package.json', 'package-lock.json']) fs.writeFileSync(path.join(folder, file), git('show', `${commit}:${file}`));
      atStart = notices(npmJson(['audit', '--package-lock-only'], folder));
      const before = directVersions(manifest, JSON.parse(fs.readFileSync(path.join(folder, 'package-lock.json'), 'utf8')));
      updated = Object.keys(versions).filter(name => before[name] && before[name] !== versions[name]).map(name => `${name} ${before[name]} → ${versions[name]}`);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  }
  const behind = Object.entries(npmJson(['outdated'])).filter(([, item]) => item.current !== item.latest).map(([name, item]) => `${name} ${item.current} → ${item.latest}`);
  let knownAttacks = null;
  let knownAttacksProblem = '';
  try {
    knownAttacks = await usedInAttacks(open);
  } catch (error) {
    knownAttacksProblem = error.message;
  }
  const compatibilityDate = fs.readFileSync('wrangler.jsonc', 'utf8').match(/"compatibility_date":\s*"([\d-]+)"/)?.[1];
  return { open, openOnSite, atStart, knownAttacks, knownAttacksProblem, updated, behind, compatibilityDate };
}

async function main() {
  const periods = reviewPeriods(Date.now());
  const attempt = work => work.catch(error => ({ problem: error.message }));
  const [site, pages, software] = await Promise.all([attempt(readSite(periods)), attempt(measurePages()), attempt(readSoftware(periods))]);
  const file = process.env.RETROSPECTIVE_FILE || path.join(os.tmpdir(), 'retrospective.md');
  let text;
  try {
    text = composeRetrospective({ periods, site, pages, software });
  } catch (error) {
    // The email still goes out, saying what went wrong, rather than leaving the retrospective out without a word.
    text = `# Retrospective for ${periods.name}\n\nThe retrospective could not be written: ${error.message}\n`;
    process.exitCode = 1;
  }
  fs.writeFileSync(file, text);
  console.log(`Wrote the retrospective for ${periods.name} to ${file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) await main();
