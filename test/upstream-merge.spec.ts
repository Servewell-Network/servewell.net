// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyUpstreamReview } from '../src/phasingScripts/canonical/applyUpstreamReview';
import { importToCanonical } from '../src/phasingScripts/canonical/importToCanonical';
import { loadChapterRows, loadTables, matchRows, mergeUpstream } from '../src/phasingScripts/canonical/upstreamMerge';

type Word = { script: string; strongs: string; translit?: string; english?: string };
type English = { text: string; morpheme: string };

function chapter(verses: { words: Word[]; english: English[] }[]) {
  return {
    DocumentOrBook: 'Genesis', DocOrBookAbbreviation: 'Gen', PaddedNumWithDocAbbr: '01-Gen', PaddedChapterNumber: '001', ChapterId: 'Gen1',
    ChapterNumber: 1, NumPrecedingVersesToInclude: 0, NumFollowingVersesToInclude: 3,
    SnippetsAndExplanations: verses.map((verse, index) => ({
      SnippetId: `Gen1:${index + 1}`, SnippetNumber: index + 1,
      OriginalMorphemes: verse.words.map((word, wordIndex) => ({
        MorphemeId: `Gen1:${index + 1}.${wordIndex + 1}`, WordNumber: wordIndex + 1, OriginalMorphemeScript: word.script,
        EnglishMorphemeWithPunctuationInOriginalOrder: word.english ?? word.script.toUpperCase(), OriginalRootStrongsID: word.strongs,
        OriginalMorphemeOrdinal: wordIndex + 1, Source: 'L', OriginalMorphemeTransliteration: word.translit ?? word.script,
        EnglishRootTranslation: `gloss ${word.strongs}`, OriginalLanguage: 'Hebrew',
      })),
      EnglishHeadingsAndWords: verse.english.map(word => ({ EnglishWord: word.text, OriginalMorphemeId: word.morpheme })),
    })),
  };
}

function canonicalFrom(root: string, name: string, data: ReturnType<typeof chapter>) {
  const docs = path.join(root, `${name}-docs`, '01-Gen');
  fs.mkdirSync(docs, { recursive: true });
  fs.writeFileSync(path.join(docs, 'Gen001.json'), JSON.stringify(data, null, 2));
  importToCanonical(path.dirname(docs), path.join(root, name));
  return path.join(root, name);
}

const a = { script: 'a', strongs: 'H1' };
const b = { script: 'b', strongs: 'H2' };
const c = { script: 'c', strongs: 'H3' };
const x = { script: 'x', strongs: 'H4' };
const y = { script: 'y', strongs: 'H5' };
const z = { script: 'z', strongs: 'H6' };

const baseData = chapter([
  { words: [a, b, c], english: [{ text: 'In', morpheme: 'Gen1:1.1' }, { text: 'the', morpheme: 'Gen1:1.2' }, { text: 'start', morpheme: 'Gen1:1.3' }] },
  { words: [x, y], english: [{ text: 'X', morpheme: 'Gen1:2.1' }, { text: 'Y', morpheme: 'Gen1:2.2' }] },
]);
const theirsData = chapter([
  // translit of a changes (clean); english gloss of b changes (we edited it too -> conflict); "start" re-aligned (alignment-only)
  { words: [{ ...a, translit: 'a2' }, { ...b, english: 'UPSTREAM' }, c], english: [{ text: 'In', morpheme: 'Gen1:1.1' }, { text: 'the', morpheme: 'Gen1:1.2' }, { text: 'start', morpheme: 'Gen1:1.2' }] },
  // z inserted between x and y (structural); y's alignment follows its new upstream position
  { words: [x, z, y], english: [{ text: 'X', morpheme: 'Gen1:2.1' }, { text: 'Y', morpheme: 'Gen1:2.3' }] },
]);

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upstream-merge-'));
  const base = canonicalFrom(root, 'base', baseData);
  const theirs = canonicalFrom(root, 'theirs', theirsData);
  const ours = canonicalFrom(root, 'ours', baseData);
  fs.mkdirSync(path.join(ours, 'upstream'));
  // Our own edit: gloss of Gen1:1.2
  const file = path.join(ours, 'text', '01-Gen', 'Gen001.original.tsv');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('\tB\tH2\t', '\tOURS\tH2\t'));
  const result = mergeUpstream({ base: loadTables(base), theirs: loadTables(theirs), ours: loadTables(ours), idMap: new Map(), retiredIds: new Set() });
  return { root, ours, result };
}

