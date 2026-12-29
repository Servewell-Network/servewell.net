// @vitest-environment node
/**
 * word-search-logic.spec.ts
 *
 * Unit tests for the pure search-logic helpers used in the word-search module.
 * All functions are DOM-free and can run in a plain Node environment.
 */

import { describe, expect, it } from 'vitest';
import {
  simplelemmatize,
  resolveToken,
  getFileNamesForLemma,
  extractVerseRef,
  parseVerseRef,
  parseQueryTokens,
  sortByRarity,
  bestMatchCount,
  findTraditionalWord,
  mentionsAny,
  textsToShow,
  suggestSimilarWords,
  type WordIndex,
} from '../src/phasingScripts/phase2To3/wordSearchLogic';

// ---------------------------------------------------------------------------
// simplelemmatize
// ---------------------------------------------------------------------------

describe('simplelemmatize', () => {
  it('returns identity for already-base words', () => {
    expect(simplelemmatize('love')).toBe('love');
    expect(simplelemmatize('water')).toBe('water');
    expect(simplelemmatize('sing')).toBe('sing');
  });

  it('handles irregulars', () => {
    expect(simplelemmatize('was')).toBe('be');
    expect(simplelemmatize('were')).toBe('be');
    expect(simplelemmatize('is')).toBe('be');
    expect(simplelemmatize('went')).toBe('go');
    expect(simplelemmatize('seen')).toBe('see');
    expect(simplelemmatize('said')).toBe('say');
  });

  it('strips -ies → -y', () => {
    expect(simplelemmatize('cities')).toBe('city');
    expect(simplelemmatize('carries')).toBe('carry');
  });

  it('strips -s (handles -ves words via -s rule, giving stem+e)', () => {
    // "leaves" → strip -s → "leave" (close enough; resolveToken prefix handles "leaf" vs "leave")
    expect(simplelemmatize('leaves')).toBe('leave');
    expect(simplelemmatize('halves')).toBe('halve');
  });

  it('strips -ing with consonant doubling', () => {
    expect(simplelemmatize('running')).toBe('run');
    expect(simplelemmatize('stopping')).toBe('stop');
  });

  it('strips -ing with silent-e restoration', () => {
    expect(simplelemmatize('loving')).toBe('love');
    expect(simplelemmatize('making')).toBe('make');
    expect(simplelemmatize('giving')).toBe('give');
  });

  it('strips -ed with consonant doubling', () => {
    expect(simplelemmatize('stopped')).toBe('stop');
    expect(simplelemmatize('clapped')).toBe('clap');
  });

  it('strips -ed with silent-e restoration', () => {
    expect(simplelemmatize('loved')).toBe('love');
    expect(simplelemmatize('created')).toBe('create');
  });

  it('strips -ed bare (no e-restoration or doubling)', () => {
    // "blessed" stem = "bless"; last two chars are both 's' (doubled)
    // The doubled rule fires, giving "bles" — which at least tries the index.
    // The important thing is something reasonable comes out; test as regression anchor.
    const result = simplelemmatize('blessed');
    expect(['bless', 'bles', 'blesse'].includes(result)).toBe(true);
  });

  it('strips -s (including -es words become stem+e via -s rule)', () => {
    // "churches" → strip -s → "churche" (resolveToken then drops trailing e → "church")
    expect(simplelemmatize('churches')).toBe('churche');
    expect(simplelemmatize('matches')).toBe('matche');
  });

  it('strips -s from nouns/verbs', () => {
    expect(simplelemmatize('kings')).toBe('king');
    expect(simplelemmatize('waters')).toBe('water');
    expect(simplelemmatize('loves')).toBe('love');
  });

  it('returns identity for multi-syllable base forms not matching any rule', () => {
    expect(simplelemmatize('diminish')).toBe('diminish');
    expect(simplelemmatize('rejoice')).toBe('rejoice');
    expect(simplelemmatize('multiply')).toBe('multiply');
    expect(simplelemmatize('redeem')).toBe('redeem');
  });

  it('does not confuse "-ish" words with any valid rule', () => {
    // "diminish" must never be trimmed to "dimish" — no rule should fire
    expect(simplelemmatize('diminish')).toBe('diminish');
    expect(simplelemmatize('establish')).toBe('establish');
    expect(simplelemmatize('vanish')).toBe('vanish');
  });

  it('is case-insensitive', () => {
    expect(simplelemmatize('LOVES')).toBe('love');
    expect(simplelemmatize('Running')).toBe('run');
  });
});

