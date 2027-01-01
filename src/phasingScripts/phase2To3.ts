console.info('Generate HTML pages from the untracked Phase2 JSON files');

import fs from 'node:fs';
import path from 'node:path';
import type { AlternateWord, Chapter, EnglishInsertion, EnglishWordInfo, MajorityInfo, MajorityWord, Snippet } from './phase1To2/phase2Types';
import { makeHtmlBase } from './phase2To3/makeHtmlBase';
import ancientDocNames from './phase1To2/ancientDocNames.json';

const scriptTag = `<script src="/js/servewell-app-shell.js"></script>`;
const USE_SHARED_WORD_POPOVER = true;
const SHARED_WORD_POPOVER_ID = 'word-popover-shared';
const COLUMN_VISIBILITY_STORAGE_KEY = 'servewell-visible-columns';

const METADATA_LABEL_TO_KEY: Record<string, string> = {
  'Version Type': 'p',
  Snippet: 'sn',
  'Word Position': 'wp',
  'Morpheme Gloss': 'mg',
  'Segment In Morpheme': 'sim',
  'Segments In Morpheme': 'smc',
  'Instance ID': 'mid',
  'Original Script': 'os',
  Transliteration: 'tr',
  'Grammar Code': 'gc',
  Grammar: 'gr',
  'Grammar Function': 'gf',
  Language: 'lg',
  "Strong's Root": 'sr',
  'Root': 'r',
  'Root Script': 'rs',
  'Root Sound': 'rsnd',
  'Root Idea': 'rt',
  Source: 'src',
  'Source Token': 'stok',
  'Token Segment': 'tseg',
  "Strong's ID": 'sid',
  'Original Morpheme ID': 'omid',
  Occurrences: 'occ',
  'Majority Text': 'mt',
  'Eclectic Text': 'et',
  Alternates: 'alt',
  'Other Root': 'or',
  'Other ID': 'amid'
};

const METADATA_KEY_TO_LABEL = Object.fromEntries(
  Object.entries(METADATA_LABEL_TO_KEY).map(([label, key]) => [key, label])
) as Record<string, string>;

const baseDistDir = 'public/-/';
const baseSrcDir = 'src/json-Phase2/docs';

// All known Source label strings, in stable order. Index is encoded in data-m as a compact numeric.
// OT and NT labels are included together — prose labels are globally unique so no collision.
const SOURCE_LABELS: readonly string[] = [
  'Common Masoretic (e.g., Leningrad)',                                                        // 0
  'Virtually all manuscripts',                                                                  // 1
  'Common Masoretic (Scribal qere corrections)',                                                // 2
  'Common manuscripts, not early or outlier',                                                   // 3
  'Early manuscripts, not common or outlier',                                                   // 4
  'Common and outlier manuscripts, not early',                                                  // 5
  'Early and outlier manuscripts, not common',                                                  // 6
  'Early and common manuscripts, not outlier',                                                  // 7
  'Outlier manuscripts only',                                                                   // 8
  'Outlier manuscripts only (minor variation)',                                                 // 9
  'Early Greek, not common Masoretic',                                                          // 10
  'Common Masoretic (Leningrad and Aleppo)',                                                    // 11
  'Common Masoretic (Leningrad, per BHS)',                                                      // 12
  'Common Masoretic (Leningrad and Aleppo, per BHS)',                                           // 13
  'Common Masoretic (Leningrad and Aleppo, per Ben Hayyim)',                                    // 14
  'Common Masoretic (Leningrad, per BHS and Ben Hayyim)',                                       // 15
  'Common Masoretic (Leningrad, per Ben Hayyim)',                                               // 16
  'Reconstructed text based on parallels',                                                      // 17
  'Common Masoretic (Uncorrected/ketiv text as opposed to scribal qere corrections)',           // 18
  'Common Masoretic (Aleppo, not Leningrad)',                                                   // 19
  'Unknown (BHS edition, not Leningrad)',                                                       // 20
  'Common Masoretic (Cairo Codex, not Leningrad)',                                              // 21
  'Early manuscripts (Dead Sea Scrolls)',                                                       // 22
  'Scholarly emendation of ancient sources',                                                    // 23
  'Formatting variant (pointing/word division)',                                                 // 24
  'Outlier (Ben Hayyim tradition, not Leningrad)',                                              // 25
  'Alternate punctuation variant',                                                              // 26
  'Scribal tradition variant',                                                                  // 27
  'Variant in some manuscripts',                                                                // 28
];
const SOURCE_LABEL_INDEX: Readonly<Record<string, number>> = Object.fromEntries(
  SOURCE_LABELS.map((label, i) => [label, i])
);

type MetadataValue = string | number | undefined;

interface MetadataEntry {
  label: string;
  value: MetadataValue;
}

// Combined "Root" row: transliterated root + English root on one line.
// Returns '' when neither part exists; empty values are filtered out by
// renderWordMetadata and serializeMetadataEntries, so the row is omitted.
function combinedRootValue(morpheme: Snippet['OriginalMorphemes'][number]): string {
  const sound = morpheme.OriginalRootTransliteration
    ? String(morpheme.OriginalRootTransliteration).trim()
    : '';
  const idea = morpheme.EnglishRootTranslation ? String(morpheme.EnglishRootTranslation).trim() : '';
  return [sound, idea].filter((part) => part.length > 0).join(' — ');
}

// Words capitalized only out of reverence. The text keeps its capital; CSS shows it in lowercase unless the
// reader turns on reverential capitalization (html.reverent-capitals, see createReverentCapitalsModule).
const REVERENT_CAPITAL_CLASS = 'reverent-capital';

// "[’’]" at the end of a chapter means the speech goes on in the next chapter, which opens with "[“]" (see
// bible/README.md). The opening quote is shown; the closing one is not, because the speech has not ended.
const CONTINUED_SPEECH_END = /\[[’”]+\]/g;

// New Testament text (html.nt-common, html.nt-both, or neither for the Eclectic text; see createNtTextSetting).
// Words that are not in every text carry the letters of the texts that show them: e(clectic), c(ommon), b(oth).
type NtTextClass = 'nt-e' | 'nt-c' | 'nt-b' | 'nt-cb' | 'nt-eb';
const NT_ADDED_CLASS = 'nt-added';
// Our words whose Greek the common manuscripts do not have. Where the Majority wording differs but the Greek does not,
// the word popover has a "Majority Text" note and the word is not gray.
const NT_DIFFERS_CLASS = 'nt-differs';

interface RenderableTokenPart {
  text: string;
  html: string;
}

type TraditionalParagraphToken =
  | {
      kind: 'word';
      text: string;
      wordOrdinal: number;
      strongsId?: string;
      originalMorphemeId?: string;
      resolvedOriginalMorphemeIds?: string[];
      originalToken?: string;
      tokenSegmentOrdinal?: number;
      tokenSegmentCount?: number;
      reverentCapital?: boolean;
      alternates?: AlternateWord[];
      wordId?: string;
      ntText?: string; // classes that limit the word to some of the New Testament texts
      textNote?: MetadataEntry;
    }
  | {
      kind: 'text';
      text: string;
    }
  | {
      kind: 'footnote';
      text: string;
      ntText?: NtTextClass;
    };

await resetDir(baseDistDir);

// ---- bible-nav data --------------------------------------------------------

// Sections: each inner array is one visual group (no visible label). Defined here at build time.
const BIBLE_NAV_SECTIONS: string[][] = [
  ['Gen','Exo','Lev','Num','Deu'],
  ['Jos','Jdg','Rut','1Sa','2Sa','1Ki','2Ki','1Ch','2Ch','Ezr','Neh','Est'],
  ['Job','Psa','Pro','Ecc','Sng'],
  ['Isa','Jer','Lam','Ezk','Dan'],
  ['Hos','Jol','Amo','Oba','Jon','Mic','Nam','Hab','Zep','Hag','Zec','Mal'],
  ['Mat','Mrk','Luk','Jhn','Act'],
  ['Rom','1Co','2Co','Gal','Eph','Php','Col','1Th','2Th'],
  ['1Ti','2Ti','Tit','Phm'],
  ['Heb','Jas','1Pe','2Pe','1Jn','2Jn','3Jn','Jud','Rev'],
];

// Display abbreviation overrides: abbr2 ➔ user-facing display abbreviation.
const DISPLAY_ABBR_OVERRIDES: Record<string, string> = {
  'Jud': 'Jde', // Jude — 'Jud' too easily confused with Judges
};

type BibleNavBook = { abbr: string; displayAbbr: string; name: string; url: string; chapters: number };
type BibleNavData = { books: BibleNavBook[]; sections: string[][] };

function buildBibleNavDataJson(
  chapterCounts: Map<string, number>,
  urlPaths: Map<string, string>
): string {
  const canonicalBooks = ancientDocNames.filter(d => {
    const num = parseInt(d.numPlusAbbr2.split('-')[0], 10);
    return num >= 1 && num <= 66;
  });
  const books: BibleNavBook[] = canonicalBooks
    .map(d => ({
      abbr: d.abbr2,
      displayAbbr: DISPLAY_ABBR_OVERRIDES[d.abbr2] ?? d.abbr2,
      name: d.name,
      url: urlPaths.get(d.abbr2) ?? safePathPart(d.name),
      chapters: chapterCounts.get(d.abbr2) ?? 0,
    }))
    .filter(b => b.chapters > 0);
  const data: BibleNavData = { books, sections: BIBLE_NAV_SECTIONS };
  return JSON.stringify(data);
}

// ---- end bible-nav data ----------------------------------------------------
await writeLegacyHeyPage();

const chapterFilePaths = listChapterFilePaths(baseSrcDir);

