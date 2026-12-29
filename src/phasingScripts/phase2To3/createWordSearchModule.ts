import type { AppModule } from './createModuleRegistry';
import {
  type TokenResolution,
  type WordIndex,
  resolveToken,
  parseQueryTokens,
  sortByRarity,
  canonicalNumericForm,
  bestMatchCount,
  findTraditionalWord,
  suggestSimilarWords,
  textsToShow,
} from './wordSearchLogic';
import {
  type LoadedWordData,
  WORDS_BASE_URL,
  loadIndex,
  prefetchIndex,
  fetchWordFile,
  fetchLemmaFiles,
  getIndexSync,
  isIndexLoadFailed,
  getTradIndexSync,
  loadTradIndex,
  prefetchTradIndex,
  loadMajorityText,
  loadSimilarWords,
  majorityTextOf,
  reverentCapitalPositions,
} from './wordSearchFetch';
import { currentNtText } from './createNtTextSetting';
import { REVERENT_CAPITALS_EVENT, reverentCapitalsOn, withReverentCapitals } from './reverentCapitalsText';
import { searchContactsSnapshot, type ContactsSearchField, type ContactsSearchNotes, type ContactsSearchSnapshot } from './contactsSearchLogic';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const POPOVER_ID        = 'ws-search-popover';
const INPUT_ID          = 'ws-search-input';
const RESULTS_ID        = 'ws-search-results';
const TOPBAR_BTN_ID     = 'ws-search-topbar-btn';
const BOTTOMBAR_BTN_ID  = 'ws-search-bottombar-btn';
const MAX_DISPLAYED     = 50;

type SearchScope = 'this-page' | 'bible' | 'contacts';
let activeScope: SearchScope = 'bible';
let contactsSnapshot: ContactsSearchSnapshot | null = null;
let contactsNotes: ContactsSearchNotes = {};
let contactsLoadPromise: Promise<boolean> | null = null;
let contactsGeneration = 0;
let contactsAuthenticated: boolean | null = null;
let contactsAuthKey: string | null = null;
let contactsOwner: string | null = null;
let contactsPageSearchQuarantined = false;

function normalizeContactsNotes(value: unknown): ContactsSearchNotes {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const wrapped = record.byTarget;
  const targets = wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped)
    ? wrapped as Record<string, unknown> : record;
  const notes: ContactsSearchNotes = Object.create(null);
  for (const [target, entries] of Object.entries(targets)) {
    if (!Array.isArray(entries)) continue;
    notes[target] = entries.filter(entry => entry && typeof entry.body === 'string');
  }
  return notes;
}

function rejectContactsAuthorization(status: number, owner: string): boolean {
  if (![401, 403, 404, 409].includes(status) || contactsOwner !== owner) return false;
  contactsGeneration++;
  contactsOwner = null;
  contactsAuthKey = null;
  contactsSnapshot = null;
  contactsNotes = {};
  contactsLoadPromise = null;
  document.getElementById('ws-contacts-group-options')?.replaceChildren();
  if (activeScope === 'contacts') {
    activeSearchId++;
    clearDisplay();
    setStatus(status === 401 ? 'Sign in to search Contacts.' : status === 409 ? 'Confirming account…' : 'Contacts search is not available for this account. Visit My pages to request access.');
  }
  return true;
}

// ---------------------------------------------------------------------------
// Book-code → display name (mirrors wordPageEntry.ts)
// ---------------------------------------------------------------------------

const BOOK_DISPLAY: Record<string, string> = {
  Gen: 'Genesis', Exo: 'Exodus', Lev: 'Leviticus', Num: 'Numbers', Deu: 'Deuteronomy',
  Jos: 'Joshua', Jdg: 'Judges', Rut: 'Ruth',
  '1Sa': '1 Samuel', '2Sa': '2 Samuel', '1Ki': '1 Kings', '2Ki': '2 Kings',
  '1Ch': '1 Chronicles', '2Ch': '2 Chronicles', Ezr: 'Ezra', Neh: 'Nehemiah', Est: 'Esther',
  Job: 'Job', Psa: 'Psalms', Pro: 'Proverbs', Ecc: 'Ecclesiastes', Sol: 'Song of Songs',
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
};
const BOOK_ALIASES: Record<string, string> = { Ezk: 'Eze', Jol: 'Joe', Sng: 'Sol', Nam: 'Nah' };
const BOOK_ORDER: Record<string, number> = Object.fromEntries(Object.keys(BOOK_DISPLAY).map((k, i) => [k, i]));

// ---------------------------------------------------------------------------
// Reverse lookup: user-typed name/abbreviation → canonical book code
// ---------------------------------------------------------------------------

// Each entry: lowercased alias → canonical code in BOOK_DISPLAY
const BOOK_NAME_TO_CODE: Record<string, string> = (() => {
  const m: Record<string, string> = {};
  const add = (alias: string, code: string) => { m[alias.toLowerCase()] = code; };

  // Canonical codes and display names auto-populated
  for (const [code, name] of Object.entries(BOOK_DISPLAY)) {
    add(code, code);
    add(name, code);
    // "1 Kings" → also "1kings"
    add(name.replace(/\s+/g, ''), code);
  }
  // Also register BOOK_ALIASES keys
  for (const [alias, code] of Object.entries(BOOK_ALIASES)) add(alias, code);

  // Common abbreviations not covered by the 3-letter codes
  const extras: Array<[string, string]> = [
    // OT
    ['ge', 'Gen'], ['gn', 'Gen'],
    ['ex', 'Exo'], ['exod', 'Exo'],
    ['lv', 'Lev'],
    ['nm', 'Num'], ['nb', 'Num'],
    ['dt', 'Deu'], ['deut', 'Deu'],
    ['josh', 'Jos'],
    ['judg', 'Jdg'], ['jg', 'Jdg'],
    ['ru', 'Rut'],
    ['1sam', '1Sa'], ['1 sam', '1Sa'], ['i sam', '1Sa'], ['i samuel', '1Sa'],
    ['2sam', '2Sa'], ['2 sam', '2Sa'], ['ii sam', '2Sa'], ['ii samuel', '2Sa'],
    ['1kgs', '1Ki'], ['1 kgs', '1Ki'], ['i kgs', '1Ki'], ['i kings', '1Ki'],
    ['2kgs', '2Ki'], ['2 kgs', '2Ki'], ['ii kgs', '2Ki'], ['ii kings', '2Ki'],
    ['1chr', '1Ch'], ['1 chr', '1Ch'], ['1chron', '1Ch'], ['i chronicles', '1Ch'],
    ['2chr', '2Ch'], ['2 chr', '2Ch'], ['2chron', '2Ch'], ['ii chronicles', '2Ch'],
    ['ezra', 'Ezr'],
    ['neh', 'Neh'],
    ['esth', 'Est'],
    ['ps', 'Psa'], ['pss', 'Psa'], ['psalm', 'Psa'],
    ['prov', 'Pro'], ['pv', 'Pro'],
    ['eccl', 'Ecc'], ['qoh', 'Ecc'],
    ['song', 'Sol'], ['ss', 'Sol'], ['sg', 'Sol'],
    ['song of solomon', 'Sol'], ['canticles', 'Sol'], ['cant', 'Sol'],
    ['isa', 'Isa'],
    ['jer', 'Jer'],
    ['lam', 'Lam'],
    ['ezek', 'Eze'],
    ['dan', 'Dan'],
    ['hos', 'Hos'],
    ['joel', 'Joe'],
    ['amos', 'Amo'],
    ['obad', 'Oba'],
    ['jonah', 'Jon'],
    ['mic', 'Mic'],
    ['nah', 'Nah'],
    ['hab', 'Hab'],
    ['zeph', 'Zep'],
    ['hag', 'Hag'],
    ['zech', 'Zec'],
    ['mal', 'Mal'],
    // NT
    ['matt', 'Mat'], ['mt', 'Mat'],
    ['mk', 'Mrk'], ['mar', 'Mrk'],
    ['lk', 'Luk'],
    ['jn', 'Jhn'], ['joh', 'Jhn'],
    ['acts', 'Act'],
    ['rom', 'Rom'],
    ['1cor', '1Co'], ['1 cor', '1Co'], ['i cor', '1Co'], ['i corinthians', '1Co'],
    ['2cor', '2Co'], ['2 cor', '2Co'], ['ii cor', '2Co'], ['ii corinthians', '2Co'],
    ['gal', 'Gal'],
    ['eph', 'Eph'],
    ['phil', 'Php'], ['php', 'Php'],
    ['col', 'Col'],
    ['1th', '1Th'], ['1 th', '1Th'], ['1thess', '1Th'], ['i thess', '1Th'],
    ['2th', '2Th'], ['2 th', '2Th'], ['2thess', '2Th'], ['ii thess', '2Th'],
    ['1tim', '1Ti'], ['1 tim', '1Ti'], ['i tim', '1Ti'], ['i timothy', '1Ti'],
    ['2tim', '2Ti'], ['2 tim', '2Ti'], ['ii tim', '2Ti'], ['ii timothy', '2Ti'],
    ['titus', 'Tit'],
    ['philem', 'Phm'], ['phlm', 'Phm'],
    ['heb', 'Heb'],
    ['jas', 'Jas'],
    ['1pt', '1Pe'], ['1 pet', '1Pe'], ['i pet', '1Pe'], ['i peter', '1Pe'],
    ['2pt', '2Pe'], ['2 pet', '2Pe'], ['ii pet', '2Pe'], ['ii peter', '2Pe'],
    ['1jn', '1Jn'], ['1 jn', '1Jn'], ['i jn', '1Jn'], ['i john', '1Jn'],
    ['2jn', '2Jn'], ['2 jn', '2Jn'], ['ii jn', '2Jn'], ['ii john', '2Jn'],
    ['3jn', '3Jn'], ['3 jn', '3Jn'], ['iii jn', '3Jn'], ['iii john', '3Jn'],
    ['jude', 'Jud'],
    ['rev', 'Rev'], ['apoc', 'Rev'],
  ];
  for (const [alias, code] of extras) add(alias, code);
  return m;
})();

