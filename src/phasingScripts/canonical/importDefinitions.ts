// Definitions from the UBS dictionaries (https://github.com/ubsicap/ubs-open-license, CC BY-SA 4.0) → bible/definitions/.
//
// Like the rest of bible/, our copy can be edited. bible/definitions/upstream/ keeps the same files as last received, so
// that a newer release changes only the cells we have not edited. Where both changed, ours stays and the difference goes
// to review (bible/upstream/REVIEWING.md). `npm run upstream:update` does this every quarter; to do it by hand:
//
//   npm run bible:import-definitions -- <UBSHebrewDic-en.JSON> <UBSGreekNTDic-en.JSON>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOK_CODES, DEFINITION_COLUMNS, VERSE_COLUMNS } from '../wordDefinitions';
import { escapeCell, readTsv, writeTsv } from './canonicalFormat';
import type { AppliedChange, ReviewItem, Row } from './upstreamMerge';

export interface UbsEntry {
  Lemma: string;
  StrongCodes?: string[];
  BaseForms?: { LEXMeanings?: { LEXID: string; LEXReferences?: string[]; LEXSenses?: { DefinitionShort?: string; Glosses?: string[] }[] }[] }[];
}

// STEPBible's names for books that our references spell differently.
const STEP_BOOKS: Record<string, string> = { Sng: 'Sol', Ezk: 'Eze', Jol: 'Joe', Nam: 'Nah' };

/** Removes the dictionary's markup. Its special codes are listed in the UBS README; {D:…} is a subject number. */
export function plainDefinition(text: string, english: Map<string, string> = new Map()): string {
  return text
    .replace(/\{L:([^<}]*)(<[^>]*>)?\}/g, '$1')
    .replace(/\{N:\d+\}|\[[a-z]\]/g, '')
    .replace(/\{A:([^}]*)\}/g, '$1')
    .replace(/\{S:([^}]*)\}/g, (_all, codes: string) => [...new Set((codes.match(/\d{9,}/g) ?? []).map((code) => verseOf(code, english).replace(/(?<=[A-Za-z])(?=\d)/, ' ')))].join(', '))
    .replace(/[;,]?\s*(?:(?:compare|see(?: also)?)\s+)?\{D:[^}]*\}/g, '')
    .replace(/[=►◄≈]\s*/g, '')
    .replace(/\|i\*?/g, '')
    // "X ‘meaning,’ X" in the Greek dictionary's notes on related words
    .replace(/(\S+) ‘([^’]*?),?’,? \1(?=[),])/g, '$1 ‘$2’')
    .replace(/,’(?=\))/g, '’')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[,;.)])/g, '')
    .trim();
}

/** Hebrew Bible verse numbers → English ones, where they differ, from lines such as "Psa.3.1(3.2)#01". */
export function englishVerseNumbers(stepText: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const [, book, chapter, verse, hebrewChapter, hebrewVerse] of stepText.matchAll(/^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)\((\d+)\.(\d+)\)/gm)) {
    const code = STEP_BOOKS[book] ?? book;
    result.set(`${code}${hebrewChapter}:${hebrewVerse}`, `${code}${chapter}:${verse}`);
  }
  return result;
}

/** "01900300200004" → "Psa3:2", or the English number of that verse. */
export function verseOf(code: string, english: Map<string, string>): string {
  const ref = `${BOOK_CODES[+code.slice(0, 3) - 1]}${+code.slice(3, 6)}:${+code.slice(6, 9)}`;
  return english.get(ref) ?? ref;
}

const sameSpelling = (word: string) => word.normalize('NFC').trim();
// The same spelling, but another word: σύνειμι "be with" (G4895) and "gather together" (G4896).
const OTHER_WORDS = new Set(['G4895']);

/**
 * Our Strong's numbers for each entry. Most entries name them. A Hebrew code with a letter (H0053a) is a part of that
 * number, but a Greek one (G2725a) is another word filed after it, so Greek words are then found by their spelling.
 */
