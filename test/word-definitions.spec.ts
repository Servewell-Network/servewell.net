// @vitest-environment node
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { definitionRows, englishVerseNumbers, loadDefinitionRows, mergeDefinitions, plainDefinition, strongsNumbers, verseOf } from '../src/phasingScripts/canonical/importDefinitions';
import { applyUpstreamReview } from '../src/phasingScripts/canonical/applyUpstreamReview';
import { meaningsByStrongs } from '../src/phasingScripts/wordDefinitions';
import { renderDictionary, renderMeaningVerses } from '../src/phasingScripts/phase2To3/wordPageEntry';
import os from 'node:os';
import path from 'node:path';

describe('importing definitions', () => {
  it('removes dictionary markup', () => {
    expect(plainDefinition('= man; ► eunuch in the court of king {L:Ahasuerus<SDBH:אֲחַשְׁוֵרוֹשׁ>} (Xerxes I)')).toBe('man; eunuch in the court of king Ahasuerus (Xerxes I)');
    expect(plainDefinition('an expression of thankfulness{N:001}')).toBe('an expression of thankfulness');
    expect(plainDefinition('a bitter-tasting herb; compare {D:3.21}')).toBe('a bitter-tasting herb');
    expect(plainDefinition('(derivative of {L:χ<a:χ:0>}[a] ‘to give,’ {L:χ<a:χ:0>}) that which is given')).toBe('(derivative of χ ‘to give’) that which is given');
    expect(plainDefinition('mother of Ishmael ({S:04800402400038 04800402500006})')).toBe('mother of Ishmael (Gal 4:24, Gal 4:25)');
  });

  it('converts Hebrew verse numbers to English ones', () => {
    const english = englishVerseNumbers('Psa.3.0(3.1)#01=L\tx\nPsa.3.1(3.2)#01=L\ty\nJol.2.28(3.1)#01=L\tz');
    expect(verseOf('01900300200004', english)).toBe('Psa3:1');
    expect(verseOf('02900300100004', english)).toBe('Joe2:28');
    expect(verseOf('00100100100004', english)).toBe('Gen1:1');
  });

  it('gives each word the right Strong’s number', () => {
    expect(strongsNumbers([{ Lemma: 'x', StrongCodes: ['H53a', 'A0412', 'H1004+H1588', ''] }], 'H', new Map())).toEqual([['H0053', 'H0412']]);
    const spelling = new Map([['G2723', 'κατηγορέω'], ['G2725', 'κατήγορος'], ['G6051', 'κατήγωρ'], ['G0001', 'ἄλφα'], ['G4895', 'σύνειμι'], ['G3778', 'οὗτος']]);
    expect(strongsNumbers([
      { Lemma: 'κατήγορος', StrongCodes: ['G2725'] },
      { Lemma: 'κατήγωρ', StrongCodes: ['G2725a'] }, // another word, not part of G2725
      { Lemma: 'ἄλφα (1)', StrongCodes: ['G0001a'] }, // the only entry for its number
      { Lemma: 'σύνειμι', StrongCodes: ['G4896'] },
      { Lemma: 'οὗτος', StrongCodes: ['G5023'] },
    ], 'G', spelling)).toEqual([['G2725'], ['G6051'], ['G0001'], ['G4896'], ['G5023', 'G3778']]);
  });

  it('keeps the source’s ids and lists the most frequent meaning first', () => {
    const meaning = (id: string, gloss: string, refs: string[]) => ({ LEXID: id, LEXReferences: refs, LEXSenses: [{ DefinitionShort: `= ${gloss}`, Glosses: [gloss] }] });
    const rows = definitionRows([{ Lemma: 'x', StrongCodes: ['H25', 'H0026'], BaseForms: [{ LEXMeanings: [
      meaning('1', 'rare', ['00100100100004']), meaning('2', 'usual', ['00100100200004', '00100100200008', '00100100300004']),
    ] }] }], 'H', new Map());
    expect(rows[1]).toMatchObject({ id: 'H2', strongs: 'H0025+H0026', refs: 'Gen1:2 Gen1:3' });
    expect(meaningsByStrongs(rows).get('H0026')!.map((item) => item.id)).toEqual(['H2', 'H1']);
  });
});

const row = (id: string, definition: string, refs = 'Gen1:1') => ({ id, strongs: 'H0001', lemma: 'x', glosses: 'g', definition, refs });

