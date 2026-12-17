// Canonical Bible source format (see bible/README.md).
//
// Layout of a canonical directory:
//   chapters.tsv                         one row per chapter (metadata, in build order)
//   lexicon.tsv                          one row per Strong's ID: default root gloss, transliteration, etc.
//   grammar.tsv                          one row per grammar code: readable expansion
//   text/<book>/<Chapter>.original.tsv   one row per original-language morpheme
//   text/<book>/<Chapter>.traditional.tsv one row per traditional English word or insertion (heading, footnote, …)
//
// Cell rules: tab, newline, carriage return, and backslash are escaped as \t \n \r \\.
// An empty cell means "absent" for optional fields and "" for required text fields.
// In lexicon columns of original.tsv, an empty cell means "same as lexicon.tsv"; \- means "absent here".
import type { AlternateWord, MajorityWord, Chapter, EnglishInsertion, EnglishWordInfo, Morpheme, Snippet } from '../phase1To2/phase2Types';

export const ABSENT = '\\-';

type FieldKind = 'text' | 'optional' | 'number' | 'optionalNumber' | 'optionalBoolean' | 'optionalJson' | 'lexicon';
interface Field { column: string; key: string; kind: FieldKind }

export const MORPHEME_FIELDS: Field[] = [
  { column: 'id', key: 'MorphemeId', kind: 'text' },
  { column: 'word', key: 'WordNumber', kind: 'optionalNumber' },
  { column: 'script', key: 'OriginalMorphemeScript', kind: 'text' },
  { column: 'translit', key: 'OriginalMorphemeTransliteration', kind: 'optional' },
  { column: 'english', key: 'EnglishMorphemeWithPunctuationInOriginalOrder', kind: 'text' },
  { column: 'strongs', key: 'OriginalRootStrongsID', kind: 'text' },
  { column: 'ordinal', key: 'OriginalMorphemeOrdinal', kind: 'number' },
  { column: 'grammar_code', key: 'OriginalMorphemeGrammarCode', kind: 'optional' },
  { column: 'punctuation', key: 'IsPunctuation', kind: 'optionalBoolean' },
  { column: 'language', key: 'OriginalLanguage', kind: 'optional' },
  { column: 'source', key: 'Source', kind: 'text' },
  { column: 'root_gloss', key: 'EnglishRootTranslation', kind: 'lexicon' },
  { column: 'root_translit', key: 'OriginalRootTransliteration', kind: 'lexicon' },
  { column: 'root_script', key: 'OriginalRootScript', kind: 'lexicon' },
  { column: 'substitution', key: 'EnglishSubstitutionInfo', kind: 'lexicon' },
  { column: 'sense', key: 'EnglishSenseInformation', kind: 'lexicon' },
  { column: 'meaning_variants', key: 'MeaningVariants', kind: 'optionalJson' },
];
export const LEXICON_FIELDS = MORPHEME_FIELDS.filter(field => field.kind === 'lexicon');
// Fields that are fully determined by the grammar code (verified at import).
export const GRAMMAR_FIELDS: Field[] = [
  { column: 'grammar', key: 'OriginalMorphemeGrammar', kind: 'optional' },
  { column: 'function', key: 'OriginalMorphemeGrammarFunction', kind: 'optional' },
  { column: 'aspect', key: 'OriginalMorphemeVerbalAspect', kind: 'optional' },
  { column: 'tense', key: 'OriginalMorphemeVerbalTenseOrTime', kind: 'optional' },
  { column: 'person', key: 'OriginalMorphemeVerbalPerson', kind: 'optional' },
  { column: 'number', key: 'OriginalMorphemeVerbalNumber', kind: 'optional' },
];

// Key order of generated morpheme objects (each object uses a subsequence of its template).
export const SEMITIC_MORPHEME_KEYS = ['MorphemeId', 'WordNumber', 'OriginalMorphemeScript', 'EnglishMorphemeWithPunctuationInOriginalOrder',
  'OriginalRootStrongsID', 'OriginalMorphemeOrdinal', 'Source', 'OriginalMorphemeGrammarCode', 'OriginalMorphemeGrammar',
  'OriginalMorphemeGrammarFunction', 'OriginalMorphemeVerbalAspect', 'OriginalMorphemeVerbalTenseOrTime', 'OriginalMorphemeVerbalPerson',
  'OriginalMorphemeVerbalNumber', 'IsPunctuation', 'OriginalMorphemeTransliteration', 'EnglishRootTranslation', 'OriginalRootTransliteration',
  'EnglishSubstitutionInfo', 'EnglishSenseInformation', 'MeaningVariants', 'OriginalLanguage'];
