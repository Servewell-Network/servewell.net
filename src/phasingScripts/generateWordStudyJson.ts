/**
 * generateWordStudyJson.ts
 *
 * Reads all Phase 2 chapter JSON files and emits one JSON file per
 * (lemmatized-English-word, Strongs-ID) pair into reports/tmp/words/.
 *
 * File naming:
 *   light.json   — first Strongs for "light" in Bible order (H0216)
 *   light_2.json — second Strongs for "light" (G5457), etc.
 *
 * Also writes:
 *   _word_index.json    — { "<lemma>": <fileCount> } only for words with >1 file
 *   _strongs_index.json — { "<strongsId>": "<fileName>" } primary file per Strongs
 *
 * Non-canonical forms (e.g. "lights") get redirect stubs:
 *   lights.json — { "_redirect": "light" }
 *
 * For multi-word renderings (e.g. "[THE] LIGHT OF" for H0216), only the
 * first non-grammar-helper word is the primary key for Strongs association.
 * Grammar-helper words (of/the/a/an/and/or) that appear as secondary words
 * in multi-word renderings are not indexed under that Strongs. Standalone
 * grammar-helper renderings like "AND" for H9002 are indexed normally.
 *
 * Run: npm run p2-words
 * Designed for evaluation — NOT committed, NOT deployed.
 */

import fs from 'fs';
import path from 'path';
import { createRequire } from 'node:module';
import type { EnglishInsertion, EnglishWordInfo, MajorityWord } from './phase1To2/phase2Types';
import { majorityVerseText, type VerseText } from './phase2To3/majorityVerseText';
import { loadMeanings } from './wordDefinitions';
import { execFileSync } from 'node:child_process';
import { compareLinkMaps, describeLinkChanges, findOneWayLinks, formatLinkMap, pageKeys, parseLinkMap, type PageLinks } from './wordPageLinks';
const _require = createRequire(import.meta.url);
const winkLemmatizer = _require('wink-lemmatizer') as {
  noun: (w: string) => string;
  verb: (w: string) => string;
  adjective: (w: string) => string;
};

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const ROOT = path.resolve(process.cwd());
const SRC_DIR = path.join(ROOT, 'src/json-Phase2/docs');
const OUT_DIR = path.join(ROOT, 'src/json-Phase2/words');

/** True-total instances above which book-level overflow sub-documents are generated. */
const OVERFLOW_THRESHOLD = 1000;

// ---------------------------------------------------------------------------
// Lexicon transliteration lookup (TBESH / TBESG)
// ---------------------------------------------------------------------------
// Builds a Map<strongsId, transliteration> from the STEPBible brief lexicons.
// These give the canonical lemma (dictionary) form, unlike the per-morpheme
// OriginalMorphemeTransliteration which reflects the specific inflected form
// used in whichever verse is encountered first (e.g. "charin" instead of "charis").
// Fallback: for disambiguated IDs (e.g. H5653G, H0157G) strip the trailing
// uppercase letter(s) or + suffix and try again.
interface LexiconEntry { translit: string; script: string; fromLang?: string; }
const senses = new Map<string, LexiconEntry>(); // by exact sense number
function buildLexiconMap(filePath: string): Map<string, LexiconEntry> {
  const map = new Map<string, LexiconEntry>();
  try {
    const lines = fs.readFileSync(filePath, 'utf8').split('\n');
    for (const line of lines) {
      const cols = line.split('\t');
      if (cols.length < 5) continue;
      const id = cols[0].trim().toUpperCase(); // normalize: TBESH uses H1254a, data uses H1254A
      const script = cols[3].trim();
      const translit = cols[4].trim();
      if (!id || !translit || !/^[HG]\d+/.test(id)) continue;
      // Detect cross-language origin from the dStrong description (col 1).
      // e.g. "G0076 = the Greek of" → fromLang 'Hebrew'
      //      "H0002 = in Aramaic of" → fromLang 'Hebrew'
      let fromLang: string | undefined;
      const desc = cols[1] ?? '';
      if (/the Greek of/i.test(desc)) fromLang = 'Hebrew';
      else if (/in Aramaic of/i.test(desc)) fromLang = 'Hebrew';
      else if (/the Hebrew of/i.test(desc)) fromLang = 'Aramaic';
      const entry = { translit, script, ...(fromLang ? { fromLang } : {}) };
      if (!map.has(id)) map.set(id, entry);
      // The description starts with the exact sense number our text uses, e.g. "H7704M =" on the line for H7704a.
      const sense = desc.match(/^\s*([HG]\d+[A-Z]+)\s*=/)?.[1];
      if (sense && !senses.has(sense)) senses.set(sense, entry);
    }
  } catch { /* file not present — silent, falls back gracefully */ }
  return map;
}
const TSTEP_DIR = path.join(ROOT, 'src/step-Phase1a');
const _tbesh = buildLexiconMap(path.join(TSTEP_DIR, 'TBESH - Translators Brief lexicon of Extended Strongs for Hebrew - STEPBible.org CC BY.txt'));
const _tbesg = buildLexiconMap(path.join(TSTEP_DIR, 'TBESG - Translators Brief lexicon of Extended Strongs for Greek - STEPBible.org CC BY.txt'));

function lexiconEntry(strongsId: string): LexiconEntry | undefined {
  const map = strongsId.startsWith('H') ? _tbesh : _tbesg;
  if (map.has(strongsId)) return map.get(strongsId);
  // Fallback: strip trailing uppercase letter suffix or + content (disambiguated IDs)
  // Some numbers in the text end in a lowercase letter (people who share a name) or a space.
  const base = strongsId.replace(/[A-Za-z\s]+$/, '').replace(/\+.*$/, '');
  return base !== strongsId ? map.get(base) : undefined;
}

/** Map dStrong# (e.g. H7307G, G4151H) to its eStrong# base (H7307, G4151).
 * dStrong adds a trailing uppercase letter suffix to differentiate sub-meanings;
 * stripping it yields the shared eStrong root. Entries without a suffix (e.g.
 * H0003) are already their own eStrong and are returned unchanged.
 */
function toEStrong(strongsId: string): string {
  return strongsId.replace(/[A-Z]+$/, '').replace(/\+.*$/, '');
}

const BOOK_ORDER = [
  'Gen', 'Exo', 'Lev', 'Num', 'Deu',
  'Jos', 'Jdg', 'Rut', '1Sa', '2Sa', '1Ki', '2Ki', '1Ch', '2Ch', 'Ezr', 'Neh', 'Est',
  'Job', 'Psa', 'Pro', 'Ecc', 'Sol',
  'Isa', 'Jer', 'Lam', 'Eze', 'Dan', 'Hos', 'Joe', 'Amo', 'Oba', 'Jon',
  'Mic', 'Nah', 'Hab', 'Zep', 'Hag', 'Zec', 'Mal',
  'Mat', 'Mrk', 'Luk', 'Jhn', 'Act',
  'Rom', '1Co', '2Co', 'Gal', 'Eph', 'Php', 'Col', '1Th', '2Th',
  '1Ti', '2Ti', 'Tit', 'Phm', 'Heb', 'Jas', '1Pe', '2Pe', '1Jn', '2Jn', '3Jn', 'Jud', 'Rev',
  'Unknown',
] as const;

const BOOK_TO_DISPLAY_NAME: Record<string, string> = {
  Gen: 'Genesis', Exo: 'Exodus', Lev: 'Leviticus', Num: 'Numbers', Deu: 'Deuteronomy',
  Jos: 'Joshua', Jdg: 'Judges', Rut: 'Ruth',
  '1Sa': '1 Samuel', '2Sa': '2 Samuel', '1Ki': '1 Kings', '2Ki': '2 Kings',
  '1Ch': '1 Chronicles', '2Ch': '2 Chronicles', Ezr: 'Ezra', Neh: 'Nehemiah', Est: 'Esther',
  Job: 'Job', Psa: 'Psalms', Pro: 'Proverbs', Ecc: 'Ecclesiastes', Sol: 'Song of Solomon',
  Isa: 'Isaiah', Jer: 'Jeremiah', Lam: 'Lamentations', Eze: 'Ezekiel', Dan: 'Daniel',
  Hos: 'Hosea', Joe: 'Joel', Amo: 'Amos', Oba: 'Obadiah', Jon: 'Jonah',
  Mic: 'Micah', Nah: 'Nahum', Hab: 'Habakkuk', Zep: 'Zephaniah', Hag: 'Haggai',
  Zec: 'Zechariah', Mal: 'Malachi',
  Mat: 'Matthew', Mrk: 'Mark', Luk: 'Luke', Jhn: 'John', Act: 'Acts',
  Rom: 'Romans', '1Co': '1 Corinthians', '2Co': '2 Corinthians', Gal: 'Galatians',
  Eph: 'Ephesians', Php: 'Philippians', Col: 'Colossians',
  '1Th': '1 Thessalonians', '2Th': '2 Thessalonians',
  '1Ti': '1 Timothy', '2Ti': '2 Timothy', Tit: 'Titus', Phm: 'Philemon',
  Heb: 'Hebrews', Jas: 'James', '1Pe': '1 Peter', '2Pe': '2 Peter',
  '1Jn': '1 John', '2Jn': '2 John', '3Jn': '3 John', Jud: 'Jude', Rev: 'Revelation',
  Unknown: 'Unknown',
};