describe('merging a new release of the definitions', () => {
  const base = [row('H1', 'one'), row('H2', 'two'), row('H3', 'three'), row('H4', 'four'), row('H5', 'five'), row('H6', 'six')];

  it('takes their changes, keeps ours, and asks about cells both changed', () => {
    const ours = [row('H1', 'one'), row('H2', 'our two'), row('H3', 'our three'), row('H3.our1', 'our own meaning'), row('H4', 'four'), row('H6', 'our six')];
    const theirs = [row('H1', 'new one'), row('H2', 'two', 'Gen1:2'), row('H3', 'new three'), row('H3b', 'added'), row('H5', 'new five')];
    const { rows, applied, review } = mergeDefinitions(base, theirs, ours);
    expect(rows).toEqual([
      row('H1', 'new one'), row('H2', 'our two', 'Gen1:2'), row('H3', 'our three'), row('H3b', 'added'), row('H3.our1', 'our own meaning'), row('H6', 'our six'),
    ]);
    expect(applied.map((change) => [change.rowId, change.column])).toEqual([['H1', 'definition'], ['H2', 'refs'], ['H4', 'removed'], ['H3b', 'added']]);
    expect(review.map((item) => [item.rowId, item.column, item.base, item.theirs, item.ours])).toEqual([['H3', 'definition', 'three', 'new three', 'our three'], ['H6', 'removed', 'six', null, 'our six']]);
  });

  it('changes nothing when the release is the one we have', () => {
    const ours = [row('H1', 'our one'), ...base.slice(2)];
    expect(mergeDefinitions(base, base, ours)).toEqual({ rows: ours, applied: [], review: [] });
  });

  it('applies review decisions', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'definitions-'));
    fs.cpSync('bible/definitions', path.join(dir, 'definitions'), { recursive: true });
    for (const file of ['chapters.tsv', 'lexicon.tsv', 'grammar.tsv']) fs.copyFileSync(path.join('bible', file), path.join(dir, file));
    fs.mkdirSync(path.join(dir, 'upstream'));
    const [first, second, third] = loadDefinitionRows(path.join(dir, 'definitions'));
    const item = (target: Record<string, string>, column: string, theirs: string | null, decision: string, value?: string) =>
      ({ id: `definition:${target.id}:${column}`, category: 'definition', chapter: 'definitions', rowId: target.id, column, theirs, ours: target[column] ?? target.definition, decision, value });
    const reviewFile = path.join(dir, 'review.json');
    fs.writeFileSync(reviewFile, JSON.stringify({ items: [item(first, 'definition', 'theirs', 'accept'), item(second, 'glosses', 'theirs', 'edit', 'both'), item(third, 'removed', null, 'accept')] }));
    expect(applyUpstreamReview(reviewFile, dir, 'tester')).toMatchObject({ applied: 3, stale: 0, unsupported: 0 });
    const after = loadDefinitionRows(path.join(dir, 'definitions'));
    expect(after[0].definition).toBe('theirs');
    expect(after[1].glosses).toBe('both');
    expect(after.some((entry) => entry.id === third.id)).toBe(false);
    fs.rmSync(dir, { recursive: true });
  });
});

describe('our definitions', () => {
  const rows = loadDefinitionRows('bible/definitions');
  const meanings = meaningsByStrongs(rows);

  it('have unique ids, a meaning, and verses in our numbering', () => {
    expect(rows.length).toBeGreaterThan(20_000);
    expect(new Set(rows.map((entry) => entry.id)).size).toBe(rows.length);
    expect(rows.filter((entry) => !/^[HG]\d{4,5}(\+[HG]\d{4,5})*$/.test(entry.strongs) || !(entry.glosses || entry.definition))).toEqual([]);
    expect(rows.filter((entry) => entry.refs && !/^([1-3A-Z][A-Za-z]{2}\d+:\d+)( [1-3A-Z][A-Za-z]{2}\d+:\d+)*$/.test(entry.refs)).map((entry) => entry.id)).toEqual([]);
  });

  it('are attached to the right words', () => {
    expect(meanings.get('G5485')!.map((item) => item.glosses.at(-1))).toEqual(expect.arrayContaining(['grace', 'thanks']));
    expect(meanings.get('G2725')!.some((item) => item.id === meanings.get('G6051')![0].id)).toBe(false);
  });
});

describe('the dictionary on word pages', () => {
  const slots = { n: { grammarFull: 'Noun', grammarFn: 'Noun', totalInstances: 1, totalTranslations: 1, translations: { LOVE: { totalInstances: 1, instances: [{ ref: 'Sng2:4.1', lit: 'LOVE', trad: 'love' }] } } } };
  const meaning = (n: number) => ({ id: `H${n}`, glosses: [`gloss ${n}`], definition: 'a <b> definition', refs: ['Sol2:4', 'Gen1:1'] });

  it('starts closed, with only the word Dictionary showing, and credits the source', () => {
    const html = renderDictionary([meaning(1)], 'Hebrew');
    expect(html).toMatch(/^<details class="ws-dictionary"><summary>Dictionary<\/summary>/);
    expect(html).toContain('a &lt;b&gt; definition');
    expect(html).toContain('United Bible Societies');
    expect(html).toContain('creativecommons.org/licenses/by-sa/4.0');
  });

  it('collapses a long list and shows nothing for a word without meanings', () => {
    expect(renderDictionary([1, 2, 3, 4, 5, 6].map(meaning), 'Greek')).toContain('2 more meanings');
    expect(renderDictionary(undefined, 'Greek')).toBe('');
  });

  it('shows verse text where the page has it and links, by book, elsewhere', () => {
    const html = renderMeaningVerses(['Sol2:4', 'Gen1:1', 'Gen1:2'], slots);
    expect((html.match(/class="ws-instance"/g) ?? []).length).toBe(1);
    expect(html).toContain('<span>Genesis</span> <a href="https://servewell.net/-/Genesis/1#1">1:1</a>, <a href="https://servewell.net/-/Genesis/1#2">1:2</a>');
  });
});