/**
 * Try to parse the query as a verse reference like "Gen 1:1", "1 Kings 3:5", "Ps 23".
 * Returns { url, display } if matched, null otherwise.
 */
function parseVerseRefQuery(query: string): { url: string; display: string } | null {
  const q = query.trim();
  // Match: optional leading number + book name + whitespace + chapter + optional :verse + optional -endVerse
  // Also accept period as chapter/verse separator e.g. "Gen 1.1"
  const m = q.match(/^((?:\d\s*)?[a-z\s]+?)\s+(\d+)(?:[:.]\s*(\d+)(?:\s*[-\u2013\u2014]\s*(\d+))?)?$/i);
  if (!m) return null;
  const bookRaw = m[1].trim().toLowerCase();
  const chapter = parseInt(m[2], 10);
  const verse = m[3] ? parseInt(m[3], 10) : null;
  const endVerse = m[4] ? parseInt(m[4], 10) : null;

  const code = BOOK_NAME_TO_CODE[bookRaw];
  if (!code) return null;
  const bookName = BOOK_DISPLAY[code];
  if (!bookName) return null;

  let anchor = '';
  let displaySuffix = '';
  if (verse !== null) {
    anchor = endVerse !== null ? `#${verse}-${endVerse}` : `#${verse}`;
    displaySuffix = endVerse !== null ? `:${verse}-${endVerse}` : `:${verse}`;
  }

  const url = `https://servewell.net/-/${bookName.replace(/\s+/g, '-')}/${chapter}${anchor}`;
  const display = `${bookName} ${chapter}${displaySuffix}`;
  return { url, display };
}

function sortCanonical(refs: string[]): string[] {
  return [...refs].sort((a, b) => {
    const ma = a.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
    const mb = b.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
    const ai = ma ? (BOOK_ORDER[BOOK_ALIASES[ma[1]] ?? ma[1]] ?? 999) : 999;
    const bi = mb ? (BOOK_ORDER[BOOK_ALIASES[mb[1]] ?? mb[1]] ?? 999) : 999;
    return (ai - bi) || (parseInt(ma?.[2] ?? '0') - parseInt(mb?.[2] ?? '0')) || (parseInt(ma?.[3] ?? '0') - parseInt(mb?.[3] ?? '0'));
  });
}

function formatVerseRef(ref: string): string {
  const m = ref.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  if (!m) return ref;
  const code = BOOK_ALIASES[m[1]] ?? m[1];
  return `${BOOK_DISPLAY[code] ?? m[1]} ${m[2]}:${m[3]}`;
}

function verseUrl(ref: string): string | null {
  const m = ref.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  if (!m) return null;
  const code = BOOK_ALIASES[m[1]] ?? m[1];
  const bookName = BOOK_DISPLAY[code];
  if (!bookName) return null;
  return `https://servewell.net/-/${bookName.replace(/\s+/g, '-')}/${m[2]}#${m[3]}`;
}

// ---------------------------------------------------------------------------
// HTML helpers
// ---------------------------------------------------------------------------

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const STYLES = `
#ws-search-popover {
  position: fixed;
  top: 62px;
  right: 0.75rem;
  left: 0.75rem;
  width: min(calc(100vw - 1.5rem), 380px);
  box-sizing: border-box;
}
@media (min-width: 540px) {
  #ws-search-popover {
    left: auto;
  }
  #ws-search-input { font-size: 1.05rem; }
  #ws-search-status { font-size: 0.88rem; }
  .ws-sr-verse-link { font-size: 0.97rem; }
  .ws-sr-word-link { font-size: 1rem; }
  #ws-see-text-bar { font-size: 0.85rem; }
  .ws-sr-verse-text { font-size: 0.84rem; }
}
#ws-search-popover {
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--panel);
  padding: 0.65rem 0.75rem 0.5rem;
  margin: 0;
  box-shadow: 0 4px 16px rgba(0,0,0,0.18);
  display: flex;
  flex-direction: column;
  gap: 0;
}
#ws-search-popover:not(:popover-open) { display: none; }
#ws-see-text-bar[hidden] { display: none; }

#ws-search-input {
  width: 100%;
  font-size: 0.97rem;
  padding: 0.35rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.4rem;
  background: var(--bg);
  color: var(--fg);
  box-sizing: border-box;
}

#ws-search-scopes, #ws-contacts-search-fields { display: flex; flex-wrap: wrap; gap: .45rem .8rem; border: 0; padding: .35rem 0; margin: 0; font-size: .82rem; color: var(--fg); }
#ws-search-scopes label, #ws-contacts-search-fields label { display: inline-flex; align-items: center; gap: .25rem; color: var(--fg); }
#ws-search-popover input, #ws-search-popover select, #ws-search-popover button { color: var(--fg); }
#ws-search-popover input[type="radio"], #ws-search-popover input[type="checkbox"] { accent-color: #2563eb; }
#ws-contacts-search-options { display: grid; gap: .35rem; padding: .2rem 0 .45rem; }
#ws-contacts-search-options[hidden] { display: none; }
#ws-contacts-group-filter { border-top: 1px solid var(--border); padding-top: .25rem; color: var(--fg); }
#ws-contacts-group-filter summary { cursor: pointer; color: var(--fg); font-size: .84rem; }
#ws-contacts-group-options { display: flex; flex-wrap: wrap; gap: .3rem .65rem; padding: .4rem 0 .1rem; }
#ws-contacts-group-options label { display: inline-flex; align-items: center; gap: .25rem; color: var(--fg); font-size: .8rem; }
#ws-contacts-group-empty { color: var(--muted); font-size: .78rem; }
.ws-contact-result { display: grid; gap: .15rem; padding: .45rem .5rem; color: var(--fg); text-decoration: none; }
.ws-contact-result:hover, .ws-contact-result:focus { background: var(--bg); }
.ws-contact-result small { color: var(--muted); line-height: 1.35; }
.ws-contact-highlight { outline: 2px solid #d56f13; outline-offset: 3px; }
.ws-contact-cue { color: #d56f13; font-size: .9em; animation: ws-contact-cue 0.6s ease-in-out 3 alternate; }
@keyframes ws-contact-cue { to { transform: translateX(4px); } }
@media (prefers-reduced-motion: reduce) { .ws-contact-cue { animation: none; } }

#ws-search-status {
  font-size: 0.8rem;
  color: var(--muted);
  min-height: 1.3em;
  padding: 0.25rem 0.1rem 0.1rem;
}

#ws-search-results {
  list-style: none;
  padding: 0;
  margin: 0;
  max-height: 55vh;
  overflow-y: auto;
  overscroll-behavior: contain;
}

#ws-search-results li {
  border-top: 1px solid var(--border);
}
#ws-search-results:empty { border: none; }

.ws-sr-verse-link {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.5rem;
  padding: 0.4rem 0.4rem;
  text-decoration: none;
  color: var(--fg);
  font-size: 0.88rem;
}
.ws-sr-verse-link:hover, .ws-sr-verse-link:focus {
  background: var(--bg);
  border-radius: 0.3rem;
}
.ws-sr-ref { font-weight: 600; white-space: nowrap; }
.ws-sr-hint {
  font-size: 0.78rem;
  color: var(--muted);
  padding: 0.35rem 0.4rem 0.1rem;
  font-style: italic;
  border-top: none !important;
}
.ws-sr-word-link {
  display: block;
  padding: 0.38rem 0.4rem;
  border-radius: 0.35rem;
  text-decoration: none;
  color: var(--fg);
  font-size: 0.9rem;
}
.ws-sr-word-link:hover, .ws-sr-word-link:focus { background: var(--bg); }
button.ws-sr-word-link { background: none; border: none; cursor: pointer; text-align: left; width: 100%; font-family: inherit; }
.ws-sr-trad-hint { color: var(--muted); font-style: italic; font-size: 0.85em; }
.ws-sr-ws-lemma { font-weight: 700; letter-spacing: 0.04em; }
.ws-sr-count {
  font-size: 0.78em;
  color: var(--muted);
  margin-left: 0.35em;
}
#ws-see-text-bar {
  font-size: 0.78rem;
  color: var(--muted);
  padding: 0.15rem 0.1rem 0;
  display: flex;
  gap: 0.6rem;
  align-items: center;
}
#ws-see-text-bar label { cursor: pointer; user-select: none; display: inline-flex; align-items: center; gap: 0.3em; }
.ws-sr-verse-text {
  font-size: 0.76rem;
  padding: 0.15rem 0.4rem 0.3rem;
  color: var(--muted);
  line-height: 1.55;
}
.ws-sr-trad { font-size: 0.9rem; }
#ws-similar-words { font-size: 0.8rem; color: var(--muted); margin: 0.15rem 0 0.25rem; line-height: 1.7; }
#ws-similar-words button {
  border: 1px solid var(--border);
  border-radius: 0.8rem;
  background: none;
  color: var(--ink, inherit);
  font: inherit;
  padding: 0 0.5rem;
  cursor: pointer;
}
#ws-similar-words button:hover { background: var(--hover-bg); color: var(--hover-fg); }
.ws-sr-text-label { font-weight: 600; }
.ws-sr-nav-link {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.4rem 0.4rem;
  text-decoration: none;
  color: var(--fg);
  font-size: 0.9rem;
  font-weight: 600;
}
.ws-sr-nav-link:hover, .ws-sr-nav-link:focus { background: var(--bg); border-radius: 0.3rem; }
.ws-sr-nav-link::before { content: '→'; color: var(--muted); font-weight: 400; }
.ws-sr-partial .ws-sr-ref { font-weight: 400; }
.ws-sr-partial { opacity: 0.7; }
.ws-sr-verse-text mark {
  background: #ffe08a;
  color: #1a1a1a;
  border-radius: 0.1em;
  padding: 0 0.1em;
}
:root[data-theme="dark"] .ws-sr-verse-text mark {
  background: #7a5f00;
  color: #f5e6a3;
}
`;

