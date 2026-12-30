/**
 * wordSearchLogic.ts
 *
 * Pure, DOM-free logic functions for the word search feature.
 * Extracted so they can be unit-tested in a Node environment.
 */

import type { NtText } from './createNtTextSetting';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** _word_index.json: { "<lemma>": <fileCount> }. All lemmas present (1 = single file). */
export type WordIndex = Record<string, number>;

export type TokenResolution =
  | { kind: 'resolved'; lemma: string }
  | { kind: 'ambiguous'; candidates: string[] }
  | { kind: 'unresolved' };

// ---------------------------------------------------------------------------
// Simple English lemmatizer
// ---------------------------------------------------------------------------

const IRREGULARS: Record<string, string> = {
  was: 'be', is: 'be', am: 'be', are: 'be', were: 'be', been: 'be',
  went: 'go', gone: 'go', goes: 'go',
  had: 'have', has: 'have', having: 'have',
  did: 'do', does: 'do', done: 'do', doing: 'do',
  said: 'say', says: 'say', saying: 'say',
  gave: 'give', given: 'give', gives: 'give', giving: 'give',
  took: 'take', taken: 'take', takes: 'take',
  came: 'come', comes: 'come', coming: 'come',
  ran: 'run', runs: 'run', running: 'run',
  saw: 'see', seen: 'see', sees: 'see', seeing: 'see',
  knew: 'know', known: 'know', knows: 'know', knowing: 'know',
  thought: 'think', thinks: 'think', thinking: 'think',
};

/**
 * Strip common English inflections to produce a canonical base form.
 * Not a full morphological analyser; good enough to map inflected queries to
 * word-index keys (which are already root-translation forms).
 * Returns the original word if no rule fires.
 *
 * NOTE: This intentionally does NOT need to match wink-lemmatizer, which is
 * used by generateWordStudyJson.ts to derive R2 file names. The two are
 * decoupled by design: resolveToken() in this file handles the gap via
 * exact-key lookup → lemmatize → prefix matching, so a user query like
 * "running" still finds the correct file even if simplelemmatize produces a
 * slightly different stem than wink would. Replacing simplelemmatize with
 * wink here would require ~1,565 R2 file renames (9% of all files) for no
 * user-visible benefit.
 */
export function simplelemmatize(word: string): string {
  const w = word.toLowerCase().trim();
  if (!w) return w;

  if (Object.hasOwn(IRREGULARS, w)) return IRREGULARS[w];

  const n = w.length;

  // -ies → -y  (cities → city, carries → carry)
  if (n > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';

  // -ing: consonant doubling or silent-e drop
  if (n > 5 && w.endsWith('ing')) {
    const stem = w.slice(0, -3);
    // doubled consonant: running → runn → run
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      return stem.slice(0, -1);
    }
    // silent-e was dropped: loving → lov → love
    return stem + 'e';
  }

  // -ed: consonant doubling or silent-e drop
  if (n > 4 && w.endsWith('ed')) {
    const stem = w.slice(0, -2);
    // doubled: stopped → stopp → stop
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      return stem.slice(0, -1);
    }
    // e-drop: loved → lov → love
    return stem + 'e';
  }

  // -s: general strip (loves → love, kings → king, churches → churche)
  // Note: -es words like "churches" become "churche"; resolveToken handles
  // the further step of dropping the trailing 'e' to find "church".
  if (n > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);

  return w;
}

// ---------------------------------------------------------------------------
// Token resolution
// ---------------------------------------------------------------------------

/**
 * Given a single query token, resolve it to a word-index lemma (or ambiguous
 * candidates, or unresolved).
 *
 * Resolution order:
 *   1. Exact match in index
 *   2. Lemmatize → check index; for -ing words also try the bare stem
 *   3. Prefix match → single result = resolved; multiple = ambiguous
 */
export function resolveToken(token: string, idx: WordIndex): TokenResolution {
  const lower = token.toLowerCase().trim();
  if (!lower) return { kind: 'unresolved' };

  // 1. Exact
  if (Object.hasOwn(idx, lower)) return { kind: 'resolved', lemma: lower };

  // 2. Lemmatize
  const lem = simplelemmatize(lower);
  if (lem !== lower && Object.hasOwn(idx, lem)) return { kind: 'resolved', lemma: lem };

  // 3. Additional simple fallbacks
  // If the lemmatizer produced a word ending in 'e' that's not in the index,
  // try dropping the trailing 'e' (handles "churche" → "church", "reade" → "read")
  if (lem !== lower && lem.endsWith('e') && lem.length > 2) {
    const noE = lem.slice(0, -1);
    if (Object.hasOwn(idx, noE)) return { kind: 'resolved', lemma: noE };
  }
  // For -ing: also try the bare stem without e-restoration
  // (e.g. "reading" → simplelemmatize → "reade" → not found → try "read")
  if (lower.endsWith('ing') && lower.length > 5) {
    const bareStem = lower.slice(0, -3);
    if (Object.hasOwn(idx, bareStem)) return { kind: 'resolved', lemma: bareStem };
  }

  // 4. Prefix match
  const MAX_CANDIDATES = 40;
  const candidates: string[] = [];
  for (const k of Object.keys(idx)) {
    if (k.startsWith(lower)) {
      candidates.push(k);
      if (candidates.length >= MAX_CANDIDATES) break;
    }
  }
  if (candidates.length === 1) return { kind: 'resolved', lemma: candidates[0] };
  if (candidates.length > 1) return { kind: 'ambiguous', candidates };

  return { kind: 'unresolved' };
}

