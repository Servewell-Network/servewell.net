// The Majority text of a New Testament verse as plain words, where it differs from ours.
// Search uses it next to the traditional verse text of the word data, which is the Eclectic text.
import type { EnglishInsertion, EnglishWordInfo, MajorityWord } from '../phase1To2/phase2Types';

/** Words joined by single spaces, and the positions of words capitalized only out of reverence. */
export type VerseText = [text: string, reverentCapitals?: number[]];

/** Undefined when the verse reads the same in both texts. */
export function majorityVerseText(snippet: { EnglishHeadingsAndWords: (EnglishWordInfo | EnglishInsertion)[]; MajorityStart?: MajorityWord[] }): VerseText | undefined {
  const words: { text: string; reverent?: boolean }[] = [];
  let differs = false;
  const add = (added: MajorityWord[] | undefined) => {
    for (const word of added ?? []) {
      words.push({ text: word.Common, reverent: word.ReverentCapital });
      differs = true;
    }
  };
  add(snippet.MajorityStart);
  for (const item of snippet.EnglishHeadingsAndWords) {
    if (!('EnglishWord' in item)) continue;
    const { EnglishWord, ReverentCapital, Majority } = item;
    if (Majority?.Replaced) differs = true;
    else words.push({ text: Majority?.Common ?? EnglishWord, reverent: ReverentCapital });
    add(Majority?.After);
  }
  if (!differs) return undefined;
  const reverent = words.flatMap((word, index) => (word.reverent ? [index] : []));
  const text = words.map(word => word.text).join(' ');
  return reverent.length ? [text, reverent] : [text];
}
