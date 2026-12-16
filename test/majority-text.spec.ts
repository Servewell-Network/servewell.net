// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import os from 'node:os';
import { applyEdits, parseEditList } from '../src/phasingScripts/canonical/applyEditList';
import { applyUpstreamReview } from '../src/phasingScripts/canonical/applyUpstreamReview';
import { MAJORITY_TEXT_COLUMNS, MAJORITY_TEXT_FILE } from '../src/phasingScripts/canonical/canonicalFormat';
import { keepIds, loadMajority, mergeMajority, saveMajority, staleRows, textById } from '../src/phasingScripts/canonical/majorityText';
import { loadTables } from '../src/phasingScripts/canonical/upstreamMerge';

const root = process.cwd();
const rows = loadMajority(path.join(root, 'bible'));

interface Added { Common: string; Both?: string }
interface Item { EnglishWord?: string; Majority?: { Replaced?: true; Common?: string; Both?: string; After?: Added[] } }

/** A verse of the built Phase 2 data, as the "Majority" or "Both" choice shows it. */
function verse(chapter: string, id: string, choice: 'Common' | 'Both'): string {
  const json = JSON.parse(fs.readFileSync(path.join(root, 'src/json-Phase2/docs', `${chapter}.json`), 'utf8'));
  const snippet = json.SnippetsAndExplanations.find((each: { SnippetId: string }) => each.SnippetId === id);
  const added = (words: Added[] = []) => words.map(word => word[choice]);
  const words = (snippet.EnglishHeadingsAndWords as Item[]).filter(item => item.EnglishWord !== undefined).flatMap(item => [
    choice === 'Common' && item.Majority?.Replaced ? undefined : item.Majority?.[choice] ?? item.EnglishWord,
    ...added(item.Majority?.After),
  ]);
  return [...added(snippet.MajorityStart), ...words].filter(Boolean).join(' ').replace(/[[\]{}]/g, '');
}

