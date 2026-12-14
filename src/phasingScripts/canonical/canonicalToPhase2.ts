// Adapter: canonical TSV directory -> Phase 2 chapter JSON (same contract as p1a-2 + p1b-2 output).
// Usage: tsx src/phasingScripts/canonical/canonicalToPhase2.ts <canonical-dir> <phase2-docs-out-dir>
// Reads only from the canonical directory; never writes into it.
import fs from 'node:fs';
import path from 'node:path';
import {
  CHAPTER_COLUMNS, ORIGINAL_COLUMNS, TRADITIONAL_COLUMNS, grammarFromTsv, lexiconFromTsv, readTsv, rowsToChapter, serializeChapterJson,
} from './canonicalFormat';

export function canonicalToPhase2(canonicalDir: string, docsOutDir: string) {
  const resolvedCanonical = path.resolve(canonicalDir);
  const resolvedOut = path.resolve(docsOutDir);
  if (resolvedOut === resolvedCanonical || resolvedOut.startsWith(resolvedCanonical + path.sep)) throw new Error('Output must be outside the canonical directory');
  const read = (relative: string) => fs.readFileSync(path.join(canonicalDir, relative), 'utf8');
  const lexicon = lexiconFromTsv(read('lexicon.tsv'));
  const grammar = grammarFromTsv(read('grammar.tsv'));
  const chapterRows = readTsv(read('chapters.tsv'), ['path', ...CHAPTER_COLUMNS.map(column => column.column)], 'chapters.tsv');
  for (const chapterRow of chapterRows) {
    const chapterPath = chapterRow.path;
    const chapter = rowsToChapter({
      chapterRow,
      originalRows: readTsv(read(`text/${chapterPath}.original.tsv`), ORIGINAL_COLUMNS, `${chapterPath}.original.tsv`),
      traditionalRows: readTsv(read(`text/${chapterPath}.traditional.tsv`), TRADITIONAL_COLUMNS, `${chapterPath}.traditional.tsv`),
    }, lexicon, grammar);
    fs.mkdirSync(path.join(docsOutDir, path.dirname(chapterPath)), { recursive: true });
    fs.writeFileSync(path.join(docsOutDir, `${chapterPath}.json`), serializeChapterJson(chapter));
  }
  return { chapters: chapterRows.length };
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
