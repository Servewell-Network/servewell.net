// Record which English words our texts use for each Hebrew, Aramaic, and Greek word, in bible/word-choices.tsv.
// Search suggests similar words from this file (generateSimilarWords.ts), so it keeps the variety of wording even
// after the translation becomes more consistent: running this again adds words and raises counts, and removes nothing.
//
// Usage: npm run bible:capture-word-choices
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTsv } from './canonicalFormat';

export const WORD_CHOICES_FILE = 'word-choices.tsv';
export const WORD_CHOICES_COLUMNS = ['strongs', 'word', 'traditional', 'literal'];
type Row = Record<string, string>;

/** The words of a piece of text in lowercase, without punctuation, supplied words in [ ], or untranslated ones in < >. */
export const plainWords = (text: string) => text.replace(/\[[^\]]*\]|<[^>]*>/g, ' ').toLowerCase().split(/[^a-z’'-]+/)
  .map(word => word.replace(/[’']s$/, '').replace(/^[’'-]+|[’'-]+$/g, '')).filter(word => word.length > 1);

/** Counts for a chapter. A literal rendering counts only when it is a single word, so that "THE END" says nothing about "the". */
export function countChoices(original: Row[], traditional: Row[], counts: Map<string, [traditional: number, literal: number]>) {
  const strongsOf = new Map(original.map(row => [row.id, row.strongs]));
  const add = (strongs: string | undefined, word: string, at: 0 | 1) => {
    if (!strongs) return;
    const key = `${strongs}\t${word}`;
    const entry = counts.get(key) ?? [0, 0];
    entry[at]++;
    counts.set(key, entry);
  };
  for (const row of original) {
    const words = plainWords(row.english);
    if (words.length === 1) add(row.strongs, words[0], 1);
  }
  for (const row of traditional) {
    if (row.kind !== 'word') continue;
    const words = plainWords(row.text.replace(/[[\]{}]/g, '')); // our text marks supplied words too, but they still have a link
    if (words.length === 1) add(strongsOf.get(row.morpheme) ?? row.strongs, words[0], 0);
  }
}

/** The larger of the saved and the new count for every word. */
export function mergeChoices(saved: Row[], counts: Map<string, [number, number]>): Row[] {
  const merged = new Map(counts);
  for (const row of saved) {
    const key = `${row.strongs}\t${row.word}`;
    const [traditional, literal] = merged.get(key) ?? [0, 0];
    merged.set(key, [Math.max(traditional, Number(row.traditional)), Math.max(literal, Number(row.literal))]);
  }
  return [...merged].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, [traditional, literal]]) => {
    const [strongs, word] = key.split('\t');
    return { strongs, word, traditional: String(traditional), literal: String(literal) };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve('bible');
  const rows = (file: string) => {
    const [header, ...lines] = fs.readFileSync(path.join(dir, file), 'utf8').trimEnd().split('\n').map(line => line.split('\t'));
    return lines.map(cells => Object.fromEntries(header.map((column, index) => [column, cells[index]])));
  };
  const counts = new Map<string, [number, number]>();
  for (const chapter of rows('chapters.tsv')) countChoices(rows(`text/${chapter.path}.original.tsv`), rows(`text/${chapter.path}.traditional.tsv`), counts);
  const file = path.join(dir, WORD_CHOICES_FILE);
  const merged = mergeChoices(fs.existsSync(file) ? readTsv(fs.readFileSync(file, 'utf8'), WORD_CHOICES_COLUMNS, WORD_CHOICES_FILE) : [], counts);
  fs.writeFileSync(file, `${WORD_CHOICES_COLUMNS.join('\t')}\n${merged.map(row => WORD_CHOICES_COLUMNS.map(column => row[column]).join('\t')).join('\n')}\n`);
  console.log(`${WORD_CHOICES_FILE}: ${merged.length} rows`);
}
