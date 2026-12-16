// Applies decisions in an upstream review file (bible/upstream/review/<date>.json) to bible/.
// Usage: npm run upstream:apply-review -- <review-file> [--canonical-dir <dir>] [--by <name>]
//   decision "accept": take the upstream value (or proposed verse rows)
//   decision "edit":   use item.value instead (field items only)
//   decision "reject": keep bible/ as is
//   decision "pending": left in the file for later
// Every decision is appended to bible/upstream/history.tsv. An item whose target changed since the review
// file was written is reported as stale and left pending.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeCell, writeTsv, readTsv } from './canonicalFormat';
import { REMOVED, loadDefinitionRows, saveDefinitionRows } from './importDefinitions';
import { loadMajority, retiredBy, saveMajority, versesInOrder } from './majorityText';
import { ReviewItem, Row, appendRetired, loadChapterRows, loadTables, saveChapterRows, saveTables } from './upstreamMerge';

const HISTORY_COLUMNS = ['date', 'item', 'category', 'decision', 'value', 'by', 'note'];

export function applyUpstreamReview(reviewFile: string, canonicalDir: string, by: string) {
  const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8')) as { items: ReviewItem[] };
  const tables = loadTables(canonicalDir);
  const date = new Date().toISOString().slice(0, 10);
  const history: Row[] = [];
  const retired: { id: string; reason: string }[] = [];
  const remaining: ReviewItem[] = [];
  const cache = new Map<string, Row[]>();
  const rowsFor = (chapter: string, file: 'original' | 'traditional') => {
    const key = `${chapter}|${file}`;
    if (!cache.has(key)) cache.set(key, loadChapterRows(tables, chapter, file) ?? []);
    return cache.get(key)!;
  };
  let majority: Row[] | undefined;
  const definitionsDir = path.join(canonicalDir, 'definitions');
  let definitions: Row[] | undefined;
  const summary = { applied: 0, rejected: 0, stale: 0, pending: 0, unsupported: 0 };

  for (const item of review.items) {
    if (item.decision === 'pending') { remaining.push(item); summary.pending += 1; continue; }
    const record = (note = '') => history.push({ date, item: escapeCell(item.id), category: item.category, decision: item.decision,
      value: escapeCell(item.decision === 'edit' ? item.value ?? '' : item.decision === 'accept' ? item.theirs ?? '' : ''), by: escapeCell(by), note: escapeCell(note || item.note || '') });
    if (item.decision === 'reject') { record(); summary.rejected += 1; continue; }
    const newValue = item.decision === 'edit' ? item.value : item.theirs;

    if ((item.category === 'conflict' || item.category === 'alignment') && item.file && item.rowId && item.column) {
      const row = rowsFor(item.chapter, item.file).find(candidate => candidate.id === item.rowId);
      if (!row || row[item.column] !== item.ours) { remaining.push({ ...item, note: 'stale: bible/ changed since this review was created' }); summary.stale += 1; continue; }
      if (newValue === undefined || newValue === null) { remaining.push({ ...item, note: 'edit decision needs a value' }); summary.stale += 1; continue; }
      row[item.column] = newValue;
    } else if (item.category === 'structural' && item.file && item.verse && item.proposedRows) {
      const rows = rowsFor(item.chapter, item.file);
      const current = rows.filter(row => row.verse === item.verse);
      if (JSON.stringify(current) !== JSON.stringify(item.currentRows)) { remaining.push({ ...item, note: 'stale: verse changed since this review was created' }); summary.stale += 1; continue; }
      const start = rows.findIndex(row => row.verse === item.verse);
      rows.splice(start, current.length, ...item.proposedRows);
      const kept = new Set(item.proposedRows.map(row => row.id));
      for (const row of current) if (!kept.has(row.id)) retired.push({ id: row.id, reason: `replaced by accepted upstream review (${item.file})` });
    } else if (item.category === 'majority' && item.verse && item.proposedRows && item.decision === 'accept') {
      majority ??= loadMajority(canonicalDir);
      const current = majority.filter(row => row.verse === item.verse);
      if (JSON.stringify(current) !== JSON.stringify(item.currentRows)) { remaining.push({ ...item, note: 'stale: verse changed since this review was created' }); summary.stale += 1; continue; }
      const order = versesInOrder(canonicalDir);
      const rest = majority.filter(row => row.verse !== item.verse);
      const place = order.indexOf(item.verse);
      const at = rest.findIndex(row => order.indexOf(row.verse) > place);
      rest.splice(at < 0 ? rest.length : at, 0, ...item.proposedRows);
      majority = rest;
      for (const id of retiredBy(current, item.proposedRows)) retired.push({ id, reason: 'replaced by accepted upstream review (majority)' });
    } else if (item.category === 'definition' && item.rowId && item.column) {
      definitions ??= loadDefinitionRows(definitionsDir);
      const row = definitions.find(candidate => candidate.id === item.rowId);
      const column = item.column === REMOVED ? 'definition' : item.column;
      if (!row || row[column] !== item.ours) { remaining.push({ ...item, note: 'stale: bible/ changed since this review was created' }); summary.stale += 1; continue; }
      if (item.column === REMOVED && item.decision === 'accept') definitions = definitions.filter(candidate => candidate !== row);
      else if (newValue === undefined || newValue === null) { remaining.push({ ...item, note: 'edit decision needs a value' }); summary.stale += 1; continue; }
      else row[column] = newValue;
    } else if (item.category === 'verse-removed' && item.file && item.verse) {
      const rows = rowsFor(item.chapter, item.file);
      for (const row of rows.filter(candidate => candidate.verse === item.verse)) retired.push({ id: row.id, reason: 'verse removed by accepted upstream review' });
      cache.set(`${item.chapter}|${item.file}`, rows.filter(row => row.verse !== item.verse));
    } else if (item.category === 'grammar' && item.rowId && item.theirs) {
      if (JSON.stringify(tables.grammar.get(item.rowId)) !== item.ours) { remaining.push({ ...item, note: 'stale: grammar entry changed' }); summary.stale += 1; continue; }
      tables.grammar.set(item.rowId, JSON.parse(item.decision === 'edit' ? item.value ?? item.theirs : item.theirs));
    } else if (item.category === 'chapter' && item.column && newValue) {
      const chapter = tables.chapters.find(row => row.path === item.chapter);
      if (!chapter || chapter[item.column] !== item.ours) { remaining.push({ ...item, note: 'stale: chapter row changed' }); summary.stale += 1; continue; }
      chapter[item.column] = newValue;
    } else {
      remaining.push({ ...item, note: 'cannot be applied automatically; edit bible/ by hand, then set decision to reject to close it' });
      summary.unsupported += 1;
      continue;
    }
    record();
    summary.applied += 1;
  }

  for (const [key, rows] of cache) {
    const [chapter, file] = key.split('|') as [string, 'original' | 'traditional'];
    saveChapterRows(tables, chapter, file, rows);
  }
  saveTables(tables);
  if (majority) saveMajority(canonicalDir, majority);
  if (definitions) saveDefinitionRows(definitionsDir, definitions);
  const upstreamDir = path.join(canonicalDir, 'upstream');
  if (retired.length) appendRetired(path.join(upstreamDir, 'retired-ids.tsv'), retired, date);
  const historyFile = path.join(upstreamDir, 'history.tsv');
  const previous = fs.existsSync(historyFile) ? readTsv(fs.readFileSync(historyFile, 'utf8'), HISTORY_COLUMNS, 'history.tsv') : [];
  fs.writeFileSync(historyFile, writeTsv(HISTORY_COLUMNS, [...previous, ...history]));
  if (remaining.length) fs.writeFileSync(reviewFile, JSON.stringify({ ...review, items: remaining }, null, 2) + '\n');
  else fs.rmSync(reviewFile);
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  const value = (flag: string) => { const index = argv.indexOf(flag); return index >= 0 ? argv[index + 1] : undefined; };
  const reviewFile = argv.find((arg, index) => !arg.startsWith('--') && !['--canonical-dir', '--by'].includes(argv[index - 1]));
  if (!reviewFile) {
    console.error('Usage: npm run upstream:apply-review -- <review-file> [--canonical-dir <dir>] [--by <name>]');
    process.exitCode = 2;
  } else {
    const canonicalDir = path.resolve(value('--canonical-dir') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../bible'));
    console.log(applyUpstreamReview(path.resolve(reviewFile), canonicalDir, value('--by') ?? 'unknown'));
  }
}