export function strongsNumbers(entries: UbsEntry[], prefix: 'H' | 'G', spelling: Map<string, string>): string[][] {
  const codes = entries.map((entry) => (entry.StrongCodes ?? []).flatMap((code) => {
    const match = /^[A-Z](\d+)([a-z]?)$/.exec(code); // a compound such as H1004+H1588 is a name of its own
    return match ? [{ number: prefix + match[1].padStart(4, '0'), lettered: match[2] !== '' }] : [];
  }));
  if (prefix === 'H') return codes.map((list) => [...new Set(list.map((code) => code.number))]);
  const plain = new Set(codes.flat().filter((code) => !code.lettered).map((code) => code.number));
  const bySpelling = new Map<string, string[]>();
  for (const [number, word] of spelling) {
    if (plain.has(number) || OTHER_WORDS.has(number)) continue;
    bySpelling.set(sameSpelling(word), [...(bySpelling.get(sameSpelling(word)) ?? []), number]);
  }
  return entries.map((entry, index) => {
    const found = bySpelling.get(sameSpelling(entry.Lemma)) ?? [];
    const named = codes[index].filter((code) => !code.lettered || (!found.length && !plain.has(code.number)));
    return [...new Set([...named.map((code) => code.number), ...found])];
  });
}

/** The rows of both files for one dictionary. */
export function definitionRows(entries: UbsEntry[], prefix: 'H' | 'G', english: Map<string, string>, spelling: Map<string, string> = new Map()): Row[] {
  const numbers = strongsNumbers(entries, prefix, spelling);
  return entries.flatMap((entry, index) => {
    if (!numbers[index].length) return [];
    return (entry.BaseForms ?? []).flatMap((form) => form.LEXMeanings ?? []).flatMap((meaning) => {
      const sense = meaning.LEXSenses?.[0];
      const definition = plainDefinition(sense?.DefinitionShort ?? '', english);
      const glosses = (sense?.Glosses ?? []).filter((gloss) => !gloss.includes('[Glosses')).map((gloss) => plainDefinition(gloss)).filter(Boolean);
      if (!definition && !glosses.length) return [];
      const refs = [...new Set((meaning.LEXReferences ?? []).map((code) => verseOf(code, english)))];
      const row = { id: prefix + meaning.LEXID, strongs: numbers[index].join('+'), lemma: entry.Lemma, glosses: [...new Set(glosses)].join('; '), definition, refs: refs.join(' ') };
      return [Object.fromEntries(Object.entries(row).map(([column, value]) => [column, escapeCell(value)]))];
    });
  });
}

// ---- merging ------------------------------------------------------------------------------------

const MERGED_COLUMNS = [...DEFINITION_COLUMNS.slice(1), 'refs'];
/** In a review item: the whole meaning, when UBS removed one that we had edited. */
export const REMOVED = 'removed';

/**
 * `ours` with the changes from `base` (last received) to `theirs` (new) in cells we had not edited. A meaning we deleted
 * stays deleted, and one we added (an id UBS never had) stays.
 */
export function mergeDefinitions(base: Row[], theirs: Row[], ours: Row[]): { rows: Row[]; applied: AppliedChange[]; review: ReviewItem[] } {
  const baseById = new Map(base.map((row) => [row.id, row]));
  const theirsById = new Map(theirs.map((row) => [row.id, row]));
  const oursIds = new Set(ours.map((row) => row.id));
  const applied: AppliedChange[] = [];
  const review: ReviewItem[] = [];
  const change = (rowId: string, column: string, from: string | null, to: string | null) => applied.push({ category: 'definition', chapter: 'definitions', rowId, column, from, to });
  const ask = (row: Row, column: string, was: string, now: string | null, current: string) => review.push({
    id: `definition:${row.id}:${column}`, category: 'definition', chapter: 'definitions', rowId: row.id, column, base: was, theirs: now, ours: current, decision: 'pending',
  });
  const rows = ours.flatMap((row) => {
    const was = baseById.get(row.id);
    if (!was) return [row];
    const now = theirsById.get(row.id);
    if (!now) {
      if (MERGED_COLUMNS.some((column) => row[column] !== was[column])) { ask(row, REMOVED, was.definition, null, row.definition); return [row]; }
      change(row.id, REMOVED, was.glosses || was.definition, null);
      return [];
    }
    const merged = { ...row };
    for (const column of MERGED_COLUMNS) {
      if (now[column] === was[column] || now[column] === row[column]) continue;
      if (row[column] === was[column]) { merged[column] = now[column]; change(row.id, column, was[column], now[column]); }
      else ask(row, column, was[column], now[column], row[column]);
    }
    return [merged];
  });
  // New meanings go after the one they follow in the dictionary.
  const additions = new Map<string, Row[]>();
  let previous = '';
  for (const row of theirs) {
    if (oursIds.has(row.id)) { previous = row.id; continue; }
    if (baseById.has(row.id)) continue;
    additions.set(previous, [...(additions.get(previous) ?? []), row]);
    change(row.id, 'added', null, row.glosses || row.definition);
  }
  const placed = rows.flatMap((row) => { const next = additions.get(row.id) ?? []; additions.delete(row.id); return [row, ...next]; });
  return { rows: [...(additions.get('') ?? []), ...placed, ...[...additions].filter(([after]) => after).flatMap(([, list]) => list)], applied, review };
}