// First pass: collect chapter counts and URL paths per book abbreviation.
const bookChapterCounts = new Map<string, number>();
const bookUrlPaths = new Map<string, string>();
const chapterPayloads: Array<{ chapter: Chapter; bookDirName: string; chapterNumber: string }> = [];
for (const chapterFilePath of chapterFilePaths) {
  const chapter = readChapterPayload(chapterFilePath);
  if (!chapter) continue;
  const abbr = chapter.DocOrBookAbbreviation;
  const bookDirName = safePathPart(chapter.DocumentOrBook || abbr || 'Unknown');
  const chapterNumber = Number.isFinite(chapter.ChapterNumber)
    ? chapter.ChapterNumber.toString()
    : extractChapterNumberFromPath(chapterFilePath);
  const n = typeof chapter.ChapterNumber === 'number' ? chapter.ChapterNumber : parseInt(chapterNumber, 10);
  if ((bookChapterCounts.get(abbr) ?? 0) < n) bookChapterCounts.set(abbr, n);
  if (!bookUrlPaths.has(abbr)) bookUrlPaths.set(abbr, bookDirName);
  chapterPayloads.push({ chapter, bookDirName, chapterNumber });
}

const bibleNavDataJson = buildBibleNavDataJson(bookChapterCounts, bookUrlPaths);

let renderedChapters = 0;
for (let i = 0; i < chapterPayloads.length; i++) {
  const { chapter, bookDirName, chapterNumber } = chapterPayloads[i];
  const prevPayload = i > 0 ? chapterPayloads[i - 1] : undefined;
  const nextPayload = i < chapterPayloads.length - 1 ? chapterPayloads[i + 1] : undefined;

  const prevInfo: AdjacentChapterInfo | undefined =
    prevPayload && prevPayload.chapter.SnippetsAndExplanations.length > 0
      ? {
          label: `${prevPayload.chapter.DocumentOrBook} ${prevPayload.chapterNumber}`,
          url: `/-/${prevPayload.bookDirName}/${prevPayload.chapterNumber}`,
          snippet: prevPayload.chapter.SnippetsAndExplanations[prevPayload.chapter.SnippetsAndExplanations.length - 1]
        }
      : undefined;

  const nextInfo: AdjacentChapterInfo | undefined =
    nextPayload && nextPayload.chapter.SnippetsAndExplanations.length > 0
      ? {
          label: `${nextPayload.chapter.DocumentOrBook} ${nextPayload.chapterNumber}`,
          url: `/-/${nextPayload.bookDirName}/${nextPayload.chapterNumber}`,
          snippet: nextPayload.chapter.SnippetsAndExplanations[0]
        }
      : undefined;

  const outputDir = path.join(baseDistDir, bookDirName);
  await fs.promises.mkdir(outputDir, { recursive: true });
  const outputPath = path.join(outputDir, `${chapterNumber}.html`);
  await fs.promises.writeFile(outputPath, renderChapterPage(chapter, bibleNavDataJson, prevInfo, nextInfo), { encoding: 'utf8' });
  renderedChapters += 1;
  await writeChapterWords(chapter, `/-/${bookDirName}/${chapterNumber}`);
}

console.info(`Rendered ${renderedChapters} chapter pages from ${chapterFilePaths.length} source files`);

/**
 * The words of a chapter by permanent id, for quoting them in notes: /-/_words/Jhn3.json
 * The third value marks words with "r" for a capital of reverence, and "m" for words that only the Majority Text has.
 * "literal" has the words of the Literal text: each original word by its morpheme id, with its English.
 */
async function writeChapterWords(chapter: Chapter, url: string) {
  type Word = [id: string, text: string, marks?: string];
  const verses: Record<string, Word[]> = {};
  const literal: Record<string, Word[]> = {};
  const toWord = (id: string, text: string, marks: string): Word => marks ? [id, normalizeTraditionalText(text), marks] : [id, normalizeTraditionalText(text)];
  for (const snippet of chapter.SnippetsAndExplanations) {
    if (!snippet.SnippetId) continue;
    const words: Word[] = [];
    const addMajority = (added: MajorityWord[] = []) => {
      for (const word of added) if (word.WordId) words.push(toWord(word.WordId, word.Common, word.ReverentCapital ? 'rm' : 'm'));
    };
    addMajority(snippet.MajorityStart);
    for (const item of snippet.EnglishHeadingsAndWords) {
      if (!isEnglishWord(item)) continue;
      if (item.WordId) words.push(toWord(item.WordId, item.EnglishWord, item.ReverentCapital ? 'r' : ''));
      addMajority(item.Majority?.After);
    }
    verses[snippet.SnippetId] = words;
    const originals = snippet.OriginalMorphemes.flatMap((morpheme): Word[] => {
      const text = normalizeTokenText(morpheme.EnglishMorphemeWithPunctuationInOriginalOrder || '');
      return morpheme.MorphemeId && text ? [[morpheme.MorphemeId, text]] : [];
    });
    if (originals.length) literal[snippet.SnippetId] = originals;
  }
  const dir = path.join(baseDistDir, '_words');
  await fs.promises.mkdir(dir, { recursive: true });
  const key = `${chapter.DocOrBookAbbreviation}${chapter.ChapterNumber}`;
  await fs.promises.writeFile(path.join(dir, `${key}.json`), JSON.stringify({ book: chapter.DocumentOrBook, chapter: chapter.ChapterNumber, url, verses, literal }));
}

async function writeLegacyHeyPage() {
  const html = makeHtmlBase('hey', 'This is a description of the hey page');
  const heyHtml = [
    ...html.topOfHead,
    ...html.headToBody,
    `<div id="app"></div>`,
    scriptTag,
    ...html.bottom
  ].join('\n');

  await fs.promises.writeFile(path.join(baseDistDir, 'hey.html'), heyHtml, { encoding: 'utf8' });
}

async function resetDir(dir: string) {
  await fs.promises.rm(dir, { recursive: true, force: true }).catch((err) => {
    console.error(`Error deleting directory ${dir}:`, err);
  });
  await fs.promises.mkdir(dir, { recursive: true }).catch((err) => {
    console.error(`Error recreating directory ${dir}:`, err);
  });
  console.log(`Directory ${dir} has been reset`);
}

