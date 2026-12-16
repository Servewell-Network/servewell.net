// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAJORITY_TEXT_COLUMNS, MAJORITY_TEXT_FILE, readTsv } from '../src/phasingScripts/canonical/canonicalFormat';

const root = process.cwd();
const rows = readTsv(fs.readFileSync(path.join(root, 'bible', MAJORITY_TEXT_FILE), 'utf8'), MAJORITY_TEXT_COLUMNS, MAJORITY_TEXT_FILE);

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

  it('gives every word one Greek link, and brackets every addition', () => {
    const count = (text: string) => (text ? text.split(' ').length : 0);
    expect(rows.filter(row => row.kind !== 'footnote' && count(row.words) !== count(row.morphemes)).map(row => row.verse)).toEqual([]);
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