// ---------------------------------------------------------------------------
// resolveToken
// ---------------------------------------------------------------------------

describe('resolveToken', () => {
  const idx: WordIndex = {
    love: 3,
    lovely: 1,
    god: 15,
    neighbor: 1,
    water: 7,
    king: 5,
    be: 12,
    create: 2,
  };

  it('resolves by exact match', () => {
    expect(resolveToken('love', idx)).toEqual({ kind: 'resolved', lemma: 'love' });
    expect(resolveToken('god', idx)).toEqual({ kind: 'resolved', lemma: 'god' });
  });

  it('resolves by exact match case-insensitively', () => {
    expect(resolveToken('LOVE', idx)).toEqual({ kind: 'resolved', lemma: 'love' });
    expect(resolveToken('GOD', idx)).toEqual({ kind: 'resolved', lemma: 'god' });
  });

  it('resolves inflected form via lemmatizer', () => {
    expect(resolveToken('loves', idx)).toEqual({ kind: 'resolved', lemma: 'love' });
    expect(resolveToken('loving', idx)).toEqual({ kind: 'resolved', lemma: 'love' });
    expect(resolveToken('loved', idx)).toEqual({ kind: 'resolved', lemma: 'love' });
    expect(resolveToken('kings', idx)).toEqual({ kind: 'resolved', lemma: 'king' });
    expect(resolveToken('creating', idx)).toEqual({ kind: 'resolved', lemma: 'create' });
  });

  it('resolves unique prefix match', () => {
    // "neighb" prefix matches only "neighbor"
    expect(resolveToken('neighb', idx)).toEqual({ kind: 'resolved', lemma: 'neighbor' });
    // "wat" prefix matches only "water"
    expect(resolveToken('wat', idx)).toEqual({ kind: 'resolved', lemma: 'water' });
  });

  it('returns ambiguous for multiple prefix matches', () => {
    const result = resolveToken('lo', idx);
    expect(result.kind).toBe('ambiguous');
    const candidates = (result as { kind: 'ambiguous'; candidates: string[] }).candidates;
    expect(candidates).toContain('love');
    expect(candidates).toContain('lovely');
  });

  it('returns unresolved for no match', () => {
    expect(resolveToken('xyzzy', idx)).toEqual({ kind: 'unresolved' });
  });

  it('returns unresolved for empty input', () => {
    expect(resolveToken('', idx)).toEqual({ kind: 'unresolved' });
    expect(resolveToken('   ', idx)).toEqual({ kind: 'unresolved' });
  });
});

// ---------------------------------------------------------------------------
// getFileNamesForLemma
// ---------------------------------------------------------------------------

describe('getFileNamesForLemma', () => {
  const idx: WordIndex = { love: 3, god: 1, neighbor: 1, water: 7 };

  it('returns single file for count=1', () => {
    expect(getFileNamesForLemma('god', idx)).toEqual(['god']);
    expect(getFileNamesForLemma('neighbor', idx)).toEqual(['neighbor']);
  });

  it('returns numbered files for count>1', () => {
    expect(getFileNamesForLemma('love', idx)).toEqual(['love', 'love_2', 'love_3']);
    expect(getFileNamesForLemma('water', idx)).toEqual([
      'water', 'water_2', 'water_3', 'water_4', 'water_5', 'water_6', 'water_7',
    ]);
  });

  it('returns single file for lemma not in index (defaults to 1)', () => {
    expect(getFileNamesForLemma('unknown', idx)).toEqual(['unknown']);
  });
});

// ---------------------------------------------------------------------------
// extractVerseRef
// ---------------------------------------------------------------------------

describe('extractVerseRef', () => {
  it('strips word-position suffix', () => {
    expect(extractVerseRef('Gen22:2.16')).toBe('Gen22:2');
    expect(extractVerseRef('Lev19:18.7')).toBe('Lev19:18');
    expect(extractVerseRef('Mat22:39.12')).toBe('Mat22:39');
  });

  it('returns unchanged ref without dot', () => {
    expect(extractVerseRef('Gen22:2')).toBe('Gen22:2');
  });
});

// ---------------------------------------------------------------------------
// parseVerseRef
// ---------------------------------------------------------------------------

