// Apply an edit list to the canonical Bible source (bible/).
//
// An edit list is a TSV file with the header: id, field, current, new, note
//   id       permanent row id: Gen1:1.3 (original morpheme), Gen1:1.t5 (traditional English word), or Mat5:44.d1 (a
//            difference in majority-text.tsv)
//   field    a column of that row's file, e.g. english (literal gloss) or text (traditional word)
//   current  the value expected now; if the source differs, the edit is skipped as stale
//   new      the replacement value
//   note     free text for reviewers; not stored
// Values use the same escapes as bible/ (\t \n \r \\).
//
// Usage: npm run bible:apply-edits -- <edits.tsv> [--dry-run] [--bible <dir>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAJORITY_TEXT_COLUMNS, ORIGINAL_COLUMNS, TRADITIONAL_COLUMNS, escapeCell, readTsv, unescapeCell } from './canonicalFormat';
import { loadMajority, rematchWords, saveMajority } from './majorityText';
import { loadChapterRows, loadTables, readRetired, saveChapterRows, type CanonicalTables, type FileKind, type Row } from './upstreamMerge';

export const EDIT_LIST_COLUMNS = ['id', 'field', 'current', 'new', 'note'];
const LOCKED_FIELDS = new Set(['verse', 'verse_number', 'id']);
const MAJORITY_ID = /^[1-3]?[A-Za-z]+\d+:\d+\.d\d+$/;
const MAJORITY_LOCKED = new Set(['verse', 'id', 'kind', 'word_ids']);

export interface Edit {
  id: string;
  field: string;
  current: string;
  new: string;
  note: string;
  line: number;
}

export interface EditOutcome {
  edit: Edit;
  status: 'applied' | 'unchanged' | 'stale' | 'invalid';
  message?: string;
}

export function parseEditList(text: string, label = 'edit list'): Edit[] {
  return readTsv(text, EDIT_LIST_COLUMNS, label).map((row, index) => ({
    id: row.id.trim(),
    field: row.field.trim(),
    current: unescapeCell(row.current),
    new: unescapeCell(row.new),
    note: unescapeCell(row.note),
    line: index + 2,
  }));
}

const retiredIds = (dir: string) => new Set(readRetired(path.join(dir, 'upstream/retired-ids.tsv')).map(row => row.id));

/** Gen1:1.3 -> chapter Gen1, original; Gen1:1.t5 -> chapter Gen1, traditional. */
export function locateId(id: string): { chapterId: string; kind: FileKind } | undefined {
  const match = /^([1-3]?[A-Za-z]+\d+):\d+\.(t?)\d+$/.exec(id);
  if (!match) return undefined;
  return { chapterId: match[1], kind: match[2] ? 'traditional' : 'original' };
}

export function applyEdits(tables: CanonicalTables, edits: Edit[], options: { dryRun?: boolean } = {}): EditOutcome[] {
  const outcomes: EditOutcome[] = [];
  const chapterPaths = new Map(tables.chapters.map(row => [unescapeCell(row.chapter_id), row.path]));
  const loaded = new Map<string, { chapterPath: string; kind: FileKind; rows: Row[]; dirty: boolean }>();

  let majority: Row[] | undefined;
  let majorityChanged = false;
  const set = (row: Row | undefined, edit: Edit): boolean => {
    if (!row) { outcomes.push({ edit, status: 'invalid', message: `no row ${edit.id}` }); return false; }
    const present = unescapeCell(row[edit.field]);
    if (present === edit.new) { outcomes.push({ edit, status: 'unchanged' }); return false; }
    if (present !== edit.current) { outcomes.push({ edit, status: 'stale', message: `expected "${edit.current}", found "${present}"` }); return false; }
    row[edit.field] = escapeCell(edit.new);
    outcomes.push({ edit, status: 'applied' });
    return true;
  };

  for (const edit of edits) {
    if (MAJORITY_ID.test(edit.id)) {
      const editable = MAJORITY_TEXT_COLUMNS.filter(column => !MAJORITY_LOCKED.has(column));
      if (!editable.includes(edit.field)) { outcomes.push({ edit, status: 'invalid', message: `field "${edit.field}" cannot be edited in majority-text.tsv (editable: ${editable.join(', ')})` }); continue; }
      majority ??= loadMajority(tables.dir);
      const at = majority.findIndex(row => row.id === edit.id);
      const before = at < 0 ? undefined : { ...majority[at] };
      if (!set(majority[at], edit)) continue;
      if (edit.field === 'words') majority[at] = rematchWords(before!, majority[at], majority.filter(row => row.verse === before!.verse), retiredIds(tables.dir));
      majorityChanged = true;
      continue;
    }
    const where = locateId(edit.id);
    const chapterPath = where && chapterPaths.get(where.chapterId);
    if (!where || !chapterPath) { outcomes.push({ edit, status: 'invalid', message: `unknown id ${edit.id}` }); continue; }
    const columns = where.kind === 'original' ? ORIGINAL_COLUMNS : TRADITIONAL_COLUMNS;
    if (!columns.includes(edit.field) || LOCKED_FIELDS.has(edit.field)) {
      outcomes.push({ edit, status: 'invalid', message: `field "${edit.field}" cannot be edited in ${where.kind} rows (editable: ${columns.filter(column => !LOCKED_FIELDS.has(column)).join(', ')})` });
      continue;
    }
    const key = `${chapterPath}.${where.kind}`;
    let file = loaded.get(key);
    if (!file) {
      const rows = loadChapterRows(tables, chapterPath, where.kind);
      if (!rows) { outcomes.push({ edit, status: 'invalid', message: `missing file for ${key}` }); continue; }
      loaded.set(key, (file = { chapterPath, kind: where.kind, rows, dirty: false }));
    }
    if (set(file.rows.find(candidate => candidate.id === edit.id), edit)) file.dirty = true;
  }

  if (!options.dryRun) {
    for (const file of loaded.values()) if (file.dirty) saveChapterRows(tables, file.chapterPath, file.kind, file.rows);
    if (majority && majorityChanged) saveMajority(tables.dir, majority);
  }
  return outcomes;
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const bibleIndex = args.indexOf('--bible');
  const bibleArg = bibleIndex >= 0 ? args[bibleIndex + 1] : undefined;
  const file = args.find((arg, index) => !arg.startsWith('--') && !(bibleIndex >= 0 && index === bibleIndex + 1));
  if (!file || (bibleIndex >= 0 && !bibleArg)) throw new Error('Usage: npm run bible:apply-edits -- <edits.tsv> [--dry-run] [--bible <dir>]');
  const bibleDir = bibleArg ? path.resolve(bibleArg) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../bible');
  const outcomes = applyEdits(loadTables(bibleDir), parseEditList(fs.readFileSync(file, 'utf8'), path.basename(file)), { dryRun });
  const counts: Record<string, number> = {};
  for (const outcome of outcomes) {
    counts[outcome.status] = (counts[outcome.status] ?? 0) + 1;
    if (outcome.status === 'stale' || outcome.status === 'invalid') console.log(`line ${outcome.edit.line} ${outcome.edit.id} ${outcome.edit.field}: ${outcome.status}, ${outcome.message}`);
  }
  console.log(`${dryRun ? 'Dry run: ' : ''}${JSON.stringify(counts)}`);
  if (!dryRun && counts.applied) console.log('Now run: npm run phasing && npm run test:phasing');
  if (counts.stale || counts.invalid) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