/** Normalize alias abbreviations to the primary form used in BOOK_ORDER. */
const BOOK_ABBREV_ALIASES: Record<string, string> = {
  Ezk: 'Eze', Jol: 'Joe', Sng: 'Sol', Nam: 'Nah',
};

function getBook(ref: string): string {
  // Match optional leading digit (for 1Sa, 2Ki, 1Co etc.) then letters only — stops before chapter digit
  const m = ref.match(/^([0-9]?[A-Za-z]+)/);
  if (!m) return 'Unknown';
  const abbrev = m[1];
  return BOOK_ABBREV_ALIASES[abbrev] ?? (abbrev in BOOK_TO_DISPLAY_NAME ? abbrev : 'Unknown');
}

/** Compare two morpheme refs (e.g. "Gen1:2.3") for canonical Bible order. */
function compareRefs(a: string, b: string): number {
  const ma = a.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  const mb = b.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  if (!ma || !mb) return a.localeCompare(b);
  const ia = BOOK_ORDER.indexOf((BOOK_ABBREV_ALIASES[ma[1]] ?? ma[1]) as any);
  const ib = BOOK_ORDER.indexOf((BOOK_ABBREV_ALIASES[mb[1]] ?? mb[1]) as any);
  if (ia !== ib) return ia - ib;
  const ca = parseInt(ma[2]), cb = parseInt(mb[2]);
  if (ca !== cb) return ca - cb;
  return parseInt(ma[3]) - parseInt(mb[3]);
}

/**
 * Words that are secondary/grammatical when appearing alongside content
 * words in a multi-word rendering (e.g. "LIGHT OF", "THE LIGHT").
 * Standalone renderings of these words (e.g. just "AND" for the vav
 * conjunction) are still indexed normally.
 */
const GRAMMAR_HELPERS = new Set(['of', 'the', 'a', 'an', 'and', 'or']);

/**
 * PRIMARY skip-set for root translation key selection.
 * When the first word of a root (after stripping leading "to ") is in this set,
 * skip it and look for the next content word:
 *   "to be able"  → "able"        (copula skip)
 *   "to have mercy" → "mercy"    (light-verb skip)
 *   "to make clear" → "clear"    (light-verb skip)
 *   "to go astray"  → "astray"   (light-verb skip)
 * If ALL words are primary-skip words, fall back to the first word.
 */
const ROOT_FIRST_SKIP_WORDS = new Set([
  // grammar/function words
  ...GRAMMAR_HELPERS,
  // copulas
  'be', 'being', 'been',
  // light verbs — these precede a content word in compound glosses
  'have', 'having',
  'make', 'give', 'bring', 'put', 'take',
  'set', 'go', 'come', 'get', 'do',
  'turn', 'cut', 'break', 'call', 'keep',
]);

/**
 * SECONDARY (particle) skip-set — only applied after a PRIMARY skip word has
 * been consumed. Prevents directional/relational particles from becoming the
 * file key when the actual content word follows:
 *   "to bring forth"    → fallback to "bring" (no content word after particle)
 *   "to come to know"   → "know"   (particle "to" skipped)
 *   "to set free"       → "free"   ("free" is NOT in this set, so it is kept)
 *   "to break the neck" → "neck"   ("the" consumed by primary skip)
 */
const ROOT_PARTICLE_SKIP_WORDS = new Set([
  // directional and relational particles
  'out', 'off', 'up', 'down', 'away', 'forth', 'upon', 'back', 'aside',
  'around', 'before', 'near', 'through', 'over', 'past', 'along', 'about',
  'toward', 'beside', 'in', 'on', 'to', 'for', 'with', 'by', 'from', 'as',
  'into', 'onto', 'among', 'within', 'without', 'together',
  // articles and conjunctions — also skip in phrase-interior position
  // e.g. "to cut off the tail" → "tail" (not "the")
  ...GRAMMAR_HELPERS,
]);

/**
 * Strongs-prefix remaps: when a Strongs ID starts with one of these prefixes,
 * override the derived word key. Applied before EnglishRootTranslation parsing.
 *   H0935* (בּוֹא to enter/come in) → "enter"
 *   H3318* (יָצָא to go out/emerge) → "emerge"
 */
const STRONGS_PREFIX_REMAP: Record<string, string> = {
  'H0935': 'enter',
  'H3318': 'emerge',
};

/**
 * Strongs exact remaps: for specific IDs where the lemmatizer produces the
 * wrong result or where a proper-noun/pronoun needs a stable canonical key.
 * These bypass getPrimaryRootKey and lemmatization entirely.
 */
const STRONGS_EXACT_REMAP: Record<string, string> = {
  // "saw" (tool/action) — wink verb("saw") → "see" (treats as past tense)
  'G4249': 'saw',  // πρίζω "to saw in two"
  'H7787': 'saw',  // שׂוּר "to saw/sever"
  // "wound" (injury) — wink verb("wound") → "wind" (treats as past tense)
  'H6481': 'wound', // פָּצַע "to wound"
  'H8428': 'wound', // תָּחָה "to wound"
  'G5135': 'wound', // τραυματίζω "to wound"
  // "found" (establish) — wink verb("found") → "find" (treats as past tense)
  'H3245': 'found', // יָסַד "to found/establish"
  'G2311': 'found', // θεμελιόω "to lay a foundation"
  // "left" (direction) — wink verb("left") → "leave" (treats as past tense)
  'H8041': 'left',  // שָׂמֹאל "to go left"
  // Greek first-person pronoun: falls back to rendering ("ME", "FROM ME", etc.)
  // and scatters into preposition files without an explicit remap.
  'G1473': 'me',    // ἐγώ "I/me"
  'G3165': 'me',    // short enclitic form of G1473
  // Proper noun: "Media" (the empire) lemmatizes as plural of "medium"
  'H4076H': 'media', // מָדִי (Mede/Media) — suffix form
  'H4074H': 'media', // מָדַי (Media) — suffix form
};

/**
 * Word-level cross-references added to _meta.crossRefs of the first sibling
 * file for a lemma. Used by the front-end search to find semantically related
 * files that are NOT siblings (different English words, same domain).
 * Format: { lemmaKey: [relatedLemmaKey, ...] }
 */
const WORD_CROSS_REFS: Record<string, string[]> = {
  'come':   ['enter', 'emerge'],
  'go':     ['enter', 'emerge'],
  'out':    ['emerge', 'enter'],
  'in':     ['enter', 'emerge'],
  'near':   ['bring'],
  'bring':  ['near'],
};

/**
 * Pages listed as related to each other that search does not broaden with: a search counts the related page's verses
 * only where the Traditional text has the searched word. adam (human) and enosh, enash and anthropos (person) were
 * one group before their Literal translations were told apart.
 */
const RELATED_PAGES: Record<string, string[]> = {
  'human':  ['person'],
  'person': ['human'],
};

// ---------------------------------------------------------------------------
// Inline types (mirrors phase2Types.ts)
// ---------------------------------------------------------------------------
interface Morpheme {
  MorphemeId?: string;
  OriginalMorphemeScript: string;
  OriginalMorphemeTransliteration?: string;
  OriginalLexemeScript?: string;
  OriginalRootScript?: string;
  OriginalRootStrongsID: string;
  EnglishMorphemeWithPunctuationInOriginalOrder: string;
  OriginalMorphemeGrammarCode?: string;  // e.g. "Vqw3ms", "HNcsm"
  OriginalMorphemeGrammar?: string;       // e.g. "Verb : Qal, Wayyiqtol, 3ms"
  OriginalMorphemeGrammarFunction?: string;
  OriginalLanguage?: string;
  EnglishRootTranslation?: string;
  IsPunctuation?: boolean;
}


interface Snippet {
  SnippetId?: string;
  MajorityStart?: MajorityWord[];
  SnippetNumber: number;
  OriginalMorphemes: Morpheme[];
  EnglishHeadingsAndWords: (EnglishWordInfo | EnglishInsertion)[];
}

interface Chapter {
  DocOrBookAbbreviation: string;
  ChapterNumber: number;
  SnippetsAndExplanations: Snippet[];
}

// ---------------------------------------------------------------------------
// Accumulator types
// ---------------------------------------------------------------------------
// tc: positions (in trad split on spaces) of words capitalized only out of reverence; see reverentCapitalsText.ts.
interface InstanceEntry { ref: string; lit: string; trad: string; tc?: number[]; litTargetOccurrence?: number; }
interface TranslationAcc {
  /** Instances grouped by Bible book (canonical abbreviation). */
  instancesByBook: Map<string, InstanceEntry[]>;
}
interface SlotAcc {
  grammarCode: string;  // e.g. "Vqw3ms"
  grammarFull: string;  // e.g. "Verb : Qal, Wayyiqtol, 3ms"
  grammarFn: string;    // e.g. "Verb"
  translations: Map<string, TranslationAcc>; // normalizedRendering → instances
}
interface WordFileAcc {
  wordKey: string;      // canonical lemma
  strongsId: string;    // eStrong ID (e.g. H7307) — organizational grouping key
  dStrongIds: Map<string, number>; // all contributing dStrong IDs (e.g. H7307G, H7307H) and how often each occurs
  lemmaScript: string;  // original-script lemma form
  lang: string;
  rootTranslation?: string;
  transliteration?: string;
  slots: Map<string, SlotAcc>; // grammarCode → SlotAcc
}

