// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalToPhase2 } from '../src/phasingScripts/canonical/canonicalToPhase2';
import { escapeCell, unescapeCell } from '../src/phasingScripts/canonical/canonicalFormat';
import { importToCanonical } from '../src/phasingScripts/canonical/importToCanonical';

const hebrewChapter = {
  DocumentOrBook: 'Genesis', DocOrBookAbbreviation: 'Gen', PaddedNumWithDocAbbr: '01-Gen', PaddedChapterNumber: '001', ChapterId: 'Gen1',
  ChapterNumber: 1, NumPrecedingVersesToInclude: 0, NumFollowingVersesToInclude: 3,
  SnippetsAndExplanations: [{
    SnippetId: 'Gen1:1', SnippetNumber: 1,
    OriginalMorphemes: [
      { MorphemeId: 'Gen1:1.1', WordNumber: 1, OriginalMorphemeScript: 'בְּ', EnglishMorphemeWithPunctuationInOriginalOrder: 'IN', OriginalRootStrongsID: 'H9003',
        OriginalMorphemeOrdinal: 1, Source: 'Common Masoretic (e.g., Leningrad)', OriginalMorphemeGrammarCode: 'HR', OriginalMorphemeGrammar: 'Preposition',
        OriginalMorphemeGrammarFunction: 'Preposition', OriginalMorphemeTransliteration: 'be.', EnglishRootTranslation: 'in', OriginalRootTransliteration: 'be', OriginalLanguage: 'Hebrew' },
      // Same Strong's with a different gloss (per-row override) and no root transliteration (explicit absence).
      { MorphemeId: 'Gen1:1.2', WordNumber: 1, OriginalMorphemeScript: 'בְּ', EnglishMorphemeWithPunctuationInOriginalOrder: 'IN', OriginalRootStrongsID: 'H9003',
        OriginalMorphemeOrdinal: 2, Source: 'Common Masoretic (e.g., Leningrad)', OriginalMorphemeGrammarCode: 'HR', OriginalMorphemeGrammar: 'Preposition',
        OriginalMorphemeGrammarFunction: 'Preposition', OriginalMorphemeTransliteration: 'be.', EnglishRootTranslation: 'within', EnglishSenseInformation: 'tab\there\nnewline \\ slash',
        MeaningVariants: ['K= x\ty', 'L= z'], OriginalLanguage: 'Hebrew' },
      { MorphemeId: 'Gen1:1.3', WordNumber: 2, OriginalMorphemeScript: '׃', EnglishMorphemeWithPunctuationInOriginalOrder: '', OriginalRootStrongsID: 'H9016',
        OriginalMorphemeOrdinal: 3, Source: '', IsPunctuation: true, EnglishRootTranslation: 'verseEnd' },
      { MorphemeId: 'Gen1:1.4', WordNumber: 3, OriginalMorphemeScript: 'בְּ', EnglishMorphemeWithPunctuationInOriginalOrder: 'IN', OriginalRootStrongsID: 'H9003',
        OriginalMorphemeOrdinal: 4, Source: 'Common Masoretic (e.g., Leningrad)', OriginalMorphemeGrammarCode: 'HR', OriginalMorphemeGrammar: 'Preposition',
        OriginalMorphemeGrammarFunction: 'Preposition', OriginalMorphemeTransliteration: 'be.', EnglishRootTranslation: 'in', OriginalRootTransliteration: 'be', OriginalLanguage: 'Hebrew' },
    ],
    EnglishHeadingsAndWords: [
      { InsertionType: 'Heading', Text: 'The Creation' },
      { InsertionType: 'Paragraph Start', Text: '' },
      { EnglishWord: 'In', StrongsId: 'H7225', OriginalMorphemeId: 'Gen1:1.1' },
      { EnglishWord: 'the', StrongsId: 'H7225', OriginalMorphemeIds: ['Gen1:1.2', 'Gen1:1.4'] },
      { EnglishWord: 'his', OriginalMorphemeId: 'Gen1:1.1', ResolvedOriginalMorphemeIds: ['Gen1:1.1', 'Gen1:1.2'] },
      { EnglishWord: '[it]' },
    ],
  }],
};