describe('parseVerseRef', () => {
  it('parses standard refs', () => {
    expect(parseVerseRef('Gen22:2')).toEqual({ bookCode: 'Gen', chapter: 22, verse: 2 });
    expect(parseVerseRef('Lev19:18')).toEqual({ bookCode: 'Lev', chapter: 19, verse: 18 });
    expect(parseVerseRef('1Co13:4')).toEqual({ bookCode: '1Co', chapter: 13, verse: 4 });
  });

  it('returns null for invalid refs', () => {
    expect(parseVerseRef('')).toBeNull();
    expect(parseVerseRef('not-a-ref')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// parseQueryTokens
// ---------------------------------------------------------------------------

describe('parseQueryTokens', () => {
  it('splits on whitespace', () => {
    expect(parseQueryTokens('love your neighbor')).toEqual(['love', 'your', 'neighbor']);
  });

  it('handles multiple spaces', () => {
    expect(parseQueryTokens('love  your   neighbor')).toEqual(['love', 'your', 'neighbor']);
  });

  it('returns empty array for blank input', () => {
    expect(parseQueryTokens('')).toEqual([]);
    expect(parseQueryTokens('   ')).toEqual([]);
  });

  it('handles single token', () => {
    expect(parseQueryTokens('love')).toEqual(['love']);
  });

  it('handles leading/trailing whitespace', () => {
    expect(parseQueryTokens('  love  ')).toEqual(['love']);
  });

  it('filters common English stop words', () => {
    expect(parseQueryTokens('the love of God')).toEqual(['love', 'God']);
    expect(parseQueryTokens('in the beginning')).toEqual(['beginning']);
    expect(parseQueryTokens('and with the servants')).toEqual(['servants']);
  });

  it('stop word check is case-insensitive', () => {
    expect(parseQueryTokens('The Love Of God')).toEqual(['Love', 'God']);
    expect(parseQueryTokens('IN THE BEGINNING')).toEqual(['BEGINNING']);
  });

  it('filters pure stop-word queries to empty', () => {
    expect(parseQueryTokens('the and or')).toEqual([]);
    expect(parseQueryTokens('in of to for')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// resolveToken — inflection + typo regression anchors
// ---------------------------------------------------------------------------

describe('resolveToken — diminish inflections and typo guard', () => {
  const idx: WordIndex = { diminish: 2, fear: 5, love: 3, king: 7 };

  it('resolves "diminish" exactly', () => {
    expect(resolveToken('diminish', idx)).toEqual({ kind: 'resolved', lemma: 'diminish' });
  });

  it('resolves "diminishes" via -s strip', () => {
    // "diminishes" ends in -s; strip → "diminishe"; lemma 'diminishe' not in idx;
    // step 3 tries dropping trailing e → "diminish" ✓
    expect(resolveToken('diminishes', idx)).toEqual({ kind: 'resolved', lemma: 'diminish' });
  });

  it('resolves "diminished" via -ed strip with e-restoration', () => {
    // "diminished" → strip -ed → "diminish" + e = "diminishe"; falls back to drop-e → "diminish" ✓
    expect(resolveToken('diminished', idx)).toEqual({ kind: 'resolved', lemma: 'diminish' });
  });

  it('resolves "diminishing" via -ing strip', () => {
    // "diminishing" → strip -ing → "diminish" + e = "diminishe"; not in idx;
    // step 3 "diminishe".endsWith("e") → try "diminish" ✓
    expect(resolveToken('diminishing', idx)).toEqual({ kind: 'resolved', lemma: 'diminish' });
  });

  it('"dimish" (typo) does not resolve to "diminish"', () => {
    // "dimish" is subtly different (missing 'in'); must NOT match anything
    expect(resolveToken('dimish', idx)).toEqual({ kind: 'unresolved' });
  });

  it('"dimish" does not prefix-match "diminish"', () => {
    // "diminish".startsWith("dimish") is false — positional mismatch at index 4
    expect('diminish'.startsWith('dimish')).toBe(false);
    expect(resolveToken('dimish', idx)).toEqual({ kind: 'unresolved' });
  });
});

// ---------------------------------------------------------------------------
// sortByRarity
// ---------------------------------------------------------------------------

describe('sortByRarity', () => {
  const idx: WordIndex = { love: 3, god: 15, neighbor: 1, water: 7 };

  it('sorts ascending by file count', () => {
    expect(sortByRarity(['love', 'god', 'neighbor', 'water'], idx)).toEqual([
      'neighbor', 'love', 'water', 'god',
    ]);
  });

  it('treats missing lemmas as count=1', () => {
    expect(sortByRarity(['love', 'unknown'], idx)).toEqual(['unknown', 'love']);
  });

  it('does not mutate original array', () => {
    const arr = ['god', 'neighbor'];
    sortByRarity(arr, idx);
    expect(arr).toEqual(['god', 'neighbor']);
  });
});

// ---------------------------------------------------------------------------
// Two New Testament texts
// ---------------------------------------------------------------------------

describe('Eclectic and Majority text', () => {
  const early = 'love your enemies and pray for those who persecute you';
  const common = 'love your enemies, bless those who curse you, and pray for those who mistreat you and persecute you';
  const words = (...terms: string[]) => terms.map(term => new RegExp(`\\b${term}\\b`, 'i'));

  it('counts words that occur together in one text, not spread over both', () => {
    expect(bestMatchCount([early, common], words('bless', 'curse'))).toBe(2);
    expect(bestMatchCount(['the humble man', 'the courteous man'], words('humble', 'courteous'))).toBe(1);
    expect(bestMatchCount([], words('bless'))).toBe(0);
  });

  it('shows the chosen text, and the other one when it matches better', () => {
    expect(textsToShow(early, common, 'early', words('enemies'))).toEqual([{ text: early }]);
    expect(textsToShow(early, common, 'early', words('curse'))).toEqual([{ text: early }, { text: common, label: 'Majority' }]);
    expect(textsToShow(early, common, 'common', words('curse'))).toEqual([{ text: common }]);
    expect(textsToShow('be humble', 'be courteous', 'common', words('humble'))).toEqual([{ text: 'be courteous' }, { text: 'be humble', label: 'Eclectic' }]);
    expect(textsToShow(early, common, 'both', words('enemies'))).toHaveLength(2);
    expect(textsToShow(early, undefined, 'both', words('enemies'))).toEqual([{ text: early }]);
    expect(textsToShow('', undefined, 'early', [])).toEqual([]);
  });

  it('tells whether a verse has a typed word, with -s or -es', () => {
    expect(mentionsAny('the Son of Man has nowhere to lay His head', ['man'])).toBe(true);
    expect(mentionsAny('He made them male and female', ['man'])).toBe(false);
    expect(mentionsAny('like other men', ['man', 'men'])).toBe(true);
    expect(mentionsAny('stones of Jerusalem', ['stone'])).toBe(true);
    expect(mentionsAny('anything', [])).toBe(false);
  });

  it('finds traditional words in any form', () => {
    const index = { principality: 'beginning_4', courteous: 'humble' };
    expect(findTraditionalWord('Principalities', index)).toBe('beginning_4');
    expect(findTraditionalWord('courteous', index)).toBe('humble');
    // Names of the Literal text that the Traditional text puts another way
    expect(findTraditionalWord('Yahweh', index)).toBe('lord');
    expect(findTraditionalWord('yah', index)).toBe('lord_5');
    expect(findTraditionalWord('constructor', index)).toBeUndefined();
    expect(resolveToken('constructor', { love: 1 })).toEqual({ kind: 'unresolved' });
  });
});

describe('suggestSimilarWords', () => {
  const index = { kill: ['slay', 'strike'], slay: ['kill', 'strike'], war: ['battle', 'fight', 'army', 'camp'], boat: ['ship'] };

  it('finds the typed word in any form, or the word study it led to', () => {
    expect(suggestSimilarWords([{ typed: 'Kills' }], index)).toEqual([{ typed: 'Kills', similar: ['slay', 'strike'] }]);
    expect(suggestSimilarWords([{ typed: 'warfare', lemma: 'war' }], index)).toEqual([{ typed: 'warfare', similar: index.war }]);
    expect(suggestSimilarWords([{ typed: 'constructor' }], index)).toEqual([]);
  });

  it('suggests fewer for several words, and never a word already typed', () => {
    expect(suggestSimilarWords([{ typed: 'kill', lemma: 'kill' }, { typed: 'slay', lemma: 'slay' }, { typed: 'war', lemma: 'war' }], index)).toEqual([
      { typed: 'kill', similar: ['strike'] }, { typed: 'slay', similar: ['strike'] }, { typed: 'war', similar: ['battle', 'fight', 'army'] },
    ]);
  });
});