// ---------------------------------------------------------------------------
// File-assignment state
// ---------------------------------------------------------------------------
// lemma → ordered list of strongsIds (index 0 = "lemma.json", 1 = "lemma_2.json", ...)
const lemmaToStrongsIds = new Map<string, string[]>();
// `${lemma}::${strongsId}` → file base name
const assignedFileNames = new Map<string, string>();
// strongsId → file base name (set on first encounter in Bible order)
const strongsToFile = new Map<string, string>();

function makeFileKey(lemma: string, strongsId: string): string {
  return `${lemma}::${strongsId}`;
}

function assignFile(lemma: string, strongsId: string): string {
  const key = makeFileKey(lemma, strongsId);
  const existing = assignedFileNames.get(key);
  if (existing !== undefined) return existing;

  const list = lemmaToStrongsIds.get(lemma) ?? [];
  const n = list.length;
  const name = n === 0 ? lemma : `${lemma}_${n + 1}`;
  list.push(strongsId);
  lemmaToStrongsIds.set(lemma, list);
  assignedFileNames.set(key, name);
  return name;
}

// ---------------------------------------------------------------------------
// Per-file data and running counts
// ---------------------------------------------------------------------------
const wordFileData = new Map<string, WordFileAcc>();
const meanings = loadMeanings(path.join(ROOT, 'bible/definitions'));
// `${fileName}::${grammarCode}` → total instances for this grammar slot
const grammarRunningCounts = new Map<string, number>();
// `${fileName}::${grammarCode}::${rendering}` → total instances for this translation
const translationRunningCounts = new Map<string, number>();
// strongsId → list of lemmatized words that should get reverse crossRefs pointing here.
// Populated by getWordKey on first encounter of each Strongs ID.
const pendingReverseKeys = new Map<string, string[]>();
// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function getLemma(m: Morpheme): string {
  return m.OriginalRootScript ?? m.OriginalLexemeScript ?? m.OriginalMorphemeScript;
}

function lemmatizeWord(word: string, grammarFn: string): string {
  const fn = grammarFn.toLowerCase();
  try {
    if (fn.includes('verb')) return winkLemmatizer.verb(word);
    if (fn.includes('adjective') || fn.includes('adverb')) return winkLemmatizer.adjective(word);
    return winkLemmatizer.noun(word);
  } catch {
    return word;
  }
}

/**
 * Extract clean lowercase word tokens from a rendering.
 * Removes [bracket] blocks entirely; strips angle-bracket/paren delimiters
 * but keeps their content (grammatical English insertions).
 */
function toWordTokens(rendering: string): string[] {
  const cleaned = rendering
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[<>(){}]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  return [...new Set(cleaned.split(/\s+/).filter(w => w.length >= 2))];
}

/**
 * Return the primary word token from a rendering string (fallback only).
 * single-token → that token; multi-token → first non-grammar-helper.
 */
function getPrimaryToken(rendering: string): string | null {
  const words = toWordTokens(rendering);
  if (words.length === 0) return null;
  if (words.length === 1) return words[0];
  return words.find(w => !GRAMMAR_HELPERS.has(w)) ?? words[0];
}

/**
 * Return the primary word key AND a list of "reverse cross-ref source" words:
 * alternate slash segments and any consumed light-verb / article words.
 * These sources are used post-pass to add reverse crossRefs into the source
 * word's first-sibling file pointing back to the file that was chosen.
 *
 * Examples:
 *   "the/this/who" → key="the", reverseKeys=["this", "who"]
 *   "to cut off the tail" → key="tail", reverseKeys=["cut"]
 *   "the back" → key="back", reverseKeys=[]  (article not a meaningful reverse ref)
 */
function getPrimaryRootKey(morph: Morpheme): { key: string | null; reverseKeys: string[] } {
  const root = morph.EnglishRootTranslation?.trim();
  if (root) {
    // Slash-separated alternatives: "the/this/who" → primary="the", alts=["this","who"]
    const segments = root.split('/').map(s => s.trim()).filter(Boolean);
    const primarySegment = segments[0];
    // Reverse refs from slash alts: only segments that are single clean words
    // and are not grammar helpers (articles, conjunctions don't need back-refs).
    const slashAlts = segments.slice(1)
      .map(s => s.replace(/^to\s+/i, '').toLowerCase().replace(/[^a-z]/g,'').trim())
      .filter(w => w.length >= 2 && !GRAMMAR_HELPERS.has(w));

    // Special case: "(Mount )Hermon", "(Mount_of )Olives", etc.
    const mountMatch = primarySegment.match(/^\(mount[^)]*\)\s*(\S+)/i);
    if (mountMatch) {
      const name = mountMatch[1].toLowerCase().replace(/[^a-z0-9]/g, '');
      if (name.length >= 2) return { key: name, reverseKeys: slashAlts };
    }

    const stripped = primarySegment.replace(/^to\s+/i, '');
    const words = stripped
      .toLowerCase()
      .replace(/[<>(){}]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(w => w.length >= 2);

    if (words.length > 0) {
      // Pass 1: find first word not in the primary skip set
      const firstNonPrimaryIdx = words.findIndex(w => !ROOT_FIRST_SKIP_WORDS.has(w));
      if (firstNonPrimaryIdx === -1) return { key: words[0], reverseKeys: slashAlts };

      const primarySkipUsed = firstNonPrimaryIdx > 0;
      if (!primarySkipUsed) return { key: words[firstNonPrimaryIdx], reverseKeys: slashAlts };

      // A light verb was consumed in pass 1.
      // Only add it as a reverse ref if it's a genuine light verb (not an article).
      const consumedWord = words[0];
      const lightVerbRef = !GRAMMAR_HELPERS.has(consumedWord) ? [consumedWord] : [];

      // Pass 2: skip directional particles and articles
      const contentWord = words
        .slice(firstNonPrimaryIdx)
        .find(w => !ROOT_PARTICLE_SKIP_WORDS.has(w));
      if (contentWord) return { key: contentWord, reverseKeys: [...slashAlts, ...lightVerbRef] };

      // All remaining words are particles — fall back
      const fallback = GRAMMAR_HELPERS.has(consumedWord) ? words[firstNonPrimaryIdx] : consumedWord;
      return { key: fallback, reverseKeys: slashAlts };
    }
  }
  return { key: getPrimaryToken(morph.EnglishMorphemeWithPunctuationInOriginalOrder ?? ''), reverseKeys: [] };
}

/**
 * Determine the word key (lemma) for Strongs-file assignment.
 * Checks explicit Strongs remaps first, then derives from EnglishRootTranslation.
 */
function getWordKey(morph: Morpheme): string | null {
  const sid = morph.OriginalRootStrongsID;
  if (STRONGS_EXACT_REMAP[sid]) return STRONGS_EXACT_REMAP[sid];
  for (const [prefix, key] of Object.entries(STRONGS_PREFIX_REMAP)) {
    if (sid.startsWith(prefix)) return key;
  }
  const { key: rawKey, reverseKeys } = getPrimaryRootKey(morph);
  if (!rawKey) return null;
  const lemma = lemmatizeWord(rawKey, morph.OriginalMorphemeGrammarFunction ?? '');
  // Store reverse keys on the morpheme so the main loop can record them.
  // We attach them to a side-channel map keyed by strongsId (first encounter wins).
  if (reverseKeys.length > 0 && !pendingReverseKeys.has(sid)) {
    pendingReverseKeys.set(sid, reverseKeys.map(w => lemmatizeWord(w, 'Verb')));
  }
  return lemma;
}

/**
 * Normalize a rendering as a slot key: remove [bracket] blocks, strip
 * angle-bracket/paren delimiters (keep content), strip edge punctuation,
 * collapse whitespace, uppercase.
 */
