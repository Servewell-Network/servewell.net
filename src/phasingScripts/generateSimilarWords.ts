// Writes public/_similar_words.json: word → a few similar words that search can suggest ("Try also").
//
// Two English words are similar when they translate the same Hebrew, Aramaic, or Greek words. The evidence:
//   bible/word-choices.tsv     words our own texts use (captureWordChoices.ts)
//   bible/compared-words.tsv   words other public-domain translations use in their place, if that file exists
//   STEPBible brief lexicons   the short definitions
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { WORD_CHOICES_FILE, plainWords } from './canonical/captureWordChoices';

const lemmatizer = createRequire(import.meta.url)('wink-lemmatizer') as Record<'noun' | 'verb' | 'adjective', (word: string) => string>;

// Words that say too little to be worth suggesting, or to suggest anything for.
const IGNORED = new Set(`a an the in of to for with by from on at as is it he she we they you me him her us them my his our your their its be been
being was were are am not no nor none do did does will shall may might can could would should must this that these those who which what when where
how why whom whose into upon over out up off down away back before after then now also too only just even have has had all any each every both either
neither some other more most very such than though while like thus therefore because since until again still and or but yet so if there here one two let
i own same whoever whatever many much about against through under between during among along toward without within another himself themselves itself
yourself yourselves myself ourselves herself amen oh indeed thing unto thy thee thou ye hath hast doth come go put make take give say get`.split(/\s+/));

export interface Evidence { traditional: number; literal: number; compared: number; defined: boolean }
/** Strong's number → English word → how it is attested. */
export type Choices = Map<string, Map<string, Evidence>>;

const MAX_SUGGESTIONS = 5;
const weight = (evidence: Evidence) => evidence.traditional + evidence.literal / 2 + evidence.compared + (evidence.defined ? 3 : 0);
/** One odd rendering is often an idiom; two, or one that another source confirms, is a pattern. */
const trusted = ({ traditional, literal, compared, defined }: Evidence) =>
  defined || traditional >= 3 || compared >= 3 || [traditional >= 2, literal >= 1, compared >= 1].filter(Boolean).length >= 2;

/**
 * Similar words for every word, best first. `searchable` says whether a word can be suggested.
 * The score is the chance of meeting word B when the original words behind word A are translated once more, raised
 * for words that are rare elsewhere, so that "army" suggests "troops" rather than "great".
 */
export function similarWords(choices: Choices, searchable: (word: string) => boolean): Record<string, string[]> {
  const originalsOf = new Map<string, Map<string, number>>();
  const originalTotal = new Map<string, number>();
  let total = 0;
  for (const [strongs, words] of choices) {
    for (const [word, evidence] of words) {
      const value = weight(evidence);
      total += value;
      originalTotal.set(strongs, (originalTotal.get(strongs) ?? 0) + value);
      if (!originalsOf.has(word)) originalsOf.set(word, new Map());
      originalsOf.get(word)!.set(strongs, value);
    }
  }
  const wordTotal = new Map([...originalsOf].map(([word, originals]) => [word, [...originals.values()].reduce((sum, value) => sum + value, 0)]));
  const result: Record<string, string[]> = {};
  for (const [word, originals] of [...originalsOf].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const chance = new Map<string, number>();
    for (const [strongs, value] of originals) {
      for (const [other, evidence] of choices.get(strongs)!) {
        if (other === word || !trusted(evidence)) continue;
        chance.set(other, (chance.get(other) ?? 0) + (value / wordTotal.get(word)!) * (weight(evidence) / originalTotal.get(strongs)!));
      }
    }
    const scored = [...chance].flatMap(([other, share]) => {
      const lift = share / (wordTotal.get(other)! / total);
      const sameWord = other.startsWith(word.slice(0, Math.max(4, word.length - 3))) || word.startsWith(other.slice(0, Math.max(4, other.length - 3)));
      return share >= 0.03 && lift >= 8 && !sameWord && searchable(other) ? [{ other, score: share * Math.log2(lift) }] : [];
    }).sort((a, b) => b.score - a.score || (a.other < b.other ? -1 : 1));
    const best = scored.filter(entry => entry.score >= scored[0].score / 8).slice(0, MAX_SUGGESTIONS);
    if (best.length) result[word] = best.map(entry => entry.other);
  }
  return result;
}