// ---------------------------------------------------------------------------
// DOM injection — run once on first activate
// ---------------------------------------------------------------------------

let injected = false;

function injectOnce(): void {
  if (injected) return;
  injected = true;
  activeScope = window.location.pathname.startsWith('/my/contacts/') ? 'contacts' : 'bible';

  if (!document.getElementById('ws-search-styles')) {
    const style = document.createElement('style');
    style.id = 'ws-search-styles';
    style.textContent = STYLES;
    document.head.appendChild(style);
  }

  if (!document.getElementById(POPOVER_ID)) {
    const popover = document.createElement('div');
    popover.id = POPOVER_ID;
    popover.setAttribute('popover', '');
    popover.innerHTML = `
<fieldset id="ws-search-scopes" aria-label="Search scope">
  <label><input type="radio" name="ws-search-scope" value="this-page"> This page</label>
  <label><input type="radio" name="ws-search-scope" value="bible"> Bible</label>
  <label><input type="radio" name="ws-search-scope" value="contacts"> Contacts</label>
</fieldset>
<input id="${INPUT_ID}" type="search" placeholder="Search…" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Search">
<div id="ws-contacts-search-options" hidden>
  <fieldset id="ws-contacts-search-fields" aria-label="Search in">
    <label><input type="checkbox" data-contacts-search-field="uniqueName" checked> Unique Name</label>
    <label><input type="checkbox" data-contacts-search-field="casualName" checked> Casual Name</label>
    <label><input type="checkbox" data-contacts-search-field="birthdate" checked> Birthdate</label>
    <label><input type="checkbox" data-contacts-search-field="friends" checked> Friends</label>
    <label><input type="checkbox" data-contacts-search-field="groups" checked> Groups</label>
    <label><input type="checkbox" data-contacts-search-field="otherNotes" checked> Other Notes</label>
    <label><input type="checkbox" data-contacts-search-field="popoverNotes" checked> Popover notes</label>
  </fieldset>
  <details id="ws-contacts-group-filter">
    <summary>Filter by group</summary>
    <div id="ws-contacts-group-options"></div>
    <span id="ws-contacts-group-empty" hidden>No groups yet.</span>
  </details>
</div>
<div id="ws-search-status" aria-live="polite"></div><div id="ws-similar-words" hidden></div><div id="ws-see-text-bar">Show: <label><input type="checkbox" id="ws-show-lit"> Literal</label> <label><input type="checkbox" id="ws-show-trad"> Traditional</label></div><ul id="${RESULTS_ID}" role="list" aria-label="Search results"></ul>`;
    document.body.appendChild(popover);
  }

  const scopeRadios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="ws-search-scope"]'));
  for (const radio of scopeRadios) radio.checked = radio.value === activeScope;
  syncSearchScopeUi();
  scopeRadios.forEach(radio => radio.addEventListener('change', () => {
    if (!radio.checked) return;
    activeSearchId++;
    activeScope = radio.value as SearchScope;
    syncSearchScopeUi();
    clearDisplay();
    const query = (document.getElementById(INPUT_ID) as HTMLInputElement | null)?.value || '';
    if (activeScope === 'contacts') {
      const searchId = activeSearchId;
      void ensureContactsSnapshot().then(ready => {
        if (ready && query && searchId === activeSearchId && activeScope === 'contacts') void handleInput(query);
      });
    } else if (query) void handleInput(query);
  }));
  document.querySelectorAll<HTMLInputElement>('[data-contacts-search-field]').forEach(input => input.addEventListener('change', () => {
    if (activeScope === 'contacts') void handleInput((document.getElementById(INPUT_ID) as HTMLInputElement | null)?.value || '');
  }));
  window.addEventListener('servewell-contacts-snapshot', event => {
    const detail = (event as CustomEvent).detail;
    const sample = detail?.sample === true && document.getElementById('contact-sample-snapshot');
    if (!sample && (!contactsOwner || detail?.ownerId !== contactsOwner)) return;
    if (!detail?.snapshot || !Array.isArray(detail.snapshot.contacts) || !Array.isArray(detail.snapshot.groups)) return;
    contactsGeneration++;
    contactsSnapshot = detail.snapshot as ContactsSearchSnapshot;
    contactsNotes = normalizeContactsNotes(detail.notes);
    contactsLoadPromise = Promise.resolve(true);
    populateContactsGroupFilter();
    if (activeScope === 'contacts') void handleInput((document.getElementById(INPUT_ID) as HTMLInputElement | null)?.value || '');
  });
  window.addEventListener('servewell-auth-changed', event => {
    const detail = (event as CustomEvent).detail;
    const authenticated = Boolean(detail?.authenticated);
    const owner = authenticated && typeof detail?.userId === 'string' && detail.userId ? detail.userId : null;
    if (window.location.pathname === '/my/contacts/' && !document.getElementById('contact-sample-snapshot')) {
      if (detail?.source === 'contacts-shield' && authenticated && owner) {
        contactsPageSearchQuarantined = false;
      } else if (detail?.status === 'pending' || detail?.status === 'unavailable' || !owner || (contactsOwner && owner !== contactsOwner)) {
        contactsPageSearchQuarantined = true;
        if (activeScope === 'this-page') {
          activeSearchId++;
          clearDisplay();
        }
      }
    }
    const authKey = JSON.stringify([authenticated, owner, Array.isArray(detail?.roles) ? [...detail.roles].sort() : []]);
    const initial = contactsAuthenticated === null;
    if (!initial && authKey === contactsAuthKey) return;
    contactsAuthenticated = authenticated;
    contactsAuthKey = authKey;
    contactsOwner = owner;
    contactsGeneration++;
    contactsSnapshot = null;
    contactsNotes = {};
    contactsLoadPromise = null;
    document.getElementById('ws-contacts-group-options')?.replaceChildren();
    if (activeScope === 'contacts') {
      activeSearchId++;
      clearDisplay();
      const query = (document.getElementById(INPUT_ID) as HTMLInputElement | null)?.value || '';
      if (query || document.getElementById('contact-sample-snapshot')) void handleInput(query);
      else if (!owner) setStatus(authenticated ? 'Confirming account…' : 'Sign in to search Contacts.');
    }
  });
  // Wire popovertarget on both search buttons so browser handles open/close/dismiss.
  for (const id of [TOPBAR_BTN_ID, BOTTOMBAR_BTN_ID]) {
    document.getElementById(id)?.setAttribute('popovertarget', POPOVER_ID);
  }

  document.getElementById(POPOVER_ID)?.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState === 'open') {
      activeScope = window.location.pathname.startsWith('/my/contacts/') ? 'contacts' : 'bible';
      scopeRadios.forEach(radio => { radio.checked = radio.value === activeScope; });
      syncSearchScopeUi();
      setTimeout(() => (document.getElementById(INPUT_ID) as HTMLInputElement | null)?.focus(), 30);
      if (activeScope !== 'contacts') {
        prefetchIndex();
        prefetchTradIndex();
        void loadMajorityText();
      }
    } else {
      // Clear on close so it's fresh next open.
      activeSearchId++;
      const inp = document.getElementById(INPUT_ID) as HTMLInputElement | null;
      if (inp) inp.value = '';
      clearDisplay();
    }
  });

  document.getElementById(INPUT_ID)?.addEventListener('input', (e) => {
    handleInput((e.target as HTMLInputElement).value);
  });
  // Delegated handler for word-suggestion buttons (two-step preview flow).
  document.getElementById(RESULTS_ID)?.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-lemma]');
    if (!btn) return;
    const lemma = btn.getAttribute('data-lemma');
    if (!lemma) return;
    const tradKey = btn.getAttribute('data-trad-key');
    // For trad suggestions, put the trad key in the input and force-resolve it
    // to the lemma so handleInput shows trad-filtered results (like 'dimly' → 'darken').
    const searchValue = tradKey || lemma;
    if (tradKey) pendingTradResolutions.set(tradKey, lemma);
    const inp = document.getElementById(INPUT_ID) as HTMLInputElement | null;
    if (inp) inp.value = searchValue;
    handleInput(searchValue);
  });
  document.getElementById(INPUT_ID)?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && currentVerseUrl) {
      e.preventDefault();
      window.location.href = currentVerseUrl;
    }
  });
  for (const id of ['ws-show-lit', 'ws-show-trad']) {
    document.getElementById(id)?.addEventListener('change', () => { void updateVerseText(); });
  }
}