const greekChapter = {
  DocumentOrBook: 'Matthew', DocOrBookAbbreviation: 'Mat', PaddedNumWithDocAbbr: '40-Mat', PaddedChapterNumber: '001', ChapterId: 'Mat1',
  ChapterNumber: 1, NumPrecedingVersesToInclude: 0, NumFollowingVersesToInclude: 3,
  SnippetsAndExplanations: [{
    SnippetId: 'Mat1:1', SnippetNumber: 1,
    OriginalMorphemes: [
      { MorphemeId: 'Mat1:1.01', OriginalMorphemeScript: 'Βίβλος', EnglishMorphemeWithPunctuationInOriginalOrder: '[THE] BOOK', OriginalRootStrongsID: 'G0976',
        OriginalMorphemeOrdinal: 1, Source: 'NKO', OriginalMorphemeTransliteration: 'Biblos', OriginalRootScript: 'βίβλος', EnglishRootTranslation: 'book',
        OriginalRootTransliteration: 'biblos', OriginalMorphemeGrammarCode: 'N-NSF', OriginalMorphemeGrammar: 'Noun nominative feminine singular',
        OriginalMorphemeGrammarFunction: 'Noun', EnglishSubstitutionInfo: 'x@y', OriginalLanguage: 'Greek' },
    ],
    EnglishHeadingsAndWords: [{ EnglishWord: 'This', StrongsId: 'G0976', OriginalMorphemeId: 'Mat1:1.01' }],
  }],
};

function writeDocs(dir: string) {
  for (const chapter of [hebrewChapter, greekChapter]) {
    const bookDir = path.join(dir, chapter.PaddedNumWithDocAbbr);
    fs.mkdirSync(bookDir, { recursive: true });
    fs.writeFileSync(path.join(bookDir, `${chapter.DocOrBookAbbreviation}${chapter.PaddedChapterNumber}.json`), JSON.stringify(chapter, null, 2));
  }
}

