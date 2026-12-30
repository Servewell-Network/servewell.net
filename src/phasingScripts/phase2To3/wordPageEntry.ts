import { reverentCapitalsOn, withReverentCapitals } from './reverentCapitalsText';
/**
 * wordPageEntry.ts
 *
 * Standalone browser entry point for word study pages on words.servewell.net.
 * Bundled separately from the main app shell (build:servewell-word-page).
 *
 * Reads the JSON island in #ws-data, renders the full word study UI into
 * #ws-render, and removes the raw-data fallback section from the visible area.
 */

// ---------------------------------------------------------------------------
// Types (mirror generateWordStudyHtml.ts interfaces)
// ---------------------------------------------------------------------------

interface InstanceEntry { ref: string; lit: string; trad: string; tc?: number[]; litTargetOccurrence?: number; }
interface TranslationOut { totalInstances: number; instances: InstanceEntry[]; }
interface SlotOut {
  grammarFull: string; grammarFn: string;
  totalInstances: number; totalTranslations: number;
  translations: Record<string, TranslationOut>;
}
interface MetaOut {
  wordKey: string; fileNumber: number;
  strongsId: string; lang: string; lemma: string;
  rootTranslation?: string; transliteration?: string; totalInstances: number; totalSlots: number;
}
interface OverflowInfo { label: string; total: number; }
interface BookPreviewEntry { ref: string; lit: string; trad: string; tc?: number[]; total: number; }
interface AncientWordOut {
  _meta: MetaOut;
  overflow?: Record<string, OverflowInfo>;
  bookPreviews?: Record<string, BookPreviewEntry>;
  slots: Record<string, SlotOut>;
}
interface RelatedEntry { fileName: string; strongsId: string; lang: string; lemma: string; rootTranslation?: string; translit?: string; }
interface CrossRefEntry { fileName: string; wordKey: string; strongsId: string; lang: string; lemma: string; rootTranslation?: string; translit?: string; }
/** The other pages for the same Strong's number, and how often the number occurs on all of them together. */
interface SameNumber { number: string; totalInstances: number; pages: Array<CrossRefEntry & { totalInstances: number }>; }
interface Meaning { id: string; glosses: string[]; definition: string; refs: string[]; }
interface MainWordFile { relatedFiles?: RelatedEntry[]; crossRefs?: CrossRefEntry[]; sameNumber?: SameNumber; meanings?: Meaning[]; ancientWord: AncientWordOut; }
interface OverflowFile { type: 'overflow'; overflowFrom: string; label: string; ancientWord: AncientWordOut; }

// ---------------------------------------------------------------------------
// Book maps (mirrors generateWordStudyHtml.ts)
// ---------------------------------------------------------------------------

