// Import the list of reverential capitals into bible/display/reverent-capitals.tsv.
//
// Chapter pages show these words in lowercase unless the reader turns on "Reverential capitalization".
// The input is a TSV file with at least the columns id and word, for example:
//   id           word    label        note    context
//   Jhn14:2.t3   Father  reverential  ...     ...
// If it has a label column, only rows labeled "reverential" are imported; other columns are ignored.
// Each id must be a traditional word whose text (without punctuation or a possessive 's) is that word.
// The import replaces the whole list, in Bible order.
//
// Usage: npm run bible:import-reverent-capitals -- <list.tsv> [--dry-run] [--bible <dir>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REVERENT_CAPITALS_FILE, REVERENT_CAPITAL_COLUMNS, WORD_KIND, coreWord, escapeCell, unescapeCell, writeTsv } from './canonicalFormat';
import { locateId } from './applyEditList';
import { loadChapterRows, loadTables, type CanonicalTables, type Row } from './upstreamMerge';

export interface CapitalEntry {
  id: string;
  word: string;
  line: number;
}

export interface ImportResult {
  accepted: CapitalEntry[];
  problems: string[];
  skippedLabels: number;
}

/** Rows of the input list: id and word, keeping only "reverential" rows when there is a label column. */
export function parseCapitalList(text: string, label = 'list'): { entries: CapitalEntry[]; skippedLabels: number } {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const header = (lines[0] ?? '').split('\t');
  const column = (name: string) => header.indexOf(name);
  if (column('id') < 0 || column('word') < 0) throw new Error(`${label}: needs a header with id and word columns`);
  const entries: CapitalEntry[] = [];
  let skippedLabels = 0;
  lines.slice(1).forEach((line, index) => {
    if (!line.trim()) return;
    const cells = line.split('\t');
    if (column('label') >= 0 && cells[column('label')]?.trim() !== 'reverential') { skippedLabels++; return; }
    entries.push({ id: cells[column('id')].trim(), word: unescapeCell(cells[column('word')] ?? '').trim(), line: index + 2 });
  });
  return { entries, skippedLabels };
}

/** Check each entry against the traditional text and return the valid ones in Bible order. */
export function checkCapitals(tables: CanonicalTables, entries: CapitalEntry[]): { accepted: CapitalEntry[]; problems: string[] } {
  const problems: string[] = [];
  const chapterOrder = new Map(tables.chapters.map((row, index) => [unescapeCell(row.chapter_id), { index, path: row.path }]));
  const rowsByChapter = new Map<string, Map<string, { row: Row; index: number }>>();
  const seen = new Set<string>();
  const accepted: (CapitalEntry & { order: [number, number] })[] = [];
  for (const entry of entries) {
    const where = locateId(entry.id);
    const chapter = where && chapterOrder.get(where.chapterId);
    if (!where || where.kind !== 'traditional' || !chapter) { problems.push(`line ${entry.line}: ${entry.id} is not a traditional word id`); continue; }
    if (seen.has(entry.id)) { problems.push(`line ${entry.line}: ${entry.id} is listed twice`); continue; }
    seen.add(entry.id);
    let rows = rowsByChapter.get(where.chapterId);
    if (!rows) {
      rows = new Map((loadChapterRows(tables, chapter.path, 'traditional') ?? []).map((row, index) => [row.id, { row, index }]));
      rowsByChapter.set(where.chapterId, rows);
    }
    const found = rows.get(entry.id);
    if (!found || found.row.kind !== WORD_KIND) { problems.push(`line ${entry.line}: ${entry.id} is not a word in the text`); continue; }
    const actual = coreWord(unescapeCell(found.row.text));
    if (actual !== entry.word) { problems.push(`line ${entry.line}: ${entry.id} is "${actual}" in the text, not "${entry.word}"`); continue; }
    if (!/^[A-Z]/.test(actual)) { problems.push(`line ${entry.line}: ${entry.id} "${actual}" is not capitalized`); continue; }
    accepted.push({ ...entry, order: [chapter.index, found.index] });
  }
  accepted.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]);
  return { accepted: accepted.map(({ order: _order, ...entry }) => entry), problems };
}

export function capitalsTsv(entries: CapitalEntry[]): string {
  return writeTsv(REVERENT_CAPITAL_COLUMNS, entries.map(entry => ({ id: escapeCell(entry.id), word: escapeCell(entry.word) })));
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const bibleIndex = args.indexOf('--bible');
  const bibleArg = bibleIndex >= 0 ? args[bibleIndex + 1] : undefined;
  const file = args.find((arg, index) => !arg.startsWith('--') && !(bibleIndex >= 0 && index === bibleIndex + 1));
  if (!file || (bibleIndex >= 0 && !bibleArg)) throw new Error('Usage: npm run bible:import-reverent-capitals -- <list.tsv> [--dry-run] [--bible <dir>]');
  const bibleDir = bibleArg ? path.resolve(bibleArg) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../bible');
  const { entries, skippedLabels } = parseCapitalList(fs.readFileSync(file, 'utf8'), path.basename(file));
  const { accepted, problems } = checkCapitals(loadTables(bibleDir), entries);
  for (const problem of problems) console.log(problem);
  const out = path.join(bibleDir, REVERENT_CAPITALS_FILE);
  console.log(`${dryRun ? 'Dry run: ' : ''}${accepted.length} reverential capitals${skippedLabels ? `, ${skippedLabels} rows with other labels ignored` : ''}, ${problems.length} problems.`);
  if (dryRun) return;
  if (problems.length) { console.log(`Nothing written; fix the problems above (or remove those rows) and rerun.`); process.exitCode = 1; return; }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, capitalsTsv(accepted));
  console.log(`Wrote ${path.relative(process.cwd(), out)}. Now run: npm run phasing`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
