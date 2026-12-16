// Three-way merge of an upstream release into the canonical Bible source (bible/).
//
//   base   = canonical import of the pipeline output from the last-imported upstream files
//   theirs = canonical import of the pipeline output from the new upstream files
//   ours   = bible/ (with our edits)
//
// Upstream imports number IDs by position; bible/ IDs are permanent. bible/upstream/id-map.tsv maps
// upstream positional IDs to canonical IDs where they differ. Rows are matched by content within a
// verse, never by position, so inserted/removed/merged words keep the other words' IDs stable.
//
// Policy:
//   - A change in a place we never edited is applied automatically (and listed in the report).
//   - A change where we edited too is a review item (conflict).
//   - A traditional-word alignment change whose English word did not change is a review item:
//     re-running the aligner is noisy (e.g., Gen 35:18), and accepted alignments are data.
//   - Structural changes (words added/removed) apply automatically if we never edited that verse.
import fs from 'node:fs';
import path from 'node:path';
import {
  ABSENT, CHAPTER_COLUMNS, GrammarEntry, LEXICON_FIELDS, LexiconEntry, ORIGINAL_COLUMNS, TRADITIONAL_COLUMNS,
  escapeCell, grammarFromTsv, grammarToTsv, lexiconFromTsv, lexiconToTsv, readTsv, unescapeCell, writeTsv,
} from './canonicalFormat';

export type Row = Record<string, string>;
export type FileKind = 'original' | 'traditional';

export interface ReviewItem {
  id: string;
  category: 'conflict' | 'alignment' | 'structural' | 'verse-added' | 'verse-removed' | 'chapter' | 'grammar' | 'majority' | 'definition';
  chapter: string;
  file?: FileKind;
  verse?: string;
  rowId?: string;
  column?: string;
  base?: string | null;
  theirs?: string | null;
  ours?: string | null;
  currentRows?: Row[];
  proposedRows?: Row[];
  decision: 'pending' | 'accept' | 'reject' | 'edit';
  value?: string;
  note?: string;
}

export interface AppliedChange {
  category: 'field' | 'structural' | 'grammar' | 'lexicon-added' | 'chapter' | 'majority' | 'definition';
  chapter: string;
  file?: FileKind;
  verse?: string;
  rowId?: string;
  column?: string;
  from?: string | null;
  to?: string | null;
}

export interface MergeResult {
  applied: AppliedChange[];
  review: ReviewItem[];
  retired: { id: string; reason: string }[];
  idMap: Map<string, string>;
  changedChapters: number;
}

const ALIGNMENT_COLUMNS = new Set(['morpheme', 'resolved', 'candidates']);
const CHAPTER_HEADER = ['path', ...CHAPTER_COLUMNS.map(column => column.column)];

// ---- loading and saving -------------------------------------------------------------------------

export interface CanonicalTables {
  dir: string;
  lexicon: Map<string, LexiconEntry>;
  grammar: Map<string, GrammarEntry>;
  chapters: Row[];
}

export function loadTables(dir: string): CanonicalTables {
  const read = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8');
  return {
    dir,
    lexicon: lexiconFromTsv(read('lexicon.tsv')),
    grammar: grammarFromTsv(read('grammar.tsv')),
    chapters: readTsv(read('chapters.tsv'), CHAPTER_HEADER, 'chapters.tsv'),
  };
}

function lexiconDefaultCell(lexicon: Map<string, LexiconEntry>, strongsCell: string, key: string): string {
  const value = lexicon.get(unescapeCell(strongsCell))?.[key];
  return value === undefined ? ABSENT : escapeCell(value);
}

/** Replace "use the lexicon default" cells with the actual value so rows from different imports compare correctly. */
export function resolveRow(row: Row, lexicon: Map<string, LexiconEntry>): Row {
  const resolved = { ...row };
  for (const field of LEXICON_FIELDS) if (resolved[field.column] === '') resolved[field.column] = lexiconDefaultCell(lexicon, row.strongs, field.key);
  return resolved;
}

