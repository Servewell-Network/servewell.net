// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRootGlossCorrector, parseRootGlossCorrections } from '../src/phasingScripts/phase1To2/rootGlossCorrections';

const tsv = [
  '# comment',
  'strongs\tupstream_value\tcorrected_value\treason\tapproved',
  'H1639\tto dimish\tto diminish\ttypo\t2026-12-14',
].join('\n');

describe('root gloss corrections', () => {
  it('parses rows, skipping comments and header', () => {
    expect(parseRootGlossCorrections(tsv)).toEqual([
      { strongs: 'H1639', upstreamValue: 'to dimish', correctedValue: 'to diminish', reason: 'typo', approved: '2026-12-14' },
    ]);
  });

  it('corrects only when upstream still has the recorded value', () => {
    const corrector = createRootGlossCorrector(parseRootGlossCorrections(tsv));
    expect(corrector.correct('H1639', 'to dimish')).toBe('to diminish');
    expect(corrector.correct('H1639', 'to withdraw')).toBe('to withdraw');
    expect(corrector.correct('H4591', 'to dimish')).toBe('to dimish');
  });

  it('reports corrections that upstream no longer needs', () => {
    const corrector = createRootGlossCorrector(parseRootGlossCorrections(tsv));
    corrector.correct('H1639', 'to diminish');
    expect(corrector.staleCorrections().map(row => row.strongs)).toEqual(['H1639']);
    corrector.correct('H1639', 'to dimish');
    expect(corrector.staleCorrections()).toEqual([]);
  });

  it('rejects malformed rows', () => {
    expect(() => parseRootGlossCorrections('strongs\tupstream_value\tcorrected_value\treason\tapproved\nH1\tx')).toThrow(/line 2/);
  });
});
