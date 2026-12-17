// Adapter: canonical TSV directory -> Phase 2 chapter JSON (same contract as p1a-2 + p1b-2 output).
// Usage: tsx src/phasingScripts/canonical/canonicalToPhase2.ts <canonical-dir> <phase2-docs-out-dir>
// Reads only from the canonical directory; never writes into it.
import fs from 'node:fs';
import path from 'node:path';
import {
  ALTERNATE_WORDS_FILE, CHAPTER_COLUMNS, MAJORITY_TEXT_FILE, ORIGINAL_COLUMNS, REVERENT_CAPITALS_FILE, TRADITIONAL_COLUMNS, alternatesFromTsv, grammarFromTsv, lexiconFromTsv, readTsv, reverentCapitalsFromTsv,
  rowsToChapter, serializeChapterJson, type DisplayOptions,
} from './canonicalFormat';
import { describeRows, hasItsWords, loadMajority, staleRows, textById } from './majorityText';

export function canonicalToPhase2(canonicalDir: string, docsOutDir: string, { wordIds = false } = {}) {
  const resolvedCanonical = path.resolve(canonicalDir);
  const resolvedOut = path.resolve(docsOutDir);
  if (resolvedOut === resolvedCanonical || resolvedOut.startsWith(resolvedCanonical + path.sep)) throw new Error('Output must be outside the canonical directory');
  const read = (relative: string) => fs.readFileSync(path.join(canonicalDir, relative), 'utf8');
  const lexicon = lexiconFromTsv(read('lexicon.tsv'));
  const grammar = grammarFromTsv(read('grammar.tsv'));
  const chapterRows = readTsv(read('chapters.tsv'), ['path', ...CHAPTER_COLUMNS.map(column => column.column)], 'chapters.tsv');
  const warnings: string[] = [];
  const display: DisplayOptions = { used: new Set(), warn: message => warnings.push(message), wordIds };
  if (fs.existsSync(path.join(canonicalDir, REVERENT_CAPITALS_FILE))) display.reverentCapitals = reverentCapitalsFromTsv(read(REVERENT_CAPITALS_FILE));
  if (fs.existsSync(path.join(canonicalDir, MAJORITY_TEXT_FILE))) {
    display.majorityText = new Map();
    const rows = loadMajority(canonicalDir);
    const texts = textById(canonicalDir);
    for (const row of staleRows(rows, texts)) {
      warnings.push(`${MAJORITY_TEXT_FILE}: ${row.id} (${describeRows([row])}) was written for words that have been edited since${hasItsWords(row, texts) ? '' : '; skipped'}. See "New Testament Text" in bible/README.md`);
    }
    for (const row of rows.filter(each => hasItsWords(each, texts))) display.majorityText.set(row.verse, [...(display.majorityText.get(row.verse) ?? []), row]);
  }
  if (fs.existsSync(path.join(canonicalDir, ALTERNATE_WORDS_FILE))) {
    display.alternates = alternatesFromTsv(read(ALTERNATE_WORDS_FILE));
    display.usedAlternates = new Set();
  }
  for (const chapterRow of chapterRows) {
    const chapterPath = chapterRow.path;
    const chapter = rowsToChapter({
      chapterRow,
      originalRows: readTsv(read(`text/${chapterPath}.original.tsv`), ORIGINAL_COLUMNS, `${chapterPath}.original.tsv`),
      traditionalRows: readTsv(read(`text/${chapterPath}.traditional.tsv`), TRADITIONAL_COLUMNS, `${chapterPath}.traditional.tsv`),
    }, lexicon, grammar, display);
    fs.mkdirSync(path.join(docsOutDir, path.dirname(chapterPath)), { recursive: true });
    fs.writeFileSync(path.join(docsOutDir, `${chapterPath}.json`), serializeChapterJson(chapter));
  }
  for (const id of display.reverentCapitals?.keys() ?? []) if (!display.used!.has(id)) warnings.push(`${REVERENT_CAPITALS_FILE}: ${id} is not a word in the text; skipped`);
  const unused = [...(display.alternates?.values() ?? [])].flat().filter(row => !display.usedAlternates!.has(row));
  if (unused.length) warnings.push(`${ALTERNATE_WORDS_FILE}: ${unused.length} rows were written for words that have been edited since; skipped: ${unused.slice(0, 20).map(row => `${row.id} "${row.word}"`).join(', ')}${unused.length > 20 ? ', …' : ''}`);
  for (const warning of warnings) console.warn(warning);
  return { chapters: chapterRows.length, ...(display.reverentCapitals ? { reverentCapitals: display.used!.size, warnings: warnings.length } : {}) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [canonicalDir, docsOutDir] = process.argv.slice(2);
  if (!canonicalDir || !docsOutDir) {
    console.error('Usage: tsx src/phasingScripts/canonical/canonicalToPhase2.ts <canonical-dir> <phase2-docs-out-dir>');
    process.exitCode = 2;
  } else {
    console.log(canonicalToPhase2(canonicalDir, docsOutDir));
  }
}