describe('upstream merge', () => {
  it('pairs edited words in place instead of treating them as removed and added', () => {
    const row = (text: string) => ({ kind: 'word', text });
    expect(matchRows('traditional', [row('In'), row('{He'), row('did')], [row('In'), row('[He'), row('did')])).toEqual([[0, 0], [1, 1], [2, 2]]);
    expect(matchRows('traditional', [row('a'), row('c')], [row('a'), row('b'), row('c')])).toEqual([[0, 0], [1, 2]]);
  });

  it('applies clean changes, flags conflicts and alignment-only changes, and keeps IDs on insertions', () => {
    const { ours, result } = setup();
    const tables = loadTables(ours);
    const original = loadChapterRows(tables, '01-Gen/Gen001', 'original')!;
    const traditional = loadChapterRows(tables, '01-Gen/Gen001', 'traditional')!;

    expect(original.find(row => row.id === 'Gen1:1.1')!.translit).toBe('a2'); // clean -> applied
    expect(original.find(row => row.id === 'Gen1:1.2')!.english).toBe('OURS'); // conflict -> ours kept
    expect(traditional.find(row => row.id === 'Gen1:1.t3')!.morpheme).toBe('Gen1:1.3'); // alignment-only -> not applied

    // Insertion: x and y keep their IDs, z gets a new never-used ID, and y's alignment is remapped to its permanent ID.
    expect(original.filter(row => row.verse === 'Gen1:2').map(row => `${row.id}=${row.script}`)).toEqual(['Gen1:2.1=x', 'Gen1:2.3=z', 'Gen1:2.2=y']);
    expect(traditional.find(row => row.verse === 'Gen1:2' && row.text === 'Y')!.morpheme).toBe('Gen1:2.2');
    expect(result.idMap.get('Gen1:2.2')).toBe('Gen1:2.3');
    expect(result.idMap.get('Gen1:2.3')).toBe('Gen1:2.2');
    expect(result.retired).toEqual([]);

    expect(result.review.map(item => `${item.category}:${item.rowId}:${item.column}`).sort()).toEqual([
      'alignment:Gen1:1.t3:morpheme',
      'conflict:Gen1:1.2:english',
    ]);
  });

  it('applies accepted review decisions, skips rejected ones, and records history', () => {
    const { ours, result } = setup();
    const reviewFile = path.join(ours, 'upstream', 'review.json');
    const items = result.review.map(item => ({ ...item, decision: item.category === 'alignment' ? 'accept' : 'reject' }));
    fs.writeFileSync(reviewFile, JSON.stringify({ items }));
    expect(applyUpstreamReview(reviewFile, ours, 'tester')).toMatchObject({ applied: 1, rejected: 1, stale: 0, pending: 0 });
    const tables = loadTables(ours);
    expect(loadChapterRows(tables, '01-Gen/Gen001', 'traditional')!.find(row => row.id === 'Gen1:1.t3')!.morpheme).toBe('Gen1:1.2');
    expect(loadChapterRows(tables, '01-Gen/Gen001', 'original')!.find(row => row.id === 'Gen1:1.2')!.english).toBe('OURS');
    expect(fs.existsSync(reviewFile)).toBe(false);
    expect(fs.readFileSync(path.join(ours, 'upstream', 'history.tsv'), 'utf8').trim().split('\n')).toHaveLength(3);
  });

  it('leaves an item pending when bible/ changed after the review was written', () => {
    const { ours, result } = setup();
    const reviewFile = path.join(ours, 'upstream', 'review.json');
    fs.writeFileSync(reviewFile, JSON.stringify({ items: result.review.map(item => ({ ...item, decision: 'accept' })) }));
    const file = path.join(ours, 'text', '01-Gen', 'Gen001.original.tsv');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('\tOURS\tH2\t', '\tOURS AGAIN\tH2\t'));
    expect(applyUpstreamReview(reviewFile, ours, 'tester')).toMatchObject({ applied: 1, stale: 1 });
    expect(JSON.parse(fs.readFileSync(reviewFile, 'utf8')).items[0].note).toMatch(/stale/);
  });
});
