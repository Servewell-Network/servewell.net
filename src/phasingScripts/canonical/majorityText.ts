// The Majority (common) text of the New Testament, kept as differences from our Traditional text in
// bible/majority-text.tsv. That file is ours to edit. Here it is compared with the translation tables of the Majority
// Standard Bible (MSB, public domain). One row per difference:
//  - add: words the MSB adds where our Greek source marks the matching words as common but not early. Chapter pages show
//    them inline, in double brackets when both texts are shown: ⟦holy⟧;
//  - change: dropped or reworded places, shown in the word popover, or in place of our words in the Majority text;
//  - footnote: what is left of a footnote once the part that only repeats an addition is taken out.
import fs from 'node:fs';
import path from 'node:path';
import { escapeCell, MAJORITY_TEXT_COLUMNS, MAJORITY_TEXT_FILE, ORIGINAL_COLUMNS, REVERENT_CAPITALS_FILE, REVERENT_CAPITAL_COLUMNS, readTsv, TRADITIONAL_COLUMNS, writeTsv } from './canonicalFormat';

type Row = Record<string, string>;
interface MsbWord { text: string; key: string; greek: string; strongs: string; supplied: boolean }
/** The MSB table our file was last compared with. */
export const MSB_TABLE = 'src/phasingScripts/phase1To2/msb_nt_tables.tsv';

interface Change { from: [number, number]; to: [number, number] }

const keyOf = (text: string) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');
const greekKey = (text: string) => text.normalize('NFD').replace(/[^\p{Script=Greek}]/gu, '').toLowerCase().replace(/ς/g, 'σ');

// MSB verses that have another number in our text. The MSB has the doxology of Romans after 14:23.
const VERSES_NUMBERED_DIFFERENTLY: Record<string, string> = { '2Co13:14': '2Co13:13', 'Rom14:24': 'Rom16:25', 'Rom14:25': 'Rom16:26', 'Rom14:26': 'Rom16:27' };

function readMsb(file: string, names: Map<string, string>): Map<string, MsbWord[]> {
  const verses = new Map<string, { order: number; words: MsbWord[]; lead: string; trail: string }[]>();
  let verse = '';
  for (const line of fs.readFileSync(file, 'utf8').split('\n').slice(1)) {
    const c = line.split('\t');
    if (c[12]?.trim()) {
      const [, book, reference] = /^(.+) (\d+:\d+)$/.exec(c[12].trim())!;
      verse = VERSES_NUMBERED_DIFFERENTLY[`${names.get(book)}${reference}`] ?? `${names.get(book)}${reference}`;
    }
    const clean = (value = '') => value.replace(/<[^>]*>/g, '').trim();
    const raw = clean(c[18]).replace(/\bvvv\b|\. \. \.|^-$|^- /g, ' ').trim();
    if (!verses.has(verse)) verses.set(verse, []);
    if (!raw) {
      // A row whose English is given elsewhere can still carry punctuation for the words around it.
      verses.get(verse)!.push({ order: Number(c[2]), words: [], lead: clean(c[17]), trail: clean(c[19]) + clean(c[20]) });
      continue;
    }
    const parts = raw.split(/\s+/);
    let open = false;
    const words = parts.map((part, index) => {
      if (/^[[{]/.test(part)) open = true;
      const word: MsbWord = {
        text: (index === 0 ? clean(c[17]) : '') + part + (index === parts.length - 1 ? clean(c[19]) + clean(c[20]) : ''),
        key: keyOf(part), greek: greekKey(c[6] ?? ''), strongs: c[11]?.trim() ?? '', supplied: open,
      };
      if (/[\]}]\W*$/.test(part)) open = false;
      return word;
    });
    verses.get(verse)!.push({ order: Number(c[2]), words, lead: '', trail: '' });
  }
  return new Map([...verses].map(([id, rows]) => {
    const words: MsbWord[] = [];
    let lead = '';
    for (const row of rows.sort((a, b) => a.order - b.order)) {
      if (row.trail && words.length) words[words.length - 1].text += row.trail;
      lead += row.lead;
      for (const word of row.words.filter(word => word.key)) {
        words.push({ ...word, text: lead + word.text });
        lead = '';
      }
    }
    return [id, words];
  }));
}