function listChapterFilePaths(rootDir: string): string[] {
  const docDirs = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const chapterPaths: string[] = [];
  for (const docDir of docDirs) {
    const absoluteDocDir = path.join(rootDir, docDir);
    const chapterFiles = fs
      .readdirSync(absoluteDocDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    for (const chapterFile of chapterFiles) {
      chapterPaths.push(path.join(absoluteDocDir, chapterFile));
    }
  }

  return chapterPaths;
}

function readChapterPayload(chapterFilePath: string): Chapter | null {
  try {
    const rawFile = fs.readFileSync(chapterFilePath, { encoding: 'utf8' });
    const parsed = JSON.parse(rawFile) as unknown;
    const resolved = resolveChapterPayload(parsed);
    if (resolved) return resolved;

    console.warn(`Skipping ${chapterFilePath}: file does not match expected chapter schema`);
    return null;
  } catch (error) {
    console.warn(`Skipping ${chapterFilePath}: ${(error as Error).message}`);
    return null;
  }
}

function resolveChapterPayload(rawPayload: unknown): Chapter | null {
  if (!isRecord(rawPayload)) return null;

  const nestedDefault = rawPayload.default;
  const candidate = isRecord(nestedDefault) ? nestedDefault : rawPayload;
  if (!isRecord(candidate)) return null;

  const chapterNumberRaw = candidate.ChapterNumber;
  const chapterNumber =
    typeof chapterNumberRaw === 'number'
      ? chapterNumberRaw
      : typeof chapterNumberRaw === 'string'
        ? Number.parseInt(chapterNumberRaw, 10)
        : Number.NaN;

  if (!Number.isFinite(chapterNumber)) return null;
  const snippets = candidate.SnippetsAndExplanations;
  if (!Array.isArray(snippets)) return null;

  return {
    DocumentOrBook: asString(candidate.DocumentOrBook, 'Unknown'),
    DocOrBookAbbreviation: asString(candidate.DocOrBookAbbreviation, 'UNK'),
    PaddedNumWithDocAbbr: asString(candidate.PaddedNumWithDocAbbr, '00-UNK'),
    ChapterNumber: chapterNumber,
    PaddedChapterNumber: asString(candidate.PaddedChapterNumber, `UNK${chapterNumber.toString().padStart(3, '0')}`),
    ChapterId: asString(candidate.ChapterId, `UNK${chapterNumber}`),
    NumPrecedingVersesToInclude: asNumber(candidate.NumPrecedingVersesToInclude, 0),
    SnippetsAndExplanations: snippets as Snippet[],
    NumFollowingVersesToInclude: asNumber(candidate.NumFollowingVersesToInclude, 0)
  };
}

interface AdjacentChapterInfo {
  label: string;
  url: string;
  snippet: Snippet;
}

// Sections: each inner array is one visual group (no visible label). Defined here at build time.
function renderChapterPage(
  chapter: Chapter,
  bibleNavDataJson: string,
  prevInfo?: AdjacentChapterInfo,
  nextInfo?: AdjacentChapterInfo
): string {
  const title = `${chapter.DocumentOrBook} ${chapter.ChapterNumber}`;
  const description = `First-pass literal and traditional view for ${title}`;
  const baseHtml = makeHtmlBase(title, description);

  const snippetRows = chapter.SnippetsAndExplanations.map((snippet) => renderSnippetRow(snippet)).join('\n');

  // Split headToBody so we can insert the top chapter nav before the h1.
  // makeHtmlBase always ends headToBody with the <h1> line.
  const headToBodyLines = baseHtml.headToBody;
  const h1Line = headToBodyLines[headToBodyLines.length - 1];
  const headToBodyBeforeH1 = headToBodyLines.slice(0, -1);

  return [
    ...baseHtml.topOfHead,
    ...getChapterPageCss(),
    ...headToBodyBeforeH1,
    prevInfo ? renderChapterNavHeader(prevInfo, nextInfo) : '',
    h1Line,
    `<script id="bible-nav-data" type="application/json">${bibleNavDataJson}</script>`,
    `<main class="chapter-page mode-traditional-only" data-book="${escapeHtml(chapter.DocOrBookAbbreviation)}" data-chapter="${chapter.ChapterNumber}">`,
    `<div class="snippet-grid-header" role="group" aria-label="Column visibility">`,
    `<label class="snippet-grid-header-card" for="column-toggle-literal">`,
    `<input type="checkbox" id="column-toggle-literal" data-column-toggle="literal" />`,
    `<span class="snippet-grid-header-text">LITERAL</span>`,
    `</label>`,
    `<label class="snippet-grid-header-card" for="column-toggle-traditional">`,
    `<input type="checkbox" id="column-toggle-traditional" data-column-toggle="traditional" checked />`,
    `<span class="snippet-grid-header-text">TRADITIONAL</span>`,
    `</label>`,
    `</div>`,
    `<p class="snippet-grid-empty-message" data-column-empty-message hidden>Select a column header to see its column.</p>`,
    `<section class="snippet-grid">`,
    snippetRows,
    `</section>`,
    USE_SHARED_WORD_POPOVER ? renderSharedWordPopover() : '',
    renderChapterNavFooter(title, `${chapter.DocOrBookAbbreviation}${chapter.ChapterNumber}`, nextInfo),
    `</main>`,
    renderColumnVisibilityScript(),
    USE_SHARED_WORD_POPOVER ? renderSharedWordPopoverScript() : '',
    scriptTag,
    ...baseHtml.bottom
  ].join('\n');
}

function renderChapterNavHeader(prevInfo: AdjacentChapterInfo, nextInfo?: AdjacentChapterInfo): string {
  const prevHref = escapeHtmlAttribute(prevInfo.url);
  const prevLabel = escapeHtml(prevInfo.label);
  const nextArrow = nextInfo
    ? `<a href="${escapeHtmlAttribute(nextInfo.url)}" class="chapter-nav-next-arrow" aria-label="Next chapter: ${escapeHtml(nextInfo.label)}">&#8594;</a>`
    : '';
  return [
    `<div class="chapter-nav-header mode-traditional-only">`,
    `<div class="chapter-nav-header-row">`,
    `<a href="${prevHref}" class="chapter-nav-prev-link">&#8592; ${prevLabel}</a>`,
    nextArrow,
    `</div>`,
    `<div class="chapter-nav-prev-preview snippet-grid">`,
    renderSnippetRow(prevInfo.snippet, 'prev-'),
    `</div>`,
    `</div>`
  ].join('\n');
}

/** chapterKey ("Jhn3") is what createBibleProgressModule saves when "I completed John 3" is checked. */
function renderChapterNavFooter(title: string, chapterKey: string, nextInfo?: AdjacentChapterInfo): string {
  return [
    `<div class="chapter-nav-footer">`,
    `<div class="chapter-nav-footer-row">`,
    `<label class="chapter-nav-completed"><input type="checkbox" data-progress-chapter="${escapeHtmlAttribute(chapterKey)}" autocomplete="off" /> I completed ${escapeHtml(title)}</label>`,
    ...(nextInfo ? [`<a href="${escapeHtmlAttribute(nextInfo.url)}" class="chapter-nav-next-link">${escapeHtml(nextInfo.label)} &#8594;</a>`] : []),
    `</div>`,
    `<p class="chapter-nav-completed-status" data-progress-status role="status"></p>`,
    ...(nextInfo ? [
      `<div class="chapter-nav-next-preview snippet-grid">`,
      renderSnippetRow(nextInfo.snippet, 'next-'),
      `</div>`
    ] : []),
    `</div>`
  ].join('\n');
}

function renderSnippetRow(snippet: Snippet, idPrefix = ''): string {
  const snippetLabel = getSnippetLabel(snippet);
  const snippetId = toSafeDomId(`${idPrefix}${snippetLabel}`);

  return [
    `<article class="snippet-row" id="${snippetId}"${snippet.SnippetId ? ` data-verse="${escapeHtmlAttribute(snippet.SnippetId)}"` : ''}>`,
    `<div class="snippet-pane literal-pane" aria-label="Literal">`,
    renderLiteralPane(snippet, idPrefix),
    `</div>`,
    `<div class="snippet-pane traditional-pane" aria-label="Traditional">`,
    renderTraditionalPane(snippet, idPrefix),
    `</div>`,
    `</article>`
  ].join('\n');
}

function renderLiteralPane(snippet: Snippet, idPrefix = ''): string {
  const snippetLabel = getSnippetLabel(snippet);
  const snippetKey = `${idPrefix}${snippet.SnippetId || snippetLabel}`;
  const renderParts: RenderableTokenPart[] = [];
  let tokenOrdinal = 0;

  for (const morpheme of snippet.OriginalMorphemes) {
    const tokenText = normalizeTokenText(morpheme.EnglishMorphemeWithPunctuationInOriginalOrder || '');
    if (!tokenText) continue;

    const wordSegments = splitTokenIntoWords(tokenText);

    for (const [segmentIndex, segmentText] of wordSegments.entries()) {
      tokenOrdinal += 1;
      const popoverSeed = morpheme.MorphemeId
        ? `${morpheme.MorphemeId}-${segmentIndex + 1}`
        : `${snippetKey}-literal-${tokenOrdinal}`;
      const popoverId = `popover-${toSafeDomId(popoverSeed)}`;
      const metadataEntries: MetadataEntry[] = [
        { label: 'Root', value: combinedRootValue(morpheme) },
        { label: 'Occurrences', value: morpheme.OccurrencesFile },
        { label: "Strong's Root", value: morpheme.OriginalRootStrongsID },
        { label: 'Root Script', value: morpheme.OriginalRootScript },
        { label: 'Instance ID', value: morpheme.MorphemeId },
        { label: 'Grammar', value: morpheme.OriginalMorphemeGrammar },
        { label: 'Transliteration', value: morpheme.OriginalMorphemeTransliteration },
        { label: 'Original Script', value: morpheme.OriginalMorphemeScript },
        { label: 'Grammar Code', value: morpheme.OriginalMorphemeGrammarCode },
        { label: 'Source', value: morpheme.Source },
        { label: 'Language', value: morpheme.OriginalLanguage },
        { label: 'Version Type', value: 'Literal' }
      ];

      renderParts.push({
        text: segmentText,
        html: renderWordToken(segmentText, popoverId, metadataEntries)
      });
    }
  }

  if (renderParts.length === 0) {
    return `<p class="pane-empty">[no literal text]</p>`;
  }

  const verseNumBtn = `<button type="button" class="verse-num" aria-label="Verse ${escapeHtml(snippetLabel)}">${escapeHtml(snippetLabel)}</button>`;
  return `<div class="pane-text word-line">${verseNumBtn}${renderTokenParts(renderParts)}</div>`;
}

function renderTraditionalPane(snippet: Snippet, idPrefix = ''): string {
  const snippetLabel = getSnippetLabel(snippet);
  const snippetKey = `${idPrefix}${snippet.SnippetId || snippetLabel}`;
  const paneLines: string[] = [];
  const currentParagraphTokens: TraditionalParagraphToken[] = [];
  let traditionalWordOrdinal = 0;
  let didRenderVerseNum = false;
  let footnoteIndex = 0;
  const verseNumBtn = `<button type="button" class="verse-num" aria-label="Verse ${escapeHtml(snippetLabel)}">${escapeHtml(snippetLabel)}</button>`;

  const literalMetaByMorphemeId = new Map<string, MetadataEntry[]>();
  for (const morpheme of snippet.OriginalMorphemes) {
    if (!morpheme.MorphemeId) continue;
    literalMetaByMorphemeId.set(morpheme.MorphemeId, [
      { label: 'Root', value: combinedRootValue(morpheme) },
      { label: 'Occurrences', value: morpheme.OccurrencesFile },
      { label: "Strong's Root", value: morpheme.OriginalRootStrongsID },
      { label: 'Root Script', value: morpheme.OriginalRootScript },
      { label: 'Instance ID', value: morpheme.MorphemeId },
      { label: 'Grammar', value: morpheme.OriginalMorphemeGrammar },
      { label: 'Transliteration', value: morpheme.OriginalMorphemeTransliteration },
      { label: 'Original Script', value: morpheme.OriginalMorphemeScript },
      { label: 'Grammar Code', value: morpheme.OriginalMorphemeGrammarCode },
      { label: 'Source', value: morpheme.Source },
      { label: 'Language', value: morpheme.OriginalLanguage }
    ]);
  }

  const flushParagraph = () => {
    const paragraphHasWords = currentParagraphTokens.some((token) => token.kind === 'word');
    const paragraph = renderTraditionalParagraphTokens(
      currentParagraphTokens,
      snippetLabel,
      snippetKey,
      literalMetaByMorphemeId,
      didRenderVerseNum ? undefined : verseNumBtn,
      () => `fn-${toSafeDomId(snippetKey)}-${footnoteIndex++}`
    );
    currentParagraphTokens.length = 0;
    if (paragraph) {
      paneLines.push(`<div class="traditional-paragraph word-line">${paragraph}</div>`);
      if (paragraphHasWords && !didRenderVerseNum) {
        didRenderVerseNum = true;
      }
    }
  };

  const pushWord = (text: string, token: Omit<Extract<TraditionalParagraphToken, { kind: 'word' }>, 'kind' | 'text' | 'wordOrdinal'>) => {
    const wordSegments = splitTokenIntoWords(text);
    for (const [segmentIndex, segmentText] of wordSegments.entries()) {
      traditionalWordOrdinal += 1;
      currentParagraphTokens.push({
        ...token,
        kind: 'word',
        text: segmentText,
        wordOrdinal: traditionalWordOrdinal,
        originalToken: wordSegments.length > 1 ? text : undefined,
        tokenSegmentOrdinal: wordSegments.length > 1 ? segmentIndex + 1 : undefined,
        tokenSegmentCount: wordSegments.length > 1 ? wordSegments.length : undefined
      });
    }
  };
  // Words only the Majority Text has. With both texts shown, added words are gray and in double brackets; our words
  // that the common manuscripts do not have are gray without brackets (NT_DIFFERS_CLASS).
  const pushMajorityWords = (words: MajorityWord[]) => {
    for (const word of words) {
      const token = {
        originalMorphemeId: word.MorphemeId,
        reverentCapital: word.ReverentCapital,
        alternates: word.Alternates,
        wordId: word.WordId,
        textNote: word.Eclectic ? { label: 'Eclectic Text', value: word.Eclectic } : undefined
      };
      pushWord(word.Common, { ...token, ntText: 'nt-c' });
      if (word.Both) pushWord(word.Both, { ...token, ntText: `nt-b ${NT_ADDED_CLASS}` });
    }
  };
  const sourceOf = (item: EnglishWordInfo) => {
    const id = item.ResolvedOriginalMorphemeIds?.[0] ?? item.OriginalMorphemeId;
    return snippet.OriginalMorphemes.find(morpheme => morpheme.MorphemeId === id)?.Source;
  };
  const notCommon = (source: string | undefined) => source !== undefined && /not common|^Outlier manuscripts only/.test(source);
  // Words without a Greek link of their own, such as "the" or "[your]", go with the rest of their phrase.
  const phrasesNotCommon = new Set(snippet.EnglishHeadingsAndWords.filter(isEnglishWord).filter(item => notCommon(sourceOf(item))).map(item => item.Majority?.Note));
  const differs = (item: EnglishWordInfo) => {
    if (!item.Majority?.Replaced) return false;
    const source = sourceOf(item);
    return source === undefined ? phrasesNotCommon.has(item.Majority.Note) : notCommon(source);
  };
  const pushTraditionalWord = (item: EnglishWordInfo) => {
    const majority: MajorityInfo = item.Majority ?? {};
    const token = {
      strongsId: item.StrongsId,
      originalMorphemeId: item.OriginalMorphemeId,
      resolvedOriginalMorphemeIds: item.ResolvedOriginalMorphemeIds,
      reverentCapital: item.ReverentCapital,
      alternates: item.Alternates,
      wordId: item.WordId,
      textNote: majority.Note ? { label: 'Majority Text', value: majority.Note } : undefined
    };
    const text = normalizeTraditionalText(item.EnglishWord);
    const common = majority.Common === undefined ? text : normalizeTraditionalText(majority.Common);
    const both = majority.Both === undefined ? text : normalizeTraditionalText(majority.Both);
    // The same word, up to three times where its punctuation differs between the texts.
    if (common === text && both === text) pushWord(text, { ...token, ntText: majority.Replaced ? (differs(item) ? `nt-eb ${NT_DIFFERS_CLASS}` : 'nt-eb') : undefined });
    else {
      pushWord(text, { ...token, ntText: both === text ? 'nt-eb' : 'nt-e' });
      if (both === common && !majority.Replaced) pushWord(both, { ...token, ntText: 'nt-cb' });
      else {
        if (both !== text) pushWord(both, { ...token, ntText: 'nt-b' });
        if (!majority.Replaced) pushWord(common, { ...token, ntText: 'nt-c' });
      }
    }
    if (majority.After) pushMajorityWords(majority.After);
  };

  if (snippet.MajorityStart) {
    pushMajorityWords(snippet.MajorityStart);
  }
  for (const item of snippet.EnglishHeadingsAndWords) {
    if (isEnglishWord(item)) {
      pushTraditionalWord(item);
      continue;
    }

    if (!isInsertion(item)) continue;
    const text = item.Text || '';

    switch (item.InsertionType) {
      case 'Heading':
        flushParagraph();
        // A heading can have several lines, such as "BOOK II", "Psalms 42–72", and the title of the psalm.
        for (const line of text.split('\n').map(part => part.trim()).filter(Boolean)) {
          paneLines.push(`<p class="traditional-heading">${escapeHtml(line)}</p>`);
        }
        break;
      case 'Cross Ref.':
        flushParagraph();
        if (text.trim()) {
          paneLines.push(`<p class="traditional-crossref">${sanitizeRichHtml(text, true)}</p>`);
        }
        break;
      case 'Paragraph Start':
        flushParagraph();
        break;
      case 'Space':
      case 'End Text':
        if (text.replace(CONTINUED_SPEECH_END, '')) {
          currentParagraphTokens.push({ kind: 'text', text: text.replace(CONTINUED_SPEECH_END, '') });
        }
        break;
      case 'Footnotes':
        if (text.trim()) {
          const left = item.MajorityFootnote;
          currentParagraphTokens.push({ kind: 'footnote', text, ntText: left === undefined ? undefined : 'nt-e' });
          if (left) currentParagraphTokens.push({ kind: 'footnote', text: left, ntText: 'nt-cb' });
        }
        break;
      default:
        break;
    }
  }

  flushParagraph();

  if (paneLines.length === 0) {
    return `<p class="pane-empty">[no traditional text]</p>`;
  }

  if (snippet.MajorityStart && !snippet.EnglishHeadingsAndWords.some(isEnglishWord)) {
    paneLines.push('<p class="pane-empty nt-e">[no traditional text]</p>');
  }

  if (!didRenderVerseNum) {
    paneLines.push(`<div class="traditional-paragraph word-line">${verseNumBtn}</div>`);
  }

  return paneLines.join('\n');
}

function renderTraditionalParagraphTokens(
  tokens: TraditionalParagraphToken[],
  snippetLabel: string,
  snippetKey: string,
  literalMetaByMorphemeId: Map<string, MetadataEntry[]>,
  leadingHtmlBeforeFirstWord: string | undefined,
  nextFootnoteId: () => string
): string {
  let html = '';
  let plainText = '';
  let didInsertLeadingHtml = false;
  let suppressSpacingBeforeNextToken = false;

  let lastTokenIsLimited = false;

  const appendTokenHtml = (tokenText: string, tokenHtml: string, ntText?: string) => {
    const normalizedText = normalizeTokenText(tokenText);
    if (!normalizedText) return;

    let space = '';
    if (!suppressSpacingBeforeNextToken && plainText && shouldInsertSpaceBeforeToken(normalizedText, plainText)) {
      space = ' ';
      plainText += ' ';
    }

    // A word that only some New Testament texts show is hidden together with the space before it.
    html += ntText ? `<span class="${ntText}">${space}${tokenHtml}</span>` : space + tokenHtml;
    lastTokenIsLimited = ntText !== undefined;
    plainText += normalizedText;
    suppressSpacingBeforeNextToken = false;
  };

  const insertLeadingHtmlBeforeFirstWord = () => {
    if (!leadingHtmlBeforeFirstWord || didInsertLeadingHtml) return;

    if (plainText && shouldInsertSpaceBeforeToken(snippetLabel, plainText)) {
      html += ' ';
      plainText += ' ';
    }

    html += leadingHtmlBeforeFirstWord;
    didInsertLeadingHtml = true;
    suppressSpacingBeforeNextToken = true;
  };

  for (const token of tokens) {
    if (token.kind === 'text') {
      const plainText = sanitizeInlineTraditionalText(token.text);
      if (!plainText) continue;

      appendTokenHtml(plainText, escapeHtml(plainText));
      continue;
    }

    if (token.kind === 'footnote') {
      if (token.text.trim()) {
        const footnoteId = nextFootnoteId();
        const marker = renderFootnoteMarker(token.text, footnoteId);
        const fnBtn = token.ntText ? `<span class="${token.ntText}">${marker}</span>` : marker;
        const lastWordWrapIdx = html.lastIndexOf('<span class="word-wrap">');
        if (lastWordWrapIdx >= 0 && !lastTokenIsLimited) {
          html = html.slice(0, lastWordWrapIdx) + '<span class="fn-anchor">' + html.slice(lastWordWrapIdx) + fnBtn + '</span>';
        } else {
          html += fnBtn;
        }
        plainText += '*';
      }
      continue;
    }

    insertLeadingHtmlBeforeFirstWord();

    const popoverId = `popover-${toSafeDomId(`${snippetKey}-traditional-${token.wordOrdinal}`)}`;
    const matchMorphemeId =
      token.resolvedOriginalMorphemeIds && token.resolvedOriginalMorphemeIds.length > 0
        ? token.resolvedOriginalMorphemeIds[0]
        : token.originalMorphemeId;
    const literalEntries = matchMorphemeId ? literalMetaByMorphemeId.get(matchMorphemeId) : undefined;
    const metadataEntries: MetadataEntry[] = [...alternateEntries(token.alternates), ...(literalEntries ?? [])];
    if (literalEntries) addOtherRoots(metadataEntries, token.resolvedOriginalMorphemeIds?.slice(1) ?? [], literalMetaByMorphemeId);
    if (token.textNote) {
      const source = metadataEntries.findIndex(entry => entry.label === 'Source');
      metadataEntries.splice(source < 0 ? metadataEntries.length : source + 1, 0, token.textNote);
    }
    metadataEntries.push(...(literalEntries
      ? [{ label: 'Version Type', value: 'Traditional' }]
      : [
          { label: 'Version Type', value: 'Traditional' },
          { label: '—', value: "There's no direct match for this word in the original." }
        ]));

    const hasTrailingEmDash = token.text.endsWith('\u2014');
    const displayText = hasTrailingEmDash ? token.text.slice(0, -1) : token.text;
    appendTokenHtml(displayText, renderWordToken(displayText, popoverId, metadataEntries, token.reverentCapital ? REVERENT_CAPITAL_CLASS : undefined, shownAlternate(token), token.wordId), token.ntText);
    if (hasTrailingEmDash) {
      html += token.ntText ? `<span class="${token.ntText}"> \u2013</span>` : ' \u2013';
      plainText += ' \u2013';
    }
  }

  return html;
}

function renderTokenParts(parts: RenderableTokenPart[]): string {
  let html = '';
  let plainText = '';

  for (const part of parts) {
    const tokenText = normalizeTokenText(part.text);
    if (!tokenText) continue;

    if (plainText && shouldInsertSpaceBeforeToken(tokenText, plainText)) {
      html += ' ';
      plainText += ' ';
    }

    html += part.html;
    plainText += tokenText;
  }

  return html;
}

function shouldInsertSpaceBeforeToken(token: string, existingText: string): boolean {
  if (/^[,.;:!?%\]\)]/.test(token)) {
    return false;
  }

  if (/[\[(]$/.test(existingText)) {
    return false;
  }

  return true;
}

function normalizeTokenText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeTraditionalText(value: string): string {
  return sanitizeInlineTraditionalText(value.replace(/[\[\]{}]/g, ''));
}

function sanitizeInlineTraditionalText(value: string): string {
  return normalizeTokenText(
    value
      .replace(/&lt;\s*\/?\s*span(?:\s+[^&]*?)?&gt;/gi, '')
      .replace(/<\s*\/?\s*span(?:\s+[^>]*)?>/gi, '')
      .replace(/&lt;\s*br\s*\/?&gt;/gi, ' ')
      .replace(/<\s*br\s*\/?>/gi, ' ')
  );
}

function splitTokenIntoWords(tokenText: string): string[] {
  const normalized = normalizeTokenText(tokenText);
  if (!normalized) return [];
  return normalized.split(' ').filter((segment) => segment.length > 0);
}

function renderWordToken(displayText: string, popoverId: string, metadataEntries: MetadataEntry[], extraClass?: string, alternate?: string, wordId?: string): string {
  const tokenClass = extraClass ? `word-token ${extraClass}` : 'word-token';
  const escapedDisplayText = escapeHtml(displayText);
  const escapedDisplayTextAttribute = escapeHtmlAttribute(displayText);

  if (USE_SHARED_WORD_POPOVER) {
    const escapedSharedPopoverId = escapeHtmlAttribute(SHARED_WORD_POPOVER_ID);
    const encodedMetadata = escapeHtmlAttribute(serializeMetadataEntries(metadataEntries));

    return [
      `<span class="word-wrap">`,
      `<button type="button" class="${tokenClass}" popovertarget="${escapedSharedPopoverId}" data-m="${encodedMetadata}"${alternate ? ` data-alt="${escapeHtmlAttribute(alternate)}"` : ''}${wordId ? ` data-w="${escapeHtmlAttribute(wordId.slice(wordId.lastIndexOf('.') + 1))}"` : ''} aria-label="Show metadata for ${escapedDisplayTextAttribute}">${escapedDisplayText}</button>`,
      `</span>`
    ].join('');
  }

  const escapedPopoverId = escapeHtmlAttribute(popoverId);

  return [
    `<span class="word-wrap">`,
    `<button type="button" class="${tokenClass}" popovertarget="${escapedPopoverId}" aria-label="Show metadata for ${escapedDisplayTextAttribute}">${escapedDisplayText}</button>`,
    `<span id="${escapedPopoverId}" class="word-popover" popover="auto">`,
    `<span class="word-popover-header">`,
    `<strong class="word-popover-title">${escapedDisplayText}</strong>`,
    `<button type="button" class="popover-close" popovertarget="${escapedPopoverId}" popovertargetaction="hide">Close</button>`,
    `</span>`,
    renderWordMetadata(metadataEntries),
    `</span>`,
    `</span>`
  ].join('');
}

/**
 * Rows for the other original words that a Traditional word translates, after its first: "cannot" in Matthew 5:14 is
 * "BE ABLE" (dunatai) and "NOT" (ou). "Other Root" goes above Language, one entry a word, as "ou — no" with its study
 * page and grammar code ("ou — no\tno_2\tPRT-N"), which the popover makes a link like that of Root. "Other ID" follows
 * with their ids: the notes pair the word with each of them (the interlinear color is that of the first).
 */
function addOtherRoots(entries: MetadataEntry[], ids: string[], metaById: Map<string, MetadataEntry[]>): void {
  const known = [...new Set(ids)].filter(id => metaById.has(id));
  if (!known.length) return;
  const valueOf = (id: string, label: string) => String(metaById.get(id)?.find(entry => entry.label === label)?.value ?? '').trim();
  const roots = known
    .filter(id => valueOf(id, 'Root'))
    .map(id => ({ label: 'Other Root', value: [valueOf(id, 'Root'), valueOf(id, 'Occurrences'), valueOf(id, 'Grammar Code')].join('\t') }));
  const language = entries.findIndex(entry => entry.label === 'Language');
  entries.splice(language < 0 ? entries.length : language, 0, ...roots, { label: 'Other ID', value: known.join(' ') });
}

/** Popover row, main alternate first: "Yahweh (WEB), Jehovah (ASV)", with the phrase where one stands for more than this word. */
function alternateEntries(alternates: AlternateWord[] = []): MetadataEntry[] {
  const describe = ({ Text, Sources, For }: AlternateWord) => `${Text} (${Sources})${For ? ` for “${For}”` : ''}`;
  return alternates.length ? [{ label: 'Alternates', value: alternates.map(describe).join(', ') }] : [];
}

/** What the Alternate words interlinear shows under a word. */
function shownAlternate(token: Extract<TraditionalParagraphToken, { kind: 'word' }>): string | undefined {
  const main = token.alternates?.[0];
  return main && !main.ShownAtLastWord && (token.tokenSegmentOrdinal ?? 1) === 1 ? main.Text : undefined;
}

function renderWordMetadata(metadataEntries: MetadataEntry[]): string {
  const rows = metadataEntries
    .map(({ label, value }) => ({ label, value: value === undefined ? '' : String(value).trim() }))
    .filter(({ value }) => value.length > 0);
  const grammarCode = rows.find(r => r.label === 'Grammar Code')?.value;
  // The word's study page has no row of its own: the Root value links to it.
  const studyPage = rows.find(r => r.label === 'Occurrences')?.value;
  const rowsHtml = rows
    .filter(({ label }) => label !== 'Occurrences')
    .map(
      ({ label, value }) => {
        let valueHtml: string;
        if (label === 'Other Root') {
          const [root, page, code] = value.split('\t');
          const fragment = code ? `#grammar=${encodeURIComponent(code)}` : '';
          valueHtml = page
            ? `<a href="https://words.servewell.net/${escapeHtmlAttribute(page)}${escapeHtmlAttribute(fragment)}" class="word-meta-link">${escapeHtml(root)}</a>`
            : escapeHtml(root);
        } else if (label === 'Root' && studyPage) {
          const fragment = grammarCode ? `#grammar=${encodeURIComponent(grammarCode)}` : '';
          valueHtml = `<a href="https://words.servewell.net/${escapeHtmlAttribute(studyPage)}${escapeHtmlAttribute(fragment)}" class="word-meta-link">${escapeHtml(value)}</a>`;
        } else {
          valueHtml = escapeHtml(value);
        }
        return `<span class="word-meta-row"><span class="word-meta-label">${escapeHtml(label)}</span><span class="word-meta-value">${valueHtml}</span></span>`;
      }
    )
    .join('');
  if (!rowsHtml) {
    return `<span class="word-meta-empty">No metadata available for this word.</span>`;
  }

  return `<span class="word-meta-list">${rowsHtml}</span>`;
}

function renderFootnoteMarker(footnoteRichHtml: string, footnoteId: string): string {
  const escapedId = escapeHtmlAttribute(footnoteId);
  const sanitizedBody = sanitizeRichHtml(footnoteRichHtml, false);
  return [
    `<button type="button" class="footnote-marker" popovertarget="${escapedId}" aria-label="Footnote">*</button>`,
    `<span id="${escapedId}" class="footnote-popover" popover="auto">`,
    `<span class="footnote-popover-header">`,
    `<span class="footnote-popover-label">Note</span>`,
    `<button type="button" class="popover-close" popovertarget="${escapedId}" popovertargetaction="hide">Close</button>`,
    `</span>`,
    `<span class="footnote-popover-body">${sanitizedBody}</span>`,
    `</span>`
  ].join('');
}

function serializeMetadataEntries(metadataEntries: MetadataEntry[]): string {
  return metadataEntries
    .map(({ label, value }) => ({ label: label.trim(), value: value === undefined ? '' : String(value).trim() }))
    .filter(({ label, value }) => label.length > 0 && value.length > 0)
    .map(({ label, value }) => {
      const compactLabel = METADATA_LABEL_TO_KEY[label] || label;
      // Compress known Source labels to their numeric index for compact encoding
      const compactValue = compactLabel === 'src' && SOURCE_LABEL_INDEX[value] !== undefined
        ? String(SOURCE_LABEL_INDEX[value])
        : value;
      return `${encodeURIComponent(compactLabel)}=${encodeURIComponent(compactValue)}`;
    })
    .join('&');
}

function renderSharedWordPopover(): string {
  const escapedPopoverId = escapeHtmlAttribute(SHARED_WORD_POPOVER_ID);

  return [
    `<span id="${escapedPopoverId}" class="word-popover shared-word-popover" popover="auto">`,
    `<span class="word-popover-header">`,
    `<strong class="word-popover-title"></strong>`,
    `<button type="button" class="popover-close" popovertarget="${escapedPopoverId}" popovertargetaction="hide">Close</button>`,
    `</span>`,
    `<span class="word-meta-list" data-shared-word-meta></span>`,
    `<span class="word-meta-empty" data-shared-word-empty>No metadata available for this word.</span>`,
    `</span>`
  ].join('');
}

function renderSharedWordPopoverScript(): string {
  const escapedPopoverId = escapeHtmlAttribute(SHARED_WORD_POPOVER_ID);
  const compactLabelMapJson = JSON.stringify(METADATA_KEY_TO_LABEL);
  const sourceLabelsJson = JSON.stringify(SOURCE_LABELS);

  return [
    '<script>',
    '(function () {',
    `  const popover = document.getElementById('${escapedPopoverId}');`,
    `  const labelMap = ${compactLabelMapJson};`,
    `  const srcLabels = ${sourceLabelsJson};`,
    '  if (!(popover instanceof HTMLElement)) return;',
    '  const title = popover.querySelector(".word-popover-title");',
    '  const metaList = popover.querySelector("[data-shared-word-meta]");',
    '  const emptyState = popover.querySelector("[data-shared-word-empty]");',
    '  if (!(title instanceof HTMLElement) || !(metaList instanceof HTMLElement) || !(emptyState instanceof HTMLElement)) return;',
    '',
    '  function decodePart(value) {',
    '    try {',
    '      return decodeURIComponent(value);',
    '    } catch (_error) {',
    '      return value;',
    '    }',
    '  }',
    '',
    '  function parseMetadata(raw) {',
    '    if (!raw) return [];',
    '    return raw',
    '      .split("&")',
    '      .map((pair) => {',
    '        if (!pair) return null;',
    '        const separatorIndex = pair.indexOf("=");',
    '        if (separatorIndex < 0) return null;',
    '        const compactLabel = decodePart(pair.slice(0, separatorIndex));',
    '        const label = labelMap[compactLabel] || compactLabel;',
    '        const value = decodePart(pair.slice(separatorIndex + 1));',
    '        if (!label || !value) return null;',
    '        return { label, value };',
    '      })',
    '      .filter((entry) => entry !== null);',
    '  }',
    '',
    '  function renderMetadata(entries) {',
    '    metaList.textContent = "";',
    '    var gcEntry = entries.find(function(e) { return e.label === "Grammar Code"; });',
    '    var grammarCode = gcEntry ? gcEntry.value : null;',
    '    var studyEntry = entries.find(function(e) { return e.label === "Occurrences"; });',
    '    var pathParts = window.location.pathname.split("/");',
    '    var bookName = pathParts.length >= 3 ? decodeURIComponent(pathParts[2]).replace(/-/g, " ") : "";',
    '    function studyLink(text, page, code) {',
    '      const link = document.createElement("a");',
    '      var fragment = "#";',
    '      if (code) fragment += "grammar=" + encodeURIComponent(code) + "&";',
    '      if (bookName) fragment += "document=" + encodeURIComponent(bookName);',
    '      fragment = fragment.replace(/[&#]+$/, "");',
    '      link.href = "https://words.servewell.net/" + encodeURIComponent(page) + fragment;',
    '      link.textContent = text;',
    '      link.className = "word-meta-link";',
    '      return link;',
    '    }',
    '    var otherRoots = null;',
    '    for (const entry of entries) {',
    '      if (entry === studyEntry) continue;',
    '      if (entry.label === "Other Root") {',
    '        var parts = entry.value.split("\\t");',
    '        var root = parts[1] ? studyLink(parts[0], parts[1], parts[2]) : document.createTextNode(parts[0]);',
    '        if (otherRoots) { otherRoots.append(", ", root); continue; }',
    '      }',
    '      const row = document.createElement("span");',
    '      row.className = "word-meta-row";',
    '      const label = document.createElement("span");',
    '      label.className = "word-meta-label";',
    '      label.textContent = entry.label;',
    '      const value = document.createElement("span");',
    '      value.className = "word-meta-value";',
    '      if (entry.label === "Other Root") {',
    '        value.appendChild(root);',
    '        otherRoots = value;',
    '      } else if (entry.label === "Root" && studyEntry) {',
    '        value.appendChild(studyLink(entry.value, studyEntry.value, grammarCode));',
    '      } else if (entry.label === "Source") {',
    '        var srcIdx = parseInt(entry.value, 10);',
    '        var srcLabel = isNaN(srcIdx) ? entry.value : (srcLabels[srcIdx] || entry.value);',
    '        value.textContent = srcLabel;',
    '        var hint = document.createElement("a");',
    '        hint.href = "/about#manuscript-types";',
    '        hint.textContent = "\u24D8";',
    '        hint.title = "About manuscript types";',
    '        hint.setAttribute("aria-label", "About manuscript types");',
    '        hint.className = "word-meta-hint";',
    '        hint.target = "_blank";',
    '        value.appendChild(hint);',
    '      } else {',
    '        value.textContent = entry.value;',
    '        if (entry.label === "Alternates") {',
    '          var about = document.createElement("a");',
    '          about.href = "/features#need-alternate-words";',
    '          about.textContent = "\u24D8";',
    '          about.title = "About alternate words";',
    '          about.setAttribute("aria-label", "About alternate words");',
    '          about.className = "word-meta-hint";',
    '          about.target = "_blank";',
    '          value.appendChild(about);',
    '        }',
    '      }',
    '      row.append(label, value);',
    '      metaList.appendChild(row);',
    '    }',
    '    emptyState.hidden = entries.length > 0;',
    '  }',
    '',
    '  document.addEventListener("click", (event) => {',
    '    const eventTarget = event.target;',
    '    if (!(eventTarget instanceof Element)) return;',
    '    const button = eventTarget.closest("button.word-token[data-m]");',
    '    if (!(button instanceof HTMLButtonElement)) return;',
    '',
    '    const displayWord = button.textContent || "";',
    '    title.textContent = displayWord;',
    '    const metadataEntries = parseMetadata(button.dataset.m || "");',
    '    renderMetadata(metadataEntries);',
    '  }, { capture: true });',
    '})();',
    '</script>'
  ].join('\n');
}

function renderColumnVisibilityScript(): string {
  const escapedStorageKey = escapeHtmlAttribute(COLUMN_VISIBILITY_STORAGE_KEY);

  return [
    '<script>',
    '(function () {',
    '  const page = document.querySelector(".chapter-page");',
    '  if (!(page instanceof HTMLElement)) return;',
    '  const literalToggle = page.querySelector(\'input[data-column-toggle="literal"]\');',
    '  const traditionalToggle = page.querySelector(\'input[data-column-toggle="traditional"]\');',
    '  const emptyMessage = page.querySelector("[data-column-empty-message]");',
    '  const prevHeader = document.querySelector(".chapter-nav-header");',
    '  if (!(literalToggle instanceof HTMLInputElement) || !(traditionalToggle instanceof HTMLInputElement) || !(emptyMessage instanceof HTMLElement)) return;',
    '',
    '  function readState() {',
    '    const fallback = { literal: false, traditional: true };',
    '    try {',
    `      const raw = localStorage.getItem('${escapedStorageKey}');`,
    '      if (!raw) return fallback;',
    '      const parsed = JSON.parse(raw);',
    '      if (!parsed || typeof parsed !== "object") return fallback;',
    '      return {',
    '        literal: parsed.literal !== false,',
    '        traditional: parsed.traditional !== false',
    '      };',
    '    } catch (_error) {',
    '      return fallback;',
    '    }',
    '  }',
    '',
    '  function saveState(state) {',
    '    try {',
    `      localStorage.setItem('${escapedStorageKey}', JSON.stringify(state));`,
    '    } catch (_error) {',
    '      // Ignore storage errors (private mode, disabled storage).',
    '    }',
    '  }',
    '',
    '  function applyState(state) {',
    '    const showLiteral = !!state.literal;',
    '    const showTraditional = !!state.traditional;',
    '    literalToggle.checked = showLiteral;',
    '    traditionalToggle.checked = showTraditional;',
    '    page.classList.toggle("mode-both", showLiteral && showTraditional);',
    '    page.classList.toggle("mode-literal-only", showLiteral && !showTraditional);',
    '    page.classList.toggle("mode-traditional-only", !showLiteral && showTraditional);',
    '    page.classList.toggle("mode-none", !showLiteral && !showTraditional);',
    '    if (prevHeader instanceof HTMLElement) {',
    '      prevHeader.classList.toggle("mode-both", showLiteral && showTraditional);',
    '      prevHeader.classList.toggle("mode-literal-only", showLiteral && !showTraditional);',
    '      prevHeader.classList.toggle("mode-traditional-only", !showLiteral && showTraditional);',
    '      prevHeader.classList.toggle("mode-none", !showLiteral && !showTraditional);',
    '    }',
    '    emptyMessage.hidden = showLiteral || showTraditional;',
    '  }',
    '',
    '  let state = readState();',
    '  applyState(state);',
    '',
    '  function updateFromToggles() {',
    '    state = {',
    '      literal: literalToggle.checked,',
    '      traditional: traditionalToggle.checked',
    '    };',
    '    saveState(state);',
    '    applyState(state);',
    '  }',
    '',
    '  literalToggle.addEventListener("change", updateFromToggles);',
    '  traditionalToggle.addEventListener("change", updateFromToggles);',

    '  // Sticky header behavior: hide on scroll down, show on scroll up.',
    '  const header = page.querySelector(".snippet-grid-header");',
    '  if (header instanceof HTMLElement) {',
    '    let lastY = window.scrollY;',
    '    let armY = window.scrollY;',
    '    let ticking = false;',
    '    const THRESH = 6;',
    '    const SHOW_ALWAYS_TOP = 96;',
    '    const ARM_DISTANCE = 120;',
    '    let hideShowEnabled = false;',
    '    function enableHideShow() {',
    '      if (hideShowEnabled) return;',
    '      hideShowEnabled = true;',
    '      header.classList.add("is-scroll-aware");',
    '      armY = window.scrollY;',
    '      lastY = window.scrollY;',
    '    }',
    '    window.addEventListener("wheel", enableHideShow, { passive: true, once: true });',
    '    window.addEventListener("touchmove", enableHideShow, { passive: true, once: true });',
    '    function onKeydown(event) {',
    '      const key = event.key;',
    '      if (key === "ArrowUp" || key === "ArrowDown" || key === "PageUp" || key === "PageDown" || key === "Home" || key === "End" || key === " ") {',
    '        enableHideShow();',
    '        window.removeEventListener("keydown", onKeydown, true);',
    '      }',
    '    }',
    '    window.addEventListener("keydown", onKeydown, true);',
    '    window.addEventListener("scroll", function onScroll() {',
    '      if (ticking) return;',
    '      ticking = true;',
    '      requestAnimationFrame(function () {',
    '        const y = window.scrollY;',
    '        if (!hideShowEnabled) {',
    '          header.classList.remove("hidden");',
    '          lastY = y;',
    '          ticking = false;',
    '          return;',
    '        }',
    '        if (Math.abs(y - armY) < ARM_DISTANCE) {',
    '          header.classList.remove("hidden");',
    '          lastY = y;',
    '          ticking = false;',
    '          return;',
    '        }',
    '        if (y <= SHOW_ALWAYS_TOP) {',
    '          header.classList.remove("hidden");',
    '          lastY = y;',
    '          ticking = false;',
    '          return;',
    '        }',
    '        const dy = y - lastY;',
    '        if (Math.abs(dy) > THRESH) {',
    '          if (dy > 0) header.classList.add("hidden");',
    '          else header.classList.remove("hidden");',
    '          lastY = y;',
    '        }',
    '        ticking = false;',
    '      });',
    '    }, { passive: true });',
    '  }',
    '})();',
    '</script>'
  ].join('\n');
}

function sanitizeRichHtml(rawHtml: string, normalizePipes: boolean): string {
  const normalized = normalizePipes ? rawHtml.replace(/\|/g, '"') : rawHtml;
  let escaped = escapeHtml(normalized);

  escaped = escaped
    .replace(/&lt;br\s*\/?&gt;/gi, '<br />')
    .replace(/&lt;(i|em|strong|b|sup|sub)&gt;/gi, '<$1>')
    .replace(/&lt;\/(i|em|strong|b|sup|sub)&gt;/gi, '</$1>')
    .replace(/&lt;span class=&quot;cross&quot;&gt;/gi, '<span class="cross">')
    // Verse number inside a footnote; the source writes the attribute quotes as pipes.
    .replace(/&lt;span class=(?:\||&quot;)fnv(?:\||&quot;)&gt;/gi, '<span class="fnv">')
    .replace(/&amp;(#\d+;)/g, '&$1')
    .replace(/&lt;\/span&gt;/gi, '</span>');

  escaped = escaped.replace(/&lt;a\s+href\s*=\s*&quot;([^&]*)&quot;&gt;/gi, (_fullMatch, hrefText) => {
    const safeHref = sanitizeHref(decodeHtmlEntities(hrefText));
    if (!safeHref) return '';
    return `<a href="${escapeHtmlAttribute(safeHref)}">`;
  });

  return escaped.replace(/&lt;\/a&gt;/gi, '</a>');
}

function sanitizeHref(rawHref: string): string {
  const href = rawHref.trim();
  if (!href) return '';
  if (/^\s*javascript:/i.test(href)) return '';
  if (/^https?:\/\//i.test(href)) return href;
  if (/^(\/|\.\.\/|\.\/|#)/i.test(href)) return normalizeInternalHref(href);
  return '';
}

function normalizeInternalHref(href: string): string {
  const hashIdx = href.indexOf('#');
  const pathPart = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
  const fragment = hashIdx >= 0 ? href.slice(hashIdx) : '';
  const cleanPath = pathPart.replace(/\.html?$/i, '').replace(/_/g, '-');
  const capitalizedPath = cleanPath.replace(/(^|\/|-)([a-z])/g, (_, prefix, letter) => prefix + (letter as string).toUpperCase());
  return capitalizedPath + fragment;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function getSnippetLabel(snippet: Snippet): string {
  if (snippet.SnippetId?.includes(':')) {
    const label = snippet.SnippetId.split(':').pop();
    if (label) return label;
  }
  return String(snippet.SnippetNumber);
}

function toSafeDomId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '-');
}

function safePathPart(value: string): string {
  const cleaned = value
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');

  return cleaned || 'Unknown';
}

function extractChapterNumberFromPath(chapterPath: string): string {
  const fileName = path.basename(chapterPath, '.json');
  const numericPart = fileName.replace(/^\D+/, '');
  return numericPart ? Number.parseInt(numericPart, 10).toString() : '1';
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseInt(value, 10)
        : Number.NaN;

  return Number.isFinite(parsed) ? parsed : fallback;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtmlAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isEnglishWord(entry: EnglishWordInfo | EnglishInsertion): entry is EnglishWordInfo {
  return 'EnglishWord' in entry;
}

function isInsertion(entry: EnglishWordInfo | EnglishInsertion): entry is EnglishInsertion {
  return 'InsertionType' in entry;
}

function getChapterPageCss(): string[] {
  return [
    '',
    ':root {',
    '  color-scheme: light;',
    '  --page-bg: #f4f6f9;',
    '  --page-fg: #0f172a;',
    '  --muted: #475467;',
    '  --label-bg: #f8fafc;',
    '  --label-fg: #2f4f4f;',
    '  --pane-bg: #ffffff;',
    '  --pane-fg: #0f172a;',
    '  --pane-border: #dbe3ea;',
    '  --link: #1d4ed8;',
    '  --hover-bg: #eaf2ff;',
    '  --hover-fg: #0f3b93;',
    '  --popover-bg: #ffffff;',
    '  --popover-fg: #0f172a;',
    '  --popover-border: #c7d2df;',
    '}',
    ':root[data-theme="dark"] {',
    '  color-scheme: dark;',
    '  --page-bg: #0b1220;',
    '  --page-fg: #e5edf7;',
    '  --muted: #a6b3c5;',
    '  --label-bg: #172235;',
    '  --label-fg: #d6e2f3;',
    '  --pane-bg: #101a2a;',
    '  --pane-fg: #e5edf7;',
    '  --pane-border: #2a3b52;',
    '  --link: #8ab4ff;',
    '  --hover-bg: #1b2a40;',
    '  --hover-fg: #d9e8ff;',
    '  --popover-bg: #0f1a2b;',
    '  --popover-fg: #e5edf7;',
    '  --popover-border: #3a4d68;',
    '}',
    'body {',
    '  background: var(--page-bg);',
    '  color: var(--page-fg);',
    '}',
    'a {',
    '  color: var(--link);',
    '}',
    '.chapter-page {',
    '  margin-top: 1rem;',
    '}',
    '.chapter-note {',
    '  color: var(--muted);',
    '  margin-bottom: 0.5rem;',
    '}',
    '.snippet-grid-header {',
    '  display: grid;',
    '  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);',
    '  gap: 0.65rem;',
    '  align-items: stretch;',
    '  margin-bottom: 0.35rem;',
    '  position: sticky;',
    '  top: 56px;',
    '  z-index: 40;',
    '  transition: none;',
    '  will-change: transform;',
    '  background: var(--page-bg);',
    '}',
    '.snippet-grid-header.is-scroll-aware {',
    '  transition: transform 220ms ease;',
    '}',
    '.snippet-grid-header.hidden {',
    '  transform: translateY(-110%);',
    '}',
    '.snippet-grid-header-card {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  gap: 0.45rem;',
    '  min-width: 0;',
    '  border: 1px solid var(--pane-border);',
    '  border-radius: 0.45rem;',
    '  background: var(--pane-bg);',
    '  color: var(--label-fg);',
    '  padding: 0.3rem 0.5rem;',
    '  cursor: pointer;',
    '  user-select: none;',
    '}',
    '.snippet-grid-header-card:hover {',
    '  background: var(--hover-bg);',
    '}',
    '.snippet-grid-header-card input[type="checkbox"] {',
    '  margin: 0;',
    '  accent-color: var(--link);',
    '}',
    '.snippet-grid-header-text {',
    '  min-width: 0;',
    '  font-size: 0.78rem;',
    '  text-transform: uppercase;',
    '  letter-spacing: 0.08em;',
    '  color: var(--muted);',
    '  font-weight: 700;',
    '}',
    '.snippet-grid-empty-message {',
    '  margin: 0.25rem 0 0.55rem;',
    '  color: var(--muted);',
    '  font-style: italic;',
    '}',
    '.snippet-grid {',
    '  display: flex;',
    '  flex-direction: column;',
    '  gap: 0.55rem;',
    '}',
    '.snippet-row {',
    '  display: grid;',
    '  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);',
    '  gap: 0.65rem;',
    '  align-items: center;',
    '  padding: 0.2rem 0 0.45rem;',
    '  scroll-margin-top: 68px;',
    '}',
    '.snippet-row > * {',
    '  min-width: 0;',
    '}',
    '.chapter-page.mode-literal-only .snippet-row,',
    '.chapter-page.mode-traditional-only .snippet-row {',
    '  grid-template-columns: minmax(0, 1fr);',
    '}',
    '.chapter-nav-header.mode-literal-only .snippet-row,',
    '.chapter-nav-header.mode-traditional-only .snippet-row {',
    '  grid-template-columns: minmax(0, 1fr);',
    '}',
    '.chapter-page.mode-literal-only .traditional-pane {',
    '  display: none;',
    '}',
    '.chapter-nav-header.mode-literal-only .traditional-pane {',
    '  display: none;',
    '}',
    '.chapter-page.mode-traditional-only .literal-pane {',
    '  display: none;',
    '}',
    '.chapter-nav-header.mode-traditional-only .literal-pane {',
    '  display: none;',
    '}',
    '.chapter-page.mode-none .snippet-grid {',
    '  display: none;',
    '}',
    '.chapter-nav-header.mode-none .snippet-grid {',
    '  display: none;',
    '}',
    '.verse-num {',
    '  display: inline-block;',
    '  font-weight: 700;',
    '  font-size: 0.85rem;',
    '  line-height: 1;',
    '  color: var(--label-fg);',
    '  background: var(--label-bg);',
    '  border: 1px solid var(--pane-border);',
    '  border-radius: 0.35rem;',
    '  padding: 0.15rem 0.35rem;',
    '  user-select: none;',
    '  cursor: pointer;',
    '  vertical-align: middle;',
    '  margin-right: 0.3em;',
    '}',
    '.snippet-pane {',
    '  display: flex;',
    '  flex-direction: column;',
    '  justify-content: center;',
    '  border: 0;',
    '  border-radius: 0;',
    '  background: transparent;',
    '  color: var(--pane-fg);',
    '  padding: 0;',
    '}',
    '.snippet-pane:not(:first-child) {',
    '  height: 100%;',
    '  padding-left: 2%;',
    '  border-left: 1px solid rgba(128, 128, 128, 0.5);',
    '  background-clip: padding-box;',
    '}',
    '.pane-text, .traditional-paragraph, .traditional-heading, .traditional-crossref {',
    '  margin: 0.25rem 0;',
    '}',
    '.footnote-marker {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  background: transparent;',
    '  border: 0;',
    '  color: var(--muted);',
    '  cursor: pointer;',
    '  font: inherit;',
    '  font-size: 0.95em;',
    '  font-weight: 700;',
    '  line-height: 1;',
    '  min-width: 1.75rem;',
    '  min-height: 1.75rem;',
    '  padding: 0.25rem 0.2rem;',
    '  vertical-align: middle;',
    '  user-select: none;',
    '}',
    '.footnote-marker:hover {',
    '  color: var(--hover-fg);',
    '}',
    '.fn-anchor {',
    '  display: inline;',
    '  white-space: nowrap;',
    '}',
    '.footnote-popover {',
    '  max-width: min(92vw, 26rem);',
    '  border: 1px solid var(--popover-border);',
    '  border-radius: 0.6rem;',
    '  padding: 0.6rem 0.75rem;',
    '  box-shadow: 0 14px 28px rgba(15, 23, 42, 0.22);',
    '  background: var(--popover-bg);',
    '  color: var(--popover-fg);',
    '}',
    '.footnote-popover:not(:popover-open) {',
    '  display: none;',
    '}',
    '.footnote-popover:popover-open {',
    '  display: block;',
    '}',
    '.footnote-popover::backdrop {',
    '  background: rgba(15, 23, 42, 0.25);',
    '}',
    '.footnote-popover-header {',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  gap: 0.75rem;',
    '  margin-bottom: 0.5rem;',
    '}',
    '.footnote-popover-label {',
    '  font-weight: 600;',
    '  font-size: 0.9rem;',
    '  color: var(--muted);',
    '}',
    '.footnote-popover-body {',
    '  font-size: 0.95em;',
    '  line-height: 1.5;',
    '  color: var(--pane-fg);',
    '}',
    '.footnote-popover-body .fnv {',
    '  font-size: 0.75em;',
    '  vertical-align: super;',
    '  margin-right: 0.15em;',
    '}',
    '.footnote-popover-body a {',
    '  color: var(--link);',
    '  text-decoration: underline;',
    '}',
    '.word-line {',
    '  line-height: 1.7;',
    '}',
    '.word-token {',
    '  display: inline;',
    '  background: transparent;',
    '  border: 0;',
    '  color: inherit;',
    '  cursor: pointer;',
    '  font: inherit;',
    '  margin: 0;',
    '  padding: 0.04rem 0.08rem;',
    '  border-radius: 0.25rem;',
    '  line-height: inherit;',
    '}',
    'html:not(.nt-common):not(.nt-both) :is(.nt-c, .nt-b, .nt-cb),',
    'html.nt-common :is(.nt-e, .nt-b, .nt-eb),',
    'html.nt-both :is(.nt-e, .nt-c) {',
    '  display: none !important;',
    '}',
    ':is(.nt-added, html.nt-both .nt-differs) .word-token:not(:hover) {',
    '  color: var(--muted);',
    '}',
    'html:not(.reverent-capitals) .word-token.reverent-capital {',
    '  text-transform: lowercase;',
    '}',
    '.word-token:hover {',
    '  background: var(--hover-bg);',
    '  color: var(--hover-fg);',
    '}',
    '.word-token:focus-visible {',
    '  outline: 2px solid #1d4ed8;',
    '  outline-offset: 1px;',
    '}',
    '.word-popover {',
    '  width: min(26rem, 92vw);',
    '  max-width: min(92vw, 26rem);',
    '  container-type: inline-size;',
    '  border: 1px solid var(--popover-border);',
    '  border-radius: 0.6rem;',
    '  padding: 0.6rem 0.75rem;',
    '  box-shadow: 0 14px 28px rgba(15, 23, 42, 0.22);',
    '  background: var(--popover-bg);',
    '  color: var(--popover-fg);',
    '}',
    '.word-popover:not(:popover-open) {',
    '  display: none;',
    '}',
    '.word-popover:popover-open {',
    '  display: block;',
    '}',
    '.word-popover::backdrop {',
    '  background: rgba(15, 23, 42, 0.25);',
    '}',
    '.word-popover-header {',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: space-between;',
    '  gap: 0.75rem;',
    '  margin-bottom: 0.5rem;',
    '}',
    '.word-popover-title {',
    '  font-size: 1rem;',
    '}',
    '.popover-close {',
    '  border: 1px solid var(--pane-border);',
    '  border-radius: 0.35rem;',
    '  background: var(--label-bg);',
    '  color: var(--pane-fg);',
    '  cursor: pointer;',
    '  font: inherit;',
    '  font-size: 0.86rem;',
    '  padding: 0.1rem 0.5rem;',
    '}',
    '.word-meta-list {',
    '  display: block;',
    '}',
    '.word-meta-row {',
    '  display: grid;',
    '  grid-template-columns: 8rem minmax(0, 1fr);',
    '  gap: 0.3rem 0.65rem;',
    '  margin: 0.2rem 0;',
    '}',
    '@container (max-width: 18rem) {',
    '  .word-meta-row {',
    '    grid-template-columns: 1fr;',
    '  }',
    '}',
    '.word-meta-label {',
    '  color: var(--muted);',
    '  font-weight: 600;',
    '}',
    '.word-meta-value {',
    '  color: var(--pane-fg);',
    '  overflow-wrap: anywhere;',
    '}',
    '.word-meta-hint {',
    '  color: var(--link);',
    '  font-size: 0.85em;',
    '  font-weight: 700;',
    '  text-decoration: none;',
    '  margin-left: 0.35em;',
    '  vertical-align: middle;',
    '  flex-shrink: 0;',
    '}',
    '.word-meta-empty {',
    '  color: var(--muted);',
    '  font-style: italic;',
    '}',
    '.traditional-heading {',
    '  font-weight: 700;',
    '}',
    '.traditional-crossref {',
    '  font-size: 0.95em;',
    '  color: var(--muted);',
    '}',
    '.pane-empty {',
    '  margin: 0.25rem 0;',
    '  color: var(--muted);',
    '  font-style: italic;',
    '}',
    '.traditional-crossref .cross {',
    '  color: var(--muted);',
    '}',
    '.traditional-crossref a {',
    '  color: var(--link);',
    '  text-decoration: underline;',
    '}',
    '/* Chapter-to-chapter navigation */',
    'html {',
    '  scroll-snap-type: y proximity;',
    '}',
    'h1 {',
    '  scroll-initial-target: nearest;',
    '  scroll-snap-align: start;',
    '  scroll-margin-top: 2em;',
    '}',
    '.chapter-nav-header {',
    '  margin-bottom: 0.5rem;',
    '  scroll-snap-align: start;',
    '  scroll-margin-top: 4em;',
    '  margin-top: 1em;',
    '}',
    '.chapter-nav-header-row {',
    '  display: flex;',
    '  gap: 0.5rem;',
    '  margin-bottom: 0.65rem;',
    '}',
    '.chapter-nav-prev-link {',
    '  flex: 1 1 0;',
    '  min-width: 0;',
    '  display: inline-flex;',
    '  align-items: center;',
    '  padding: 0.45rem 0.75rem;',
    '  border: 1px solid var(--pane-border);',
    '  border-radius: 0.45rem;',
    '  background: var(--pane-bg);',
    '  color: var(--link);',
    '  text-decoration: none;',
    '  font-weight: 600;',
    '  overflow: hidden;',
    '  text-overflow: ellipsis;',
    '  white-space: nowrap;',
    '}',
    '.chapter-nav-prev-link:hover {',
    '  background: var(--hover-bg);',
    '  color: var(--hover-fg);',
    '}',
    '.chapter-nav-next-arrow {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  padding: 0.45rem 0.7rem;',
    '  border: 1px solid var(--pane-border);',
    '  border-radius: 0.45rem;',
    '  background: var(--pane-bg);',
    '  color: var(--link);',
    '  text-decoration: none;',
    '  font-weight: 600;',
    '  flex-shrink: 0;',
    '}',
    '.chapter-nav-next-arrow:hover {',
    '  background: var(--hover-bg);',
    '  color: var(--hover-fg);',
    '}',
    '.chapter-nav-prev-preview {',
    '  opacity: 0.75;',
    '}',
    '.chapter-nav-footer {',
    '  margin-top: 2.5rem;',
    '}',
    '.chapter-nav-footer-row {',
    '  display: flex;',
    '  flex-wrap: wrap;',
    '  align-items: center;',
    '  justify-content: center;',
    '  gap: 0.5rem 1rem;',
    '  margin-bottom: 1rem;',
    '}',
    '.chapter-nav-completed {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  gap: 0.5rem;',
    '  padding: 0.55rem 0;',
    '  cursor: pointer;',
    '}',
    '.chapter-nav-completed input {',
    '  width: 1.15rem;',
    '  height: 1.15rem;',
    '  margin: 0;',
    '}',
    '.chapter-nav-completed-status {',
    '  margin: 0 0 1rem;',
    '  text-align: center;',
    '}',
    '.chapter-nav-completed-status:empty {',
    '  display: none;',
    '}',
    '.chapter-nav-next-link {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  padding: 0.55rem 1.75rem;',
    '  border: 1px solid var(--pane-border);',
    '  border-radius: 0.45rem;',
    '  background: var(--pane-bg);',
    '  color: var(--link);',
    '  text-decoration: none;',
    '  font-weight: 600;',
    '}',
    '.chapter-nav-next-link:hover {',
    '  background: var(--hover-bg);',
    '  color: var(--hover-fg);',
    '}',
    '.chapter-nav-next-preview {',
    '  position: relative;',
    '  max-height: 11rem;',
    '  overflow: hidden;',
    '}',
    '.chapter-nav-next-preview::after {',
    '  content: "";',
    '  position: absolute;',
    '  bottom: 0;',
    '  left: 0;',
    '  right: 0;',
    '  height: 70%;',
    '  background: linear-gradient(to bottom, transparent, var(--page-bg));',
    '  pointer-events: none;',
    '}'
  ];
}