export const GREEK_MORPHEME_KEYS = ['MorphemeId', 'OriginalMorphemeScript', 'EnglishMorphemeWithPunctuationInOriginalOrder', 'OriginalRootStrongsID',
  'OriginalMorphemeOrdinal', 'Source', 'OriginalMorphemeTransliteration', 'OriginalRootScript', 'EnglishRootTranslation',
  'OriginalRootTransliteration', 'OriginalMorphemeGrammarCode', 'OriginalMorphemeGrammar', 'OriginalMorphemeGrammarFunction',
  'OriginalMorphemeVerbalAspect', 'OriginalMorphemeVerbalTenseOrTime', 'OriginalMorphemeVerbalPerson', 'OriginalMorphemeVerbalNumber',
  'EnglishSubstitutionInfo', 'OriginalLanguage'];
export const WORD_KEYS = ['EnglishWord', 'StrongsId', 'OriginalMorphemeId', 'ResolvedOriginalMorphemeIds', 'OriginalMorphemeIds', 'ReverentCapital', 'Majority', 'Alternates', 'WordId'];
export const CHAPTER_KEYS = ['DocumentOrBook', 'DocOrBookAbbreviation', 'PaddedNumWithDocAbbr', 'PaddedChapterNumber', 'ChapterId',
  'ChapterNumber', 'NumPrecedingVersesToInclude', 'NumFollowingVersesToInclude', 'SnippetsAndExplanations'];

export const CHAPTER_COLUMNS: { column: string; key: string; numeric: boolean }[] = [
  { column: 'book', key: 'DocumentOrBook', numeric: false },
  { column: 'book_abbreviation', key: 'DocOrBookAbbreviation', numeric: false },
  { column: 'padded_book', key: 'PaddedNumWithDocAbbr', numeric: false },
  { column: 'padded_chapter', key: 'PaddedChapterNumber', numeric: false },
  { column: 'chapter_id', key: 'ChapterId', numeric: false },
  { column: 'chapter', key: 'ChapterNumber', numeric: true },
  { column: 'preceding_verses', key: 'NumPrecedingVersesToInclude', numeric: true },
  { column: 'following_verses', key: 'NumFollowingVersesToInclude', numeric: true },
];
export const ORIGINAL_COLUMNS = ['verse', 'verse_number', ...MORPHEME_FIELDS.map(field => field.column)];
export const TRADITIONAL_COLUMNS = ['verse', 'id', 'kind', 'text', 'strongs', 'morpheme', 'resolved', 'candidates'];
export const LEXICON_COLUMNS = ['strongs', ...LEXICON_FIELDS.map(field => field.column)];
export const GRAMMAR_COLUMNS = ['code', ...GRAMMAR_FIELDS.map(field => field.column)];
// display/reverent-capitals.tsv: traditional words capitalized only out of reverence (id, and the word as a check).
export const REVERENT_CAPITAL_COLUMNS = ['id', 'word'];
export const REVERENT_CAPITALS_FILE = 'display/reverent-capitals.tsv';
// majority-text.tsv: where the Majority Text of the New Testament differs (see bible/README.md and majorityText.ts).
export const MAJORITY_TEXT_COLUMNS = ['verse', 'id', 'kind', 'after', 'replaces', 'words', 'both', 'word_ids', 'morphemes', 'reverent', 'preceding', 'preceding_common', 'preceding_both', 'ours'];
export const MAJORITY_TEXT_FILE = 'majority-text.tsv';
// alternate-words.tsv: how other translations put a word in the same verse (see bible/README.md).
export const ALTERNATE_WORDS_COLUMNS = ['id', 'from', 'word', 'alternate', 'sources'];
export const ALTERNATE_WORDS_FILE = 'alternate-words.tsv';
export const WORD_KIND = 'word';
const ID_LIST_SEPARATOR = '+';

export function isGreekBook(paddedBook: string): boolean {
  return Number.parseInt(paddedBook, 10) >= 40;
}

export function escapeCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
}

export function unescapeCell(cell: string): string {
  return cell.replace(/\\([\\tnr])/g, (_match, code: string) => ({ '\\': '\\', t: '\t', n: '\n', r: '\r' })[code] as string);
}

