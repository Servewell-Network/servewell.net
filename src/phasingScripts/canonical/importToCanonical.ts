// One-time importer: Phase 2 chapter JSON (as produced by p1a-2 + p1b-2) -> canonical TSV directory.
// Usage: tsx src/phasingScripts/canonical/importToCanonical.ts <phase2-docs-dir> <new-canonical-dir>
// Refuses to write into an existing non-empty directory, so it can never overwrite edited canonical files.
import fs from 'node:fs';
import path from 'node:path';
import type { Chapter, Morpheme } from '../phase1To2/phase2Types';
import {
  CHAPTER_COLUMNS, GrammarEntry, ORIGINAL_COLUMNS, TRADITIONAL_COLUMNS, buildLexicon, chapterToRows, collectGrammar,
  grammarToTsv, lexiconToTsv, writeTsv,
} from './canonicalFormat';

export function listChapterFiles(docsDir: string): string[] {
  const files: string[] = [];
  for (const book of fs.readdirSync(docsDir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()) {
    for (const file of fs.readdirSync(path.join(docsDir, book)).filter(name => name.endsWith('.json')).sort()) files.push(`${book}/${file.slice(0, -5)}`);
  }
  return files;
}

export function importToCanonical(docsDir: string, outDir: string) {
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length > 0) throw new Error(`${outDir} exists and is not empty; refusing to overwrite canonical files`);
  const chapterPaths = listChapterFiles(docsDir);
  const chapters = chapterPaths.map(chapterPath => JSON.parse(fs.readFileSync(path.join(docsDir, `${chapterPath}.json`), 'utf8')) as Chapter);

  const allMorphemes: Morpheme[] = chapters.flatMap(chapter => chapter.SnippetsAndExplanations.flatMap(snippet => snippet.OriginalMorphemes ?? []));
  const lexicon = buildLexicon(allMorphemes);
  const grammar = new Map<string, GrammarEntry>();
  chapters.forEach((chapter, index) => chapter.SnippetsAndExplanations.forEach(snippet =>
    (snippet.OriginalMorphemes ?? []).forEach(morpheme => collectGrammar(morpheme, grammar, `${chapterPaths[index]} ${morpheme.MorphemeId}`))));

  const chapterRows: Record<string, string>[] = [];
  let morphemeRows = 0;
  let traditionalRows = 0;
  chapters.forEach((chapter, index) => {
    const chapterPath = chapterPaths[index];
    const canonical = chapterToRows(chapter, chapterPath, lexicon);
    chapterRows.push(canonical.chapterRow);
    const dir = path.join(outDir, 'text', path.dirname(chapterPath));
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(outDir, 'text', chapterPath);
    fs.writeFileSync(`${base}.original.tsv`, writeTsv(ORIGINAL_COLUMNS, canonical.originalRows));
    fs.writeFileSync(`${base}.traditional.tsv`, writeTsv(TRADITIONAL_COLUMNS, canonical.traditionalRows));
    morphemeRows += canonical.originalRows.length;
    traditionalRows += canonical.traditionalRows.length;
  });
  fs.writeFileSync(path.join(outDir, 'chapters.tsv'), writeTsv(['path', ...CHAPTER_COLUMNS.map(column => column.column)], chapterRows));
  fs.writeFileSync(path.join(outDir, 'lexicon.tsv'), lexiconToTsv(lexicon));
  fs.writeFileSync(path.join(outDir, 'grammar.tsv'), grammarToTsv(grammar));
  return { chapters: chapters.length, morphemeRows, traditionalRows, lexiconEntries: lexicon.size, grammarCodes: grammar.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [docsDir, outDir] = process.argv.slice(2);
  if (!docsDir || !outDir) {
    console.error('Usage: tsx src/phasingScripts/canonical/importToCanonical.ts <phase2-docs-dir> <new-canonical-dir>');
    process.exitCode = 2;
  } else {
    console.log(importToCanonical(path.resolve(docsDir), path.resolve(outDir)));
  }
}
