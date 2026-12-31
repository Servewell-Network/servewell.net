// @vitest-environment node

import * as fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function countOccurrences(source: string, pattern: string): number {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = source.match(new RegExp(escaped, 'g'));
  return matches ? matches.length : 0;
}

describe('rendered chapter regressions', () => {
  const root = process.cwd();
  const luke11Path = path.join(root, 'public/-/Luke/11.html');
  const luke11Html = fs.readFileSync(luke11Path, 'utf8');

  it('does not emit escaped span-close text in rendered chapter HTML', () => {
    expect(luke11Html).not.toContain('&lt;/span&gt;');
  });

  it('uses unique footnote ids for both Luke 11:2 footnotes', () => {
    expect(countOccurrences(luke11Html, 'fn-Luk11-2-0')).toBe(3);
    expect(countOccurrences(luke11Html, 'fn-Luk11-2-1')).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// H1639 / "diminish" — guards against the "dimish" typo regression
// ---------------------------------------------------------------------------
//
// At Deu 12:32 the Hebrew verb תִגְרַ֖ע (H1639, ga.ra) means "diminish".
// "Dimish" (missing 'in') must never appear in the rendered chapter page or
// in the word-study JSON used to build the H1639 research page.
// ---------------------------------------------------------------------------

describe('H1639 diminish — no "dimish" typo', () => {
  const root = process.cwd();

  it('word-study JSON for H1639 (diminish.json) contains no "dimish" rendering', () => {
    const jsonPath = path.join(root, 'src/json-Phase2/words/diminish.json');
    const raw = fs.readFileSync(jsonPath, 'utf8').toLowerCase();
    // "dimish" (without the 'n') must never appear anywhere in the word-study data
    expect(raw).not.toContain('dimish');
  });

  it('Deuteronomy 12 chapter page does not contain "dimish"', () => {
    const htmlPath = path.join(root, 'public/-/Deuteronomy/12.html');
    const html = fs.readFileSync(htmlPath, 'utf8').toLowerCase();
    expect(html).not.toContain('dimish');
  });

  it('Deuteronomy 12:32 renders H1639 as "DIMINISH" in the literal pane', () => {
    const htmlPath = path.join(root, 'public/-/Deuteronomy/12.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    // The literal-pane token for H1639 at Deu12:32.23 must have
    // the correct spelling in its aria-label and occ= occurrence key.
    expect(html).toContain('aria-label="Show metadata for DIMINISH"');
    expect(html).toContain('sr=H1639');
    expect(html).toContain('occ=diminish');
  });
});

describe('original words on word study pages', () => {
  const root = process.cwd();

  it('shows the dictionary form of words that the lexicon lists only by sense', () => {
    const word = (name: string) => JSON.parse(fs.readFileSync(path.join(root, `src/json-Phase2/words/${name}.json`), 'utf8').normalize());
    expect(word('make').ancientWord._meta).toMatchObject({ strongsId: 'H6213', lemma: 'עָשָׂה'.normalize(), transliteration: 'a.sah' });
    expect(word('exalt').ancientWord._meta).toMatchObject({ strongsId: 'H7311', transliteration: 'rum' });
    // "field" is H7704M, which the lexicon lists only in its description column.
    expect(word('field').ancientWord._meta).toMatchObject({ strongsId: 'H7704', transliteration: 'sa.day' });
    expect(word('youth').relatedFiles[0]).toMatchObject({ fileName: 'youth_2', lemma: 'נְעוּרִים'.normalize(), translit: 'na.ur' });
  });

  it("counts every page of a Strong's number that has several", () => {
    const word = (name: string) => JSON.parse(fs.readFileSync(path.join(root, `src/json-Phase2/words/${name}.json`), 'utf8'));
    const pages = (name: string) => word(name).sameNumber.pages.map((page: { fileName: string; totalInstances: number }) => [page.fileName, page.totalInstances]);
    expect(word('high_2').sameNumber).toMatchObject({ number: 'H5945', totalInstances: 53 });
    expect(pages('high_2')).toEqual([['most', 30], ['upper_2', 3]]);
    expect(pages('upper_2')).toEqual([['most', 30], ['high_2', 20]]);
    expect(word('grace').sameNumber).toBeUndefined();
  });

  it('links the human pages (adam, anthropinos) and the person pages (enosh, enash, anthropos) to each other', () => {
    const word = (name: string) => JSON.parse(fs.readFileSync(path.join(root, `src/json-Phase2/words/${name}.json`), 'utf8'));
    const links = (name: string) => [...(word(name).relatedFiles ?? []), ...(word(name).crossRefs ?? [])].map((link: { fileName: string }) => link.fileName);
    expect(word('human').ancientWord._meta.strongsId).toBe('H0120');
    expect(word('person').ancientWord._meta.strongsId).toBe('H0582');
    expect(links('human')).toEqual(expect.arrayContaining(['human_2', 'person', 'man']));
    expect(links('person')).toEqual(expect.arrayContaining(['person_2', 'person_3', 'human', 'man']));
    expect(links('adam')).toContain('human');
    // Search does not add every verse of the other group, only those whose Traditional text has the word searched.
    expect(word('human').crossRefs.find((link: { fileName: string }) => link.fileName === 'person')).toMatchObject({ tradOnly: true });
  });

  it('gives every related page a transliteration and lists it once', () => {
    const folder = path.join(root, 'src/json-Phase2/words');
    const missing: string[] = [];
    const repeated: string[] = [];
    for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.json') && !name.startsWith('_'))) {
      const word = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
      const seen = new Set([file.replace('.json', '')]);
      for (const link of [...(word.relatedFiles ?? []), ...(word.crossRefs ?? [])]) {
        if (!link.translit) missing.push(`${file} → ${link.fileName}`);
        if (seen.has(link.fileName)) repeated.push(`${file} → ${link.fileName}`);
        seen.add(link.fileName);
      }
    }
    expect(missing).toEqual([]);
    expect(repeated).toEqual([]);
  }, 30_000); // reads every word file, which can pass the usual 5 seconds
});
