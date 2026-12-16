// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { countChoices, mergeChoices, plainWords } from '../src/phasingScripts/canonical/captureWordChoices';
import { definedWords, similarWords, type Choices } from '../src/phasingScripts/generateSimilarWords';

describe('word choices', () => {
  it('counts our words by the original word they translate', () => {
    const counts = new Map<string, [number, number]>();
    countChoices(
      [{ id: 'Gen1:1.1', english: 'SHIP', strongs: 'H0591' }, { id: 'Gen1:1.2', english: '<THE> GREAT SEA', strongs: 'H3220' }],
      [{ kind: 'word', text: 'ships,', morpheme: 'Gen1:1.1', strongs: '' }, { kind: 'Footnotes', text: 'sea', morpheme: '', strongs: 'H3220' }],
      counts,
    );
    expect([...counts]).toEqual([['H0591\tship', [0, 1]], ['H0591\tships', [1, 0]]]);
    expect(plainWords("[the] LORD’s house")).toEqual(['lord', 'house']);
  });

  it('never loses a saved word', () => {
    const saved = [{ strongs: 'H0591', word: 'fleet', traditional: '4', literal: '0' }, { strongs: 'H0591', word: 'ship', traditional: '1', literal: '9' }];
    expect(mergeChoices(saved, new Map([['H0591\tship', [2, 3]]]))).toEqual([saved[0], { strongs: 'H0591', word: 'ship', traditional: '2', literal: '9' }]);
  });
});

describe('similar words', () => {
  const used = (traditional: number, defined = false) => ({ traditional, literal: 0, compared: 0, defined });
  const choices: Choices = new Map([
    ['H0591', new Map([['ship', used(20)], ['boat', used(6)], ['vessel', used(1)]])],
    ['H7778', new Map([['gatekeeper', used(30)], ['porter', used(0, true)]])],
    ['H1419', new Map([['great', used(400)]])],
  ]);

  it('links words for the same original, leaving out single odd renderings', () => {
    expect(similarWords(choices, () => true)).toEqual({ ship: ['boat'], boat: ['ship'], vessel: ['ship', 'boat'], gatekeeper: ['porter'], porter: ['gatekeeper'] });
  });

  it('suggests only words that search knows', () => {
    expect(similarWords(choices, word => word !== 'porter').gatekeeper).toBeUndefined();
  });

  it('reads one-word meanings from the lexicons, but not names', () => {
    expect(definedWords('H4941\tH4941G =\tH4941G\tx\ty\tH:N-M\tjustice: judgement\t: judgement/punishment<br>1) act of deciding')).toEqual({ strongs: 'H4941G', words: ['justice', 'judgement', 'judgement', 'punishment'] });
    expect(definedWords('G0002\tG0002 =\tG0002\tx\ty\tN:N-M-P\tAaron\tAaron')).toBeUndefined();
  });
});