// ---------------------------------------------------------------------------
// Display helpers
// ---------------------------------------------------------------------------

function setStatus(msg: string): void {
  const el = document.getElementById('ws-search-status');
  if (el) el.textContent = msg;
}

function syncSearchScopeUi(): void {
  const contactsOptions = document.getElementById('ws-contacts-search-options');
  const showText = document.getElementById('ws-see-text-bar');
  const input = document.getElementById(INPUT_ID) as HTMLInputElement | null;
  if (contactsOptions) contactsOptions.hidden = activeScope !== 'contacts';
  if (showText) showText.hidden = activeScope !== 'bible';
  if (input) {
    input.placeholder = activeScope === 'contacts' ? 'Search contacts…' : activeScope === 'this-page' ? 'Search this page…' : 'Search Bible words…';
    input.setAttribute('aria-label', activeScope === 'contacts' ? 'Search contacts' : activeScope === 'this-page' ? 'Search this page' : 'Search Bible words');
  }
}

function populateContactsGroupFilter(): void {
  const options = document.getElementById('ws-contacts-group-options');
  const empty = document.getElementById('ws-contacts-group-empty');
  if (!options || !empty || !contactsSnapshot) return;
  const selected = new Set(Array.from(options.querySelectorAll<HTMLInputElement>('input:checked'), input => input.value));
  options.replaceChildren();
  empty.hidden = contactsSnapshot.groups.length > 0;
  for (const group of contactsSnapshot.groups) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox'; checkbox.value = group.id; checkbox.checked = selected.has(group.id);
    checkbox.addEventListener('change', () => {
      if (activeScope === 'contacts') void handleInput((document.getElementById(INPUT_ID) as HTMLInputElement | null)?.value || '');
    });
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(group.groupName));
    options.appendChild(label);
  }
}

async function ensureContactsSnapshot(): Promise<boolean> {
  if (contactsSnapshot) return true;
  if (contactsLoadPromise) return contactsLoadPromise;
  const sample = document.getElementById('contact-sample-snapshot');
  if (sample) {
    try {
      const snapshot = JSON.parse(sample.textContent || '{}') as ContactsSearchSnapshot;
      if (!Array.isArray(snapshot.contacts) || !Array.isArray(snapshot.groups)) throw new Error('Invalid sample.');
      contactsSnapshot = snapshot;
      contactsNotes = normalizeContactsNotes(JSON.parse(document.getElementById('contact-popover-notes')?.textContent || '{}'));
      populateContactsGroupFilter();
      return true;
    } catch {
      setStatus('Could not load Contacts.');
      return false;
    }
  }
  if (!contactsOwner) {
    setStatus(contactsAuthenticated === false ? 'Sign in to search Contacts.' : 'Confirming account…');
    return false;
  }
  const owner = contactsOwner;
  const generation = contactsGeneration;
  contactsLoadPromise = (async () => {
    setStatus('Loading Contacts…');
    try {
      const response = await fetch('/api/my/contacts', { headers: { Accept: 'application/json', 'X-Contacts-Owner': owner }, cache: 'no-store' });
      if (rejectContactsAuthorization(response.status, owner)) return false;
      if (generation !== contactsGeneration) return false;
      if (!response.ok) throw new Error('Could not load Contacts.');
      const snapshot = await response.json() as ContactsSearchSnapshot;
      if (generation !== contactsGeneration) return false;
      const notesResponse = await fetch('/api/my/contacts/notes', { headers: { Accept: 'application/json', 'X-Contacts-Owner': owner }, cache: 'no-store' });
      if (rejectContactsAuthorization(notesResponse.status, owner)) return false;
      if (generation !== contactsGeneration) return false;
      const notes = notesResponse.ok ? normalizeContactsNotes(await notesResponse.json()) : {};
      if (generation !== contactsGeneration) return false;
      contactsSnapshot = snapshot;
      contactsNotes = notes;
      populateContactsGroupFilter();
      setStatus('');
      return true;
    } catch {
      if (generation !== contactsGeneration) return false;
      contactsSnapshot = null;
      contactsNotes = {};
      setStatus('Could not load Contacts.');
      return false;
    } finally {
      if (generation === contactsGeneration) contactsLoadPromise = null;
    }
  })();
  return contactsLoadPromise;
}

async function handleContactsSearch(query: string, searchId: number): Promise<void> {
  const list = document.getElementById(RESULTS_ID);
  if (!(list instanceof HTMLUListElement)) return;
  const ready = await ensureContactsSnapshot();
  if (searchId !== activeSearchId) return;
  if (!ready || !contactsSnapshot) { list.replaceChildren(); return; }
  const fields = Array.from(document.querySelectorAll<HTMLInputElement>('[data-contacts-search-field]:checked'))
    .map(input => input.dataset.contactsSearchField as ContactsSearchField);
  const groupIds = Array.from(document.querySelectorAll<HTMLInputElement>('#ws-contacts-group-options input:checked'), input => input.value);
  const terms = query.trim();
  if (!terms && !groupIds.length) {
    list.replaceChildren();
    setStatus('Enter search terms or choose a group.');
    return;
  }
  const results = searchContactsSnapshot(contactsSnapshot, contactsNotes, terms, fields, groupIds);
  list.replaceChildren();
  setStatus(results.length ? `${results.length} contact${results.length === 1 ? '' : 's'} found.` : 'No matching contacts.');
  for (const result of results.slice(0, MAX_DISPLAYED)) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'ws-contact-result';
    link.href = `/my/contacts/#contact-${encodeURIComponent(result.contactId)}`;
    const title = document.createElement('strong');
    title.textContent = result.uniqueName;
    const detail = document.createElement('small');
    detail.textContent = `${result.matchingFields.join(', ') || 'Group filter'}: ${result.excerpt}`;
    link.appendChild(title);
    link.appendChild(detail);
    link.addEventListener('click', event => {
      if (window.location.pathname !== '/my/contacts/') return;
      const target = document.getElementById(`contact-${result.contactId}`);
      if (!target) return;
      event.preventDefault();
      history.replaceState(null, '', `#contact-${encodeURIComponent(result.contactId)}`);
      target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      target.classList.add('ws-contact-highlight');
      const trigger = target.querySelector('.contact-trigger');
      if (trigger) {
        const cue = document.createElement('span');
        cue.className = 'ws-contact-cue';
        cue.textContent = ' ☞';
        cue.setAttribute('aria-hidden', 'true');
        trigger.appendChild(cue);
        setTimeout(() => cue.remove(), 1800);
      }
      setTimeout(() => target.classList.remove('ws-contact-highlight'), 1800);
    });
    item.appendChild(link);
    list.appendChild(item);
  }
}