export function writeTsv(columns: string[], rows: Record<string, string>[]): string {
  const lines = [columns.join('\t')];
  for (const row of rows) lines.push(columns.map(column => row[column] ?? '').join('\t'));
  return lines.join('\n') + '\n';
}

export function readTsv(text: string, expectedColumns: string[], label: string): Record<string, string>[] {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  if (lines[0] !== expectedColumns.join('\t')) throw new Error(`${label}: header must be ${expectedColumns.join(', ')}`);
  return lines.slice(1).map((line, index) => {
    const cells = line.split('\t');
    if (cells.length !== expectedColumns.length) throw new Error(`${label} line ${index + 2}: expected ${expectedColumns.length} cells, found ${cells.length}`);
    return Object.fromEntries(expectedColumns.map((column, columnIndex) => [column, cells[columnIndex]]));
  });
}

// ---- value <-> cell ----------------------------------------------------------------------------

function valueToCell(value: unknown, kind: FieldKind, where: string): string {
  if (value === undefined) {
    if (kind === 'text' || kind === 'number') throw new Error(`${where}: required value missing`);
    return '';
  }
  switch (kind) {
    case 'text': return escapeCell(String(value));
    case 'optional':
      if (value === '') throw new Error(`${where}: empty string in an optional field cannot be represented`);
      return escapeCell(String(value));
    case 'number': case 'optionalNumber': return String(value);
    case 'optionalBoolean': return value ? 'true' : 'false';
    case 'optionalJson': return escapeCell(JSON.stringify(value));
    default: throw new Error(`${where}: unexpected kind ${kind}`);
  }
}

function cellToValue(cell: string, kind: FieldKind): unknown {
  if (cell === '' && kind !== 'text') return undefined;
  switch (kind) {
    case 'text': case 'optional': return unescapeCell(cell);
    case 'number': case 'optionalNumber': return Number(cell);
    case 'optionalBoolean': return cell === 'true';
    case 'optionalJson': return JSON.parse(unescapeCell(cell));
    default: throw new Error(`unexpected kind ${kind}`);
  }
}

export function assertKeyOrder(object: object, template: string[], where: string) {
  let position = -1;
  for (const key of Object.keys(object)) {
    const next = template.indexOf(key);
    if (next <= position) throw new Error(`${where}: key ${key} is unknown or out of template order`);
    position = next;
  }
}

function pickInOrder(values: Record<string, unknown>, template: string[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of template) if (values[key] !== undefined) result[key] = values[key];
  return result;
}

// ---- lexicon and grammar tables -----------------------------------------------------------------

export type LexiconEntry = Record<string, string | undefined>; // key -> default value (undefined = absent)
export type GrammarEntry = Record<string, string | undefined>;

/** Most frequent value per Strong's ID and field (absent counts as a value); ties broken deterministically. */
export function buildLexicon(morphemes: Morpheme[]): Map<string, LexiconEntry> {
  const counts = new Map<string, Map<string, Map<string, number>>>();
  for (const morpheme of morphemes) {
    const perField = counts.get(morpheme.OriginalRootStrongsID) ?? new Map();
    counts.set(morpheme.OriginalRootStrongsID, perField);
    for (const field of LEXICON_FIELDS) {
      const value = (morpheme as unknown as Record<string, unknown>)[field.key];
      const token = value === undefined ? '' : `=${value}`;
      const perValue = perField.get(field.key) ?? new Map<string, number>();
      perField.set(field.key, perValue);
      perValue.set(token, (perValue.get(token) ?? 0) + 1);
    }
  }
  const lexicon = new Map<string, LexiconEntry>();
  for (const strongs of [...counts.keys()].sort()) {
    const entry: LexiconEntry = {};
    for (const field of LEXICON_FIELDS) {
      const [best] = [...counts.get(strongs)!.get(field.key)!].sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))[0];
      entry[field.key] = best === '' ? undefined : best.slice(1);
    }
    lexicon.set(strongs, entry);
  }
  return lexicon;
}

export function lexiconToTsv(lexicon: Map<string, LexiconEntry>): string {
  return writeTsv(LEXICON_COLUMNS, [...lexicon].map(([strongs, entry]) => ({
    strongs: escapeCell(strongs),
    ...Object.fromEntries(LEXICON_FIELDS.map(field => [field.column, valueToCell(entry[field.key], 'optional', `lexicon ${strongs}`)])),
  })));
}

