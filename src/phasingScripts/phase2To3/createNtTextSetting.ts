import { readPref, writePref } from './sharedPrefs';

// Which New Testament text the Traditional column follows. Chapter pages carry the words of all choices; CSS shows
// the ones that belong to the choice (html.nt-common, html.nt-both, or neither for the Eclectic text).
// The page head applies a saved choice before the page is drawn (makeHtmlBase).
export type NtText = 'early' | 'common' | 'both';

export const NT_TEXT_STORAGE_KEY = 'servewell-nt-text';
export const NT_TEXT_INPUT = 'input[data-setting="nt-text"]';

function show(choice: NtText) {
  document.documentElement.classList.toggle('nt-common', choice === 'common');
  document.documentElement.classList.toggle('nt-both', choice === 'both');
  document.querySelectorAll<HTMLInputElement>(NT_TEXT_INPUT).forEach(input => { input.checked = input.value === choice; });
}

const toChoice = (value: string): NtText => (value === 'common' || value === 'both' ? value : 'early');

export function setNtText(value: string) {
  const choice = toChoice(value);
  show(choice);
  writePref(NT_TEXT_STORAGE_KEY, choice);
}

export function restoreNtText() {
  show(toChoice(readPref(NT_TEXT_STORAGE_KEY)));
}

/** The choice this page shows now. */
export function currentNtText(): NtText {
  const { classList } = document.documentElement;
  return classList.contains('nt-common') ? 'common' : classList.contains('nt-both') ? 'both' : 'early';
}