function handleThisPageSearch(query: string): void {
  const list = document.getElementById(RESULTS_ID);
  if (!(list instanceof HTMLUListElement)) return;
  if (contactsPageSearchQuarantined && window.location.pathname === '/my/contacts/') {
    list.replaceChildren();
    setStatus('Contacts are hidden until account verification completes.');
    return;
  }
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const page = document.querySelector('.chapter-page') || document.querySelector('main') || document.body;
  const text = page.textContent || '';
  const normalized = text.toLocaleLowerCase();
  list.replaceChildren();
  if (!terms.length) { setStatus(''); return; }
  if (!terms.every(term => normalized.includes(term))) { setStatus('No matches on this page.'); return; }
  const firstTerm = terms[0];
  const index = normalized.indexOf(firstTerm);
  const excerpt = text.slice(Math.max(0, index - 60), Math.min(text.length, index + firstTerm.length + 100)).replace(/\s+/g, ' ').trim();
  const item = document.createElement('li');
  const result = document.createElement('a');
  result.className = 'ws-contact-result';
  result.href = window.location.pathname + window.location.search;
  const title = document.createElement('strong'); title.textContent = document.title || 'This page';
  const detail = document.createElement('small'); detail.textContent = excerpt;
  result.appendChild(title); result.appendChild(detail); item.appendChild(result); list.appendChild(item);
  setStatus('Match on this page.');
}

/** Suggest words that translate the same original words as the typed ones. Clicking one searches for it instead. */
async function showSimilarWords(words: { typed: string; lemma?: string }[], searchId: number): Promise<void> {
  const index = await loadSimilarWords();
  const box = document.getElementById('ws-similar-words');
  if (!box || searchId !== activeSearchId) return;
  const suggestions = suggestSimilarWords(words, index);
  box.hidden = suggestions.length === 0;
  box.replaceChildren(...(suggestions.length ? ['Try also: '] : []), ...suggestions.flatMap(({ typed, similar }) => [
    ...(suggestions.length > 1 ? [` ${typed} → `] : []),
    ...similar.flatMap(word => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = word;
      button.setAttribute('aria-label', `Search for ${word} instead of ${typed}`);
      button.addEventListener('click', () => {
        const input = document.getElementById(INPUT_ID) as HTMLInputElement | null;
        if (!input) return;
        input.value = input.value.trim().split(/\s+/).map(part => (part === typed ? word : part)).join(' ');
        input.focus();
        void handleInput(input.value);
      });
      return [button, ' '];
    }),
  ]));
}

function hideSimilarWords(): void {
  const box = document.getElementById('ws-similar-words');
  if (box) box.hidden = true;
}

function clearDisplay(): void {
  hideSimilarWords();
  const ul = document.getElementById(RESULTS_ID);
  if (ul) ul.innerHTML = '';
  setStatus('');
  currentAllRenderingsByVerse = new Map();
  currentLitByVerse = new Map();
  currentTradByVerse = new Map();
  currentVerseUrl = null;
  for (const id of ['ws-show-lit', 'ws-show-trad']) {
    const cb = document.getElementById(id) as HTMLInputElement | null;
    if (cb) cb.checked = false;
  }
}

/** Fallback: show word-index suggestion buttons (two-step: click to preview verses, then navigate). */
/**
 * If the query looks like the start of a Bible book name (≥2 chars, no digit
 * chapter suffix yet), return a nav-link HTML snippet for "<Book> 1".
 * Returns empty string if no book matches.
 */
function bookSuggestionHtml(query: string): string {
  const q = query.trim().toLowerCase();
  // Must be ≥2 chars and must NOT already contain a chapter number — those are
  // handled by parseVerseRefQuery which takes over first.
  if (q.length < 2 || /\d/.test(q)) return '';
  // Exact or prefix match against BOOK_NAME_TO_CODE keys.
  let code: string | undefined = BOOK_NAME_TO_CODE[q];
  if (!code) {
    for (const [alias, c] of Object.entries(BOOK_NAME_TO_CODE)) {
      if (alias.startsWith(q)) { code = c; break; }
    }
  }
  if (!code) return '';
  const bookName = BOOK_DISPLAY[code];
  if (!bookName) return '';
  const url = `https://servewell.net/-/${bookName.replace(/\s+/g, '-')}/1`;
  return `<li><a class="ws-sr-nav-link" href="${esc(url)}">${esc(bookName)} 1</a></li>`;
}

function showWordLinks(
  matches: string[],
  idx: WordIndex,
  tradSuggestions: Array<{ lemma: string; tradKey: string }> = [],
  bookSugHtml = '',
): void {
  const ul = document.getElementById(RESULTS_ID);
  if (!ul) return;
  // Trad suggestions: clicking puts the tradKey back in the search box (not the lemma).
  const tradItems = tradSuggestions.map(({ lemma, tradKey }) => {
    const count = idx[lemma];
    const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : '';
    return `<li><button class="ws-sr-word-link" data-lemma="${esc(lemma)}" data-trad-key="${esc(tradKey)}">${esc(lemma)}${countHtml} <span class="ws-sr-trad-hint">(${esc(tradKey)})</span></button></li>`;
  }).join('');
  const wordItems = matches.map((lemma) => {
    const count = idx[lemma];
    const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : '';
    return `<li><button class="ws-sr-word-link" data-lemma="${esc(lemma)}">${esc(lemma)}${countHtml}</button></li>`;
  }).join('');
  ul.innerHTML = bookSugHtml + tradItems + wordItems;
}

/** Render verse result rows. Optional wordStudyHtml is prepended before verse items (for single-word queries). */
function showVerseResults(
  verseRefs: string[],
  primaryLemma: string,
  resolvedCount: number,
  hasOverflow: boolean,
  wordStudyHtml = '',
  partialRefs: string[] = [],
  partialLabel = 'Partial Matches:',
  bookSugHtml = '',
): void {
  const ul = document.getElementById(RESULTS_ID);
  if (!ul) return;

  const slice = verseRefs.slice(0, MAX_DISPLAYED);
  const items = slice.map((vr) => {
    const display = formatVerseRef(vr);
    const url = verseUrl(vr);
    const textDivs = `<div class="ws-sr-verse-text ws-sr-lit" hidden></div><div class="ws-sr-verse-text ws-sr-trad" hidden></div>`;
    return url
      ? `<li data-vr="${esc(vr)}"><a class="ws-sr-verse-link" href="${esc(url)}"><span class="ws-sr-ref">${esc(display)}</span></a>${textDivs}</li>`
      : `<li data-vr="${esc(vr)}"><span class="ws-sr-verse-link"><span class="ws-sr-ref">${esc(display)}</span></span>${textDivs}</li>`;
  }).join('');

  const overflow = hasOverflow ? '+' : '';
  const hint = verseRefs.length > MAX_DISPLAYED
    ? `<li class="ws-sr-hint">Showing ${MAX_DISPLAYED} of ${verseRefs.length}${overflow} — keep typing to narrow down</li>`
    : '';
  const versesHint = wordStudyHtml && verseRefs.length > 0
    ? `<li class="ws-sr-hint">Matching verses:</li>`
    : '';

  // Partial matches section: shown when multi-word search yields < 10 exact results,
  // OR for trad-filtered single-word (resolvedCount === 0) to show remaining lemma verses.
  const showPartials = resolvedCount !== 1 && partialRefs.length > 0 && (resolvedCount === 0 || verseRefs.length < 10);
  const partialSection = showPartials
    ? `<li class="ws-sr-hint">${esc(partialLabel)}</li>` +
      partialRefs.slice(0, 20).map((vr) => {
        const display = formatVerseRef(vr);
        const url = verseUrl(vr);
        const textDivs = `<div class="ws-sr-verse-text ws-sr-lit" hidden></div><div class="ws-sr-verse-text ws-sr-trad" hidden></div>`;
        return url
          ? `<li data-vr="${esc(vr)}"><a class="ws-sr-verse-link ws-sr-partial" href="${esc(url)}"><span class="ws-sr-ref">${esc(display)}</span></a>${textDivs}</li>`
          : `<li data-vr="${esc(vr)}"><span class="ws-sr-verse-link ws-sr-partial"><span class="ws-sr-ref">${esc(display)}</span></span>${textDivs}</li>`;
      }).join('')
    : '';

  ul.innerHTML = bookSugHtml + wordStudyHtml + versesHint + items + hint + partialSection;

  const overflowNote = '';
  if (resolvedCount > 1) {
    setStatus(`${verseRefs.length}${overflow} verses match all terms`);
  } else {
    setStatus(`${verseRefs.length}${overflow} verses for "${primaryLemma}"${verseRefs.length ? ' — type more words to narrow' : ''}`);
  }
  const litCb = document.getElementById('ws-show-lit') as HTMLInputElement | null;
  const tradCb = document.getElementById('ws-show-trad') as HTMLInputElement | null;
  if (litCb?.checked || tradCb?.checked) { void updateVerseText(); }
}

