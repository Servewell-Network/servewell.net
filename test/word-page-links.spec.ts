import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { compareLinkMaps, describeLinkChanges, findOneWayLinks, formatLinkMap, pageKeys, parseLinkMap } from '../src/phasingScripts/wordPageLinks';

describe('word page link map', () => {
  it("keys pages by Strong's number, adding the lettered numbers only where a number has several pages", () => {
    const keys = pageKeys([
      { fileName: 'man', strongsId: 'H0120', dStrongIds: ['H0120G'] },
      { fileName: 'adam', strongsId: 'H0120', dStrongIds: ['H0120H'] },
      { fileName: 'human', strongsId: 'H0582', dStrongIds: ['H0582'] },
    ]);
    expect(Object.fromEntries(keys)).toEqual({ man: 'H0120/H0120G', adam: 'H0120/H0120H', human: 'H0582' });
  });

  it('reports the links lost when adam left the "man" pages, and the renames, but not a rename alone', () => {
    // Before: adam (H0120) was "man", with "Adam" its other page; enosh (H0582) was "human" and listed by "man".
    const before = parseLinkMap(formatLinkMap([
      { key: 'H0120/H0120G', page: 'man', links: ['H0120/H0120H', 'H0582', 'H0376'] },
      { key: 'H0120/H0120H', page: 'adam', links: ['H0120/H0120G'] },
      { key: 'H0582', page: 'human', links: ['H0120/H0120G'] },
      { key: 'H0376', page: 'man_2', links: ['H0120/H0120G'] },
    ]));
    // After: the two H0120 pages are one, "human"; enosh is "person" and no longer linked with it.
    const after = parseLinkMap(formatLinkMap([
      { key: 'H0120', page: 'human', links: ['H0376'] },
      { key: 'H0582', page: 'person', links: [] },
      { key: 'H0376', page: 'man', links: ['H0120'] },
    ]));
    const changes = compareLinkMaps(before, after);
    expect(changes.lost).toEqual([
      { key: 'H0120', page: 'human', lost: [{ key: 'H0582', page: 'person' }] },
      { key: 'H0582', page: 'person', lost: [{ key: 'H0120', page: 'human' }] },
    ]);
    expect(changes.gone).toEqual([]);
    expect(changes.renamed).toEqual([
      { key: 'H0120/H0120G', from: 'man', to: 'human' },
      { key: 'H0120/H0120H', from: 'adam', to: 'human' },
      { key: 'H0376', from: 'man_2', to: 'man' },
      { key: 'H0582', from: 'human', to: 'person' },
    ]);
    expect(describeLinkChanges(changes)).toContain('human (H0120) no longer links to person (H0582)');
  });

  it('says nothing when only the order of links changed', () => {
    const map = formatLinkMap([{ key: 'G0444', page: 'person_3', links: ['H0582', 'G0435'] }]);
    const same = formatLinkMap([{ key: 'G0444', page: 'person_3', links: ['G0435', 'H0582'] }]);
    expect(map).toBe(same);
    expect(describeLinkChanges(compareLinkMaps(parseLinkMap(map), parseLinkMap(same)))).toBe('');
  });

  it('adds the English word to the key where pages of one number cover the same lettered numbers', () => {
    const keys = pageKeys([
      { fileName: 'and_3', strongsId: 'G2532', dStrongIds: ['G2532'], wordKey: 'and' },
      { fileName: 'there_7', strongsId: 'G2532', dStrongIds: ['G2532'], wordKey: 'there' },
      { fileName: 'man', strongsId: 'H0120', dStrongIds: ['H0120G'], wordKey: 'man' },
      { fileName: 'adam', strongsId: 'H0120', dStrongIds: ['H0120H'], wordKey: 'adam' },
    ]);
    expect(Object.fromEntries(keys)).toEqual({ and_3: 'G2532/G2532/and', there_7: 'G2532/G2532/there', man: 'H0120/H0120G', adam: 'H0120/H0120H' });
  });

  it('finds links that go only one way', () => {
    const map = parseLinkMap(formatLinkMap([
      { key: 'H0120', page: 'human', links: ['H0582', 'G0444'] },
      { key: 'H0582', page: 'person', links: ['H0120'] },
    ]));
    expect(findOneWayLinks(map)).toEqual(['human (H0120) links to G0444, which has no page']);
    map.set('G0444', { page: 'person_3', links: new Set() });
    expect(findOneWayLinks(map)).toEqual(['human (H0120) links to person_3 (G0444), which does not link back']);
  });

  it('has only links that go both ways in the checked-in map', () => {
    const map = parseLinkMap(fs.readFileSync('word-pages/links.tsv', 'utf8'));
    expect(map.size).toBeGreaterThan(10_000);
    expect(findOneWayLinks(map)).toEqual([]);
  });
});
