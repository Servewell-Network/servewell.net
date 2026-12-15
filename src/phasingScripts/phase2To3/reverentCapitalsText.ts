// Reverential capitalization in plain verse text (search results, word study pages).
// Word data carries the traditional verse text (`trad`, words joined by single spaces) and, when some of its
// words are capitalized only out of reverence, their positions (`tc`). Unless the reader turned reverential
// capitalization on, those words are shown with a lowercase first letter. Chapter pages do the same with CSS.

/** Fired on window when the reader turns reverential capitalization on or off. */
export const REVERENT_CAPITALS_EVENT = 'servewell-reverent-capitals-changed';
export const REVERENT_CAPITALS_CLASS = 'reverent-capitals';
export const REVERENT_CAPITALS_STORAGE_KEY = 'servewell-module-reverent-capitals';

/** The verse text as it should be shown: reverential capitals lowercased unless `on`. */
export function withReverentCapitals(trad: string, positions: readonly number[] | undefined, on: boolean): string {
  if (on || !positions?.length || !trad) return trad;
  const words = trad.split(' ');
  for (const position of positions) {
    const word = words[position];
    if (word) words[position] = word.replace(/[A-Z]/, letter => letter.toLowerCase());
  }
  return words.join(' ');
}

/** Whether this page shows reverential capitals (set before drawing from the saved choice, see makeHtmlBase). */
export function reverentCapitalsOn(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains(REVERENT_CAPITALS_CLASS);
}
