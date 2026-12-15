// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalToPhase2 } from '../src/phasingScripts/canonical/canonicalToPhase2';
import { REVERENT_CAPITALS_FILE, coreWord, reverentCapitalsFromTsv } from '../src/phasingScripts/canonical/canonicalFormat';
import { capitalsTsv, checkCapitals, parseCapitalList } from '../src/phasingScripts/canonical/importReverentCapitals';
import { loadTables } from '../src/phasingScripts/canonical/upstreamMerge';
import { withReverentCapitals } from '../src/phasingScripts/phase2To3/reverentCapitalsText';

const bible = path.join(process.cwd(), 'bible');

/** A canonical directory holding only John 14, with the given display list. */
function johnFourteen(list: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reverent-capitals-'));
  for (const file of ['lexicon.tsv', 'grammar.tsv']) fs.copyFileSync(path.join(bible, file), path.join(dir, file));
  const chapters = fs.readFileSync(path.join(bible, 'chapters.tsv'), 'utf8').split('\n');
  fs.writeFileSync(path.join(dir, 'chapters.tsv'), `${chapters[0]}\n${chapters.find(line => line.startsWith('43-Jhn/Jhn014\t'))}\n`);
  fs.mkdirSync(path.join(dir, 'text', '43-Jhn'), { recursive: true });
  for (const kind of ['original', 'traditional']) fs.copyFileSync(path.join(bible, 'text', '43-Jhn', `Jhn014.${kind}.tsv`), path.join(dir, 'text', '43-Jhn', `Jhn014.${kind}.tsv`));
  fs.mkdirSync(path.join(dir, 'display'));
  fs.writeFileSync(path.join(dir, REVERENT_CAPITALS_FILE), list);
  return dir;
}

describe('reverent capitals', () => {
  it('compares words without punctuation or a possessive', () => {
    expect(coreWord('Father’s')).toBe('Father');
    expect(coreWord('“His')).toBe('His');
    expect(coreWord('Me.’')).toBe('Me');
  });

  it('marks listed words in Phase 2 and warns about entries that no longer match the text', () => {
    const dir = johnFourteen('id\tword\nJhn14:2.t3\tFather\nJhn14:2.t1\tFather\nJhn14:99.t1\tHe\n');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'reverent-capitals-out-'));
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = (message: string) => warnings.push(message);
    try {
      expect(canonicalToPhase2(dir, out)).toMatchObject({ chapters: 1, reverentCapitals: 2, warnings: 2 });
    } finally {
      console.warn = warn;
    }
    const chapter = JSON.parse(fs.readFileSync(path.join(out, '43-Jhn', 'Jhn014.json'), 'utf8'));
    const words = chapter.SnippetsAndExplanations.find((snippet: { SnippetId: string }) => snippet.SnippetId === 'Jhn14:2').EnglishHeadingsAndWords;
    expect(words.filter((word: { ReverentCapital?: boolean }) => word.ReverentCapital).map((word: { EnglishWord: string }) => word.EnglishWord)).toEqual(['Father’s']);
    expect(warnings).toEqual([
      `${REVERENT_CAPITALS_FILE}: Jhn14:2.t1 is "In" in the text, not "Father"; skipped`,
      `${REVERENT_CAPITALS_FILE}: Jhn14:99.t1 is not a word in the text; skipped`,
    ]);
  });

  it('leaves Phase 2 unchanged without a display list', () => {
    const dir = johnFourteen('id\tword\n');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'reverent-capitals-out-'));
    canonicalToPhase2(dir, out);
    expect(fs.readFileSync(path.join(out, '43-Jhn', 'Jhn014.json'), 'utf8')).not.toContain('ReverentCapital');
  });

  it('rejects a list with the same id twice', () => {
    expect(() => reverentCapitalsFromTsv('id\tword\nJhn14:2.t3\tFather\nJhn14:2.t3\tFather\n')).toThrow(/listed twice/);
  });

  it('imports only reverential rows, checks them against the text, and writes them in Bible order', () => {
    const list = [
      'id\tword\tlabel\tnote\tcontext',
      'Jhn14:2.t3\tFather\treverential\t\tJhn14:2: In My «Father’s» house',
      'Gen1:1.t4\tGod\tkeep\t\t',
      'Jhn14:2.t1\tFather\treverential\t\t',
      'Gen1:1.t99\tGod\treverential\t\t',
      'Gen1:1.3\tGOD\treverential\t\t',
    ].join('\n');
    const { entries, skippedLabels } = parseCapitalList(list);
    expect(skippedLabels).toBe(1);
    const { accepted, problems } = checkCapitals(loadTables(bible), entries);
    expect(accepted.map(entry => entry.id)).toEqual(['Jhn14:2.t3']);
    expect(problems).toEqual([
      'line 4: Jhn14:2.t1 is "In" in the text, not "Father"',
      'line 5: Gen1:1.t99 is not a word in the text',
      'line 6: Gen1:1.3 is not a traditional word id',
    ]);
    expect(capitalsTsv(accepted)).toBe('id\tword\nJhn14:2.t3\tFather\n');
  });

  it('lowercases listed words in plain verse text unless the option is on', () => {
    const trad = 'In My “Father’s house are many rooms. He said';
    expect(withReverentCapitals(trad, [1, 2, 7], false)).toBe('In my “father’s house are many rooms. he said');
    expect(withReverentCapitals(trad, [1, 2, 7], true)).toBe(trad);
    expect(withReverentCapitals(trad, undefined, false)).toBe(trad);
    expect(withReverentCapitals(trad, [99], false)).toBe(trad);
  });
});
