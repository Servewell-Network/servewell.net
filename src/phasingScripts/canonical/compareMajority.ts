// Compare bible/majority-text.tsv with a fresh comparison of our text and the MSB table in this repository.
// Verses differ where we edited the Majority text, or where our own text was edited since. Nothing is written unless asked.
//
// Usage: npm run bible:compare-majority -- [--take Mat5:48,Rom8:1 | --take stale]
//   --take <verses>  replace our rows of these verses with the fresh comparison
//   --take stale     the same for every verse whose own words were edited since its rows were written
// New MSB releases come in through npm run upstream:update, which keeps our edits.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendRetired, readRetired } from './upstreamMerge';
import { MSB_TABLE, compareWithMsb, describeRows, keepIds, loadMajority, mergeMajority, retiredBy, saveMajority, staleRows, textById, versesInOrder } from './majorityText';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const bibleDir = path.join(repoRoot, 'bible');
const retiredFile = path.join(bibleDir, 'upstream/retired-ids.tsv');

const argv = process.argv.slice(2);
const take = argv.includes('--take') ? argv[argv.indexOf('--take') + 1] : undefined;
if (argv.length && (!take || argv.length > 2)) throw new Error('Usage: npm run bible:compare-majority -- [--take Mat5:48,Rom8:1 | --take stale]');

const ours = loadMajority(bibleDir);
const stale = new Set(staleRows(ours, textById(bibleDir)).map(row => row.verse));
const fresh = compareWithMsb(bibleDir, path.join(repoRoot, MSB_TABLE));
const order = versesInOrder(bibleDir);
// With an empty base, every verse that differs is a review item.
const differences = mergeMajority([], fresh, ours, order).review.concat(
  [...new Set(ours.map(row => row.verse))].filter(verse => !fresh.some(row => row.verse === verse)).map(verse => ({ verse, currentRows: ours.filter(row => row.verse === verse), proposedRows: [] })));
for (const { verse, currentRows, proposedRows } of differences) {
  console.log(`${verse}${stale.has(verse) ? ' (our text was edited since)' : ''}\n  ours:  ${describeRows(currentRows) || '(none)'}\n  fresh: ${describeRows(proposedRows) || '(none)'}`);
}
console.log(`${differences.length} verse(s) differ from a fresh comparison; ${stale.size} need a look because our own words were edited.`);

if (take) {
  const wanted = take === 'stale' ? stale : new Set(take.split(','));
  const retiredIds = new Set(readRetired(retiredFile).map(row => row.id));
  const rowsOf = (rows: typeof ours, verse: string) => rows.filter(row => row.verse === verse);
  const retired: string[] = [];
  const rows = [...new Set([...order, ...ours.map(row => row.verse)])].flatMap(verse => {
    const current = rowsOf(ours, verse);
    if (!wanted.has(verse)) return current;
    const next = keepIds(rowsOf(fresh, verse), current, retiredIds);
    retired.push(...retiredBy(current, next));
    return next;
  });
  const unknown = [...wanted].filter(verse => !order.includes(verse));
  if (unknown.length) throw new Error(`Not New Testament verses: ${unknown.join(', ')}`);
  saveMajority(bibleDir, rows);
  if (retired.length) appendRetired(retiredFile, retired.map(id => ({ id, reason: 'replaced by a fresh comparison with the MSB' })), new Date().toISOString().slice(0, 10));
  console.log(`Took the fresh comparison for ${wanted.size} verse(s). Now run: npm run phasing && npm run test:phasing`);
}