export function lexiconFromTsv(text: string): Map<string, LexiconEntry> {
  return new Map(readTsv(text, LEXICON_COLUMNS, 'lexicon.tsv').map(row => [unescapeCell(row.strongs),
    Object.fromEntries(LEXICON_FIELDS.map(field => [field.key, cellToValue(row[field.column], 'optional') as string | undefined]))]));
}

export function grammarToTsv(grammar: Map<string, GrammarEntry>): string {
  return writeTsv(GRAMMAR_COLUMNS, [...grammar].sort((left, right) => (left[0] < right[0] ? -1 : 1)).map(([code, entry]) => ({
    code: escapeCell(code),
    ...Object.fromEntries(GRAMMAR_FIELDS.map(field => [field.column, valueToCell(entry[field.key], 'optional', `grammar ${code}`)])),
  })));
}

export function grammarFromTsv(text: string): Map<string, GrammarEntry> {
  return new Map(readTsv(text, GRAMMAR_COLUMNS, 'grammar.tsv').map(row => [unescapeCell(row.code),
    Object.fromEntries(GRAMMAR_FIELDS.map(field => [field.key, cellToValue(row[field.column], 'optional') as string | undefined]))]));
}

// ---- chapter <-> rows ---------------------------------------------------------------------------

export interface CanonicalChapter {
  chapterRow: Record<string, string>;
  originalRows: Record<string, string>[];
  traditionalRows: Record<string, string>[];
}

/** Records grammar-derived values for each code, failing if one code maps to different values. */
export function collectGrammar(morpheme: Morpheme, grammar: Map<string, GrammarEntry>, where: string) {
  const values = morpheme as unknown as Record<string, string | undefined>;
  const code = values.OriginalMorphemeGrammarCode;
  if (code === undefined) {
    if (GRAMMAR_FIELDS.some(field => values[field.key] !== undefined)) throw new Error(`${where}: grammar fields without a grammar code`);
    return;
  }
  const entry = Object.fromEntries(GRAMMAR_FIELDS.map(field => [field.key, values[field.key]]));
  const existing = grammar.get(code);
  if (!existing) grammar.set(code, entry);
  else if (JSON.stringify(existing) !== JSON.stringify(entry)) throw new Error(`${where}: grammar code ${code} has inconsistent expansions`);
}