/** The base form under which search knows a word, or undefined for a word to ignore. */
export function baseForm(word: string, searchable: (word: string) => boolean): string | undefined {
  const forms = [lemmatizer.verb(word), lemmatizer.noun(word), lemmatizer.adjective(word)].filter(form => form !== word);
  const base = forms.find(searchable) ?? (searchable(word) ? word : lemmatizer.noun(word));
  return base.length < 3 || IGNORED.has(word) || IGNORED.has(base) ? undefined : base;
}

/** One-word meanings in a STEPBible lexicon line: the gloss and, for Hebrew, the list that starts the definition. */
export function definedWords(line: string): { strongs: string; words: string[] } | undefined {
  const [id, extended, , , , grammar, gloss, definition] = line.split('\t');
  if (!/^[HG]\d{4}/.test(id) || definition === undefined || /N-[A-Z]?-?[PL]\b|:N--/.test(grammar)) return undefined; // not names
  const strongs = /^[HG]\d{4,5}[A-Za-z]?/.exec(extended)?.[0] ?? id;
  const meanings = id.startsWith('H') ? `${gloss},${definition.split(/<br>/i)[0]}` : gloss;
  const words = meanings.replace(/<[^>]+>|\([^)]*\)/g, ' ').split(/[;,:/]| or /).map(plainWords).filter(part => part.length === 1 || (part.length === 2 && part[0] === 'to'));
  return { strongs, words: words.map(part => part[part.length - 1]) };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const publicFile = (name: string) => path.join(root, 'public', name);
  const index = { ...JSON.parse(fs.readFileSync(publicFile('_trad_index.json'), 'utf8')), ...JSON.parse(fs.readFileSync(publicFile('_word_index.json'), 'utf8')) };
  const searchable = (word: string) => Object.hasOwn(index, word);
  const choices: Choices = new Map();
  const add = (strongs: string, word: string, change: (evidence: Evidence) => void) => {
    const base = baseForm(word, searchable);
    if (!base) return;
    if (!choices.has(strongs)) choices.set(strongs, new Map());
    const words = choices.get(strongs)!;
    if (!words.has(base)) words.set(base, { traditional: 0, literal: 0, compared: 0, defined: false });
    change(words.get(base)!);
  };
  const lines = (file: string) => fs.readFileSync(file, 'utf8').trimEnd().split('\n').slice(1).map(line => line.split('\t'));
  for (const [strongs, word, traditional, literal] of lines(path.join(root, 'bible', WORD_CHOICES_FILE))) {
    add(strongs, word, evidence => { evidence.traditional += Number(traditional); evidence.literal += Number(literal); });
  }
  const compared = path.join(root, 'bible/compared-words.tsv');
  if (fs.existsSync(compared)) for (const [strongs, word, count] of lines(compared)) add(strongs, word, evidence => { evidence.compared += Number(count); });
  const step = path.join(root, 'src/step-Phase1a');
  for (const file of fs.readdirSync(step).filter(name => /^TBES[HG] /.test(name))) {
    for (const line of fs.readFileSync(path.join(step, file), 'utf8').split('\n')) {
      const entry = definedWords(line);
      if (entry && choices.has(entry.strongs)) for (const word of entry.words) add(entry.strongs, word, evidence => { evidence.defined = true; });
    }
  }
  const names = new Set(lines(path.join(root, 'bible/lexicon.tsv')).flatMap(([, gloss]) => (/^[A-Z][a-z-]+$/.test(gloss) ? [gloss.toLowerCase()] : [])));
  for (const words of choices.values()) for (const word of words.keys()) if (names.has(word)) words.delete(word);
  const result = similarWords(choices, searchable);
  // One word per line, so that diffs stay readable.
  fs.writeFileSync(publicFile('_similar_words.json'), `{\n${Object.entries(result).map(([word, similar]) => `${JSON.stringify(word)}:${JSON.stringify(similar)}`).join(',\n')}\n}\n`);
  console.log(`_similar_words.json: ${Object.keys(result).length} words → public/`);
}

if (!process.env.VITEST) main();