export function encodeRow(row: Row, lexicon: Map<string, LexiconEntry>): Row {
  const encoded = { ...row };
  for (const field of LEXICON_FIELDS) if (encoded[field.column] === lexiconDefaultCell(lexicon, row.strongs, field.key)) encoded[field.column] = '';
  return encoded;
}

export function loadChapterRows(tables: CanonicalTables, chapterPath: string, kind: FileKind): Row[] | undefined {
  const file = path.join(tables.dir, 'text', `${chapterPath}.${kind}.tsv`);
  if (!fs.existsSync(file)) return undefined;
  const rows = readTsv(fs.readFileSync(file, 'utf8'), kind === 'original' ? ORIGINAL_COLUMNS : TRADITIONAL_COLUMNS, `${chapterPath}.${kind}.tsv`);
  return kind === 'original' ? rows.map(row => resolveRow(row, tables.lexicon)) : rows;
}

export function saveChapterRows(tables: CanonicalTables, chapterPath: string, kind: FileKind, rows: Row[]) {
  const file = path.join(tables.dir, 'text', `${chapterPath}.${kind}.tsv`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const encoded = kind === 'original' ? rows.map(row => encodeRow(row, tables.lexicon)) : rows;
  fs.writeFileSync(file, writeTsv(kind === 'original' ? ORIGINAL_COLUMNS : TRADITIONAL_COLUMNS, encoded));
}

export function saveTables(tables: CanonicalTables) {
  fs.writeFileSync(path.join(tables.dir, 'lexicon.tsv'), lexiconToTsv(new Map([...tables.lexicon].sort((left, right) => (left[0] < right[0] ? -1 : 1)))));
  fs.writeFileSync(path.join(tables.dir, 'grammar.tsv'), grammarToTsv(tables.grammar));
  fs.writeFileSync(path.join(tables.dir, 'chapters.tsv'), writeTsv(CHAPTER_HEADER, tables.chapters));
}

export function readIdMap(file: string): Map<string, string> {
  if (!fs.existsSync(file)) return new Map();
  return new Map(readTsv(fs.readFileSync(file, 'utf8'), ['upstream_id', 'canonical_id'], 'id-map.tsv').map(row => [row.upstream_id, row.canonical_id]));
}

export function writeIdMap(file: string, idMap: Map<string, string>) {
  const rows = [...idMap].sort((left, right) => (left[0] < right[0] ? -1 : 1)).map(([upstream_id, canonical_id]) => ({ upstream_id, canonical_id }));
  fs.writeFileSync(file, writeTsv(['upstream_id', 'canonical_id'], rows));
}

export function readRetired(file: string): Row[] {
  if (!fs.existsSync(file)) return [];
  return readTsv(fs.readFileSync(file, 'utf8'), ['id', 'retired', 'reason'], 'retired-ids.tsv');
}

export function appendRetired(file: string, entries: { id: string; reason: string }[], date: string) {
  const rows = [...readRetired(file), ...entries.map(entry => ({ id: entry.id, retired: date, reason: escapeCell(entry.reason) }))];
  fs.writeFileSync(file, writeTsv(['id', 'retired', 'reason'], rows));
}

// ---- helpers ------------------------------------------------------------------------------------

function groupByVerse(rows: Row[]): Map<string, Row[]> {
  const verses = new Map<string, Row[]>();
  for (const row of rows) {
    const list = verses.get(row.verse) ?? [];
    list.push(row);
    verses.set(row.verse, list);
  }
  return verses;
}

const rowKey = (kind: FileKind, row: Row) => (kind === 'original' ? `${row.script}|${row.strongs}` : `${row.kind}|${row.text}`);
const sameRows = (left: Row[], right: Row[]) => left.length === right.length && left.every((row, index) => JSON.stringify(row) === JSON.stringify(right[index]));
const idList = (rows: Row[]) => rows.map(row => row.id).join(',');

/** Longest-common-subsequence matching of rows by content; returns pairs of indices. */
export function matchRows(kind: FileKind, left: Row[], right: Row[]): [number, number][] {
  const n = left.length;
  const m = right.length;
  const table = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = rowKey(kind, left[i]) === rowKey(kind, right[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const anchors: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (rowKey(kind, left[i]) === rowKey(kind, right[j])) { anchors.push([i, j]); i += 1; j += 1; }
    else if (table[i + 1][j] >= table[i][j + 1]) i += 1;
    else j += 1;
  }
  // Between consecutive anchors, equally sized runs of unmatched rows are the same words edited in place
  // (e.g., "{He" -> "[He"), not removals plus additions.
  const pairs: [number, number][] = [];
  let previous: [number, number] = [-1, -1];
  for (const anchor of [...anchors, [n, m] as [number, number]]) {
    const leftGap = anchor[0] - previous[0] - 1;
    const rightGap = anchor[1] - previous[1] - 1;
    if (leftGap > 0 && leftGap === rightGap) for (let k = 1; k <= leftGap; k += 1) pairs.push([previous[0] + k, previous[1] + k]);
    if (anchor[0] < n) pairs.push(anchor);
    previous = anchor;
  }
  return pairs;
}

const mapRef = (value: string, idMap: Map<string, string>) => (value === '' ? value : value.split('+').map(id => idMap.get(id) ?? id).join('+'));

function mapRowIds(kind: FileKind, row: Row, rowIdMap: Map<string, string>, morphemeIdMap: Map<string, string>): Row {
  const mapped: Row = { ...row, id: rowIdMap.get(row.id) ?? row.id };
  if (kind === 'traditional') for (const column of ALIGNMENT_COLUMNS) mapped[column] = mapRef(row[column], morphemeIdMap);
  return mapped;
}

/** Next unused ID in a verse, e.g. "Rev19:10.41" or "Gen1:1.t12", keeping zero padding if the verse uses it. */
function newIdAllocator(used: Set<string>) {
  return (verse: string, kind: FileKind, sampleIds: string[]) => {
    const prefix = kind === 'original' ? `${verse}.` : `${verse}.t`;
    let max = 0;
    let width = 0;
    for (const id of [...used, ...sampleIds]) {
      if (!id.startsWith(prefix)) continue;
      const suffix = id.slice(prefix.length);
      if (!/^\d+$/.test(suffix)) continue;
      max = Math.max(max, Number(suffix));
      if (suffix.length > 1 && suffix.startsWith('0')) width = Math.max(width, suffix.length);
    }
    const id = `${prefix}${String(max + 1).padStart(width, '0')}`;
    used.add(id);
    return id;
  };
}

// ---- the merge ----------------------------------------------------------------------------------

export interface MergeOptions {
  base: CanonicalTables;
  theirs: CanonicalTables;
  ours: CanonicalTables;
  idMap: Map<string, string>;
  retiredIds: Set<string>;
}

export function mergeUpstream({ base, theirs, ours, idMap, retiredIds }: MergeOptions): MergeResult {
  const applied: AppliedChange[] = [];
  const review: ReviewItem[] = [];
  const retired: { id: string; reason: string }[] = [];
  const nextIdMap = new Map<string, string>();
  let changedChapters = 0;

  // Grammar table: per code and column.
  for (const [code, theirsEntry] of theirs.grammar) {
    const baseEntry = base.grammar.get(code);
    const oursEntry = ours.grammar.get(code);
    const t = JSON.stringify(theirsEntry);
    if (!oursEntry) { ours.grammar.set(code, theirsEntry); applied.push({ category: 'grammar', chapter: 'grammar.tsv', rowId: code, from: null, to: t }); continue; }
    const b = baseEntry ? JSON.stringify(baseEntry) : undefined;
    const o = JSON.stringify(oursEntry);
    if (b === t || o === t) continue;
    if (o === b) { ours.grammar.set(code, theirsEntry); applied.push({ category: 'grammar', chapter: 'grammar.tsv', rowId: code, from: o, to: t }); }
    else review.push({ id: `grammar:${code}`, category: 'grammar', chapter: 'grammar.tsv', rowId: code, base: b ?? null, theirs: t, ours: o, decision: 'pending' });
  }
  // Lexicon: new Strong's IDs only. Row values are compared after resolving defaults, so existing entries need no merge.
  for (const [strongs, entry] of theirs.lexicon) {
    if (!ours.lexicon.has(strongs)) { ours.lexicon.set(strongs, entry); applied.push({ category: 'lexicon-added', chapter: 'lexicon.tsv', rowId: strongs }); }
  }

  const baseChapters = new Map(base.chapters.map(row => [row.path, row]));
  const oursChapters = new Map(ours.chapters.map(row => [row.path, row]));
  for (const theirsChapter of theirs.chapters) {
    const chapterPath = theirsChapter.path;
    const baseChapter = baseChapters.get(chapterPath);
    const oursChapter = oursChapters.get(chapterPath);
    if (!oursChapter || !baseChapter) {
      review.push({ id: `chapter:${chapterPath}`, category: 'chapter', chapter: chapterPath, note: 'Chapter added upstream (or missing from bible/); not imported automatically', decision: 'pending' });
      continue;
    }
    for (const column of CHAPTER_HEADER.slice(1)) {
      const [b, t, o] = [baseChapter[column], theirsChapter[column], oursChapter[column]];
      if (b === t || o === t) continue;
      if (o === b) { oursChapter[column] = t; applied.push({ category: 'chapter', chapter: chapterPath, column, from: o, to: t }); }
      else review.push({ id: `chapter:${chapterPath}:${column}`, category: 'chapter', chapter: chapterPath, column, base: b, theirs: t, ours: o, decision: 'pending' });
    }

    let chapterChanged = false;
    const morphemeIdMap = new Map<string, string>(); // theirs positional morpheme ID -> canonical ID
    const baseMorphemeIdMap = new Map<string, string>(); // base positional -> canonical (from id-map)
    const retiredThisChapter = new Set<string>();

    for (const kind of ['original', 'traditional'] as FileKind[]) {
      const baseRows = loadChapterRows(base, chapterPath, kind) ?? [];
      const theirsRows = loadChapterRows(theirs, chapterPath, kind) ?? [];
      const oursRows = loadChapterRows(ours, chapterPath, kind) ?? [];
      const baseVerses = groupByVerse(baseRows.map(row => {
        const mapped = mapRowIds(kind, row, idMap, kind === 'traditional' ? baseMorphemeIdMap : new Map());
        if (kind === 'original') baseMorphemeIdMap.set(row.id, mapped.id);
        return mapped;
      }));
      if (kind === 'original') for (const [from, to] of idMap) if (!baseMorphemeIdMap.has(from)) baseMorphemeIdMap.set(from, to);
      const oursVerses = groupByVerse(oursRows);
      const theirsVerses = groupByVerse(theirsRows);
      const used = new Set<string>([...oursRows.map(row => row.id), ...[...baseVerses.values()].flat().map(row => row.id), ...retiredIds]);
      const allocate = newIdAllocator(used);
      const result: Row[] = [];
      const seenVerses = new Set<string>();

      for (const [verse, theirsVerseRaw] of theirsVerses) {
        seenVerses.add(verse);
        const baseVerse = baseVerses.get(verse);
        const oursVerse = oursVerses.get(verse);
        // Assign canonical IDs to theirs rows by matching them to base rows by content.
        const rowIdMap = new Map<string, string>();
        if (baseVerse) for (const [bi, ti] of matchRows(kind, baseVerse, theirsVerseRaw)) rowIdMap.set(theirsVerseRaw[ti].id, baseVerse[bi].id);
        for (const row of theirsVerseRaw) if (!rowIdMap.has(row.id)) rowIdMap.set(row.id, allocate(verse, kind, []));
        for (const [upstreamId, canonicalId] of rowIdMap) {
          if (upstreamId !== canonicalId) nextIdMap.set(upstreamId, canonicalId);
          if (kind === 'original') morphemeIdMap.set(upstreamId, canonicalId);
        }
        const theirsVerse = theirsVerseRaw.map(row => mapRowIds(kind, row, rowIdMap, morphemeIdMap));

        if (!oursVerse) {
          if (!baseVerse) review.push({ id: `${chapterPath}:${kind}:${verse}:added`, category: 'verse-added', chapter: chapterPath, file: kind, verse, proposedRows: theirsVerse, decision: 'pending' });
          continue; // verse removed in bible/ deliberately, or new upstream verse awaiting review
        }
        if (!baseVerse) { result.push(...oursVerse); continue; } // ours-only verse vs. upstream: keep ours
        if (idList(baseVerse) === idList(theirsVerse)) {
          const merged = oursVerse.map(row => ({ ...row }));
          const oursById = new Map(merged.map(row => [row.id, row]));
          const baseById = new Map(baseVerse.map(row => [row.id, row]));
          for (const theirsRow of theirsVerse) {
            const oursRow = oursById.get(theirsRow.id);
            const baseRow = baseById.get(theirsRow.id)!;
            if (!oursRow) continue; // removed in bible/
            for (const column of Object.keys(theirsRow)) {
              if (column === 'id' || column === 'verse') continue;
              const [b, t, o] = [baseRow[column], theirsRow[column], oursRow[column]];
              if (b === t || o === t) continue;
              const alignmentOnly = kind === 'traditional' && ALIGNMENT_COLUMNS.has(column) && baseRow.text === theirsRow.text && baseRow.kind === theirsRow.kind
                && !b.split('+').some(id => retiredThisChapter.has(id));
              if (o === b && !alignmentOnly) {
                oursRow[column] = t;
                chapterChanged = true;
                applied.push({ category: 'field', chapter: chapterPath, file: kind, verse, rowId: theirsRow.id, column, from: o, to: t });
              } else {
                review.push({ id: `${chapterPath}:${kind}:${theirsRow.id}:${column}`, category: o === b ? 'alignment' : 'conflict', chapter: chapterPath, file: kind, verse,
                  rowId: theirsRow.id, column, base: b, theirs: t, ours: o, decision: 'pending' });
              }
            }
          }
          result.push(...merged);
        } else if (sameRows(oursVerse, baseVerse)) {
          result.push(...theirsVerse);
          chapterChanged = true;
          const kept = new Set(theirsVerse.map(row => row.id));
          for (const row of baseVerse) if (!kept.has(row.id)) {
            retired.push({ id: row.id, reason: `removed or replaced upstream (${kind})` });
            retiredThisChapter.add(row.id);
          }
          applied.push({ category: 'structural', chapter: chapterPath, file: kind, verse, from: baseVerse.map(row => rowKey(kind, row)).join(' '), to: theirsVerse.map(row => rowKey(kind, row)).join(' ') });
        } else {
          result.push(...oursVerse);
          review.push({ id: `${chapterPath}:${kind}:${verse}:structural`, category: 'structural', chapter: chapterPath, file: kind, verse, currentRows: oursVerse, proposedRows: theirsVerse, decision: 'pending' });
        }
      }
      for (const [verse, oursVerse] of oursVerses) {
        if (seenVerses.has(verse)) continue;
        // Upstream no longer has this verse: keep ours, ask a person.
        if (baseVerses.has(verse)) review.push({ id: `${chapterPath}:${kind}:${verse}:removed`, category: 'verse-removed', chapter: chapterPath, file: kind, verse, currentRows: oursVerse, decision: 'pending' });
        result.push(...oursVerse);
      }
      // Keep the verse order of bible/ (new upstream verses are review items, not inserted).
      const order = new Map([...oursVerses.keys()].map((verse, index) => [verse, index]));
      const byVerse = groupByVerse(result);
      const ordered = [...byVerse.keys()].sort((left, right) => (order.get(left) ?? 1e9) - (order.get(right) ?? 1e9)).flatMap(verse => byVerse.get(verse)!);
      if (chapterChanged) saveChapterRows(ours, chapterPath, kind, ordered);
    }
    if (chapterChanged) changedChapters += 1;
  }
  // Rows written above were encoded against ours.lexicon; save tables last.
  saveTables(ours);
  return { applied, review, retired, idMap: nextIdMap, changedChapters };
}