/**
 * Names that the word index doesn't have, because its words are the Traditional text's: the Literal text says YAHWEH
 * where the Traditional says LORD. Each is the word study page it is on.
 */
const NAME_PAGES: Record<string, string> = { yahweh: 'lord', jehovah: 'lord', yah: 'lord_5' };

/**
 * Whether a verse's Traditional text has one of these words, alone or with -s or -es ("man", "men" as typed).
 * A related word study page counts for a search of more words only in such verses: "son of man" finds the verses where
 * anthropos (the page person_3, which the page man lists) is translated "Man".
 */
export function mentionsAny(trad: string, words: readonly string[]): boolean {
  const escaped = [...new Set(words.filter(Boolean))].map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return escaped.length > 0 && new RegExp(`\\b(?:${escaped.join('|')})(?:e?s)?\\b`, 'i').test(trad);
}

/** Look up a typed word in the traditional word index, as typed or in its base form ("principalities"). */
export function findTraditionalWord(token: string, tradIndex: Record<string, string>): string | undefined {
  const lower = token.toLowerCase();
  if (Object.hasOwn(NAME_PAGES, lower)) return NAME_PAGES[lower];
  const base = simplelemmatize(lower);
  return [lower, base, base.replace(/e$/, '')].map(key => (Object.hasOwn(tradIndex, key) ? tradIndex[key] : undefined)).find(Boolean);
}

// ---------------------------------------------------------------------------
// Verse texts (the New Testament can have two: Eclectic, and Majority where it differs)
// ---------------------------------------------------------------------------

/** The most patterns found together in any one of the texts of a verse. */
export function bestMatchCount(texts: readonly string[], patterns: readonly RegExp[]): number {
  return Math.max(0, ...texts.map(text => patterns.filter(pattern => pattern.test(text)).length));
}

export interface SimilarWords { typed: string; similar: string[] }

/**
 * Similar words for the typed words, to suggest under the search box. `words` pairs each typed word with the word
 * study it was resolved to, if any; the typed form is tried first ("dimly" before "darken").
 */
export function suggestSimilarWords(words: readonly { typed: string; lemma?: string }[], index: Record<string, string[]>): SimilarWords[] {
  const typed = new Set(words.flatMap(word => [word.typed.toLowerCase(), word.lemma ?? '']));
  const found = words.flatMap(({ typed: token, lemma }) => {
    const lower = token.toLowerCase();
    const base = simplelemmatize(lower);
    const key = [lower, base, base.replace(/e$/, ''), lemma ?? ''].find(form => Object.hasOwn(index, form));
    const similar = key === undefined ? [] : index[key].filter(word => !typed.has(word));
    return similar.length ? [{ typed: token, similar }] : [];
  });
  // With several words there is room for only a few suggestions each.
  return found.length > 1 ? found.slice(0, 3).map(entry => ({ ...entry, similar: entry.similar.slice(0, 3) })) : found;
}

export interface ShownText { text: string; label?: 'Majority' | 'Eclectic' }

/**
 * Which texts of a verse to show under a search result: the one the reader chose, and the other one, labeled, if
 * the reader chose both or if it has more of the typed words.
 */
export function textsToShow(early: string, common: string | undefined, choice: NtText, patterns: readonly RegExp[]): ShownText[] {
  if (!common || common === early) return early ? [{ text: early }] : [];
  if (!early) return [{ text: common, label: choice === 'common' ? undefined : 'Majority' }];
  const [first, second]: ShownText[] = choice === 'common'
    ? [{ text: common }, { text: early, label: 'Eclectic' }]
    : [{ text: early }, { text: common, label: 'Majority' }];
  const more = bestMatchCount([second.text], patterns) > bestMatchCount([first.text], patterns);
  return choice === 'both' || more ? [first, second] : [first];
}

// ---------------------------------------------------------------------------
// File name helpers
// ---------------------------------------------------------------------------

/**
 * Return the list of non-overflow file names for a given lemma.
 * A lemma with count N has files: lemma, lemma_2, lemma_3, ... lemma_N
 */