// ---------------------------------------------------------------------------
// Active search — cancel stale searches on new input
// ---------------------------------------------------------------------------

let activeSearchId = 0;
let currentAllRenderingsByVerse = new Map<string, Set<string>>();
let currentLitByVerse = new Map<string, string>();
let currentTradByVerse = new Map<string, string>();
let currentVerseUrl: string | null = null;
// Raw words typed by the user (before stop-word filtering/lemmatization).
// Used to highlight exactly what was typed (e.g. "stones" even if lemma is "stone").
let currentRawTerms: string[] = [];
// When a trad suggestion button is clicked with data-trad-key, we put the trad key
// in the input and set a forced resolution so handleInput resolves it via trad
// (bypassing ambiguous word-index prefix detection for that token).
const pendingTradResolutions = new Map<string, string>(); // tradKey → lemma

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightRenderings(text: string, renderings: Set<string>): string {
  let result = esc(text);
  for (const rendering of renderings) {
    const noTags = rendering.replace(/<[^>]*>/g, ' ').replace(/\[[^\]]*\]/g, ' ').trim();
    // Numeric tokens (digits with optional commas, e.g. '180,000'): skip the
    // special-char stripping so the comma is preserved for a literal \b...\b match.
    if (/^[\d,]+$/.test(noTags) && noTags.length >= 2) {
      try {
        result = result.replace(new RegExp(`\\b(${escapeRegex(noTags)})\\b`, 'gi'), '<mark>$1</mark>');
      } catch { /* ignore bad patterns */ }
      continue;
    }
    const cleaned = noTags.replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned || cleaned.length < 2) continue;
    try {
      result = result.replace(new RegExp(`\\b(${escapeRegex(cleaned)})\\b`, 'gi'), '<mark>$1</mark>');
    } catch { /* ignore bad patterns */ }
  }
  return result;
}

/** The traditional text of a result. In the New Testament that can be two texts; see textsToShow. */
function traditionalTextHtml(vr: string, renderings: Set<string>): string {
  const typed = currentRawTerms.map(term => new RegExp(`\\b${escapeRegex(term)}\\b`, 'i'));
  return textsToShow(currentTradByVerse.get(vr) ?? '', majorityTextOf(vr), currentNtText(), typed).map(({ text, label }) => {
    const html = highlightRenderings(withReverentCapitals(text, reverentCapitalPositions(text), reverentCapitalsOn()), renderings);
    return `<div>${label ? `<span class="ws-sr-text-label">${label}:</span> ` : ''}${html}</div>`;
  }).join('');
}