/** Longest-common-subsequence differences between two word lists. */
function differences(a: string[], b: string[]): Change[] {
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const changes: Change[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; continue; }
    const start: [number, number] = [i, j];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) (j >= b.length || (i < a.length && best[i + 1][j] >= best[i][j + 1])) ? i++ : j++;
    changes.push({ from: [start[0], i], to: [start[1], j] });
  }
  // "heavenly Father" / "Father in heaven": changes at most two words apart are one rewording, unless both only add.
  const merged: Change[] = [];
  const adds = (change: Change) => change.from[0] === change.from[1];
  for (const change of changes) {
    const last = merged[merged.length - 1];
    if (last && change.from[0] - last.from[1] <= 2 && !(adds(last) && adds(change))) { last.from[1] = change.from[1]; last.to[1] = change.to[1]; } else merged.push(change);
  }
  return merged;
}

function readTsvLoose(file: string): Row[] {
  const [header, ...lines] = fs.readFileSync(file, 'utf8').trimEnd().split('\n').map(line => line.split('\t'));
  return lines.map(cells => Object.fromEntries(header.map((name, index) => [name, cells[index]])));
}
const strip = (text: string) => text.replace(/[[\]{}]/g, '');
const REVERENT_PRONOUNS = new Set(['He', 'Him', 'His', 'Himself', 'Me', 'My', 'Mine', 'Myself', 'You', 'Your', 'Yours', 'Yourself', 'We', 'Us', 'Our', 'Ours', 'Ourselves']);
const OPENING: Record<string, string> = { '’': '‘', '”': '“' };