// ---- files --------------------------------------------------------------------------------------

export function loadDefinitionRows(dir: string): Row[] {
  if (!fs.existsSync(path.join(dir, 'definitions.tsv'))) return [];
  const read = (name: string, columns: string[]) => readTsv(fs.readFileSync(path.join(dir, name), 'utf8'), columns, name);
  const refs = new Map(read('verses.tsv', VERSE_COLUMNS).map((row) => [row.id, row.refs]));
  return read('definitions.tsv', DEFINITION_COLUMNS).map((row) => ({ ...row, refs: refs.get(row.id) ?? '' }));
}

export function saveDefinitionRows(dir: string, rows: Row[]) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'definitions.tsv'), writeTsv(DEFINITION_COLUMNS, rows));
  fs.writeFileSync(path.join(dir, 'verses.tsv'), writeTsv(VERSE_COLUMNS, rows));
}

/** Merges a release of the dictionaries into <bibleDir>/definitions. `stepDir` has the STEPBible files with both verse numberings. */
export function updateDefinitions({ bibleDir, stepDir, hebrewFile, greekFile }: { bibleDir: string; stepDir: string; hebrewFile: string; greekFile: string }) {
  const english = englishVerseNumbers(fs.readdirSync(stepDir).filter((name) => name.startsWith('TAHOT ')).map((name) => fs.readFileSync(path.join(stepDir, name), 'utf8')).join('\n'));
  const spelling = new Map(fs.readFileSync(path.join(bibleDir, 'lexicon.tsv'), 'utf8').trimEnd().split('\n').slice(1)
    .map((line) => line.split('\t')).filter(([number, , , word]) => number.startsWith('G') && word).map(([number, , , word]) => [/^G\d+/.exec(number)![0], word]));
  const read = (file: string): UbsEntry[] => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const theirs = [...definitionRows(read(hebrewFile), 'H', english), ...definitionRows(read(greekFile), 'G', new Map(), spelling)];
  if (theirs.length < 20_000) throw new Error(`Only ${theirs.length} meanings in the UBS dictionaries; expected about 25,000. The format may have changed.`);
  const dir = path.join(bibleDir, 'definitions');
  const upstream = path.join(dir, 'upstream');
  const result = mergeDefinitions(loadDefinitionRows(upstream), theirs, loadDefinitionRows(dir));
  saveDefinitionRows(dir, result.rows);
  saveDefinitionRows(upstream, theirs);
  return result;
}

function main() {
  const [hebrewFile, greekFile] = process.argv.slice(2);
  if (!hebrewFile || !greekFile) throw new Error('Usage: npm run bible:import-definitions -- <UBSHebrewDic-en.JSON> <UBSGreekNTDic-en.JSON>');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const { rows, applied, review } = updateDefinitions({ bibleDir: path.join(root, 'bible'), stepDir: path.join(root, 'src/step-Phase1a'), hebrewFile, greekFile });
  console.log(`bible/definitions: ${rows.length} meanings; ${applied.length} changes`);
  if (!review.length) return;
  const date = new Date().toISOString().slice(0, 10);
  const file = path.join(root, 'bible/upstream/review', `${date}-definitions.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ created: date, items: review }, null, 2) + '\n');
  console.log(`${review.length} need a decision: ${path.relative(root, file)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) main();