describe('canonical Bible source format', () => {
  it('escapes and unescapes cells losslessly', () => {
    for (const value of ['plain', 'a\tb', 'a\nb', 'back\\slash', '\\t literal', '\\-', 'x\r\ny']) {
      expect(unescapeCell(escapeCell(value))).toBe(value);
      expect(escapeCell(value)).not.toMatch(/[\t\n\r]/);
    }
  });

  it('round-trips Phase 2 chapters byte for byte', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'canonical-'));
    const docs = path.join(tmp, 'docs');
    writeDocs(docs);
    const summary = importToCanonical(docs, path.join(tmp, 'canonical'));
    expect(summary).toMatchObject({ chapters: 2, morphemeRows: 5, traditionalRows: 7, grammarCodes: 2 });
    canonicalToPhase2(path.join(tmp, 'canonical'), path.join(tmp, 'out'));
    for (const file of ['01-Gen/Gen001.json', '40-Mat/Mat001.json']) {
      expect(fs.readFileSync(path.join(tmp, 'out', file), 'utf8')).toBe(fs.readFileSync(path.join(docs, file), 'utf8'));
    }
    // Lexicon default is the majority value; the one differing row carries its own gloss and an explicit absence marker.
    const lexicon = fs.readFileSync(path.join(tmp, 'canonical', 'lexicon.tsv'), 'utf8');
    expect(lexicon).toContain('H9003\tin\tbe\t\t\t\n');
    const original = fs.readFileSync(path.join(tmp, 'canonical', 'text', '01-Gen', 'Gen001.original.tsv'), 'utf8').split('\n');
    expect(original[2]).toContain('\twithin\t\\-\t');
    // Traditional words get stable IDs in display order.
    expect(fs.readFileSync(path.join(tmp, 'canonical', 'text', '01-Gen', 'Gen001.traditional.tsv'), 'utf8'))
      .toContain('Gen1:1\tGen1:1.t4\tword\tthe\tH7225\t\t\tGen1:1.2+Gen1:1.4\n');
  });

  it('applies a lexicon edit to every row that uses the default', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'canonical-'));
    const docs = path.join(tmp, 'docs');
    writeDocs(docs);
    importToCanonical(docs, path.join(tmp, 'canonical'));
    const lexiconPath = path.join(tmp, 'canonical', 'lexicon.tsv');
    fs.writeFileSync(lexiconPath, fs.readFileSync(lexiconPath, 'utf8').replace('H9003\tin\t', 'H9003\tin, into\t'));
    canonicalToPhase2(path.join(tmp, 'canonical'), path.join(tmp, 'out'));
    const morphemes = JSON.parse(fs.readFileSync(path.join(tmp, 'out', '01-Gen', 'Gen001.json'), 'utf8')).SnippetsAndExplanations[0].OriginalMorphemes;
    expect(morphemes.map((m: { EnglishRootTranslation?: string }) => m.EnglishRootTranslation)).toEqual(['in, into', 'within', 'verseEnd', 'in, into']);
  });

  it('refuses to import over existing canonical files', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'canonical-'));
    const docs = path.join(tmp, 'docs');
    writeDocs(docs);
    fs.mkdirSync(path.join(tmp, 'canonical'));
    fs.writeFileSync(path.join(tmp, 'canonical', 'edited.tsv'), 'x');
    expect(() => importToCanonical(docs, path.join(tmp, 'canonical'))).toThrow(/refusing to overwrite/);
  });

  it('rejects data it cannot represent exactly', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'canonical-'));
    const docs = path.join(tmp, 'docs');
    const broken = structuredClone(hebrewChapter) as typeof hebrewChapter & Record<string, unknown>;
    (broken.SnippetsAndExplanations[0].OriginalMorphemes[0] as Record<string, unknown>).Unexpected = 1;
    fs.mkdirSync(path.join(docs, '01-Gen'), { recursive: true });
    fs.writeFileSync(path.join(docs, '01-Gen', 'Gen001.json'), JSON.stringify(broken, null, 2));
    expect(() => importToCanonical(docs, path.join(tmp, 'canonical'))).toThrow(/Unexpected is unknown/);
  });

  it('adds alternate words to the words they were written for, and one to every word of a phrase', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'canonical-'));
    writeDocs(path.join(tmp, 'docs'));
    const bible = path.join(tmp, 'bible');
    importToCanonical(path.join(tmp, 'docs'), bible);
    const ids = fs.readFileSync(path.join(bible, 'text/01-Gen/Gen001.traditional.tsv'), 'utf8').split('\n').map(line => line.split('\t')).filter(cells => cells[2] === 'word').map(cells => cells[1]);
    fs.writeFileSync(path.join(bible, 'alternate-words.tsv'), ['id\tfrom\tword\talternate\tsources',
      `${ids[0]}\t\tIn\tAt\tWEB`, `${ids[0]}\t\tIn\tWithin\tASV, KJV`, `${ids[2]}\t${ids[1]}\tthe his\tone’s own\tKJV`, `${ids[3]}\t\tedited\tthat\tWEB`].join('\n') + '\n');
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = message => { warnings.push(message); };
    try { canonicalToPhase2(bible, path.join(tmp, 'out')); } finally { console.warn = warn; }
    const chapter = JSON.parse(fs.readFileSync(path.join(tmp, 'out/01-Gen/Gen001.json'), 'utf8'));
    const words = chapter.SnippetsAndExplanations[0].EnglishHeadingsAndWords.filter((item: { EnglishWord?: string }) => item.EnglishWord);
    const phrase = { Text: 'one’s own', Sources: 'KJV', For: 'the his' };
    expect(words.map((word: { Alternates?: unknown }) => word.Alternates)).toEqual([
      [{ Text: 'At', Sources: 'WEB' }, { Text: 'Within', Sources: 'ASV, KJV' }], [{ ...phrase, ShownAtLastWord: true }], [phrase], undefined]);
    expect(warnings).toEqual([expect.stringContaining(`${ids[3]} "edited"`)]);
  });
});