describe('Majority Text data', () => {
  it('refers only to words and footnotes that are in the text', () => {
    const ids = new Set<string>();
    for (const book of fs.readdirSync(path.join(root, 'bible/text'))) {
      for (const name of fs.readdirSync(path.join(root, 'bible/text', book)).filter(file => file.endsWith('.traditional.tsv'))) {
        for (const line of fs.readFileSync(path.join(root, 'bible/text', book, name), 'utf8').split('\n')) ids.add(line.split('\t')[1]);
      }
    }
    const used = rows.flatMap(row => [row.after, row.preceding, ...row.replaces.split('+')]).filter(Boolean);
    expect(used.filter(id => !ids.has(id))).toEqual([]);
  });

  it('is up to date with our own words (if this fails, see "New Testament Text" in bible/README.md)', () => {
    expect(staleRows(rows, textById(path.join(root, 'bible'))).map(row => row.id)).toEqual([]);
  });

  it('never uses an id twice', () => {
    const ids = rows.flatMap(row => [row.id, ...row.word_ids.split(' ')]).filter(Boolean);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('gives every word an id and one Greek link, and brackets every addition', () => {
    const count = (text: string) => (text ? text.split(' ').length : 0);
    expect(rows.filter(row => row.kind !== 'footnote' && (count(row.words) !== count(row.morphemes) || count(row.words) !== count(row.word_ids))).map(row => row.verse)).toEqual([]);
    expect(rows.filter(row => row.kind === 'add' && !(/^⟦[^⟦⟧]+⟧[^⟦⟧]*$/.test(row.both) && count(row.both) === count(row.words))).map(row => row.verse)).toEqual([]);
  });
});

describe('verses in the Majority Text', () => {
  it('puts added words inside the sentence and its punctuation', () => {
    expect(verse('40-Mat/Mat005', 'Mat5:44', 'Common')).toBe('But I tell you, love your enemies, bless those who curse you, do good to those who hate you, and pray for those who mistreat you and persecute you,');
    expect(verse('40-Mat/Mat005', 'Mat5:44', 'Both')).toContain('love your enemies ⟦bless those who curse you, do good to those who hate you,⟧ and pray');
    expect(verse('45-Rom/Rom008', 'Rom8:1', 'Common')).toMatch(/in Christ Jesus, who do not walk according to the flesh but according to the Spirit\.$/);
    expect(verse('45-Rom/Rom008', 'Rom8:1', 'Both')).toMatch(/Jesus ⟦who do not walk .* Spirit⟧\.$/);
  });

  it('gives an added sentence its own quotation marks only when it is spoken', () => {
    expect(verse('40-Mat/Mat006', 'Mat6:13', 'Both')).toMatch(/evil one\.’ ⟦‘For Yours is the kingdom .* Amen\.’⟧$/);
    expect(verse('42-Luk/Luk023', 'Luk23:17', 'Both')).toBe('⟦Now Pilate was obliged to release to the people one prisoner at the feast.⟧');
  });

  it('replaces reworded words in the Majority choice only', () => {
    expect(verse('40-Mat/Mat005', 'Mat5:48', 'Common')).toContain('your Father in heaven');
    expect(verse('40-Mat/Mat005', 'Mat5:48', 'Both')).toContain('your heavenly Father');
  });
});

type Row = Record<string, string>;
const row = (values: Partial<Row>): Row => ({ ...Object.fromEntries(MAJORITY_TEXT_COLUMNS.map(column => [column, ''])), verse: 'Mat5:48', ...values }) as Row;
const change = (words: string, more: Partial<Row> = {}) => row({ kind: 'change', replaces: 'Mat5:48.t7', words, morphemes: words.split(' ').map(() => 'None').join(' '), ours: 'heavenly', ...more });

describe('keeping our Majority text', () => {
  const [ours] = keepIds([change('in heaven above')], []);

  it('keeps the ids of words that stay, and gives new words unused ids', () => {
    expect([ours.id, ours.word_ids]).toEqual(['Mat5:48.d1', 'Mat5:48.m1 Mat5:48.m2 Mat5:48.m3']);
    const [next] = keepIds([change('in the heaven')], [ours], new Set(['Mat5:48.m4']));
    expect([next.id, next.word_ids]).toEqual(['Mat5:48.d1', 'Mat5:48.m1 Mat5:48.m5 Mat5:48.m2']);
  });

  it('follows the MSB where we made no edit, and asks where we did', () => {
    const [base, theirs] = [[change('in heaven above')], [change('in the heavens')]];
    const edited = { ...ours, words: 'in heaven on high', word_ids: `${ours.word_ids} Mat5:48.m4`, morphemes: 'None None None None' };
    expect(mergeMajority(base, theirs, [ours], ['Mat5:48'])).toMatchObject({ rows: [{ id: 'Mat5:48.d1', words: 'in the heavens' }], review: [], applied: [{ verse: 'Mat5:48' }] });
    expect(mergeMajority(base, theirs, [edited], ['Mat5:48'])).toMatchObject({ rows: [edited], applied: [], review: [{ verse: 'Mat5:48', currentRows: [edited], proposedRows: [{ words: 'in the heavens' }] }] });
    expect(mergeMajority(base, base, [edited], ['Mat5:48'])).toEqual({ rows: [edited], applied: [], review: [], retired: [] });
  });

  /** A Bible folder with only Matthew 5. */
  function matthewFive(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'majority-text-'));
    const from = (file: string) => path.join(root, 'bible', file);
    for (const file of ['lexicon.tsv', 'grammar.tsv']) fs.copyFileSync(from(file), path.join(dir, file));
    const chapters = fs.readFileSync(from('chapters.tsv'), 'utf8').split('\n');
    fs.writeFileSync(path.join(dir, 'chapters.tsv'), `${chapters[0]}\n${chapters.find(line => line.startsWith('40-Mat/Mat005\t'))}\n`);
    fs.mkdirSync(path.join(dir, 'text/40-Mat'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'upstream'));
    for (const kind of ['original', 'traditional']) fs.copyFileSync(from(`text/40-Mat/Mat005.${kind}.tsv`), path.join(dir, `text/40-Mat/Mat005.${kind}.tsv`));
    saveMajority(dir, rows.filter(each => each.verse.startsWith('Mat5:')));
    return dir;
  }
  const edit = (dir: string, line: string) => applyEdits(loadTables(dir), parseEditList(`id\tfield\tcurrent\tnew\tnote\n${line}\t\n`)).map(outcome => outcome.status);
  const find = (dir: string) => loadMajority(dir).find(each => each.id === 'Mat5:48.d1')!;

  it('takes edit lists, and keeps ids and Greek links with their words', () => {
    const dir = matthewFive();
    const before = find(dir);
    expect(edit(dir, 'Mat5:48.d1\twords\tFather in heaven\tFather in the heavens')).toEqual(['applied']);
    const after = find(dir);
    expect(after.words).toBe('Father in the heavens');
    expect(after.word_ids.split(' ').slice(0, 2)).toEqual(before.word_ids.split(' ').slice(0, 2));
    expect(after.morphemes.split(' ')).toHaveLength(4);
    expect(after.morphemes.split(' ')[0]).toBe(before.morphemes.split(' ')[0]);
    expect(edit(dir, 'Mat5:48.d1\tword_ids\tx\ty')).toEqual(['invalid']);
  });

  it('notices when our own words under a difference were edited', () => {
    const dir = matthewFive();
    expect(staleRows(loadMajority(dir), textById(dir))).toEqual([]);
    expect(edit(dir, 'Mat5:48.t7\ttext\theavenly\tcelestial')).toEqual(['applied']);
    expect(staleRows(loadMajority(dir), textById(dir)).map(each => each.id)).toEqual(['Mat5:48.d1']);
  });

  it('applies an accepted review item in place', () => {
    const dir = matthewFive();
    const current = loadMajority(dir).filter(each => each.verse === 'Mat5:44');
    const proposedRows = [{ ...current[0], words: 'bless' , both: '⟦bless⟧', word_ids: current[0].word_ids.split(' ')[0], morphemes: 'None' }];
    const file = path.join(dir, 'upstream/review.json');
    fs.writeFileSync(file, JSON.stringify({ items: [{ id: 'majority:Mat5:44', category: 'majority', chapter: 'Mat5', verse: 'Mat5:44', currentRows: current, proposedRows, decision: 'accept' }] }));
    expect(applyUpstreamReview(file, dir, 'tester')).toMatchObject({ applied: 1, stale: 0 });
    const verses = loadMajority(dir).map(each => each.verse);
    expect(loadMajority(dir).filter(each => each.verse === 'Mat5:44')).toEqual(proposedRows);
    expect(verses.indexOf('Mat5:44')).toBeGreaterThan(verses.indexOf('Mat5:39'));
    expect(verses.indexOf('Mat5:44')).toBeLessThan(verses.indexOf('Mat5:48'));
    expect(fs.readFileSync(path.join(dir, 'upstream/retired-ids.tsv'), 'utf8')).toContain('Mat5:44.m2\t');
  });
});