const BOOK_TO_DISPLAY_NAME: Record<string, string> = {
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

const BOOK_ABBREV_ALIASES: Record<string, string> = {
  Ezk: 'Eze', Jol: 'Joe', Sng: 'Sol', Nam: 'Nah',
};

// Canonical Bible order derived from BOOK_TO_DISPLAY_NAME insertion order.
const BOOK_ORDER: Record<string, number> = {};
const BOOK_ORDER_ARRAY: string[] = Object.keys(BOOK_TO_DISPLAY_NAME);
Object.keys(BOOK_TO_DISPLAY_NAME).forEach((code, i) => { BOOK_ORDER[code] = i; });

// ---------------------------------------------------------------------------
// Group-by feature
// ---------------------------------------------------------------------------

const GROUPBY_KEY = 'ws-groupby';
const DEFAULT_GROUPBY = 'document';

// Personal pronouns stripped when normalising renderings for translation view.
const TRANS_PRONOUNS = new Set(['I', 'HE', 'SHE', 'IT', 'THEY', 'YOU', 'WE', 'THOU', 'YE']);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatRef(ref: string): string {
  const m = ref.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  if (!m) return ref;
  const canon = BOOK_ABBREV_ALIASES[m[1]] ?? m[1];
  const book = BOOK_TO_DISPLAY_NAME[canon] ?? m[1];
  return `${book} ${m[2]}:${m[3]}`;
}

function refToUrl(ref: string): string | null {
  const m = ref.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  if (!m) return null;
  const canon = BOOK_ABBREV_ALIASES[m[1]] ?? m[1];
  const book = BOOK_TO_DISPLAY_NAME[canon];
  if (!book) return null;
  return `https://servewell.net/-/${book.replace(/\s+/g, '-')}/${m[2]}#${m[3]}`;
}

function wordLink(fileName: string, label: string): string {
  return `<a href="https://words.servewell.net/${encodeURIComponent(fileName)}">${esc(label)}</a>`;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanRendering(r: string): string {
  return r.replace(/<[^>]*>/g, ' ').replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

const SKIP_HIGHLIGHT_WORDS = new Set([
  'a','an','and','are','as','at','be','but','by','for','from','he','her','his',
  'i','if','in','is','it','its','my','no','not','of','on','or','our','out',
  'she','so','that','the','their','they','this','to','up','was','we','were',
  'what','who','will','with','you','your',
]);

function highlightTarget(rawText: string, rendering: string, isLit: boolean, occurrence?: number): string {
  const cleaned = cleanRendering(rendering);
  if (!cleaned) return esc(rawText);
  if (!isLit) {
    const words = cleaned.toLowerCase().split(/\s+/);
    if (!words.some(w => w.length > 2 && !SKIP_HIGHLIGHT_WORDS.has(w))) return esc(rawText);
  }
  const pattern = escapeRegex(cleaned);
  try {
    let matchIndex = 0;
    return esc(rawText).replace(new RegExp(`\\b(${pattern})\\b`, 'gi'), (match) => {
      matchIndex++;
      return !isLit || !occurrence || matchIndex === occurrence
        ? `<mark class="ws-target">${match}</mark>`
        : match;
    });
  } catch {
    return esc(rawText);
  }
}

// ---------------------------------------------------------------------------
// Render helpers (identical logic to generateWordStudyHtml.ts)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Group-by helpers
// ---------------------------------------------------------------------------

/**
 * Strip leading/embedded personal pronouns from a rendering so that
 * "HE LOVED", "SHE LOVED", "I LOVED", "YOU LOVED", "WILL YOU LOVE",
 * "HAVE YOU LOVED" etc. all normalise to "LOVED", "WILL LOVE", "HAVE LOVED".
 */
function normalizeTrans(rendering: string): string {
  const words = rendering.trim().split(/\s+/);
  const filtered = words.filter(w => !TRANS_PRONOUNS.has(w.toUpperCase()));
  return filtered.length > 0 ? filtered.join(' ') : rendering;
}

/** Small words in front of a translation that show grammar rather than meaning. */
const TRANS_LEADING_WORDS = new Set([
  'A', 'AN', 'THE', 'O', 'AND', 'BUT', 'OR',
  'OF', 'TO', 'BY', 'FOR', 'THAN', 'AMONG', 'AS', 'FROM', 'IN', 'INTO', 'WITH', 'ON', 'AT',
  'UPON', 'UNTO', 'THROUGH', 'TOWARD', 'ABOUT', 'OVER', 'UNDER', 'BEFORE', 'AFTER',
  'AGAINST', 'WITHOUT', 'WITHIN', 'BETWEEN',
]);

/**
 * The words of a page's own translation that are kept whole in its translations ("and" on the page for "and").
 * "TO ABASE" is a verb page and "A HUMAN" a noun page, so "TO BRING LOW" and "A PERSON" still group.
 */
export function translationPageWords(rootTranslation = ''): Set<string> {
  return new Set(rootTranslation.toUpperCase().split(/[^A-Z]+/).filter(w => w && !['TO', 'A', 'AN', 'THE'].includes(w)));
}

/**
 * Groups a translation by its main word: "OF PEOPLE.’", "TO PEOPLE" and "PEOPLE" are all "PEOPLE".
 * Returns the main word and the small words that were in front of it ("of", "to", "a …’s"),
 * or an empty form for the bare main word. Words of the page's own translation stay,
 * so on the page for "and", "AND YET" is not grouped under "YET".
 */
export function translationCore(rendering: string, pageWords: Set<string> = new Set()): { core: string; form: string } {
  const words = normalizeTrans(rendering)
    .replace(/[^\p{L}\p{N}\s’'<>[\]-]/gu, ' ')
    .split(/\s+/).filter(Boolean);
  const bareWord = (w: string) => w.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();
  // On the page for a small word ("before", "for nothing"), "IN FRONT OF" is a phrase, not a form.
  if ([...pageWords].some(w => TRANS_LEADING_WORDS.has(w))) {
    return { core: words.join(' ') || rendering.trim(), form: '' };
  }
  let start = 0;
  while (start < words.length - 1 && TRANS_LEADING_WORDS.has(bareWord(words[start]))) start++;
  let main = words.slice(start).map(w => w.replace(/^[’']+|[’']+$/g, '')).filter(Boolean);
  let tail = '';
  if (main.length > 1 && bareWord(main[main.length - 1]) === 'OF') {
    tail = 'of';
    main = main.slice(0, -1);
  }
  const last = main[main.length - 1];
  if (!tail && last && /[’']S$/i.test(last)) {
    tail = '’s';
    main[main.length - 1] = last.slice(0, -2);
  }
  main = main.filter(w => bareWord(w));
  if (!main.length || TRANS_LEADING_WORDS.has(bareWord(main.join(' ')))) {
    return { core: rendering.trim(), form: '' };
  }
  const lead = words.slice(0, start).map(w => bareWord(w).toLowerCase()).join(' ');
  const form = tail ? `${lead ? `${lead} ` : ''}…${tail === 'of' ? ' of' : tail}` : lead;
  return { core: main.join(' '), form };
}

/** Compare two verse refs for canonical Bible order (book → chapter → verse). */
function compareRefs(a: string, b: string): number {
  const ma = a.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  const mb = b.match(/^([0-9]?[A-Za-z]+)(\d+):(\d+)/);
  if (!ma || !mb) return a.localeCompare(b);
  const ba = BOOK_ORDER[BOOK_ABBREV_ALIASES[ma[1]] ?? ma[1]] ?? 999;
  const bb = BOOK_ORDER[BOOK_ABBREV_ALIASES[mb[1]] ?? mb[1]] ?? 999;
  if (ba !== bb) return ba - bb;
  const ca = parseInt(ma[2]), cb = parseInt(mb[2]);
  if (ca !== cb) return ca - cb;
  return parseInt(ma[3]) - parseInt(mb[3]);
}

/**
 * Groups translations by main word, with the small-word forms ("of 37, to 17") for beside each count,
 * and returns each group as rendered.
 */
function renderGroupedTranslations(
  translations: Array<[string, TranslationOut]>, pageWords: Set<string>, collapseOver: number | null,
): string[] {
  const groups = new Map<string, { totalInstances: number; instances: InstanceEntry[]; forms: Map<string, number> }>();
  const renderingOf = new Map<InstanceEntry, string>();
  for (const [rendering, trans] of translations) {
    const { core, form } = translationCore(rendering, pageWords);
    let g = groups.get(core);
    if (!g) { g = { totalInstances: 0, instances: [], forms: new Map() }; groups.set(core, g); }
    g.totalInstances += trans.totalInstances;
    g.instances.push(...trans.instances);
    if (form) g.forms.set(form, (g.forms.get(form) ?? 0) + trans.totalInstances);
    for (const inst of trans.instances) renderingOf.set(inst, rendering);
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].totalInstances - a[1].totalInstances)
    .map(([core, g]) => {
      const instances = g.forms.size ? [...g.instances].sort((a, b) => compareRefs(a.ref, b.ref)) : g.instances;
      const forms = [...g.forms.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([form, n]) => `${form} ${n.toLocaleString()}`)
        .join(', ');
      const collapse = collapseOver !== null && g.totalInstances > collapseOver;
      return renderTranslation(core, { totalInstances: g.totalInstances, instances }, collapse, forms, inst => renderingOf.get(inst) ?? core);
    });
}

/** Render all translations grouped by main word. */
function renderByTranslation(slots: Record<string, SlotOut>, fileTotal: number, rootTranslation = ''): string {
  const all = Object.values(slots).flatMap(slot => Object.entries(slot.translations));
  return renderGroupedTranslations(all, translationPageWords(rootTranslation), fileTotal > 30 ? 5 : null)
    .map(html => `<section class="ws-slot">${html}</section>`).join('');
}

function docInstHtml(inst: InstanceEntry, rendering?: string): string {
  const url = refToUrl(inst.ref);
  const refHtml = url
    ? `<a class="ws-ref" href="${esc(url)}">${esc(formatRef(inst.ref))}</a>`
    : `<span class="ws-ref">${esc(formatRef(inst.ref))}</span>`;
  return [
    `<div class="ws-instance">`,
    refHtml,
    rendering ? `<span class="ws-doc-rendering">${esc(rendering)}</span>` : '',
    `<p class="ws-trad">${highlightTarget(withReverentCapitals(inst.trad, inst.tc, reverentCapitalsOn()), rendering ?? '', false)}</p>`,
    `<p class="ws-lit">${highlightTarget(inst.lit, rendering ?? '', true, inst.litTargetOccurrence)}</p>`,
    `</div>`,
  ].join('');
}

/**
 * Render instances grouped by Bible book.
 *
 * When bookPreviews is provided (overflow main page): each book section shows
 * the globally-first instance with the true total count, plus an inline link
 * to the per-book overflow page when one exists.
 *
 * Otherwise (overflow sub-pages with all instances inline): collects all
 * instances from slots and groups them by book, same as before.
 */
function renderByDocument(
  slots: Record<string, SlotOut>,
  bookPreviews?: Record<string, BookPreviewEntry>,
  overflow?: Record<string, OverflowInfo>,
): string {
  // --- path A: main page with bookPreviews (overflow words) ---
  if (bookPreviews && Object.keys(bookPreviews).length > 0) {
    // Build a map from book abbreviation to its overflow file name.
    const overflowByBook = new Map<string, { fileName: string; total: number }>();
    if (overflow) {
      for (const [fn, info] of Object.entries(overflow)) {
        // Overflow file names look like "hear_Isa" — suffix after last "_" is book abbrev.
        const m = fn.match(/_([^_]+)$/);
        if (m) overflowByBook.set(m[1], { fileName: fn, total: info.total });
      }
    }

    const sections: string[] = [];
    for (const bookAbbr of BOOK_ORDER_ARRAY) {
      const preview = bookPreviews[bookAbbr];
      if (!preview) continue;
      const displayName = BOOK_TO_DISPLAY_NAME[bookAbbr] ?? bookAbbr;
      const ovInfo = overflowByBook.get(bookAbbr);
      const total = preview.total;
      const countLabel = `${total.toLocaleString()} instance${total === 1 ? '' : 's'}`;
      const overflowLink = ovInfo
        ? ` <a class="ws-book-all-link" href="https://words.servewell.net/${encodeURIComponent(ovInfo.fileName)}">see all →</a>`
        : '';
      const heading = `<h3 class="ws-rendering">${esc(displayName)} <span class="ws-count">(${countLabel})</span>${overflowLink}</h3>`;
      if (total === 1 || !ovInfo) {
        sections.push(`<section class="ws-slot" data-doc-display="${esc(displayName)}"><div class="ws-translation">${heading}${docInstHtml(preview)}</div></section>`);
      } else {
        const moreCount = total - 1;
        sections.push([
          `<section class="ws-slot" data-doc-display="${esc(displayName)}"><div class="ws-translation">`,
          heading,
          docInstHtml(preview),
          `<p class="ws-overflow-note">${moreCount.toLocaleString()} more instance${moreCount === 1 ? '' : 's'} — `,
          `${wordLink(ovInfo.fileName, `see all ${total.toLocaleString()} in ${displayName}`)}</p>`,
          `</div></section>`,
        ].join(''));
      }
    }
    return sections.join('');
  }

  // --- path B: overflow sub-page (all instances inline), or non-overflow main page ---
  const flat: Array<InstanceEntry & { rendering: string }> = [];
  for (const slot of Object.values(slots)) {
    for (const [rendering, trans] of Object.entries(slot.translations)) {
      for (const inst of trans.instances) flat.push({ ...inst, rendering });
    }
  }
  flat.sort((a, b) => compareRefs(a.ref, b.ref));

  const books = new Map<string, Array<InstanceEntry & { rendering: string }>>();
  for (const inst of flat) {
    const m = inst.ref.match(/^([0-9]?[A-Za-z]+)/);
    const rawCode = m ? m[1] : '?';
    const canon = BOOK_ABBREV_ALIASES[rawCode] ?? rawCode;
    const bookName = BOOK_TO_DISPLAY_NAME[canon] ?? rawCode;
    let arr = books.get(bookName);
    if (!arr) { arr = []; books.set(bookName, arr); }
    arr.push(inst);
  }

  const sections = [...books.entries()].map(([bookName, insts]) => {
    const countLabel = `${insts.length.toLocaleString()} instance${insts.length === 1 ? '' : 's'}`;
    const heading = `<h3 class="ws-rendering">${esc(bookName)} <span class="ws-count">(${countLabel})</span></h3>`;
    const [first, ...rest] = insts;
    if (rest.length === 0) {
      return `<section class="ws-slot"><div class="ws-translation">${heading}${docInstHtml(first, first.rendering)}</div></section>`;
    }
    return [
      `<section class="ws-slot"><div class="ws-translation">`,
      heading,
      docInstHtml(first, first.rendering),
      `<details class="ws-more">`,
      `<summary>${rest.length.toLocaleString()} more instance${rest.length === 1 ? '' : 's'}</summary>`,
      rest.map(i => docInstHtml(i, i.rendering)).join(''),
      `</details>`,
      `</div></section>`,
    ].join('');
  });
  return sections.join('');
}

/** Emit the radio-button group-by control strip. */
function renderGroupByControl(): string {
  return [
    `<div class="ws-group-by" role="radiogroup" aria-label="Sort word study page by" id="ws-group-by-form">`,
    `<span class="ws-group-by-label">Sort word study page by</span>`,
    `<label><input type="radio" name="ws-group-by" value="translation"> translation</label>`,
    `<label><input type="radio" name="ws-group-by" value="grammar"> grammar</label>`,
    `<label><input type="radio" name="ws-group-by" value="document"> document</label>`,
    `</div>`,
  ].join('');
}

/** Inject styles for the group-by control and document-view rendering badge. */
function injectGroupByStyles(): void {
  const style = document.createElement('style');
  style.textContent = [
    `.ws-group-by{display:flex;flex-wrap:wrap;align-items:center;gap:.2rem 1.2rem;`,
    `margin:.2rem 0 .9rem;font-size:.9rem;}`,
    `.ws-group-by-label{color:var(--muted);font-weight:500;width:100%;}`,
    `@media(min-width:520px){.ws-group-by-label{width:auto;}}`,
    `.ws-group-by label{display:flex;align-items:center;gap:.3rem;cursor:pointer;}`,
    `.ws-group-by input[type="radio"]{cursor:pointer;accent-color:var(--link);}`,
    `.ws-doc-rendering{display:block;font-size:.78rem;font-weight:700;font-variant:small-caps;`,
    `letter-spacing:.02em;color:var(--muted);margin:.15rem 0 .1rem;}`,
    `.ws-book-all-link{font-size:.8rem;font-weight:400;font-variant:normal;letter-spacing:normal;`,
    `margin-left:.6rem;text-decoration:none;color:var(--link);}`,
    `.ws-book-all-link:hover{text-decoration:underline;}`,
  ].join('');
  document.head.appendChild(style);
}

/**
 * Wire up the group-by radio buttons, restore any saved preference,
 * and re-render #ws-slots on each change.
 */
function wireGroupBy(data: MainWordFile | OverflowFile): void {
  const slots = data.ancientWord.slots;
  const fileTotal = data.ancientWord._meta.totalInstances;
  const form = document.getElementById('ws-group-by-form');
  if (!form) return;

  // Parse hash params: #grammar=X&document=Y&translation=Z
  // (any subset may be present; hash is kept in the URL for bookmarking)
  const hashRaw = window.location.hash.slice(1);
  const hashParams = new URLSearchParams(hashRaw);
  const hashGrammar    = hashParams.get('grammar')    ?? undefined;
  const hashDocument   = hashParams.get('document')   ?? undefined;
  const hashTranslation = hashParams.get('translation') ?? undefined;

  function scrollToDocumentSection(displayName: string): void {
    const container = document.getElementById('ws-slots');
    if (!container || !displayName || typeof CSS === 'undefined') return;
    const target = container.querySelector<HTMLElement>(`[data-doc-display="${CSS.escape(displayName)}"]`);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function applyMode(mode: string): void {
    const container = document.getElementById('ws-slots');
    if (!container) return;
    if (mode === 'grammar') {
      const { html } = renderSlotsSection(slots, fileTotal, data.ancientWord._meta.rootTranslation);
      container.innerHTML = html;
    } else if (mode === 'translation') {
      container.innerHTML = renderByTranslation(slots, fileTotal, data.ancientWord._meta.rootTranslation);
    } else {
      container.innerHTML = renderByDocument(slots, data.ancientWord.bookPreviews, data.ancientWord.overflow);
    }
    wireExpandAll();
    // Hide the "More Instances" overflow link list in document view — those
    // links are already surfaced inline per-book in that view.
    const overflowLinks = document.querySelector<HTMLElement>('.ws-overflow-links');
    if (overflowLinks) overflowLinks.hidden = (mode === 'document');
  }

  // Determine initial mode:
  //   explicit localStorage preference → honour it always
  //   no preference + hash has document= → document view
  //   no preference + hash has grammar= → grammar view
  //   no preference + hash has translation= → translation view
  //   no preference + no hash → DEFAULT_GROUPBY
  let saved: string | null = null;
  try { saved = localStorage.getItem(GROUPBY_KEY); } catch { /* private mode */ }
  let initialMode: string;
  if (saved) {
    initialMode = saved;
  } else if (hashDocument) {
    initialMode = 'document';
  } else if (hashGrammar) {
    initialMode = 'grammar';
  } else if (hashTranslation) {
    initialMode = 'translation';
  } else {
    initialMode = DEFAULT_GROUPBY;
  }

  const radio = form.querySelector<HTMLInputElement>(`input[value="${CSS.escape(initialMode)}"]`);
  if (radio) radio.checked = true;
  // renderMain always generates grammar; re-render now if the initial mode differs.
  applyMode(initialMode);

  // Scroll to the relevant section for the current view.
  if (initialMode === 'grammar' && hashGrammar) {
    handleFragmentScroll(); // uses window.location.hash internally
  } else if (initialMode === 'document' && hashDocument) {
    scrollToDocumentSection(hashDocument);
  }
  // (translation scrolling could be added here when supported)

  form.addEventListener('change', (e) => {
    const target = e.target as HTMLInputElement;
    if (target.type !== 'radio' || target.name !== 'ws-group-by') return;
    try { localStorage.setItem(GROUPBY_KEY, target.value); } catch { /* private mode */ }
    applyMode(target.value);
  });
}

function renderInstance(inst: InstanceEntry, rendering: string): string {
  const url = refToUrl(inst.ref);
  const refHtml = url
    ? `<a class="ws-ref" href="${url}">${esc(formatRef(inst.ref))}</a>`
    : `<span class="ws-ref">${esc(formatRef(inst.ref))}</span>`;
  return [
    `<div class="ws-instance">`,
    refHtml,
    `<p class="ws-trad">${highlightTarget(withReverentCapitals(inst.trad, inst.tc, reverentCapitalsOn()), rendering, false)}</p>`,
    `<p class="ws-lit">${highlightTarget(inst.lit, rendering, true, inst.litTargetOccurrence)}</p>`,
    `</div>`,
  ].join('');
}

function renderTranslation(
  rendering: string, trans: TranslationOut, collapse: boolean,
  forms = '', renderingOf: (inst: InstanceEntry) => string = () => rendering,
): string {
  const countLabel = `${trans.totalInstances.toLocaleString()} instance${trans.totalInstances === 1 ? '' : 's'}${forms ? `: ${esc(forms)}` : ''}`;
  const heading = `<h3 class="ws-rendering">${esc(rendering)} <span class="ws-count">(${countLabel})</span></h3>`;
  if (!collapse || trans.instances.length <= 1) {
    return `<div class="ws-translation">${heading}${trans.instances.map(i => renderInstance(i, renderingOf(i))).join('')}</div>`;
  }
  const [first, ...rest] = trans.instances;
  const hiddenCount = trans.totalInstances - 1;
  const notStoredCount = trans.totalInstances - 1 - rest.length;
  const overflowNote = notStoredCount > 0
    ? `<p class="ws-overflow-note">${notStoredCount.toLocaleString()} additional instance${notStoredCount === 1 ? '' : 's'} are in overflow documents linked below.</p>`
    : '';
  return [
    `<div class="ws-translation">`,
    heading,
    renderInstance(first, renderingOf(first)),
    `<details class="ws-more">`,
    `<summary>${hiddenCount.toLocaleString()} more instance${hiddenCount === 1 ? '' : 's'}</summary>`,
    rest.map(i => renderInstance(i, renderingOf(i))).join(''),
    overflowNote,
    `</details>`,
    `</div>`,
  ].join('');
}

function renderSlot(code: string, slot: SlotOut, fileTotal: number, pageWords: Set<string>): string {
  const groups = renderGroupedTranslations(Object.entries(slot.translations), pageWords, fileTotal > 30 ? 5 : null);
  const translationsHtml = groups.join('');
  const grammarLabel = slot.grammarFull?.trim() || code;
  const statsLabel = `${slot.totalInstances.toLocaleString()} instance${slot.totalInstances === 1 ? '' : 's'} · ${groups.length} translation${groups.length === 1 ? '' : 's'}`;
  return [
    `<section class="ws-slot" data-grammar-code="${esc(code)}">`,
    `<h2 class="ws-grammar-full">${esc(grammarLabel)}</h2>`,
    `<p class="ws-slot-stats">${statsLabel}</p>`,
    translationsHtml,
    `</section>`,
  ].join('');
}

function renderSlotsSection(slots: Record<string, SlotOut>, fileTotal: number, rootTranslation = ''): { html: string; mergedSlotCount: number } {
  const pageWords = translationPageWords(rootTranslation);
  const seen = new Map<string, { representativeCode: string; merged: SlotOut }>();
  for (const [code, slot] of Object.entries(slots)) {
    const key = slot.grammarFull?.trim() || code;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, {
        representativeCode: code,
        merged: {
          grammarFull: slot.grammarFull, grammarFn: slot.grammarFn,
          totalInstances: slot.totalInstances, totalTranslations: slot.totalTranslations,
          translations: Object.fromEntries(
            Object.entries(slot.translations).map(([rendering, trans]) => [rendering, {
              totalInstances: trans.totalInstances,
              instances: [...trans.instances],
            }]),
          ),
        },
      });
    } else {
      const m = existing.merged;
      for (const [rendering, trans] of Object.entries(slot.translations)) {
        if (!m.translations[rendering]) {
          m.translations[rendering] = { totalInstances: 0, instances: [] };
          m.totalTranslations++;
        }
        const t = m.translations[rendering];
        t.instances = [...t.instances, ...trans.instances];
        t.totalInstances += trans.totalInstances;
      }
      m.totalInstances += slot.totalInstances;
    }
  }
  const sorted = [...seen.values()].sort((a, b) => b.merged.totalInstances - a.merged.totalInstances);
  return {
    html: sorted.map(({ representativeCode, merged }) => renderSlot(representativeCode, merged, fileTotal, pageWords)).join(''),
    mergedSlotCount: sorted.length,
  };
}

/** "H5945 has 53 in all. See also: Most High (30), Upper (3)", under the count of a page that has only some of them. */
export function renderSameNumberLine(sameNumber: SameNumber | undefined): string {
  if (!sameNumber) return '';
  const links = sameNumber.pages.map(page => `${wordLink(page.fileName, page.rootTranslation ?? page.wordKey)} (${page.totalInstances.toLocaleString()})`);
  return `<p class="ws-meta-stats ws-same-number">${esc(sameNumber.number)} has ${sameNumber.totalInstances.toLocaleString()} in all. See also: ${links.join(', ')}</p>`;
}

export function renderFooter(
  overflow: Record<string, OverflowInfo> | undefined,
  relatedFiles: RelatedEntry[] | undefined,
  allCrossRefs: CrossRefEntry[] | undefined,
  meta: MetaOut,
  sameNumber?: SameNumber,
): string {
  // Search uses all of crossRefs, so pages already listed under the same number are left out here, not in the data.
  const sameNumberFiles = new Set(sameNumber?.pages.map(page => page.fileName));
  const crossRefs = allCrossRefs?.filter(ref => !sameNumberFiles.has(ref.fileName));
  // The anchor is placed BEFORE the flex container so it is never a flex item.
  // If it were inside .ws-footer, it would be a zero-width flex child and the
  // column-gap would push the first visible section 2rem to the right while
  // any later section on its own wrapped row would start at position 0 —
  // causing the misalignment the user reported.
  const anchorHtml = relatedFiles?.length || crossRefs?.length || sameNumber
    ? `<span id="ws-related-anchor"></span>`
    : '';
  const parts: string[] = [];
  if (overflow && Object.keys(overflow).length > 0) {
    const items = Object.entries(overflow).map(([fn, info]) => `<li>${wordLink(fn, info.label)}</li>`).join('');
    parts.push(`<section class="ws-overflow-links"><h2>More Instances</h2><ul>${items}</ul></section>`);
  }
  // People who share a name and number, such as Zechariah, are already under "Closely Related Pages".
  const closelyRelated = new Set(relatedFiles?.map(related => related.fileName));
  const numberPages = sameNumber?.pages.filter(page => !closelyRelated.has(page.fileName)) ?? [];
  if (sameNumber && numberPages.length) {
    const items = numberPages.map(r => {
      const label = `${r.rootTranslation ?? r.wordKey}${r.translit ? ` — ${r.translit}` : ''} (${r.lang}, ${r.strongsId})`;
      return `<li>${wordLink(r.fileName, label)}, ${r.totalInstances.toLocaleString()} instance${r.totalInstances === 1 ? '' : 's'}</li>`;
    }).join('');
    parts.push(
      `<section class="ws-same-number-pages">` +
      `<h2>Pages with the Same Strong’s Number</h2>` +
      `<p class="ws-section-desc">Other pages for ${esc(sameNumber.number)}, where it has a different primary English translation</p>` +
      `<ul>${items}</ul>` +
      `</section>`,
    );
  }
  if (relatedFiles?.length) {
    // Build ordered list: self at position meta.fileNumber, others at their fileNumber.
    // relatedFiles only exists on the primary file (fileNumber=1) so self is always #1.
    const selfLabel = meta.rootTranslation
      ? `${meta.rootTranslation}${meta.transliteration ? ` — ${meta.transliteration}` : ''} (${meta.lang}, ${meta.strongsId})`
      : `${meta.wordKey}${meta.transliteration ? ` — ${meta.transliteration}` : ''} (${meta.lang}, ${meta.strongsId})`;
    const allItems: Array<{ n: number; html: string }> = [
      { n: meta.fileNumber, html: `<a href="#">${esc(selfLabel)}</a>` },
    ];
    for (const r of relatedFiles) {
      const m = r.fileName.match(/_(\d+)$/);
      const n = m ? parseInt(m[1]) : 2;
      const label = r.rootTranslation
        ? `${r.rootTranslation}${r.translit ? ` — ${r.translit}` : ''} (${r.lang}, ${r.strongsId})`
        : `${r.fileName}${r.translit ? ` — ${r.translit}` : ''} (${r.lang}, ${r.strongsId})`;
      allItems.push({ n, html: wordLink(r.fileName, label) });
    }
    allItems.sort((a, b) => a.n - b.n);
    const items = allItems.map(it => `<li>${it.html}</li>`).join('');
    parts.push(
      `<section class="ws-related">` +
      `<h2>Closely Related Pages</h2>` +
      `<p class="ws-section-desc">Pages about original language words with the same primary English translation</p>` +
      `<ol>${items}</ol>` +
      `</section>`,
    );
  }
  if (crossRefs?.length) {
    const items = crossRefs.map(r => {
      const label = r.rootTranslation
        ? `${r.rootTranslation}${r.translit ? ` — ${r.translit}` : ''} (${r.lang}, ${r.strongsId})`
        : `${r.wordKey}${r.translit ? ` — ${r.translit}` : ''} (${r.lang}, ${r.strongsId})`;
      return `<li>${wordLink(r.fileName, label)}</li>`;
    }).join('');
    parts.push(
      `<section class="ws-crossrefs">` +
      `<h2>Loosely Related Pages</h2>` +
      `<p class="ws-section-desc">Pages about original language words that occasionally have the same English translation</p>` +
      `<ul>${items}</ul>` +
      `</section>`,
    );
  }
  return parts.length ? `${anchorHtml}<div class="ws-footer">${parts.join('')}</div>` : '';
}

// ---------------------------------------------------------------------------
// Dictionary (meanings from bible/definitions/, which has its own license)
// ---------------------------------------------------------------------------

const MEANINGS_SHOWN = 4;

type RenderedInstance = InstanceEntry & { rendering: string };

/** The verses of one meaning: our text where this page has it, otherwise links, by book. */
function renderMeaningVerses(refs: string[], slots: Record<string, SlotOut>): string {
  const instancesByVerse = new Map<string, RenderedInstance[]>();
  for (const slot of Object.values(slots)) {
    for (const [rendering, trans] of Object.entries(slot.translations)) {
      for (const inst of trans.instances) {
        const m = inst.ref.match(/^([0-9]?[A-Za-z]+)(\d+:\d+)/);
        if (!m) continue;
        const verse = (BOOK_ABBREV_ALIASES[m[1]] ?? m[1]) + m[2];
        instancesByVerse.set(verse, [...(instancesByVerse.get(verse) ?? []), { ...inst, rendering }]);
      }
    }
  }
  const links = new Map<string, string[]>();
  const texts: string[] = [];
  for (const ref of refs) {
    const instances = instancesByVerse.get(ref);
    if (instances) { texts.push(...instances.map((inst) => docInstHtml(inst, inst.rendering))); continue; }
    const m = ref.match(/^([0-9]?[A-Za-z]+)(\d+:\d+)/);
    const url = refToUrl(ref);
    if (!m || !url) continue;
    const book = BOOK_TO_DISPLAY_NAME[m[1]];
    links.set(book, [...(links.get(book) ?? []), `<a href="${esc(url)}">${m[2]}</a>`]);
  }
  const linkList = [...links].map(([book, items]) => `<p class="ws-meaning-refs"><span>${esc(book)}</span> ${items.join(', ')}</p>`).join('');
  return texts.join('') + (linkList && texts.length ? `<p class="ws-section-desc">Also in:</p>` : '') + linkList;
}

function renderMeaning(meaning: Meaning, index: number): string {
  const count = meaning.refs.length;
  const title = meaning.glosses.join(', ');
  return [
    `<li class="ws-meaning">`,
    title ? `<strong>${esc(title)}</strong>` : '',
    meaning.definition ? `<p class="ws-meaning-text">${esc(meaning.definition)}</p>` : '',
    // Filled when opened (wireDictionary): a common word has thousands of verses.
    count ? `<details class="ws-meaning-verses" data-meaning="${index}"><summary>${count.toLocaleString()} verse${count === 1 ? '' : 's'}</summary></details>` : '',
    `</li>`,
  ].join('');
}

/** The word's meanings, most frequent first, in a box that starts closed. */
function renderDictionary(meanings: Meaning[] | undefined, lang: string): string {
  if (!meanings?.length) return '';
  const items = meanings.map(renderMeaning);
  const list = (html: string[], start: number) => `<ol class="ws-meaning-list" start="${start}">${html.join('')}</ol>`;
  const hidden = items.length - MEANINGS_SHOWN;
  const body = hidden > 1
    ? `${list(items.slice(0, MEANINGS_SHOWN), 1)}<details class="ws-meanings-more"><summary>${hidden} more meanings</summary>${list(items.slice(MEANINGS_SHOWN), MEANINGS_SHOWN + 1)}</details>`
    : list(items, 1);
  const source = lang === 'Greek' ? 'UBS Dictionary of New Testament Greek' : 'UBS Dictionary of Biblical Hebrew';
  return [
    `<details class="ws-dictionary"><summary>Dictionary</summary>`,
    body,
    `<p class="ws-dictionary-credit">Adapted from the <a href="https://github.com/ubsicap/ubs-open-license">${source}</a> © United Bible Societies, `,
    `<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a></p>`,
    `</details>`,
  ].join('');
}

function wireDictionary(data: MainWordFile | OverflowFile): void {
  const meanings = 'meanings' in data ? data.meanings ?? [] : [];
  document.querySelectorAll<HTMLDetailsElement>('details.ws-meaning-verses').forEach((details) => {
    details.addEventListener('toggle', () => {
      const meaning = meanings[Number(details.dataset.meaning)];
      if (meaning) details.insertAdjacentHTML('beforeend', renderMeaningVerses(meaning.refs, data.ancientWord.slots));
    }, { once: true });
  });
}

function injectDictionaryStyles(): void {
  const style = document.createElement('style');
  style.textContent = [
    `.ws-dictionary{background:var(--pane-bg);border:1px solid var(--pane-border);border-radius:8px;padding:0 1rem;margin:.8rem 0;max-width:52rem;}`,
    `.ws-dictionary>summary{cursor:pointer;font-weight:600;padding:.55rem 0;}`,
    `.ws-meaning-list{margin:0;padding-left:1.4rem;}`,
    `.ws-meaning{margin:.55rem 0;line-height:1.45;}`,
    `.ws-meaning-text{margin:.1rem 0 0;font-size:.95rem;}`,
    `.ws-meaning-verses summary,.ws-meanings-more>summary{cursor:pointer;font-size:.85rem;color:var(--link);padding:.15rem 0;}`,
    `.ws-meaning-refs{margin:.25rem 0;font-size:.9rem;}`,
    `.ws-meaning-refs span{font-weight:600;}`,
    `.ws-dictionary-credit{font-size:.75rem;color:var(--muted);margin:.7rem 0;}`,
  ].join('');
  document.head.appendChild(style);
}

// ---------------------------------------------------------------------------
// Render main word page content
// ---------------------------------------------------------------------------

function renderMain(data: MainWordFile, container: HTMLElement): void {
  const meta = data.ancientWord._meta;
  const hasRelatedSection = !!(data.relatedFiles?.length || data.crossRefs?.length);
  const isMultiPage = meta.fileNumber > 1 || hasRelatedSection;
  const suffix = isMultiPage ? ` (${meta.fileNumber})` : '';
  const displayWord = (meta.rootTranslation ?? meta.wordKey).toUpperCase();

  const hasAnyCollapse = meta.totalInstances > 30 &&
    Object.values(data.ancientWord.slots).some(s =>
      Object.values(s.translations).some(t => t.totalInstances > 5));

  const { html: slotsHtml, mergedSlotCount } = renderSlotsSection(data.ancientWord.slots, meta.totalInstances, meta.rootTranslation);
  const footer = renderFooter(data.ancientWord.overflow, data.relatedFiles, data.crossRefs, meta, data.sameNumber);

  // "See also related pages" link — points to #ws-related-anchor on this page,
  // or on the primary page when we're on a secondary file (fileNumber > 1).
  let seeAlsoHref = '';
  if (isMultiPage || data.sameNumber) {
    if (hasRelatedSection || meta.fileNumber === 1) {
      seeAlsoHref = '#ws-related-anchor';
    } else {
      // Secondary page: derive primary page URL by stripping the _N suffix.
      const primaryPath = location.pathname.replace(/_\d+$/, '');
      seeAlsoHref = `https://words.servewell.net${primaryPath}#ws-related-anchor`;
    }
  }
  const seeAlsoHtml = seeAlsoHref
    ? `<p class="ws-see-also">(See also <a href="${esc(seeAlsoHref)}">related pages</a>)</p>`
    : '';

  const subtitleParts = [
    ...(meta.transliteration ? [esc(meta.transliteration)] : []),
    esc(meta.lemma), esc(meta.lang), esc(meta.strongsId),
  ];
  const expandBtn = hasAnyCollapse
    ? ` <button id="ws-expand-all" class="ws-expand-btn">Expand all</button>` : '';

  container.innerHTML = [
    `<h1>${esc(displayWord)}${esc(suffix)} <span class="ws-title-sub">· ${subtitleParts.join(' · ')}</span></h1>`,
    seeAlsoHtml,
    renderDictionary(data.meanings, meta.lang),
    `<p class="ws-meta-stats">${meta.totalInstances.toLocaleString()} total instance${meta.totalInstances === 1 ? '' : 's'} · ${mergedSlotCount} grammar slot${mergedSlotCount === 1 ? '' : 's'}${expandBtn}</p>`,
    renderSameNumberLine(data.sameNumber),
    renderGroupByControl(),
    `<div id="ws-slots">${slotsHtml}</div>`,
    footer,
  ].join('');
}

// ---------------------------------------------------------------------------
// Render overflow page content
// ---------------------------------------------------------------------------

function renderOverflow(data: OverflowFile, container: HTMLElement): void {
  const meta = data.ancientWord._meta;
  const hasAnyCollapse = meta.totalInstances > 30 &&
    Object.values(data.ancientWord.slots).some(s =>
      Object.values(s.translations).some(t => t.totalInstances > 5));

  const displayWord = (meta.rootTranslation ?? meta.wordKey).toUpperCase();
  const suffix = meta.fileNumber > 1 ? ` (${meta.fileNumber})` : '';
  const wordInfoParts: string[] = [
    `${esc(displayWord)}${esc(suffix)}`,
    ...(meta.transliteration ? [esc(meta.transliteration)] : []),
    esc(meta.lemma),
    esc(meta.lang),
    esc(meta.strongsId),
  ];

  const backLink = `<a class="ws-back-link" href="https://words.servewell.net/${encodeURIComponent(data.overflowFrom)}">&#8592; Main page for ${esc(displayWord)}${esc(suffix)}</a>`;
  const expandBtn = hasAnyCollapse
    ? ` <button id="ws-expand-all" class="ws-expand-btn">Expand all</button>` : '';

  const { html: slotsHtml } = renderSlotsSection(data.ancientWord.slots, meta.totalInstances, meta.rootTranslation);

  container.innerHTML = [
    `<div class="ws-meta">`,
    backLink,
    `<span class="ws-meta-info">${esc(data.label)} · ${wordInfoParts.join(' · ')}</span>`,
    `<p class="ws-meta-stats">${meta.totalInstances.toLocaleString()} instance${meta.totalInstances === 1 ? '' : 's'} in ${esc(data.label)}${expandBtn}</p>`,
    `</div>`,
    renderGroupByControl(),
    `<div id="ws-slots">${slotsHtml}</div>`,
  ].join('');
}

// ---------------------------------------------------------------------------
// Expand/collapse + fragment scroll (mirrors PAGE_JS inline script)
// ---------------------------------------------------------------------------

function wireExpandAll(): void {
  const allDetails = document.querySelectorAll<HTMLDetailsElement>('details.ws-more');
  const btn = document.getElementById('ws-expand-all');
  if (!btn) return;
  if (!allDetails.length) { btn.hidden = true; return; }

  function updateBtn(): void {
    const anyCollapsed = Array.from(allDetails).some(d => !d.open);
    btn!.textContent = anyCollapsed ? 'Expand all' : 'Collapse most';
  }
  updateBtn();
  allDetails.forEach(d => d.addEventListener('toggle', updateBtn));
  btn.addEventListener('click', () => {
    const anyCollapsed = Array.from(allDetails).some(d => !d.open);
    allDetails.forEach(d => { d.open = anyCollapsed; });
    updateBtn();
  });
}

function handleFragmentScroll(): void {
  const hash = window.location.hash;
  if (!hash || typeof CSS === 'undefined' || !CSS.escape) return;
  const m = hash.match(/[#&?]grammar=([^&]+)/);
  if (!m) return;
  const code = decodeURIComponent(m[1]);
  const container = document.getElementById('ws-slots');
  if (!container) return;
  const target = container.querySelector<HTMLElement>(`[data-grammar-code="${CSS.escape(code)}"]`);
  if (target && target.parentNode === container) {
    container.insertBefore(target, container.firstChild);
    target.classList.add('ws-slot-highlighted');
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// ---------------------------------------------------------------------------
// Testable rendering helpers
// ---------------------------------------------------------------------------

export { renderByDocument, renderByTranslation, renderDictionary, renderMeaningVerses, renderSlotsSection };

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

(function init() {
  if (typeof document === 'undefined') return;
  const dataEl = document.getElementById('ws-data');
  const renderEl = document.getElementById('ws-render');
  if (!dataEl || !renderEl) return;

  let data: MainWordFile | OverflowFile;
  try {
    data = JSON.parse(dataEl.textContent ?? '');
  } catch {
    renderEl.innerHTML = '<p style="color:red">Failed to parse word data.</p>';
    return;
  }

  if ((data as OverflowFile).type === 'overflow') {
    renderOverflow(data as OverflowFile, renderEl);
  } else {
    renderMain(data as MainWordFile, renderEl);
  }

  injectGroupByStyles();
  injectDictionaryStyles();
  wireDictionary(data);
  wireExpandAll();
  wireGroupBy(data);
})();