export function getFileNamesForLemma(lemma: string, idx: WordIndex): string[] {
  const count = idx[lemma] ?? 1;
  if (count <= 1) return [lemma];
  return [lemma, ...Array.from({ length: count - 1 }, (_, i) => `${lemma}_${i + 2}`)];
}

// ---------------------------------------------------------------------------
// Ref helpers
// ---------------------------------------------------------------------------

/**
 * Strip the word-position suffix from a full instance ref.
 * "Gen22:2.16" → "Gen22:2"
 */
export function extractVerseRef(ref: string): string {
  const dot = ref.lastIndexOf('.');
  return dot !== -1 ? ref.slice(0, dot) : ref;
}

/**
 * Parse a verse ref into a book code, chapter, and verse number.
 * Returns null if the ref doesn't match the expected pattern.
 */
export function parseVerseRef(ref: string): { bookCode: string; chapter: number; verse: number } | null {
  const m = ref.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  if (!m) return null;
  return { bookCode: m[1], chapter: parseInt(m[2], 10), verse: parseInt(m[3], 10) };
}

// ---------------------------------------------------------------------------
// Query parsing
// ---------------------------------------------------------------------------

/**
 * If `token` is a pure integer (digits only, with optional commas), return the
 * canonical comma-grouped form so it matches traditional verse text numerals.
 * e.g. `'180000'` or `'180,000'` → `'180,000'`.
 * Returns `null` if the token is not a recognisable integer.
 */
export function canonicalNumericForm(token: string): string | null {
  const stripped = token.replace(/,/g, '');
  if (!/^\d+$/.test(stripped)) return null;
  const n = parseInt(stripped, 10);
  if (!Number.isFinite(n) || n < 0) return null;
  return stripped.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Split a raw query string into tokens (non-empty whitespace-delimited pieces).
 * Returns [] for empty/whitespace-only input.
 */
// Common English function words that are not indexed and should be silently
// dropped from search queries so users can write natural phrases like
// "stones in Jerusalem" or "the word of God".
const STOP_WORDS = new Set([
  'a', 'an', 'the',
  'in', 'of', 'to', 'at', 'by', 'on', 'up', 'as', 'or', 'is',
  'for', 'and', 'but', 'not', 'nor', 'yet', 'so',
  'from', 'with', 'into', 'upon', 'over', 'unto', 'also',
]);

// ---------------------------------------------------------------------------
// Number-to-words conversion
// Adapted from https://stackoverflow.com/a/5530230
// ---------------------------------------------------------------------------

const ONES  = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TENS  = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];

function convertTens(n: number): string {
  if (n < 10) return ONES[n];
  if (n < 20) return TEENS[n - 10];
  return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
}

function convertHundreds(n: number): string {
  if (n > 99) return [ONES[Math.floor(n / 100)], 'hundred', convertTens(n % 100)].filter(Boolean).join(' ');
  return convertTens(n);
}

function convertThousands(n: number): string {
  if (n >= 1000) return [convertHundreds(Math.floor(n / 1000)), 'thousand', convertHundreds(n % 1000)].filter(Boolean).join(' ');
  return convertHundreds(n);
}

function convertMillions(n: number): string {
  if (n >= 1_000_000) return [convertMillions(Math.floor(n / 1_000_000)), 'million', convertThousands(n % 1_000_000)].filter(Boolean).join(' ');
  return convertThousands(n);
}

export function numberToWords(n: number): string {
  if (n === 0) return 'zero';
  return convertMillions(n);
}

/**
 * If a query token looks like an integer (digits and optional commas),
 * expand it into its constituent English words so the search can find
 * Literal column entries like "one hundred" / "eighty" / "thousand".
 * Returns null if the token is not a recognisable integer.
 */
function expandNumericToken(token: string): string[] | null {
  const stripped = token.replace(/,/g, '');
  if (!/^\d+$/.test(stripped)) return null;
  const n = parseInt(stripped, 10);
  if (!Number.isFinite(n) || n < 0) return null;
  return numberToWords(n).split(' ').filter(Boolean);
}

export function parseQueryTokens(query: string): string[] {
  const result: string[] = [];
  for (const t of query.split(/\s+/)) {
    if (!t) continue;
    const expanded = expandNumericToken(t);
    if (expanded) {
      result.push(...expanded.filter(w => !STOP_WORDS.has(w)));
    } else if (!STOP_WORDS.has(t.toLowerCase())) {
      result.push(t);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Rarity scoring (file count is a reasonable proxy for instance count)
// ---------------------------------------------------------------------------

/**
 * Given a set of resolved lemmas, return them sorted by ascending file count
 * (fewest files first = likely rarest = best "primary search" candidate).
 */
export function sortByRarity(lemmas: string[], idx: WordIndex): string[] {
  return [...lemmas].sort((a, b) => (idx[a] ?? 1) - (idx[b] ?? 1));
}