export function chapterToRows(chapter: Chapter, path: string, lexicon: Map<string, LexiconEntry>): CanonicalChapter {
  assertKeyOrder(chapter, CHAPTER_KEYS, path);
  const greek = isGreekBook(chapter.PaddedNumWithDocAbbr);
  const chapterRow: Record<string, string> = { path };
  for (const column of CHAPTER_COLUMNS) {
    chapterRow[column.column] = valueToCell((chapter as unknown as Record<string, unknown>)[column.key], column.numeric ? 'number' : 'text', `${path} ${column.key}`);
  }
  const originalRows: Record<string, string>[] = [];
  const traditionalRows: Record<string, string>[] = [];
  for (const snippet of chapter.SnippetsAndExplanations) {
    assertKeyOrder(snippet, ['SnippetId', 'SnippetNumber', 'OriginalMorphemes', 'EnglishHeadingsAndWords'], `${path} snippet`);
    const snippetId = snippet.SnippetId;
    if (!snippetId || !snippet.OriginalMorphemes?.length || !snippet.EnglishHeadingsAndWords) {
      throw new Error(`${path} ${snippetId}: verses need an ID, at least one morpheme, and an English list`);
    }
    for (const morpheme of snippet.OriginalMorphemes) {
      const where = `${path} ${morpheme.MorphemeId}`;
      assertKeyOrder(morpheme, greek ? GREEK_MORPHEME_KEYS : SEMITIC_MORPHEME_KEYS, where);
      const values = morpheme as unknown as Record<string, unknown>;
      const defaults = lexicon.get(morpheme.OriginalRootStrongsID) ?? {};
      const row: Record<string, string> = { verse: escapeCell(snippetId), verse_number: String(snippet.SnippetNumber) };
      for (const field of MORPHEME_FIELDS) {
        if (field.kind !== 'lexicon') { row[field.column] = valueToCell(values[field.key], field.kind, `${where} ${field.key}`); continue; }
        const value = values[field.key] as string | undefined;
        if (value === '') throw new Error(`${where} ${field.key}: empty lexicon value cannot be represented`);
        row[field.column] = value === defaults[field.key] ? '' : value === undefined ? ABSENT : escapeCell(value);
      }
      originalRows.push(row);
    }
    snippet.EnglishHeadingsAndWords.forEach((item, index) => {
      const where = `${path} ${snippet.SnippetId} English ${index}`;
      const row: Record<string, string> = { verse: escapeCell(snippetId), id: `${snippetId}.t${index + 1}` };
      if ('EnglishWord' in item) {
        assertKeyOrder(item, WORD_KEYS, where);
        const word = item as EnglishWordInfo;
        for (const list of [word.ResolvedOriginalMorphemeIds, word.OriginalMorphemeIds]) {
          if (list?.some(id => id.includes(ID_LIST_SEPARATOR) || id === '')) throw new Error(`${where}: morpheme ID cannot contain "${ID_LIST_SEPARATOR}" or be empty`);
          if (list && list.length === 0) throw new Error(`${where}: empty morpheme ID list cannot be represented`);
        }
        Object.assign(row, {
          kind: WORD_KIND,
          text: valueToCell(word.EnglishWord, 'text', where),
          strongs: valueToCell(word.StrongsId, 'optional', where),
          morpheme: valueToCell(word.OriginalMorphemeId, 'optional', where),
          resolved: word.ResolvedOriginalMorphemeIds ? word.ResolvedOriginalMorphemeIds.map(escapeCell).join(ID_LIST_SEPARATOR) : '',
          candidates: word.OriginalMorphemeIds ? word.OriginalMorphemeIds.map(escapeCell).join(ID_LIST_SEPARATOR) : '',
        });
      } else {
        assertKeyOrder(item, ['InsertionType', 'Text'], where);
        const insertion = item as EnglishInsertion;
        if ((insertion.InsertionType as string) === WORD_KIND) throw new Error(`${where}: insertion type collides with "${WORD_KIND}"`);
        Object.assign(row, { kind: escapeCell(insertion.InsertionType), text: valueToCell(insertion.Text, 'text', where) });
      }
      traditionalRows.push(row);
    });
  }
  return { chapterRow, originalRows, traditionalRows };
}