/** Positions (from 1) of words capitalized only out of reverence: pronouns inside a sentence, and words that replace one. */
function reverentPositions(words: string[], previous: string, replaced: Row[], reverentIds: Set<string>): string {
  const known = new Set(replaced.filter(row => reverentIds.has(row.id)).map(row => keyOf(row.text)));
  return words.flatMap((word, index) => {
    const before = index ? words[index - 1] : previous;
    const startsSentence = !before || /[.!?:]["”’]*$/.test(before) || /^[“‘]/.test(word);
    const bare = word.replace(/[^A-Za-z]/g, '');
    return /^[A-Z]/.test(bare) && (known.has(keyOf(word)) || (!startsSentence && REVERENT_PRONOUNS.has(bare))) ? [String(index + 1)] : [];
  }).join('+');
}

/** The footnote without a "BYZ and TR include ..." part whose words the Majority text now shows, or undefined to leave it. */
function trimFootnote(html: string, majority: Set<string>): string | undefined {
  const match = /(?:^|;\s*)(?:BYZ and TR|BYZ|TR)(?: include)? <i>(.*?)<\/i>(?:; see [^;]*)?\.?\s*$/.exec(html);
  if (!match) return undefined;
  const words = match[1].replace(/<span[^>]*>\d+<\/span>/g, ' ').replace(/<[^>]*>/g, '').split(/\s+/).map(keyOf).filter(Boolean);
  return words.filter(word => majority.has(word)).length >= words.length * 0.7 ? html.slice(0, match.index).trim() : undefined;
}

/** Compare the text in bibleDir with an MSB table. The rows have no ids yet (see keepIds). */
export function compareWithMsb(bibleDir: string, msbFile: string): Row[] {
  const chapters = readTsvLoose(path.join(bibleDir, 'chapters.tsv'));
  const msb = readMsb(msbFile, new Map(chapters.map(row => [row.book, row.book_abbreviation])));
  const reverentIds = new Set(readTsv(fs.readFileSync(path.join(bibleDir, REVERENT_CAPITALS_FILE), 'utf8'), REVERENT_CAPITAL_COLUMNS, REVERENT_CAPITALS_FILE).map(row => row.id));
  const changes: Row[] = [];
  for (const chapter of chapters.filter(row => Number.parseInt(row.padded_book, 10) >= 40)) {
    const file = (kind: string) => path.join(bibleDir, 'text', `${chapter.path}.${kind}.tsv`);
    const original = readTsv(fs.readFileSync(file('original'), 'utf8'), ORIGINAL_COLUMNS, 'original');
    const rows = readTsv(fs.readFileSync(file('traditional'), 'utf8'), TRADITIONAL_COLUMNS, 'traditional');
    const verses = [...new Set(original.map(row => row.verse))];
    let lastRow: Row | undefined; // the last word of the verse before
    let lastMsb: MsbWord | undefined; // and the MSB's
    for (const [verseIndex, verse] of verses.entries()) {
      const ours = rows.filter(row => row.verse === verse);
      const theirs = msb.get(verse) ?? [];
      const wordRows = ours.filter(row => row.kind === 'word');
      const words = wordRows.flatMap(row => row.text.split(/\s+/).map(part => ({ row, key: keyOf(part) }))).filter(word => word.key);
      const unused = original.filter(row => row.verse === verse);
      const morphemeOf = (word: MsbWord) => (unused.find(row => greekKey(row.script) === word.greek && /not early$/.test(row.source))
        ?? unused.find(row => Number(/\d+/.exec(row.strongs)) === Number(word.strongs) && /^Common.*not early/.test(row.source)));
      const anyMorphemeOf = (word: MsbWord) => morphemeOf(word) ?? unused.find(row => greekKey(row.script) === word.greek) ?? unused.find(row => Number(/\d+/.exec(row.strongs)) === Number(word.strongs));
      const ids = (list: (Row | undefined)[], source: MsbWord[]) => list.map((row, index) => (source[index].supplied || !row ? 'None' : row.id)).join(' ');
      let added = false;
      for (const { from, to } of theirs.length ? differences(words.map(word => word.key), theirs.map(word => word.key)) : []) {
        const majority = theirs.slice(...to);
        const matches = majority.map(morphemeOf);
        if (from[0] === from[1] && matches.filter(Boolean).length * 2 >= majority.length) {
          const previous = from[0] > 0 ? words[from[0] - 1].row : undefined;
          const spoken = previous ?? lastRow;
          const msbBefore = strip((to[0] > 0 ? theirs[to[0] - 1] : lastMsb)?.text ?? '');
          const pauseBefore = previous ? /[.,;:!?—]+$/.exec(msbBefore)?.[0] ?? '' : '';
          const change: Row = { verse, kind: 'add', after: previous?.id ?? '', replaces: '', morphemes: ids(matches, majority), preceding: '', preceding_common: '', preceding_both: '' };
          const common = majority.map(word => strip(word.text));
          const opens = /[“‘]/.test(common.join(' '));
          if (!opens) common[common.length - 1] = common[common.length - 1].replace(/[”’]+$/, '');
          const both = [...common];
          const pauseOurs = /[.,;:!?]+[”’]*$/.exec(previous?.text ?? '')?.[0] ?? '';
          // "to Rome, ⟦the centurion …, but⟧ Paul": the pause before the added words is in both texts and stays there.
          const ending = /^[a-z]/.test(common[0]) && !(pauseOurs && pauseOurs === pauseBefore) ? pauseOurs : '';
          // Where the MSB closes the speech at the same place, the added sentence is the narrator's.
          const closed = /^[A-Z]/.test(common[0]) && !opens && !/[”’]$/.test(msbBefore) ? /[.,!?]([”’]+)$/.exec(spoken?.text ?? '')?.[1] ?? '' : '';
          let opening = '';
          if (ending) {
            // Words that continue the sentence go inside its punctuation: "reward you ⟦openly⟧."
            common[common.length - 1] = common[common.length - 1].replace(/[.,;:!?]+$/, '');
            both[both.length - 1] = `${common[common.length - 1]}⟧${ending}`;
            common[common.length - 1] += ending;
            change.preceding = previous!.id;
            change.preceding_both = previous!.text.slice(0, -ending.length);
            change.preceding_common = change.preceding_both + pauseBefore;
          } else if (closed) {
            // A new sentence after the speech was closed: give it quotation marks of its own in brackets. In the
            // Majority text the speech simply goes on, so the earlier closing marks move to the end.
            opening = [...closed].reverse().map(mark => OPENING[mark]).join('');
            common[common.length - 1] += closed;
            both[both.length - 1] = `${common[common.length - 1]}⟧`;
            change.preceding = spoken!.id;
            change.preceding_common = spoken!.text.slice(0, -closed.length);
            change.preceding_both = spoken!.text;
          } else {
            both[both.length - 1] += '⟧';
            // "love your enemies, bless those who curse you": the MSB can have punctuation before the added words.
            if (previous && pauseBefore && /[\p{L}\p{N}]$/u.test(strip(previous.text))) {
              change.preceding = previous.id;
              change.preceding_common = previous.text + pauseBefore;
              change.preceding_both = previous.text;
            }
          }
          both[0] = `⟦${opening}${both[0]}`;
          changes.push({ ...change, words: common.join(' '), both: both.join(' '), reverent: reverentPositions(common, spoken?.text ?? '', [], reverentIds) });
          added = true;
        } else if (words.length) {
          let common = majority.map(word => strip(word.text));
          let morphemes = ids(majority.map(anyMorphemeOf), majority);
          let replaced = [...new Set(words.slice(...from).map(word => word.row))];
          if (!replaced.length) {
            // An addition our Greek source does not have: shown together with the word next to it.
            const neighbor = words[Math.max(0, from[0] - 1)].row;
            replaced = [neighbor];
            const word = strip(theirs[from[0] > 0 ? to[0] - 1 : to[1]].text);
            common = from[0] > 0 ? [word, ...common] : [...common, word];
            morphemes = from[0] > 0 ? `${neighbor.morpheme || 'None'} ${morphemes}` : `${morphemes} ${neighbor.morpheme || 'None'}`;
          }
          // The MSB tables leave out some closing quotation marks; keep ours where the same punctuation ends the speech.
          const closing = replaced.map(row => /([.,!?])([”’]+)$/.exec(strip(row.text))).filter(match => match !== null);
          const bare = closing.length === 1 ? common.flatMap((word, index) => (word.endsWith(closing[0][1]) ? [index] : [])) : [];
          if (bare.length === 1) common[bare[0]] += closing[0][2];
          const first = wordRows.indexOf(replaced[0]);
          changes.push({
            verse, kind: 'change', after: '', replaces: replaced.map(row => row.id).join('+'), words: common.join(' '), both: '', morphemes,
            reverent: reverentPositions(common, first > 0 ? wordRows[first - 1].text : '', replaced, reverentIds), preceding: '', preceding_common: '', preceding_both: '',
          });
        }
      }
      // Where words were added here, or the whole next verse is new, the footnote about them says nothing more.
      const nextVerse = verses[verseIndex + 1];
      const nextIsNew = nextVerse && msb.has(nextVerse) && !rows.some(row => row.verse === nextVerse && row.kind === 'word');
      if (added || nextIsNew) {
        const shown = new Set([...theirs, ...(nextIsNew ? msb.get(nextVerse)! : [])].map(word => word.key));
        for (const row of ours.filter(row => row.kind === 'Footnotes')) {
          const left = trimFootnote(row.text, shown);
          if (left === undefined) continue;
          changes.push({ verse, kind: 'footnote', after: row.id, replaces: '', words: left, both: '', morphemes: '', reverent: '', preceding: '', preceding_common: '', preceding_both: '' });
        }
      }
      if (wordRows.length) lastRow = wordRows[wordRows.length - 1];
      if (theirs.length) lastMsb = theirs[theirs.length - 1];
    }
  }
  const texts = textById(bibleDir);
  return changes.map(change => {
    const row = Object.fromEntries(MAJORITY_TEXT_COLUMNS.map(column => [column, escapeCell(change[column] ?? '')]));
    return { ...row, ours: oursFor(row, texts) };
  });
}

// ---- our file -----------------------------------------------------------------------------------

export function loadMajority(bibleDir: string): Row[] {
  return readTsv(fs.readFileSync(path.join(bibleDir, MAJORITY_TEXT_FILE), 'utf8'), MAJORITY_TEXT_COLUMNS, MAJORITY_TEXT_FILE);
}

export function saveMajority(bibleDir: string, rows: Row[]) {
  fs.writeFileSync(path.join(bibleDir, MAJORITY_TEXT_FILE), writeTsv(MAJORITY_TEXT_COLUMNS, rows));
}

/** Every New Testament row of the Traditional text, id -> text. */
export function textById(bibleDir: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const chapter of readTsvLoose(path.join(bibleDir, 'chapters.tsv')).filter(row => Number.parseInt(row.padded_book, 10) >= 40)) {
    for (const row of readTsv(fs.readFileSync(path.join(bibleDir, 'text', `${chapter.path}.traditional.tsv`), 'utf8'), TRADITIONAL_COLUMNS, chapter.path)) texts.set(row.id, row.text);
  }
  return texts;
}