async function updateVerseText(): Promise<void> {
  const ul = document.getElementById(RESULTS_ID);
  if (!ul) return;
  const showLit = (document.getElementById('ws-show-lit') as HTMLInputElement | null)?.checked ?? false;
  const showTrad = (document.getElementById('ws-show-trad') as HTMLInputElement | null)?.checked ?? false;
  for (const li of ul.querySelectorAll<HTMLLIElement>('li[data-vr]')) {
    const vr = li.dataset.vr ?? '';
    const renderings = new Set([...( currentAllRenderingsByVerse.get(vr) ?? []), ...currentRawTerms]);
    const litDiv = li.querySelector<HTMLDivElement>('.ws-sr-lit');
    const tradDiv = li.querySelector<HTMLDivElement>('.ws-sr-trad');
    if (litDiv) {
      if (showLit) {
        if (!litDiv.dataset.loaded) {
          const text = currentLitByVerse.get(vr) ?? '';
          litDiv.innerHTML = text ? highlightRenderings(text, renderings) : '';
          litDiv.dataset.loaded = '1';
        }
        litDiv.removeAttribute('hidden');
      } else {
        litDiv.setAttribute('hidden', '');
      }
    }
    if (tradDiv) {
      if (showTrad) {
        if (!tradDiv.dataset.loaded) {
          tradDiv.innerHTML = traditionalTextHtml(vr, renderings);
          tradDiv.dataset.loaded = '1';
        }
        tradDiv.removeAttribute('hidden');
      } else {
        tradDiv.setAttribute('hidden', '');
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Core search pipeline
// ---------------------------------------------------------------------------

async function handleInput(rawQuery: string): Promise<void> {
  const searchId = ++activeSearchId;
  const query = rawQuery.trim();
  hideSimilarWords();
  if (activeScope === 'contacts') {
    currentVerseUrl = null;
    await handleContactsSearch(query, searchId);
    return;
  }
  if (activeScope === 'this-page') {
    currentVerseUrl = null;
    handleThisPageSearch(query);
    return;
  }
  if (!query) { clearDisplay(); return; }
  currentRawTerms = query.split(/\s+/).filter(Boolean).map(t => t.toLowerCase());
  // Normalize numeric raw terms to canonical comma-formatted form (e.g. '180000' → '180,000')
  // so they match the numeral format used in traditional verse text and trad-expansion patterns.
  currentRawTerms = currentRawTerms.map(t => canonicalNumericForm(t) ?? t);
  currentAllRenderingsByVerse = new Map();

  // Check for verse reference before hitting the word index
  const verseRef = parseVerseRefQuery(query);
  if (verseRef) {
    currentVerseUrl = verseRef.url;
    const ul = document.getElementById(RESULTS_ID);
    if (ul) ul.innerHTML = `<li><a class="ws-sr-nav-link" href="${esc(verseRef.url)}">${esc(verseRef.display)}</a></li>`;
    setStatus('Go to verse');
    return;
  }
  currentVerseUrl = null;
  const majorityReady = loadMajorityText();

  // Pre-compute a book suggestion (e.g. "gen" → "Genesis 1") to prepend to
  // all result lists — computed from the raw typed query, not the token list,
  // so it works even when the book name is also a word ("job", "mark", "john").
  const bookSugHtml = bookSuggestionHtml(query);

  // Ensure index is available
  let idx = getIndexSync();
  if (!idx) {
    if (isIndexLoadFailed()) { setStatus('Search index unavailable.'); return; }
    setStatus('Loading index…');
    idx = await loadIndex();
    if (searchId !== activeSearchId) return;
    if (!idx) { setStatus('Search index unavailable.'); return; }
  }

  const tokens = parseQueryTokens(query);

  // Resolve each token to a lemma (or ambiguous candidates)
  const resolutions = tokens.map((t) => ({ token: t, res: resolveToken(t, idx!) }));

  // Resolve tokens against the trad index.
  // - Unresolved (no word-index match): direct trad resolution.
  // - Ambiguous with a pending forced resolution (from clicking a trad suggestion button):
  //   use the stored lemma, show trad-filtered results, and keep prefix candidates for
  //   a 'See also:' section. Also save the candidates so we can show related word studies.
  const tradIdx = getTradIndexSync();
  // lemma → original typed token (e.g. 'be' → 'dimension')
  const tradResolvedOriginals = new Map<string, string>();
  // lemma → raw file name from trad index (e.g. 'be' → 'be_5'); may differ from lemma
  const tradResolvedRawFiles = new Map<string, string>();
  const tradBypassedCandidates = new Map<string, string[]>(); // lemma → word-index prefix candidates
  if (tradIdx) {
    for (const r of resolutions) {
      if (r.res.kind === 'unresolved') {
        const raw = findTraditionalWord(r.token, tradIdx);
        if (!raw) continue;
        // Trad index targets may be file names (e.g. "faint_3") rather than
        // base lemma keys — strip the _N suffix when the key isn't in the index.
        const target: string = raw in idx! ? raw : raw.replace(/_\d+$/, '');
        if (target && target in idx!) {
          r.res = { kind: 'resolved', lemma: target };
          tradResolvedOriginals.set(target, r.token);
          tradResolvedRawFiles.set(target, raw); // may be 'be_5' (file), not 'be' (lemma)
        }
      } else if (r.res.kind === 'ambiguous' && pendingTradResolutions.has(r.token)) {
        // Forced resolution from clicking a trad suggestion — bypass ambiguity.
        const forcedLemma = pendingTradResolutions.get(r.token)!;
        pendingTradResolutions.delete(r.token);
        tradBypassedCandidates.set(forcedLemma, r.res.candidates);
        r.res = { kind: 'resolved', lemma: forcedLemma };
        tradResolvedOriginals.set(forcedLemma, r.token);
        // For forced resolutions from suggestions, also look up the raw file name from trad index.
        const rawForced = tradIdx[r.token];
        if (rawForced) tradResolvedRawFiles.set(forcedLemma, rawForced);
      } else {
        // Clean up any stale pending entry for this token.
        if (pendingTradResolutions.has(r.token)) pendingTradResolutions.delete(r.token);
      }
    }
  }

  const suggestFor = resolutions.map(({ token, res }) => ({ typed: token, lemma: res.kind === 'resolved' ? res.lemma : undefined }));

  const resolvedLemmas = resolutions
    .filter((r) => r.res.kind === 'resolved')
    .map((r) => (r.res as { kind: 'resolved'; lemma: string }).lemma);

  // Nothing resolved yet — show suggestion buttons for the last partial token
  if (resolvedLemmas.length === 0) {
    // Load the trad index now if it isn't ready — so trad suggestions can be included.
    let tradIdx2 = getTradIndexSync();
    if (!tradIdx2) {
      tradIdx2 = await loadTradIndex();
      if (searchId !== activeSearchId) return;
      // The index was not there yet when the words were looked up above.
      if (tradIdx2 && resolutions.some(r => r.res.kind === 'unresolved' && findTraditionalWord(r.token, tradIdx2!))) return handleInput(rawQuery);
    }

    const lastRes = resolutions[resolutions.length - 1]?.res;
    const wordCandidates = lastRes?.kind === 'ambiguous' ? lastRes.candidates.slice(0, 8) : [];

    // Collect trad-redirect entries whose key starts with the queried token.
    const tradSugs: Array<{ lemma: string; tradKey: string }> = [];
    if (tradIdx2 && lastRes?.kind === 'ambiguous') {
      const token = tokens[tokens.length - 1];
      const candidateSet = new Set(wordCandidates);
      const seenLemmas = new Set<string>();
      for (const [key, raw] of Object.entries(tradIdx2)) {
        if (key.startsWith(token)) {
          const target: string = raw in idx! ? raw : raw.replace(/_\d+$/, '');
          if (target && target in idx! && !candidateSet.has(target) && !seenLemmas.has(target)) {
            seenLemmas.add(target);
            tradSugs.push({ lemma: target, tradKey: key });
          }
        }
      }
    }

    if (wordCandidates.length > 0 || tradSugs.length > 0) {
      showWordLinks(wordCandidates, idx, tradSugs, bookSugHtml);
      setStatus('');
    } else if (bookSugHtml) {
      const ul = document.getElementById(RESULTS_ID);
      if (ul) ul.innerHTML = bookSugHtml;
      setStatus('');
    } else {
      clearDisplay();
      setStatus('No matching words found.');
    }
    void showSimilarWords(suggestFor, searchId);
    return;
  }

  // Sort: rarest first (fewest files → least data to transfer, most specific results)
  const sorted = sortByRarity(resolvedLemmas, idx);
  const primary = sorted[0];

  setStatus(`Searching "${sorted.join(' + ')}"…`);
  void showSimilarWords(suggestFor, searchId);

  // Launch all fetches in parallel immediately; use primary result first
  const typedFor = (lemma: string) => resolutions.filter(r => r.res.kind === 'resolved' && r.res.lemma === lemma).map(r => r.token.toLowerCase());
  const fetchPromises = new Map(sorted.map((lemma) => [lemma, fetchLemmaFiles(lemma, idx!, typedFor(lemma))]));

  // Wait for the primary (rarest) word
  const [primaryResult] = await Promise.all([fetchPromises.get(primary)!, majorityReady]);
  if (searchId !== activeSearchId) return;

  if (!primaryResult || primaryResult.verseSet.size === 0) {
    clearDisplay();
    setStatus(`No verse data found for "${primary}".`);
    return;
  }

  // For multi-word search, intersect using primaryVerseSet (primary files only, no crossRefs)
  // to avoid crossRef breadth causing false positives. For single-word, use full verseSet.
  const isSingleWord = sorted.length === 1;
  let currentSet: Set<string> = isSingleWord ? primaryResult.verseSet : primaryResult.primaryVerseSet;
  // Union of all words' primaryVerseSets — used to compute partial matches.
  const unionSet = new Set<string>(isSingleWord ? [] : primaryResult.primaryVerseSet);
  let anyOverflow = primaryResult.hasOverflow;

  currentLitByVerse = new Map(primaryResult.litByVerse);
  currentTradByVerse = new Map(primaryResult.tradByVerse);
  for (const [vr, r] of primaryResult.sampleByVerse) {
    currentAllRenderingsByVerse.set(vr, new Set([r, ...sorted]));
  }

  let wordStudyHtml = '';
  if (sorted.length === 1) {
    const wsUrl = `${WORDS_BASE_URL}/${encodeURIComponent(primary)}`;
    const count = idx![primary];
    const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : '';
    wordStudyHtml = `<li><a class="ws-sr-word-link" href="${esc(wsUrl)}" target="_blank" rel="noopener"><span class="ws-sr-ws-lemma">${esc(primary.toUpperCase())}</span> word study page${countHtml}</a></li>`;
  }
  // Collect fetched results — needed for trad-text scoring after all loads finish.
  const collectedResults = new Map<string, Awaited<ReturnType<typeof fetchLemmaFiles>>>();
  collectedResults.set(primary, primaryResult);

  // Simple partials: union minus exact set, canonical order. Used during progressive loading.
  const computePartials = () =>
    sorted.length > 1
      ? sortCanonical([...unionSet].filter(vr => !currentSet.has(vr))).slice(0, 20)
      : [];

  // Scored partials: rank remaining union verses by how many raw tokens appear in their
  // trad text, then sort score-desc / canonical-within-score. Used for the final render.
  const computeScoredPartials = () => {
    if (sorted.length <= 1) return [];
    const resolvedForPartials = new Set(
      resolutions.filter(r => r.res.kind === 'resolved').map(r => r.token.toLowerCase()),
    );
    const tokenSetForPartials = new Set(tokens.map(t => t.toLowerCase()));
    const tradPatterns = currentRawTerms
      .filter(t => !tokenSetForPartials.has(t) || resolvedForPartials.has(t))
      .map(t => new RegExp(`\\b${escapeRegex(t)}\\b`, 'i'));
    const scored = [...unionSet]
      .filter(vr => !currentSet.has(vr))
      .map(vr => {
        let trad = currentTradByVerse.get(vr) ?? '';
        if (!trad) {
          for (const [, r] of collectedResults) {
            trad = r.tradByVerse.get(vr) ?? '';
            if (trad) break;
          }
        }
        return { vr, score: bestMatchCount([trad, majorityTextOf(vr) ?? ''], tradPatterns) };
      })
      .filter(s => s.score > 0);
    scored.sort((a, b) =>
      (b.score - a.score) ||
      (sortCanonical([a.vr, b.vr])[0] === a.vr ? -1 : 1)
    );
    return scored.slice(0, 20).map(s => s.vr);
  };

  // For single-word trad-resolved searches (e.g. "dimly" → "darken" via trad index),
  // filter primary results to only verses where trad text actually contains the typed word.
  // The remaining verses become labeled partial matches ("Other darken verses:").
  if (isSingleWord && tradResolvedOriginals.has(primary)) {
    const tradOriginal = tradResolvedOriginals.get(primary)!;
    const tradRe = new RegExp(`\\b${escapeRegex(tradOriginal)}\\b`, 'i');
    const filteredVrs: string[] = [];
    const spillOverVrs: string[] = [];
    for (const vr of currentSet) {
      const trad = currentTradByVerse.get(vr) ?? '';
      if (bestMatchCount([trad, majorityTextOf(vr) ?? ''], [tradRe])) filteredVrs.push(vr);
      else spillOverVrs.push(vr);
    }
    if (filteredVrs.length > 0) {
      const partials = sortCanonical(spillOverVrs).slice(0, 20);
      // Build 'See also:' related word-study buttons for bypassed prefix candidates.
      const bypassed = tradBypassedCandidates.get(primary) ?? [];
      const seeAlsoHtml = bypassed.length > 0
        ? `<li class="ws-sr-hint">See also:</li>` +
          bypassed.map(lemma => {
            const count = idx![lemma];
            const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : '';
            return `<li><button class="ws-sr-word-link" data-lemma="${esc(lemma)}">${esc(lemma)}${countHtml}</button></li>`;
          }).join('')
        : '';
      showVerseResults(sortCanonical(filteredVrs), primary, 0, anyOverflow, wordStudyHtml + seeAlsoHtml, partials, `Other ${primary} verses:`, bookSugHtml);
      setStatus(`${filteredVrs.length} verse${filteredVrs.length !== 1 ? 's' : ''} translated "${tradOriginal}"`);
      return;
    }

    // Trad filter yielded 0 results — the typed word is an ancient gloss, not a BSB English word.
    // If the trad index pointed to a specific file (e.g. 'be_5'), fetch just that file
    // and show its verses as the primary result, with remaining 'primary' verses as partials.
    const rawFile = tradResolvedRawFiles.get(primary);
    if (rawFile && rawFile !== primary) {
      const fileResult = await fetchWordFile(rawFile);
      if (searchId !== activeSearchId) return;
      if (fileResult && fileResult.byVerse.size > 0) {
        // Merge lit/trad maps from this specific file.
        for (const [vr, lit] of fileResult.litByVerse) {
          if (!currentLitByVerse.has(vr)) currentLitByVerse.set(vr, lit);
        }
        for (const [vr, trad] of fileResult.tradByVerse) {
          if (!currentTradByVerse.has(vr)) currentTradByVerse.set(vr, trad);
        }
        for (const [vr, r] of fileResult.byVerse) {
          currentAllRenderingsByVerse.set(vr, new Set([r]));
        }
        const fileVrs = sortCanonical([...fileResult.byVerse.keys()]);
        const otherVrs = sortCanonical([...currentSet].filter(vr => !fileResult.byVerse.has(vr))).slice(0, 20);
        const bypassed2 = tradBypassedCandidates.get(primary) ?? [];
        const seeAlsoHtml2 = bypassed2.length > 0
          ? `<li class="ws-sr-hint">See also:</li>` +
            bypassed2.map(lemma => {
              const count = idx![lemma];
              const countHtml = count && count > 1 ? `<span class="ws-sr-count">(${count} forms)</span>` : '';
              return `<li><button class="ws-sr-word-link" data-lemma="${esc(lemma)}">${esc(lemma)}${countHtml}</button></li>`;
            }).join('')
          : '';
        showVerseResults(fileVrs, primary, 0, fileResult.hasOverflow, wordStudyHtml + seeAlsoHtml2, otherVrs, `Other ${primary} verses:`, bookSugHtml);
        setStatus(`${fileVrs.length} verses ("${tradOriginal}"-related)`);
        return;
      }
    }
    // Absolute fallback: show all lemma verses normally.
  }

  showVerseResults(sortCanonical([...currentSet]), primary, sorted.length > 1 ? 0 : 1, anyOverflow, wordStudyHtml, computePartials(), 'Partial Matches:', bookSugHtml);

  if (sorted.length > 1) {
    const remaining = sorted.slice(1);
    await Promise.all(remaining.map(async (lemma) => {
      const result = await fetchPromises.get(lemma)!;
      if (searchId !== activeSearchId) return;
      if (!result) return;

      collectedResults.set(lemma, result);
      const narrowed = new Set<string>();
      for (const vr of currentSet) {
        if (result.primaryVerseSet.has(vr)) narrowed.add(vr);
      }
      currentSet = narrowed;
      for (const vr of result.primaryVerseSet) unionSet.add(vr);
      if (result.hasOverflow) anyOverflow = true;
      for (const [vr, r] of result.sampleByVerse) {
        const s = currentAllRenderingsByVerse.get(vr);
        if (s) s.add(r); else currentAllRenderingsByVerse.set(vr, new Set([r]));
      }
      for (const [vr, lit] of result.litByVerse) {
        if (!currentLitByVerse.has(vr)) currentLitByVerse.set(vr, lit);
      }
      for (const [vr, trad] of result.tradByVerse) {
        if (!currentTradByVerse.has(vr)) currentTradByVerse.set(vr, trad);
      }
      if (searchId !== activeSearchId) return;
      showVerseResults(sortCanonical([...currentSet]), primary, sorted.length, anyOverflow, '', computePartials());
    }));

    // Trad-text expansion: when the exact lemma intersection is sparse (< 10),
    // sweep each lemma's tradByVerse for verses whose full sentence text contains
    // ALL raw typed tokens as whole words. This catches cases where the traditional
    // translation uses different words than the lemma key (e.g. "abundance" is
    // translated as "common" in 1Ki 10:27).
    if (searchId !== activeSearchId) return;
    if (currentSet.size < 10) {
      // Build patterns only from terms that are either stop words (useful for
      // phrase context, e.g. "so" in "God so loved") or tokens that actually
      // resolved to a lemma. Exclude ambiguous/unresolved partial tokens (e.g.
      // a trailing "t" that prefix-matches hundreds of index keys) — those
      // patterns never match real verse text and would block valid results.
      const resolvedTokenSet = new Set(
        resolutions.filter(r => r.res.kind === 'resolved').map(r => r.token.toLowerCase()),
      );
      const tokenSet = new Set(tokens.map(t => t.toLowerCase()));
      const tradPatterns = currentRawTerms
        .filter(t => !tokenSet.has(t) || resolvedTokenSet.has(t))
        .map(t => new RegExp(`\\b${escapeRegex(t)}\\b`, 'i'));
      const tradExpanded = new Set<string>();
      for (const [, result] of collectedResults) {
        for (const [vr, trad] of result.tradByVerse) {
          if (!trad || currentSet.has(vr) || tradExpanded.has(vr)) continue;
          if (bestMatchCount([trad, majorityTextOf(vr) ?? ''], tradPatterns) === tradPatterns.length) tradExpanded.add(vr);
        }
      }
      if (tradExpanded.size > 0) {
        for (const vr of tradExpanded) currentSet.add(vr);
        // Ensure lit/trad maps are populated for newly added verses.
        for (const [, result] of collectedResults) {
          for (const [vr, lit] of result.litByVerse) {
            if (!currentLitByVerse.has(vr)) currentLitByVerse.set(vr, lit);
          }
          for (const [vr, trad] of result.tradByVerse) {
            if (!currentTradByVerse.has(vr)) currentTradByVerse.set(vr, trad);
          }
        }
      }
    }
    // Final render: exact+expanded results with scored partials (score-desc, then canonical).
    if (searchId !== activeSearchId) return;
    showVerseResults(sortCanonical([...currentSet]), primary, sorted.length, anyOverflow, '', computeScoredPartials());
  }
}

// ---------------------------------------------------------------------------
// Module export
// ---------------------------------------------------------------------------

export function createWordSearchModule(): AppModule {
  const disposers: Array<() => void> = [];

  return {
    id: 'word-search',
    label: 'Word search',
    active: false,
    includeInMenu: false,

    activate() {
      if (this.active) return;
      this.active = true;

      injectOnce();

      // Keyboard shortcut: Cmd/Ctrl+K or /
      const keydownHandler = (e: KeyboardEvent) => {
        if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || e.key === '/') {
          const active = document.activeElement;
          if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
          e.preventDefault();
          (document.getElementById(POPOVER_ID) as any)?.showPopover?.();
        }
      };
      document.addEventListener('keydown', keydownHandler);
      disposers.push(() => document.removeEventListener('keydown', keydownHandler));

      // Redraw shown traditional text when reverential capitalization is turned on or off.
      const capitalsHandler = () => {
        document.querySelectorAll<HTMLDivElement>(`#${RESULTS_ID} .ws-sr-trad`).forEach(div => { delete div.dataset.loaded; });
        void updateVerseText();
      };
      window.addEventListener(REVERENT_CAPITALS_EVENT, capitalsHandler);
      disposers.push(() => window.removeEventListener(REVERENT_CAPITALS_EVENT, capitalsHandler));

      // Prefetch word index on idle, trad index a beat later so it doesn't
      // compete with the primary index fetch on page load.
      if (typeof requestIdleCallback !== 'undefined') {
        const handle = requestIdleCallback(() => {
          prefetchIndex();
          // Schedule trad index after the current idle period so the more
          // critical word index gets first use of the network.
          setTimeout(() => prefetchTradIndex(), 500);
        });
        disposers.push(() => (typeof cancelIdleCallback !== 'undefined' ? cancelIdleCallback(handle) : undefined));
      } else {
        setTimeout(() => prefetchIndex(), 300);
        setTimeout(() => prefetchTradIndex(), 1000);
      }
    },

    deactivate() {
      if (!this.active) return;
      this.active = false;
      while (disposers.length) disposers.pop()?.();
      (document.getElementById(POPOVER_ID) as any)?.hidePopover?.();
    },
  };
}