/** The word itself, for checking a display list against the text: no surrounding punctuation or possessive ending. */
export function coreWord(text: string): string {
  return text.replace(/^[^A-Za-z]+/, '').replace(/[^A-Za-z]+$/, '').replace(/[’']s$/, '');
}

export function reverentCapitalsFromTsv(text: string, label = REVERENT_CAPITALS_FILE): Map<string, string> {
  const result = new Map<string, string>();
  for (const row of readTsv(text, REVERENT_CAPITAL_COLUMNS, label)) {
    const id = unescapeCell(row.id);
    if (result.has(id)) throw new Error(`${label}: ${id} is listed twice`);
    result.set(id, unescapeCell(row.word));
  }
  return result;
}

/**
 * Display options for rowsToChapter. reverentCapitals maps traditional word ids to the expected word; a listed
 * word that matches gets ReverentCapital. Ids it uses are added to used; mismatches are reported through warn.
 */
export interface DisplayOptions {
  reverentCapitals?: Map<string, string>;
  /** Rows of majority-text.tsv by verse. */
  majorityText?: Map<string, Record<string, string>[]>;
  /** Rows of alternate-words.tsv by word id, the main one first. Rows that were used are added to usedAlternates. */
  alternates?: Map<string, Record<string, string>[]>;
  usedAlternates?: Set<Record<string, string>>;
  /** Give every word its permanent id, which notes are attached to. */
  wordIds?: boolean;
  used?: Set<string>;
  warn?: (message: string) => void;
}

export function rowsToChapter(canonical: CanonicalChapter, lexicon: Map<string, LexiconEntry>, grammar: Map<string, GrammarEntry>, display: DisplayOptions = {}): Chapter {
  const { chapterRow } = canonical;
  const greek = isGreekBook(unescapeCell(chapterRow.padded_book));
  const chapterValues: Record<string, unknown> = {};
  for (const column of CHAPTER_COLUMNS) chapterValues[column.key] = cellToValue(chapterRow[column.column], column.numeric ? 'number' : 'text');

  const snippets = new Map<string, Snippet>();
  for (const row of canonical.originalRows) {
    const verse = unescapeCell(row.verse);
    let snippet = snippets.get(verse);
    if (!snippet) {
      snippet = { SnippetId: verse, SnippetNumber: Number(row.verse_number), OriginalMorphemes: [], EnglishHeadingsAndWords: [] };
      snippets.set(verse, snippet);
    }
    const values: Record<string, unknown> = {};
    const strongs = unescapeCell(row.strongs);
    const defaults = lexicon.get(strongs) ?? {};
    for (const field of MORPHEME_FIELDS) {
      const cell = row[field.column];
      values[field.key] = field.kind !== 'lexicon' ? cellToValue(cell, field.kind)
        : cell === '' ? defaults[field.key] : cell === ABSENT ? undefined : unescapeCell(cell);
    }
    const code = values.OriginalMorphemeGrammarCode as string | undefined;
    if (code !== undefined) {
      const expansion = grammar.get(code);
      if (!expansion) throw new Error(`${chapterRow.path} ${values.MorphemeId}: grammar code ${code} missing from grammar.tsv`);
      Object.assign(values, expansion);
    }
    snippet.OriginalMorphemes.push(pickInOrder(values, greek ? GREEK_MORPHEME_KEYS : SEMITIC_MORPHEME_KEYS) as unknown as Morpheme);
  }
  for (const row of canonical.traditionalRows) {
    const snippet = snippets.get(unescapeCell(row.verse));
    if (!snippet) throw new Error(`${chapterRow.path} ${row.id}: verse has no original-language rows`);
    if (row.kind === WORD_KIND) {
      snippet.EnglishHeadingsAndWords.push(pickInOrder({
        EnglishWord: unescapeCell(row.text),
        StrongsId: cellToValue(row.strongs, 'optional'),
        OriginalMorphemeId: cellToValue(row.morpheme, 'optional'),
        ResolvedOriginalMorphemeIds: row.resolved === '' ? undefined : row.resolved.split(ID_LIST_SEPARATOR).map(unescapeCell),
        OriginalMorphemeIds: row.candidates === '' ? undefined : row.candidates.split(ID_LIST_SEPARATOR).map(unescapeCell),
        ReverentCapital: reverentCapital(row, display),
      }, WORD_KEYS) as unknown as EnglishWordInfo);
    } else {
      snippet.EnglishHeadingsAndWords.push({ InsertionType: unescapeCell(row.kind), Text: unescapeCell(row.text) } as EnglishInsertion);
    }
  }
  if (display.majorityText) addMajorityText(canonical.traditionalRows, snippets, display.majorityText, display);
  if (display.alternates) addAlternates(canonical.traditionalRows, snippets, display);
  if (display.wordIds) {
    const items = itemsById(canonical.traditionalRows, snippets);
    for (const row of canonical.traditionalRows) if (row.kind === WORD_KIND) (items.get(row.id) as EnglishWordInfo).WordId = row.id;
  }
  return { ...chapterValues, SnippetsAndExplanations: [...snippets.values()] } as unknown as Chapter;
}

/** The item of each row. Items were pushed in row order, so the nth row of a verse is the nth item of its snippet. */
function itemsById(rows: Record<string, string>[], snippets: Map<string, Snippet>) {
  const items = new Map<string, EnglishWordInfo | EnglishInsertion>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const at = counts.get(row.verse) ?? 0;
    items.set(row.id, snippets.get(unescapeCell(row.verse))!.EnglishHeadingsAndWords[at]);
    counts.set(row.verse, at + 1);
  }
  return items;
}

export function alternatesFromTsv(text: string, label = ALTERNATE_WORDS_FILE): Map<string, Record<string, string>[]> {
  const result = new Map<string, Record<string, string>[]>();
  for (const row of readTsv(text, ALTERNATE_WORDS_COLUMNS, label)) {
    const rows = result.get(row.id);
    if (rows) rows.push(row);
    else result.set(row.id, [row]);
  }
  return result;
}

/** The alternates of one word. A row written for a word that has been edited since is left out. */
function alternatesOf(id: string, word: string, display: DisplayOptions): AlternateWord[] {
  return (display.alternates?.get(id) ?? []).filter(row => !row.from && unescapeCell(row.word) === coreWord(word)).map(row => {
    display.usedAlternates?.add(row);
    return { Text: unescapeCell(row.alternate), Sources: row.sources };
  });
}

function addAlternates(rows: Record<string, string>[], snippets: Map<string, Snippet>, display: DisplayOptions) {
  const items = itemsById(rows, snippets);
  const words = rows.filter(row => row.kind === WORD_KIND);
  const add = (id: string, alternates: AlternateWord[]) => {
    const item = items.get(id) as EnglishWordInfo;
    if (alternates.length) item.Alternates = [...(item.Alternates ?? []), ...alternates];
  };
  for (const [index, { id, text }] of words.entries()) {
    add(id, alternatesOf(id, unescapeCell(text), display));
    for (const row of display.alternates!.get(id) ?? []) {
      if (!row.from) continue;
      // A phrase: each of its words gets the alternate, and the last word shows it in the interlinear.
      const first = words.findIndex(word => word.id === row.from);
      if (first < 0 || first >= index) continue;
      const phrase = words.slice(first, index + 1);
      if (phrase.map(word => coreWord(unescapeCell(word.text))).join(' ') !== unescapeCell(row.word)) continue;
      display.usedAlternates?.add(row);
      for (const word of phrase) add(word.id, [{ Text: unescapeCell(row.alternate), Sources: row.sources, For: unescapeCell(row.word), ...(word.id === id ? {} : { ShownAtLastWord: true as const }) }]);
    }
  }
}

/** Attach the Majority Text differences to the words they belong to; the words themselves stay as they are. */
function addMajorityText(rows: Record<string, string>[], snippets: Map<string, Snippet>, changes: Map<string, Record<string, string>[]>, display: DisplayOptions) {
  const items = itemsById(rows, snippets);
  const itemFor = (id: string) => {
    const item = items.get(id);
    if (!item) throw new Error(`${MAJORITY_TEXT_FILE}: ${id} is not in the text`);
    return item as EnglishWordInfo & EnglishInsertion;
  };
  for (const [verse, snippet] of snippets) {
    for (const change of changes.get(verse) ?? []) {
      const text = unescapeCell(change.words);
      if (change.kind === 'footnote') { itemFor(change.after).MajorityFootnote = text; continue; }
      const common = text ? text.split(' ') : [];
      const both = change.both ? unescapeCell(change.both).split(' ') : [];
      const ids = change.morphemes.split(' ');
      const wordIds = change.word_ids.split(' ');
      const reverent = new Set(change.reverent.split('+').map(Number));
      const words: MajorityWord[] = common.map((word, index) => ({
        Common: word, ...(both.length ? { Both: both[index] } : {}), ...(ids[index] !== 'None' ? { MorphemeId: ids[index] } : {}), ...(reverent.has(index + 1) ? { ReverentCapital: true } : {}),
        ...(display.alternates?.has(wordIds[index]) ? { Alternates: alternatesOf(wordIds[index], word, display) } : {}),
        ...(display.wordIds && wordIds[index] ? { WordId: wordIds[index] } : {}),
      }));
      if (change.preceding) Object.assign((itemFor(change.preceding).Majority ??= {}), { Common: unescapeCell(change.preceding_common), Both: unescapeCell(change.preceding_both) });
      const replaced = change.replaces ? change.replaces.split('+').map(itemFor) : [];
      const eclectic = replaced.map(item => item.EnglishWord).join(' ').replace(/[[\]{}]/g, '');
      for (const item of replaced) Object.assign((item.Majority ??= {}), { Replaced: true, Note: `${eclectic} → ${text || '(not included)'}` });
      if (replaced.length) for (const word of words) word.Eclectic = eclectic;
      if (!words.length) continue;
      const anchor = replaced.length ? replaced[replaced.length - 1] : change.after ? itemFor(change.after) : undefined;
      if (anchor) (anchor.Majority ??= {}).After = [...(anchor.Majority.After ?? []), ...words];
      else snippet.MajorityStart = words;
    }
  }
}

function reverentCapital(row: Record<string, string>, display: DisplayOptions): true | undefined {
  const id = unescapeCell(row.id);
  const expected = display.reverentCapitals?.get(id);
  if (expected === undefined) return undefined;
  display.used?.add(id);
  const actual = coreWord(unescapeCell(row.text));
  if (actual !== expected) {
    display.warn?.(`${REVERENT_CAPITALS_FILE}: ${id} is "${actual}" in the text, not "${expected}"; skipped`);
    return undefined;
  }
  return true;
}

export function serializeChapterJson(chapter: Chapter): string {
  return JSON.stringify(pickInOrder(chapter as unknown as Record<string, unknown>, CHAPTER_KEYS), null, 2);
}