function normalizeRendering(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[<>(){}]/g, ' ')
    .replace(/^[,;:.!?'"]+|[,;:.!?'"]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildLiteralCtx(snippet: Snippet): string {
  return snippet.OriginalMorphemes
    .filter(m => !m.IsPunctuation)
    .map(m => m.EnglishMorphemeWithPunctuationInOriginalOrder)
    .join(' ');
}

function getLiteralTargetOccurrence(snippet: Snippet, target: Morpheme, rendering: string): number {
  const pattern = new RegExp(`\\b${rendering.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
  const literalMorphemes = snippet.OriginalMorphemes.filter(m => !m.IsPunctuation);
  const literalThroughTarget = literalMorphemes
    .slice(0, literalMorphemes.indexOf(target) + 1)
    .map(m => m.EnglishMorphemeWithPunctuationInOriginalOrder)
    .join(' ');
  return [...literalThroughTarget.matchAll(pattern)].length;
}

/** Positions of reverential capitals among the words of buildTraditionalCtx, or undefined if none. */
function buildTraditionalCaps(snippet: Snippet): number[] | undefined {
  const positions: number[] = [];
  let index = 0;
  for (const item of snippet.EnglishHeadingsAndWords) {
    if (!('EnglishWord' in item)) continue;
    if (item.ReverentCapital) positions.push(index);
    index++;
  }
  return positions.length ? positions : undefined;
}

function buildTraditionalCtx(snippet: Snippet): string {
  const words: string[] = [];
  for (const item of snippet.EnglishHeadingsAndWords) {
    if ('EnglishWord' in item) words.push(item.EnglishWord);
  }
  return words.join(' ');
}

// ---------------------------------------------------------------------------
// Read chapter files
// ---------------------------------------------------------------------------
function listAllChapterFiles(srcDir: string): string[] {
  const result: string[] = [];
  const bookDirs = fs
    .readdirSync(srcDir, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  for (const bookDir of bookDirs) {
    const absBook = path.join(srcDir, bookDir);
    const chapters = fs
      .readdirSync(absBook, { withFileTypes: true })
      .filter(e => e.isFile() && e.name.endsWith('.json'))
      .map(e => e.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const ch of chapters) result.push(path.join(absBook, ch));
  }
  return result;
}

function readChapter(filePath: string): Chapter | null {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    const c = (raw['default'] as Record<string, unknown>) ?? raw;
    if (!Array.isArray(c['SnippetsAndExplanations'])) return null;
    return c as unknown as Chapter;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Main pass
// ---------------------------------------------------------------------------
const allFiles = listAllChapterFiles(SRC_DIR);
console.log(`Processing ${allFiles.length} chapter files...`);

let morphemeCount = 0;
let skippedCount = 0;

for (const filePath of allFiles) {
  const chapter = readChapter(filePath);
  if (!chapter) { skippedCount++; continue; }

  for (const snippet of chapter.SnippetsAndExplanations) {
    if (!Array.isArray(snippet.OriginalMorphemes)) continue;

    const litCtx = buildLiteralCtx(snippet);
    const tradCtx = buildTraditionalCtx(snippet);
    const tradCaps = buildTraditionalCaps(snippet);

    for (const morph of snippet.OriginalMorphemes) {
      if (morph.IsPunctuation) continue;

      const rawRendering = (morph.EnglishMorphemeWithPunctuationInOriginalOrder ?? '').trim();
      if (!rawRendering) continue;

      const grammarFn = morph.OriginalMorphemeGrammarFunction ?? 'Unknown';
      const strongsId = morph.OriginalRootStrongsID;
      const eStrongId = toEStrong(strongsId);
      const lemma = getWordKey(morph);
      if (!lemma) continue;
      const fileName = assignFile(lemma, eStrongId);

      if (!strongsToFile.has(strongsId)) strongsToFile.set(strongsId, fileName);
      if (!strongsToFile.has(eStrongId)) strongsToFile.set(eStrongId, fileName);

      if (!wordFileData.has(fileName)) {
        const lex = lexiconEntry(eStrongId);
        wordFileData.set(fileName, {
          wordKey: lemma,
          strongsId: eStrongId,
          dStrongIds: new Map(),
          lemmaScript: lex?.script || getLemma(morph),
          lang: morph.OriginalLanguage
            ?? (() => {
              const nativeLang = eStrongId.startsWith('G') ? 'Greek' : eStrongId.startsWith('H') ? 'Hebrew' : 'Unknown';
              const fromLang = lexiconEntry(eStrongId)?.fromLang;
              return fromLang ? `${nativeLang} from ${fromLang}` : nativeLang;
            })(),
          rootTranslation: morph.EnglishRootTranslation?.trim(),
          transliteration: lex?.translit ?? (morph.OriginalMorphemeTransliteration?.trim() || undefined),
          slots: new Map(),
        });
      }

      const data = wordFileData.get(fileName)!;
      data.dStrongIds.set(strongsId, (data.dStrongIds.get(strongsId) ?? 0) + 1);
      const grammarCode = morph.OriginalMorphemeGrammarCode ?? 'Unknown';
      const grammarFull = morph.OriginalMorphemeGrammar ?? '';
      const renderingKey = normalizeRendering(rawRendering);

      if (!data.slots.has(grammarCode)) {
        data.slots.set(grammarCode, { grammarCode, grammarFull, grammarFn, translations: new Map() });
      }
      const slot = data.slots.get(grammarCode)!;
      if (!slot.translations.has(renderingKey)) {
        slot.translations.set(renderingKey, { instancesByBook: new Map() });
      }

      const gck = `${fileName}::${grammarCode}`;
      grammarRunningCounts.set(gck, (grammarRunningCounts.get(gck) ?? 0) + 1);
      const tck = `${gck}::${renderingKey}`;
      translationRunningCounts.set(tck, (translationRunningCounts.get(tck) ?? 0) + 1);

      const ref = morph.MorphemeId
        ?? `${chapter.DocOrBookAbbreviation}${chapter.ChapterNumber}:${snippet.SnippetNumber}`;
      const translation = slot.translations.get(renderingKey)!;
      const book = getBook(ref);
      const bookInst = translation.instancesByBook.get(book) ?? [];
      const litTargetOccurrence = getLiteralTargetOccurrence(snippet, morph, renderingKey);
      bookInst.push({
        ref,
        lit: litCtx,
        trad: tradCtx,
        ...(tradCaps ? { tc: tradCaps } : {}),
        ...(litTargetOccurrence > 1 ? { litTargetOccurrence } : {}),
      });
      translation.instancesByBook.set(book, bookInst);

      morphemeCount++;
    }
  }
}

console.log(`Processed ${morphemeCount} morphemes (${skippedCount} chapters skipped).`);
console.log(`Unique word files to write: ${wordFileData.size}`);

// Some words are in the lexicon only with a letter (H7311A and H7311B, but no H7311). Their spelling and transliteration
// come from the lettered word used most often, not from the form in whichever verse came first.
const noLexicon: string[] = [];
for (const [fileName, data] of wordFileData) {
  if (lexiconEntry(data.strongsId)) continue;
  const [mostUsed] = [...data.dStrongIds.entries()]
    .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
    .flatMap(([id]) => senses.get(id) ?? lexiconEntry(id) ?? []);
  if (!mostUsed) { noLexicon.push(`${data.strongsId} (${fileName})`); continue; }
  data.lemmaScript = mostUsed.script || data.lemmaScript;
  data.transliteration = mostUsed.translit;
}

// ---------------------------------------------------------------------------
// Post-process: build relatedFiles for each file
// ---------------------------------------------------------------------------
// Every page of a group lists the others, so each one links back to the rest ("man_2" lists "man", "man_3", ...).
const relatedFilesMap = new Map<
  string,
  Array<{ fileName: string; strongsId: string; lang: string; lemma: string; rootTranslation?: string; translit?: string }>
>();

for (const [lemma, strongsIds] of lemmaToStrongsIds) {
  if (strongsIds.length <= 1) continue;
  const group = strongsIds.map(sid => {
    const fn = assignedFileNames.get(makeFileKey(lemma, sid))!;
    const acc = wordFileData.get(fn);
    const translit = acc?.transliteration;
    return {
      fileName: fn,
      strongsId: sid,
      lang: acc?.lang ?? 'Unknown',
      lemma: acc?.lemmaScript ?? '',
      ...(acc?.rootTranslation ? { rootTranslation: acc.rootTranslation } : {}),
      ...(translit ? { translit } : {}),
    };
  });
  for (const self of group) relatedFilesMap.set(self.fileName, group.filter(other => other !== self));
}

// Cross-refs: semantic cross-references between files outside the sibling cluster.
// Start with manual WORD_CROSS_REFS, then add automatic reverse refs below.
type CrossRefEntry = {
  fileName: string; wordKey: string;
  strongsId: string; lang: string; lemma: string; rootTranslation?: string; translit?: string;
  /** Search counts this page's verses only where the Traditional text has the searched word. */
  tradOnly?: boolean;
  /** Added only so the page links back to a page that links to it; search leaves it out. */
  backLink?: boolean;
};
const crossRefsMap = new Map<string, CrossRefEntry[]>();
for (const [lemma, targets] of Object.entries(WORD_CROSS_REFS)) {
  const sids = lemmaToStrongsIds.get(lemma);
  if (!sids?.length) continue;
  const firstFile = assignedFileNames.get(makeFileKey(lemma, sids[0]));
  if (!firstFile) continue;
  const refs: CrossRefEntry[] = [];
  for (const target of targets) {
    const tids = lemmaToStrongsIds.get(target);
    if (!tids?.length) continue;
    const tFile = assignedFileNames.get(makeFileKey(target, tids[0]));
    if (tFile) {
      const tData = wordFileData.get(tFile);
      const translit = tData?.transliteration;
      refs.push({
        fileName: tFile, wordKey: target,
        strongsId: tData?.strongsId ?? '',
        lang: tData?.lang ?? 'Unknown',
        lemma: tData?.lemmaScript ?? '',
        ...(tData?.rootTranslation ? { rootTranslation: tData.rootTranslation } : {}),
        ...(translit ? { translit } : {}),
      });
    }
  }
  if (refs.length > 0) crossRefsMap.set(firstFile, refs);
}
for (const [lemma, targets] of Object.entries(RELATED_PAGES)) {
  const sids = lemmaToStrongsIds.get(lemma);
  const firstFile = sids && assignedFileNames.get(makeFileKey(lemma, sids[0]));
  if (!firstFile) throw new Error(`RELATED_PAGES: no page for ${lemma}`);
  const refs = crossRefsMap.get(firstFile) ?? [];
  for (const target of targets) {
    const tids = lemmaToStrongsIds.get(target);
    const tFile = tids && assignedFileNames.get(makeFileKey(target, tids[0]));
    const tData = tFile && wordFileData.get(tFile);
    if (!tFile || !tData) throw new Error(`RELATED_PAGES: no page for ${target}`);
    if (refs.some(ref => ref.fileName === tFile)) continue;
    refs.push({
      fileName: tFile, wordKey: target,
      strongsId: tData.strongsId, lang: tData.lang, lemma: tData.lemmaScript,
      ...(tData.rootTranslation ? { rootTranslation: tData.rootTranslation } : {}),
      ...(tData.transliteration ? { translit: tData.transliteration } : {}),
      tradOnly: true,
    });
  }
  crossRefsMap.set(firstFile, refs);
}

// Automatic rendering-based cross-refs: if a file uses a single-word rendering
// that exactly matches a DIFFERENT lemma's key, add a crossRef from that lemma's
// first file pointing to this specific file.  This catches cases like clean_5
// rendering G2513/katharoi as "PURE" → adds crossRef in pure.json → clean_5.
{
  const singleWordRenderingToFiles = new Map<string, Set<string>>();
  for (const [fileName, data] of wordFileData) {
    for (const [, slot] of data.slots) {
      for (const [rendering] of slot.translations) {
        const words = toWordTokens(rendering);
        if (words.length === 1) {
          const word = words[0];
          if (!singleWordRenderingToFiles.has(word)) singleWordRenderingToFiles.set(word, new Set());
          singleWordRenderingToFiles.get(word)!.add(fileName);
        }
      }
    }
  }
  for (const [lemma, sids] of lemmaToStrongsIds) {
    const externalFiles = singleWordRenderingToFiles.get(lemma);
    if (!externalFiles) continue;
    const firstFile = assignedFileNames.get(makeFileKey(lemma, sids[0]));
    if (!firstFile) continue;
    const siblingNames = new Set(sids.map(sid => assignedFileNames.get(makeFileKey(lemma, sid))).filter(Boolean) as string[]);
    for (const extFile of externalFiles) {
      if (siblingNames.has(extFile)) continue;
      const extData = wordFileData.get(extFile);
      if (!extData) continue;
      const existing = crossRefsMap.get(firstFile) ?? [];
      if (existing.some(e => e.fileName === extFile)) continue;
      const extTranslit = extData.transliteration;
      existing.push({
        fileName: extFile, wordKey: extData.wordKey,
        strongsId: extData.strongsId,
        lang: extData.lang,
        lemma: extData.lemmaScript,
        ...(extData.rootTranslation ? { rootTranslation: extData.rootTranslation } : {}),
        ...(extTranslit ? { translit: extTranslit } : {}),
      });
      crossRefsMap.set(firstFile, existing);
    }
  }
}

// Automatic reverse cross-refs from slash-alt segments and consumed light verbs.
for (const [sid, reverseKeys] of pendingReverseKeys) {
  const targetFile = strongsToFile.get(sid);
  if (!targetFile) continue;
  const targetData = wordFileData.get(targetFile);
  if (!targetData) continue;
  for (const revKey of reverseKeys) {
    const revSids = lemmaToStrongsIds.get(revKey);
    if (!revSids?.length) continue;
    const revFirstFile = assignedFileNames.get(makeFileKey(revKey, revSids[0]));
    if (!revFirstFile || revFirstFile === targetFile) continue;
    const existing = crossRefsMap.get(revFirstFile) ?? [];
    if (!existing.some(e => e.fileName === targetFile)) {
      const revTranslit = targetData.transliteration;
      existing.push({
        fileName: targetFile, wordKey: targetData.wordKey,
        strongsId: targetData.strongsId,
        lang: targetData.lang,
        lemma: targetData.lemmaScript,
        ...(targetData.rootTranslation ? { rootTranslation: targetData.rootTranslation } : {}),
        ...(revTranslit ? { translit: revTranslit } : {}),
      });
      crossRefsMap.set(revFirstFile, existing);
    }
  }
}

// ---------------------------------------------------------------------------
// Traditional word redirect pass
// ---------------------------------------------------------------------------
// Second pass through chapter files: for each significant traditional English
// word (from EnglishHeadingsAndWords), check whether it already has a literal
// word-study file. If yes, add a crossRef from that file to the dominant target.
// If no, record a redirect stub pointing to the dominant Strongs target file.
//
// Results are also written to _traditional-redirects.json (checked in alongside
// the generated word files so git diffs show when the redirect map changes).
// ---------------------------------------------------------------------------

/** Traditional-translation words that are too common/grammatical to redirect. */
const TRAD_STOPWORDS = new Set([
  'the','a','an','and','or','but','nor','yet','so',
  'in','of','to','for','with','by','from','on','at','as',
  'is','it','he','she','we','they','you',
  'me','him','her','us','them','my','his','our','your','their','its',
  'be','been','being','was','were','are','am',
  'not','no','nor','none',
  'do','did','does','will','shall','may','might','can','could','would','should','must',
  'this','that','these','those',
  'who','which','what','when','where','how','why','whom','whose',
  'into','upon','over','out','up','off','down','away','back',
  'before','after','then','now','also','too','only','just','even',
  'have','has','had',
  'all','any','each','every','both','either','neither','some','other',
  'said','says','came','come','went','goes','made','make','shall',
  'more','most','very','such','than','though','while','like',
  'thus','therefore','because','since','until','again','still',
  'thee','thou','thy','thine','hath','doth','hast','shalt','wouldest',
  'unto','upon','thereof','therein','whereby','wherein','thereof',
  'yea','nay',
]);


// Accumulate: normalizedTradLemma → Map<targetFile, count>
const tradWordCounts = new Map<string, Map<string, number>>();

for (const filePath of allFiles) {
  const chapter = readChapter(filePath);
  if (!chapter) continue;

  for (const snippet of chapter.SnippetsAndExplanations) {
    const ehw = (snippet as unknown as Record<string, unknown>)['EnglishHeadingsAndWords'];
    if (!Array.isArray(ehw)) continue;

    for (const item of ehw as Array<Record<string, unknown>>) {
      const word = item['EnglishWord'] as string | undefined;
      const sid = item['StrongsId'] as string | undefined;
      if (!word || !sid) continue;

      // Strip punctuation, lowercase
      const stripped = word.toLowerCase().replace(/[^a-z]/g, '');
      if (stripped.length < 3) continue;
      if (TRAD_STOPWORDS.has(stripped)) continue;

      // Find which word file this Strongs maps to. The Traditional text writes G444 for G0444.
      const targetFile = strongsToFile.get(sid) ?? strongsToFile.get(sid.replace(/^([GH])(\d{1,3})(?!\d)/, (_, l: string, d: string) => l + d.padStart(4, '0')));
      if (!targetFile) continue;

      // Lemmatize: try all three strategies, prefer whichever form already
      // has its own word file (so we match existing files when possible).
      const nounLemma = winkLemmatizer.noun(stripped);
      const verbLemma = winkLemmatizer.verb(stripped);
      const adjLemma  = winkLemmatizer.adjective(stripped);
      const lemma = [nounLemma, verbLemma, adjLemma, stripped]
        .find(c => lemmaToStrongsIds.has(c)) ?? nounLemma;

      if (!tradWordCounts.has(lemma)) tradWordCounts.set(lemma, new Map());
      const m = tradWordCounts.get(lemma)!;
      m.set(targetFile, (m.get(targetFile) ?? 0) + 1);
    }
  }
}

// Words that only the Majority text has ("courteous" in 1Pe 3:8) can be searched too. A word our own text also
// has keeps the target found above.
const majorityVerses: Record<string, VerseText> = {};
const majorityOnlyWords = new Set<string>();
{
  const added = new Map<string, Map<string, number>>();
  for (const filePath of allFiles) {
    const chapter = readChapter(filePath);
    if (!chapter) continue;
    for (const snippet of chapter.SnippetsAndExplanations) {
      const verse = majorityVerseText(snippet);
      if (!verse) continue;
      majorityVerses[snippet.SnippetId ?? `${chapter.DocOrBookAbbreviation}${chapter.ChapterNumber}:${snippet.SnippetNumber}`] = verse;
      // A word whose Greek is not in our source goes with the word of ours that it replaces.
      const words = [
        ...(snippet.MajorityStart ?? []).map(word => ({ word, instead: undefined as string | undefined })),
        ...snippet.EnglishHeadingsAndWords.flatMap(item => ('EnglishWord' in item ? (item.Majority?.After ?? []).map(word => ({ word, instead: item.Majority?.Replaced ? item.StrongsId : undefined })) : [])),
      ];
      for (const { word, instead } of words) {
        const stripped = word.Common.toLowerCase().replace(/[^a-z]/g, '');
        const strongsId = snippet.OriginalMorphemes.find(morph => morph.MorphemeId === word.MorphemeId)?.OriginalRootStrongsID ?? instead;
        const targetFile = strongsId && strongsToFile.get(strongsId);
        if (!targetFile || stripped.length < 3 || TRAD_STOPWORDS.has(stripped)) continue;
        const lemma = [winkLemmatizer.noun(stripped), winkLemmatizer.verb(stripped), winkLemmatizer.adjective(stripped), stripped]
          .find((c: string) => lemmaToStrongsIds.has(c)) ?? winkLemmatizer.noun(stripped);
        if (tradWordCounts.has(lemma) || lemmaToStrongsIds.has(lemma)) continue;
        majorityOnlyWords.add(lemma);
        const targets = added.get(lemma) ?? new Map<string, number>();
        added.set(lemma, targets.set(targetFile, (targets.get(targetFile) ?? 0) + 1));
      }
    }
  }
  for (const [lemma, targets] of added) tradWordCounts.set(lemma, targets);
}

type TradRedirectEntry = { target: string; count: number; type: 'redirect' | 'crossref' };
const traditionalRedirects: Record<string, TradRedirectEntry> = {};
/** New redirect stubs to write into OUT_DIR: lemma → targetFile */
const newTradRedirectStubs = new Map<string, string>();
/** How often a word that is not the main one must have a Traditional translation to be listed as related to it. */
const OTHER_TRAD_TARGET_MIN = 50;
/** And the share of that word's instances that must have that Traditional translation. */
const OTHER_TRAD_TARGET_SHARE = 0.2;

for (const [lemma, targetCounts] of tradWordCounts) {
  // Find dominant target (most occurrences)
  let maxCount = 0;
  let dominantTarget = '';
  for (const [target, count] of targetCounts) {
    if (count > maxCount) { maxCount = count; dominantTarget = target; }
  }

  if (!dominantTarget || lemma === dominantTarget) continue;

  const existsAsWordFile = lemmaToStrongsIds.has(lemma);

  if (existsAsWordFile) {
    // The trad word already has its own word-study file — add a crossRef from
    // its first sibling file pointing to the dominant Strongs target file.
    const sids = lemmaToStrongsIds.get(lemma)!;
    const firstFile = assignedFileNames.get(makeFileKey(lemma, sids[0]));
    if (firstFile && firstFile !== dominantTarget) {
      const targetData = wordFileData.get(dominantTarget);
      if (targetData) {
        const existing = crossRefsMap.get(firstFile) ?? [];
        if (!existing.some(e => e.fileName === dominantTarget)) {
          const tradTranslit = targetData.transliteration;
          existing.push({
            fileName: dominantTarget, wordKey: targetData.wordKey,
            strongsId: targetData.strongsId, lang: targetData.lang,
            lemma: targetData.lemmaScript,
            ...(targetData.rootTranslation ? { rootTranslation: targetData.rootTranslation } : {}),
            ...(tradTranslit ? { translit: tradTranslit } : {}),
          });
          crossRefsMap.set(firstFile, existing);
        }
        traditionalRedirects[lemma] = { target: dominantTarget, count: maxCount, type: 'crossref' };
      }
    }
  } else {
    // No existing word file — create a redirect stub.
    newTradRedirectStubs.set(lemma, dominantTarget);
    traditionalRedirects[lemma] = { target: dominantTarget, count: maxCount, type: 'redirect' };
  }
}

// Other words that the Traditional text often translates as a word with its own page are related to that page too:
// "man" is anthropos (person_3) in "son of man", though its own Literal translation is "humanity".
for (const [lemma, targetCounts] of tradWordCounts) {
  const sids = lemmaToStrongsIds.get(lemma);
  if (!sids) continue;
  const firstFile = assignedFileNames.get(makeFileKey(lemma, sids[0]));
  if (!firstFile) continue;
  const existing = crossRefsMap.get(firstFile) ?? [];
  const before = existing.length;
  for (const [target, count] of targetCounts) {
    if (count < OTHER_TRAD_TARGET_MIN || target.split('_')[0] === lemma) continue;
    // Only when it is a usual translation of that word, not a few phrases ("son" in "years old").
    const targetTotal = [...(wordFileData.get(target)?.dStrongIds.values() ?? [])].reduce((sum, n) => sum + n, 0);
    if (count < targetTotal * OTHER_TRAD_TARGET_SHARE) continue;
    if (existing.some(e => e.fileName === target)) continue;
    const targetData = wordFileData.get(target);
    if (!targetData) continue;
    existing.push({
      fileName: target, wordKey: targetData.wordKey,
      strongsId: targetData.strongsId, lang: targetData.lang,
      lemma: targetData.lemmaScript,
      ...(targetData.rootTranslation ? { rootTranslation: targetData.rootTranslation } : {}),
      ...(targetData.transliteration ? { translit: targetData.transliteration } : {}),
    });
  }
  if (existing.length > before) crossRefsMap.set(firstFile, existing);
}

// Names that the Literal text translates as a common word are related to that word's page, and a search for the name
// finds its verses there where the Traditional text has the name: "Adam" in Genesis 3:20 is adam (HUMAN).
const NAME_TRAD_CROSS_REFS: Record<string, string> = { adam: 'H0120G' };
for (const [name, targetId] of Object.entries(NAME_TRAD_CROSS_REFS)) {
  const sids = lemmaToStrongsIds.get(name);
  const firstFile = sids && assignedFileNames.get(makeFileKey(name, sids[0]));
  const target = strongsToFile.get(targetId);
  const targetData = target && wordFileData.get(target);
  if (!firstFile || !target || !targetData) throw new Error(`NAME_TRAD_CROSS_REFS: no page for ${name} or ${targetId}`);
  const existing = crossRefsMap.get(firstFile) ?? [];
  const entry: CrossRefEntry = {
    fileName: target, wordKey: targetData.wordKey,
    strongsId: targetData.strongsId, lang: targetData.lang,
    lemma: targetData.lemmaScript,
    ...(targetData.rootTranslation ? { rootTranslation: targetData.rootTranslation } : {}),
    ...(targetData.transliteration ? { translit: targetData.transliteration } : {}),
    tradOnly: true,
  };
  crossRefsMap.set(firstFile, [...existing.filter(e => e.fileName !== target), entry]);
}

const tradRedirectCount  = [...Object.values(traditionalRedirects)].filter(e => e.type === 'redirect').length;
const tradCrossRefCount  = [...Object.values(traditionalRedirects)].filter(e => e.type === 'crossref').length;
console.log(`Traditional word analysis: ${tradRedirectCount} new redirect stubs, ${tradCrossRefCount} crossRef additions`);

// ---------------------------------------------------------------------------
// Write output
// ---------------------------------------------------------------------------
if (fs.existsSync(OUT_DIR)) fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

/** Flatten book-grouped instances into canonical Bible order (Genesis → Unknown). */
function flattenInstances(trans: TranslationAcc, maxTotal: number): InstanceEntry[] {
  const result: InstanceEntry[] = [];
  for (const book of BOOK_ORDER) {
    for (const inst of trans.instancesByBook.get(book) ?? []) {
      if (result.length >= maxTotal) return result;
      result.push(inst);
    }
  }
  return result;
}

/**
 * Build per-book slot data for overflow files.
 * Returns a map of book abbreviation → { slots, total } where slots mirrors
 * the main slots structure but contains only instances from that book.
 */
function buildOverflowSlots(
  fileName: string,
  data: WordFileAcc,
): Map<string, { slots: Record<string, any>; total: number }> {
  const byBook = new Map<string, { slots: Record<string, any>; total: number }>();
  for (const [grammarCode, slot] of data.slots) {
    for (const [rendering, trans] of slot.translations) {
      for (const [book, instances] of trans.instancesByBook) {
        if (!byBook.has(book)) byBook.set(book, { slots: {}, total: 0 });
        const bk = byBook.get(book)!;
        if (!bk.slots[grammarCode]) {
          bk.slots[grammarCode] = {
            grammarFull: slot.grammarFull,
            grammarFn: slot.grammarFn,
            totalInstances: 0,
            totalTranslations: 0,
            translations: {},
          };
        }
        const sg = bk.slots[grammarCode];
        if (!sg.translations[rendering]) {
          sg.translations[rendering] = { totalInstances: 0, instances: [] };
          sg.totalTranslations++;
        }
        sg.translations[rendering].instances.push(...instances);
        sg.translations[rendering].totalInstances += instances.length;
        sg.totalInstances += instances.length;
        bk.total += instances.length;
      }
    }
  }
  return byBook;
}

/**
 * Build a single flat content object with ALL instances across all sections.
 * Used for the simple-overflow tier (SIMPLE_OVERFLOW_THRESHOLD < total ≤ OVERFLOW_THRESHOLD).
 */
function buildSimpleOverflowContent(
  data: WordFileAcc,
): { slots: Record<string, any>; total: number } {
  const result: { slots: Record<string, any>; total: number } = { slots: {}, total: 0 };
  for (const [grammarCode, slot] of data.slots) {
    for (const [rendering, trans] of slot.translations) {
      if (!result.slots[grammarCode]) {
        result.slots[grammarCode] = {
          grammarFull: slot.grammarFull,
          grammarFn: slot.grammarFn,
          totalInstances: 0,
          totalTranslations: 0,
          translations: {},
        };
      }
      const sg = result.slots[grammarCode];
      const allInstances = flattenInstances(trans, Infinity);
      if (!sg.translations[rendering]) {
        sg.translations[rendering] = { totalInstances: 0, instances: [] };
        sg.totalTranslations++;
      }
      sg.translations[rendering].instances.push(...allInstances);
      sg.translations[rendering].totalInstances = allInstances.length;
      sg.totalInstances += allInstances.length;
      result.total += allInstances.length;
    }
  }
  return result;
}

/** Return an overflow file name by appending `_<suffix>` to the base name. */
function overflowName(baseName: string, suffix: string): string {
  return `${baseName}_${suffix}`;
}
let fileCount = 0;
let overflowFileCount = 0;
let totalInstances = 0;

// One Strong's number can have several pages, because its main English meaning differs by sense or verse.
// Each of those pages lists the others, with their counts.
const instancesIn = (fileName: string, data: WordFileAcc) =>
  [...data.slots.keys()].reduce((total, code) => total + (grammarRunningCounts.get(`${fileName}::${code}`) ?? 0), 0);
const plainNumber = (strongsId: string) => strongsId.replace(/[A-Za-z\s]+$/, '');
const pagesByNumber = new Map<string, Array<{ fileName: string; wordKey: string; strongsId: string; lang: string; lemma: string; rootTranslation?: string; translit?: string; totalInstances: number }>>();
for (const [fileName, data] of wordFileData) {
  const number = plainNumber(data.strongsId);
  pagesByNumber.set(number, [...(pagesByNumber.get(number) ?? []), {
    fileName, wordKey: data.wordKey, strongsId: data.strongsId, lang: data.lang, lemma: data.lemmaScript,
    ...(data.rootTranslation ? { rootTranslation: data.rootTranslation } : {}),
    ...(data.transliteration ? { translit: data.transliteration } : {}),
    totalInstances: instancesIn(fileName, data),
  }]);
}
for (const pages of pagesByNumber.values()) pages.sort((a, b) => b.totalInstances - a.totalInstances || a.fileName.localeCompare(b.fileName));

// Links go both ways: a page that another page lists as loosely related lists that page too, unless it already
// links to it as closely related or under the same number.
{
  const numberFiles = (fileName: string) => new Set(pagesByNumber.get(plainNumber(wordFileData.get(fileName)!.strongsId))?.map(page => page.fileName));
  const backLinks: [string, string][] = [];
  for (const [from, refs] of crossRefsMap) {
    if (!wordFileData.has(from)) continue;
    for (const ref of refs) {
      const to = ref.fileName;
      if (to === from || !wordFileData.has(to)) continue;
      const linksBack = (crossRefsMap.get(to) ?? []).some(back => back.fileName === from)
        || (relatedFilesMap.get(to) ?? []).some(related => related.fileName === from)
        || numberFiles(to).has(from);
      if (!linksBack) backLinks.push([to, from]);
    }
  }
  for (const [to, from] of backLinks) {
    const existing = crossRefsMap.get(to) ?? [];
    if (existing.some(ref => ref.fileName === from)) continue;
    const fromData = wordFileData.get(from)!;
    existing.push({
      fileName: from, wordKey: fromData.wordKey,
      strongsId: fromData.strongsId, lang: fromData.lang, lemma: fromData.lemmaScript,
      ...(fromData.rootTranslation ? { rootTranslation: fromData.rootTranslation } : {}),
      ...(fromData.transliteration ? { translit: fromData.transliteration } : {}),
      backLink: true,
    });
    crossRefsMap.set(to, existing);
  }
  console.log(`Word page back-links added: ${backLinks.length}`);
}

const linkKeys = pageKeys([...wordFileData].map(([fileName, data]) => ({ fileName, strongsId: data.strongsId, dStrongIds: [...data.dStrongIds.keys()], wordKey: data.wordKey })));
const pageLinks: PageLinks[] = [];
for (const [fileName, data] of wordFileData) {
  const related = relatedFilesMap.get(fileName) ?? [];
  const number = plainNumber(data.strongsId);
  const numberPages = pagesByNumber.get(number)!;
  const sameNumber = numberPages.length > 1
    ? { number, totalInstances: numberPages.reduce((total, page) => total + page.totalInstances, 0), pages: numberPages.filter(page => page.fileName !== fileName) }
    : undefined;
  // "Loosely Related Pages" leaves out what "Closely Related Pages" already lists, and the page itself.
  const listed = new Set([fileName, ...(relatedFilesMap.get(fileName) ?? []).map(related => related.fileName)]);
  const crossRefs = (crossRefsMap.get(fileName) ?? []).filter(ref => !listed.has(ref.fileName));
  pageLinks.push({
    key: linkKeys.get(fileName)!, page: fileName,
    links: [...related, ...(crossRefsMap.get(fileName) ?? []), ...(sameNumber?.pages ?? [])]
      .map(link => linkKeys.get(link.fileName)).filter((key): key is string => !!key && key !== linkKeys.get(fileName)),
  });

  // True total instances from running counts
  const fileTotalInstances = instancesIn(fileName, data);

  const strongsIds = lemmaToStrongsIds.get(data.wordKey) ?? [data.strongsId];
  const fileNumber = strongsIds.indexOf(data.strongsId) + 1;
  const needsSectionOverflow = fileTotalInstances > OVERFLOW_THRESHOLD;
  const needsAnyOverflow = needsSectionOverflow;

  // Build slots for main file
  const slotsOut: Record<string, unknown> = {};
  for (const [grammarCode, slot] of data.slots) {
    const grammarTotal = grammarRunningCounts.get(`${fileName}::${grammarCode}`) ?? 0;
    const translationsOut: Record<string, unknown> = {};
    for (const [rendering, trans] of slot.translations) {
      const transTotal = translationRunningCounts.get(`${fileName}::${grammarCode}::${rendering}`) ?? 0;
      if (needsAnyOverflow) {
        // One representative instance in main file; full content in overflow docs.
        translationsOut[rendering] = {
          totalInstances: transTotal,
          instances: flattenInstances(trans, 1),
        };
      } else {
        // No overflow: store every instance (no cap).
        translationsOut[rendering] = {
          totalInstances: transTotal,
          instances: flattenInstances(trans, Infinity),
        };
      }
    }
    slotsOut[grammarCode] = {
      grammarFull: slot.grammarFull,
      grammarFn: slot.grammarFn,
      totalInstances: grammarTotal,
      totalTranslations: slot.translations.size,
      translations: translationsOut,
    };
  }

  // Generate overflow sub-documents if needed
  let overflowIndex: Record<string, { label: string; total: number }> | undefined;
  let bookPreviews: Record<string, { ref: string; lit: string; trad: string; tc?: number[]; total: number }> | undefined;
  if (needsSectionOverflow) {
    const byBook = buildOverflowSlots(fileName, data);
    const activeBooks = BOOK_ORDER.filter(b => byBook.has(b));
    overflowIndex = {};

    // Build bookPreviews: earliest instance per book across all slots+translations.
    const bookPreviewMap = new Map<string, { ref: string; lit: string; trad: string; tc?: number[] }>();
    for (const [, slot] of data.slots) {
      for (const [, trans] of slot.translations) {
        for (const [book, instances] of trans.instancesByBook) {
          if (instances.length === 0) continue;
          const inst = instances[0];
          const existing = bookPreviewMap.get(book);
          if (!existing || compareRefs(inst.ref, existing.ref) < 0) {
            bookPreviewMap.set(book, { ref: inst.ref, lit: inst.lit, trad: inst.trad, ...(inst.tc ? { tc: inst.tc } : {}) });
          }
        }
      }
    }
    bookPreviews = {};
    for (const book of activeBooks) {
      const preview = bookPreviewMap.get(book);
      if (preview) bookPreviews[book] = { ...preview, total: byBook.get(book)!.total };
    }

    for (const book of activeBooks) {
      const ofName = overflowName(fileName, book);
      const displayName = BOOK_TO_DISPLAY_NAME[book] ?? book;
      overflowIndex[ofName] = { label: displayName, total: byBook.get(book)!.total };
      const bk = byBook.get(book)!;
      const overflowOut = {
        type: 'overflow',
        overflowFrom: fileName,
        label: displayName,
        ancientWord: {
          _meta: {
            wordKey: data.wordKey,
            strongsId: data.strongsId,
            dStrongIds: [...data.dStrongIds.keys()].sort(),
            lang: data.lang,
            lemma: data.lemmaScript,
            ...(data.rootTranslation ? { rootTranslation: data.rootTranslation } : {}),
            ...(data.transliteration ? { transliteration: data.transliteration } : {}),
            totalInstances: bk.total,
            totalSlots: Object.keys(bk.slots).length,
          },
          slots: bk.slots,
        },
      };
      fs.writeFileSync(
        path.join(OUT_DIR, `${ofName}.json`),
        JSON.stringify(overflowOut, null, 2),
        'utf8',
      );
      overflowFileCount++;
    }
  }

  const wordMeanings = meanings.get(/^[HG]\d+/.exec(data.strongsId)?.[0] ?? '');
  const output = {
    ...(related.length > 0 ? { relatedFiles: related } : {}),
    ...(crossRefs.length > 0 ? { crossRefs } : {}),
    ...(sameNumber ? { sameNumber } : {}),
    ...(wordMeanings ? { meanings: wordMeanings } : {}),
    ancientWord: {
      _meta: {
        wordKey: data.wordKey,
        fileNumber,
        strongsId: data.strongsId,
        dStrongIds: [...data.dStrongIds.keys()].sort(),
        lang: data.lang,
        lemma: data.lemmaScript,
        ...(data.rootTranslation ? { rootTranslation: data.rootTranslation } : {}),
        ...(data.transliteration ? { transliteration: data.transliteration } : {}),
        totalInstances: fileTotalInstances,
        totalSlots: data.slots.size,
      },
      ...(overflowIndex ? { overflow: overflowIndex } : {}),
      ...(bookPreviews ? { bookPreviews } : {}),
      slots: slotsOut,
    },
  };

  fs.writeFileSync(path.join(OUT_DIR, `${fileName}.json`), JSON.stringify(output, null, 2), 'utf8');
  fileCount++;
  totalInstances += fileTotalInstances;
}

// _word_index.json — all lemmas (count=1 for single-Strongs words)
const wordIndex: Record<string, number> = {};
for (const [lemma, strongsIds] of lemmaToStrongsIds) {
  wordIndex[lemma] = strongsIds.length;
}
fs.writeFileSync(path.join(OUT_DIR, '_word_index.json'), JSON.stringify(wordIndex, null, 2), 'utf8');

// Redirect stubs (e.g. dimly.json → { _redirect: "darken" }) are intentionally
// not written. CF Bulk Redirects handles those at the CDN layer.

// Write _traditional-redirects.json — checked in alongside the other word-JSON
// index files so `git diff` shows whenever the redirect map changes.
const sortedTradRedirects = Object.fromEntries(
  Object.entries(traditionalRedirects).sort(([a], [b]) => a.localeCompare(b))
);
fs.writeFileSync(
  path.join(OUT_DIR, '_traditional-redirects.json'),
  JSON.stringify(sortedTradRedirects, null, 2),
  'utf8'
);
console.log(`_traditional-redirects.json: ${Object.keys(sortedTradRedirects).length} entries`);

// _trad_index.json — filtered client-side lookup: traditional word → target lemma.
// Only 'redirect' entries (crossref words already exist in the word index).
// Targets that are stop words or fewer than 3 chars are excluded as low-quality.
// Also excluded: trad words that never appear as an actual rendering token in the
// target file — these are academic/grammatical glosses (e.g. "dimension") rather
// than words a reader would find in a Bible verse.
// Written to public/ so it's served at servewell.net/_trad_index.json.
{
  const tradIndex: Record<string, string> = {};
  for (const [word, entry] of Object.entries(sortedTradRedirects)) {
    if (entry.type !== 'redirect') continue;
    if (entry.target.length < 3) continue;
    if (TRAD_STOPWORDS.has(entry.target)) continue;
    // Check: does 'word' appear as a token in at least one rendering key OR trad text
    // of the target file? This accepts words like "dimly" that appear in the BSB trad
    // sentence but not in the rendering key itself (e.g. "THEY WILL GROW DIM").
    // Words that only appear in academic glosses (e.g. "dimension") are still excluded.
    const fileData = wordFileData.get(entry.target);
    if (fileData) {
      const wordRe = new RegExp(`\\b${word}\\b`, 'i');
      const appearsInRendering = [...fileData.slots.values()].some(slot =>
        [...slot.translations.keys()].some(rk => wordRe.test(rk))
      );
      const appearsInTrad = !appearsInRendering && [...fileData.slots.values()].some(slot =>
        [...slot.translations.values()].some(trans =>
          [...trans.instancesByBook.values()].some(insts =>
            insts.some(inst => inst.trad && wordRe.test(inst.trad))
          )
        )
      );
      if (!appearsInRendering && !appearsInTrad && !majorityOnlyWords.has(word)) continue;
    }
    tradIndex[word] = entry.target;
  }
  const publicDir = path.join(ROOT, 'public');
  fs.writeFileSync(path.join(publicDir, '_trad_index.json'), JSON.stringify(tradIndex), 'utf8');
  console.log(`_trad_index.json: ${Object.keys(tradIndex).length} entries → public/`);

  // _majority_text.json — New Testament verses whose Majority text differs from ours: ref → [text, reverential capitals].
  // One verse per line, so that diffs stay readable.
  const verses = Object.entries(majorityVerses).map(([ref, verse]) => `${JSON.stringify(ref)}:${JSON.stringify(verse)}`);
  fs.writeFileSync(path.join(publicDir, '_majority_text.json'), `{\n${verses.join(',\n')}\n}\n`, 'utf8');
  console.log(`_majority_text.json: ${verses.length} verses → public/`);
}

// word-pages/links.tsv — which page links to which, checked in so that `git diff` shows lost links. The build log
// lists what changed since the last commit (or the last build, outside git): see wordPageLinks.ts.
{
  const mapPath = path.join(ROOT, 'word-pages/links.tsv');
  let before = '';
  try {
    before = execFileSync('git', ['show', 'HEAD:word-pages/links.tsv'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    before = fs.existsSync(mapPath) ? fs.readFileSync(mapPath, 'utf8') : '';
  }
  const after = formatLinkMap(pageLinks);
  fs.mkdirSync(path.dirname(mapPath), { recursive: true });
  fs.writeFileSync(mapPath, after, 'utf8');
  const report = before ? describeLinkChanges(compareLinkMaps(parseLinkMap(before), parseLinkMap(after))) : '';
  console.log(`word-pages/links.tsv: ${pageLinks.length} pages`);
  if (report) console.log(`\nCheck these word page link changes since the last commit (git diff word-pages/links.tsv):\n${report}\n`);
  const oneWay = findOneWayLinks(parseLinkMap(after));
  if (oneWay.length) throw new Error(`Word page links must go both ways; ${oneWay.length} do not:\n${oneWay.slice(0, 30).join('\n')}`);
}

// _strongs_index.json
const strongsIndex: Record<string, string> = {};
for (const [sid, fn] of strongsToFile) strongsIndex[sid] = fn;
fs.writeFileSync(path.join(OUT_DIR, '_strongs_index.json'), JSON.stringify(strongsIndex, null, 2), 'utf8');

console.log(`Wrote ${fileCount} word files (+${overflowFileCount} overflow)`);
console.log(`_word_index.json: ${Object.keys(wordIndex).length} multi-file words`);
console.log(`_strongs_index.json: ${Object.keys(strongsIndex).length} Strongs mappings`);
console.log(`Total instance references: ${totalInstances}`);

// Copy _word_index.json to public/ so it's served by the main wrangler deploy
// at https://servewell.net/_word_index.json — used by the client-side search module.
{
  const publicDir = path.join(ROOT, 'public');
  const src = path.join(OUT_DIR, '_word_index.json');
  const dest = path.join(publicDir, '_word_index.json');
  fs.copyFileSync(src, dest);
  console.log('Copied _word_index.json → public/_word_index.json');
}

// Report Strongs IDs with no lexicon coverage (with or without a letter)
{
  if (noLexicon.length > 0) {
    console.log(`\nStrongs IDs with no lexicon transliteration (${noLexicon.length}); morpheme fallback used:`);
    console.log('  ' + noLexicon.slice(0, 20).join(', ') + (noLexicon.length > 20 ? `, ... +${noLexicon.length - 20} more` : ''));
  } else {
    console.log('All Strongs IDs resolved via lexicon transliteration.');
  }
}

// ---------------------------------------------------------------------------
// Annotate Phase 2 chapter morphemes with OccurrencesFile
// ---------------------------------------------------------------------------
console.log('Annotating Phase 2 chapter morphemes with OccurrencesFile...');
let annotatedFiles = 0;
let annotatedMorphemeCount = 0;

for (const filePath of allFiles) {
  let rawObj: Record<string, unknown>;
  try {
    rawObj = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  } catch { continue; }

  // Handle optional .default wrapper (matches readChapter logic)
  const chapterTarget =
    (rawObj['default'] as Record<string, unknown> | undefined) ?? rawObj;
  const snips = chapterTarget['SnippetsAndExplanations'];
  if (!Array.isArray(snips)) continue;

  let changed = false;
  for (const snippet of snips as Record<string, unknown>[]) {
    const morphemes = snippet['OriginalMorphemes'];
    if (!Array.isArray(morphemes)) continue;
    for (const morph of morphemes as Record<string, unknown>[]) {
      const sid = morph['OriginalRootStrongsID'] as string | undefined;
      if (!sid) continue;
      const fn = strongsToFile.get(sid);
      if (!fn) continue;
      if (morph['OccurrencesFile'] !== fn) {
        morph['OccurrencesFile'] = fn;
        changed = true;
        annotatedMorphemeCount++;
      }
    }
  }

  if (changed) {
    fs.writeFileSync(filePath, JSON.stringify(rawObj, null, 2), 'utf8');
    annotatedFiles++;
  }
}
console.log(`Annotated ${annotatedMorphemeCount} morphemes across ${annotatedFiles} chapter files`);

// Write a content fingerprint so pre-deploy can detect if word pages need R2 sync.
// Uses file count + total JSON bytes — changes whenever word content changes.
// Compared against dist/.words-r2-synced-fingerprint written by deploy:words-r2.
{
  const jsonFiles = fs.readdirSync(OUT_DIR).filter(f => f.endsWith('.json'));
  let totalBytes = 0;
  for (const f of jsonFiles) totalBytes += fs.statSync(path.join(OUT_DIR, f)).size;
  const fingerprint = `${jsonFiles.length}:${totalBytes}`;
  const distDir = path.join(ROOT, 'dist');
  if (!fs.existsSync(distDir)) fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, '.words-content-fingerprint'), fingerprint, 'utf8');
}