const pointers = (row: Row) => (row.kind === 'change' ? row.replaces.split('+') : row.kind === 'footnote' ? [row.after] : row.preceding ? [row.preceding] : []);

/** Our words (or footnote) that a row was written for, as they are now. An addition that does not change the word before it has none. */
export function oursFor(row: Row, texts: Map<string, string>): string {
  return pointers(row).map(id => texts.get(id) ?? `(${id} is gone)`).join(' ');
}

/** Whether every word the row points to is still in the text. */
export const hasItsWords = (row: Row, texts: Map<string, string>) => [row.after, ...pointers(row)].every(id => !id || texts.has(id));

/** Rows written for words of ours that have been edited or removed since. */
export function staleRows(rows: Row[], texts: Map<string, string>): Row[] {
  return rows.filter(row => oursFor(row, texts) !== row.ours || !hasItsWords(row, texts));
}

// ---- ids ----------------------------------------------------------------------------------------

const split = (text: string) => (text ? text.split(' ') : []);
/** A footnote's words are not words of the text. */
const wordsOf = (row: Row) => (row.kind === 'footnote' ? [] : split(row.words));
const numberOf = (id: string) => Number(/\d+$/.exec(id)?.[0] ?? 0);

/** Pairs of positions with equal keys, in order (longest common subsequence). */
function matches(a: string[], b: string[]): [number, number][] {
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i][j] = a[i] === b[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/**
 * Give the new rows of one verse the ids of the rows they replace: "Mat5:44.d1" for a difference and "Mat5:44.m1" for
 * each of its words. Anything new gets a number that the verse has never used.
 */
export function keepIds(next: Row[], previous: Row[], retiredIds: Set<string> = new Set()): Row[] {
  if (!next.length) return [];
  const { verse } = next[0];
  const used = [...previous.flatMap(row => [row.id, ...split(row.word_ids)]), ...retiredIds].filter(id => id.startsWith(`${verse}.`));
  const last: Record<string, number> = {};
  for (const letter of ['d', 'm']) last[letter] = Math.max(0, ...used.filter(id => id.startsWith(`${verse}.${letter}`)).map(numberOf));
  const fresh = (letter: 'd' | 'm') => `${verse}.${letter}${++last[letter]}`;

  const oldWords = previous.flatMap(row => wordsOf(row).map((word, index) => ({ key: keyOf(word), id: split(row.word_ids)[index] })));
  const newKeys = next.flatMap(row => wordsOf(row).map(keyOf));
  const wordIds = new Map(matches(oldWords.map(word => word.key), newKeys).map(([from, to]) => [to, oldWords[from].id]));
  const free = new Set(previous);
  const place = (row: Row) => [row.kind, row.after, row.replaces].join('|');
  let at = 0;
  const rows: Row[] = next.map(row => ({ ...row, word_ids: wordsOf(row).map(() => wordIds.get(at++) ?? fresh('m')).join(' ') }));
  const take = (match: (candidate: Row) => boolean) => {
    const found = [...free].find(match);
    if (found) free.delete(found);
    return found?.id;
  };
  const samePlace = rows.map(row => take(candidate => place(candidate) === place(row)));
  return rows.map((row, index) => ({
    ...row,
    id: samePlace[index] ?? take(candidate => candidate.kind === row.kind && split(candidate.word_ids).some(id => split(row.word_ids).includes(id))) ?? fresh('d'),
  }));
}

/** After an edit of a row's words: words that stayed keep their id and Greek link, new ones get a new id and no link. */
export function rematchWords(before: Row, after: Row, verseRows: Row[], retiredIds: Set<string>): Row {
  const used = [...verseRows.flatMap(row => split(row.word_ids)), ...split(before.word_ids), ...retiredIds].filter(id => id.startsWith(`${before.verse}.m`));
  let last = Math.max(0, ...used.map(numberOf));
  const [oldWords, newWords] = [wordsOf(before), wordsOf(after)];
  const kept = new Map(matches(oldWords.map(keyOf), newWords.map(keyOf)).map(([from, to]) => [to, from]));
  // The same number of words: each one was corrected in place.
  const from = (index: number) => kept.get(index) ?? (oldWords.length === newWords.length ? index : undefined);
  const carry = (column: string, fallback: () => string) => newWords.map((_, index) => {
    const old = from(index);
    return old === undefined ? fallback() : split(before[column])[old];
  }).join(' ');
  return { ...after, word_ids: carry('word_ids', () => `${before.verse}.m${++last}`), morphemes: carry('morphemes', () => 'None') };
}

// ---- comparing and merging ----------------------------------------------------------------------

export interface MajorityReview { verse: string; currentRows: Row[]; proposedRows: Row[] }
export interface MajorityMerge { rows: Row[]; applied: { verse: string; from: string; to: string }[]; review: MajorityReview[]; retired: string[] }

const byVerse = (rows: Row[]) => {
  const verses = new Map<string, Row[]>();
  for (const row of rows) verses.set(row.verse, [...(verses.get(row.verse) ?? []), row]);
  return verses;
};
const content = (rows: Row[] = []) => JSON.stringify(rows.map(row => MAJORITY_TEXT_COLUMNS.filter(column => column !== 'id' && column !== 'word_ids').map(column => row[column])));
export const describeRows = (rows: Row[]) => rows.map(row => (row.kind === 'add' ? row.both : `${row.ours} → ${row.words || '(none)'}`)).join('; ');

/**
 * Three-way merge, verse by verse. base = our old text compared with the old MSB, theirs = our new text compared with the
 * new MSB, ours = bible/majority-text.tsv. A verse nobody edited follows theirs; an edited one becomes a review item.
 */
export function mergeMajority(base: Row[], theirs: Row[], ours: Row[], verseOrder: string[], retiredIds: Set<string> = new Set()): MajorityMerge {
  const [b, t, o] = [byVerse(base), byVerse(theirs), byVerse(ours)];
  const result: MajorityMerge = { rows: [], applied: [], review: [], retired: [] };
  for (const verse of new Set([...verseOrder, ...o.keys()])) {
    const current = o.get(verse) ?? [];
    const proposed = t.get(verse) ?? [];
    if (content(b.get(verse)) === content(proposed) || content(current) === content(proposed)) { result.rows.push(...current); continue; }
    const proposedRows = keepIds(proposed, current, retiredIds);
    if (content(current) !== content(b.get(verse))) {
      result.rows.push(...current);
      result.review.push({ verse, currentRows: current, proposedRows });
      continue;
    }
    result.rows.push(...proposedRows);
    result.applied.push({ verse, from: describeRows(current), to: describeRows(proposedRows) });
    result.retired.push(...retiredBy(current, proposedRows));
  }
  return result;
}

/** Ids that the new rows no longer have. They are never used again. */
export function retiredBy(previous: Row[], next: Row[]): string[] {
  const ids = (rows: Row[]) => rows.flatMap(row => [row.id, ...split(row.word_ids)]);
  const kept = new Set(ids(next));
  return ids(previous).filter(id => !kept.has(id));
}

/** New Testament verses in the order of the text. */
export function versesInOrder(bibleDir: string): string[] {
  return readTsvLoose(path.join(bibleDir, 'chapters.tsv')).filter(row => Number.parseInt(row.padded_book, 10) >= 40).flatMap(chapter =>
    [...new Set(readTsv(fs.readFileSync(path.join(bibleDir, 'text', `${chapter.path}.original.tsv`), 'utf8'), ORIGINAL_COLUMNS, chapter.path).map(row => row.verse))]);
}
