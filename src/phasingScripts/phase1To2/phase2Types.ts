export interface Morpheme { // unit of meaning = word or part of word
  "MorphemeId"?: string; // e.g., "Gen1:1.1"
  "WordNumber"?: number; // because morphemes are often grouped in Semitic (Hebrew/Aramaic)
  "OriginalMorphemeScript": string; // unicode of Aramaic/Greek characters
  "OriginalMorphemeTransliteration"?: string; // sounds for English readers
  "OriginalMorphemeGrammarCode"?: string; // e.g., HR, Ncfsa, N-NSF
  "OriginalMorphemeGrammar"?: string; // readable grammar label from TEHMC/TEGMC
  "OriginalMorphemeGrammarFunction"?: string; // e.g., Preposition, Noun, Verb
  "OriginalMorphemeVerbalAspect"?: 'Whole Action' | 'Progressing Action'; // whole is traditionally called perfect; is there a repeated also?
  "OriginalMorphemeVerbalTenseOrTime"?: 'Past' | 'Present' | 'Future';
  "OriginalMorphemeVerbalPerson"?: 'First Person' | 'Second Person' | 'Third Person';
  "OriginalMorphemeVerbalNumber"?: 'Singular' | 'Plural';
  "EnglishMorphemeWithPunctuationInOriginalOrder": string;
  "IsPunctuation"?: boolean; // probably lighter gray
  "EnglishMorphemeWithPunctuationInEnglishOrder"?: string; // require later
  "AlternateEnglishInOriginalOrder"?: string[];
  "AlternateEnglishInEnglishOrder"?: string[];
  "OriginalLexemeScript"?: string; // example binyan like Hiphil or Piel, sometimes ambiguous
  "OriginalLexemeTransliteration"?: string;
  "OriginalLexemeDetail"?: string;
  "EnglishLexemeTranslation"?: string;
  "OriginalRootScript"?: string;
  "OriginalRootTransliteration"?: string;
  "OriginalRootStrongsID": string;
  "ConstituentRootIds"?: string[];
  "OriginalRootDetail"?: string;
  "EnglishRootTranslation"?: string;
  "EnglishSenseInformation"?: string; // e.g., definition 1 with example gloss(es)
  "EnglishSubstitutionInfo"?: string; // reliably used as substitute for X in Y context
  "OriginalLanguage"?: "Hebrew" | "Aramaic" | "Greek";
  "OriginalMorphemeOrdinal": number; // orig position, redundant in array
  "EnglishMorphemeOrdinal"?: number; // where it's needed for English
  "Indentations"?: number; // -1 means no new line
  "Source"?: string; // e.g., L for Leningrad Codex
  "OccurrencesFile"?: string; // file name under /words/ for Strongs ID occurrences (set by generateWordStudyJson)
  "MeaningVariants"?: string[];
}
export interface AlternateWord { // how another translation puts this word here (bible/alternate-words.tsv)
    "Text": string;
    "Sources": string; // e.g., "WEB, ASV"
    "For"?: string; // our whole phrase, where the alternate stands for more than this word
    "ShownAtLastWord"?: true; // the interlinear shows it under the last word of the phrase, not under this one
}
export interface MajorityWord { // a word of the Majority Text that the Traditional text does not have (bible/majority-text.tsv)
    "Common": string; // as shown in the Majority (common) text
    "Both"?: string; // as shown with both texts, in double brackets; absent when only the popover mentions it
    "MorphemeId"?: string;
    "ReverentCapital"?: boolean;
    "Eclectic"?: string; // the words it stands in for, if any
    "Alternates"?: AlternateWord[];
    "WordId"?: string; // e.g., "Mat5:44.m1"
}
export interface MajorityInfo {
    "Replaced"?: boolean; // the Majority Text has other words here, or none
    "Note"?: string; // "our words → Majority words", for the popover
    "Common"?: string; // this word as shown in the Majority text, where only its punctuation differs
    "Both"?: string; // the same, with both texts shown
    "After"?: MajorityWord[]; // Majority words that follow this word
}
export interface EnglishWordInfo {
    "EnglishWord": string;
    "StrongsId"?: string; // once we know enough morpheme IDs, can remove this field
    "OriginalMorphemeId"?: string;
  "ResolvedOriginalMorphemeIds"?: string[]; // explicit resolved mappings when one traditional word maps to multiple literal morphemes
    "OriginalMorphemeIds"?: string[]; // candidate literal morphemes when one-to-one alignment is ambiguous
    "ReverentCapital"?: boolean; // capitalized only out of reverence; shown lowercase unless the reader turns reverential capitalization on (bible/display/reverent-capitals.tsv)
    "Majority"?: MajorityInfo;
    "Alternates"?: AlternateWord[]; // the main one first
    "WordId"?: string; // permanent, e.g., "Gen1:1.t5"; notes are attached to it
}
export interface EnglishInsertion {
    "InsertionType": 'Heading' | 'Cross Ref.' | 'Paragraph Start' | 'Space' | 'Footnotes' | 'End Text';
    'Text': string;
    "MajorityFootnote"?: string; // a footnote's text where the Majority Text is shown; empty when nothing is left to say
}
export interface Snippet { // allows partial verses, plus 'verse' is misleading
  "SnippetId"?: string; // e.g., "Gen1:1" for verse, "Gen1:1a" for partial verse
  "SnippetNumber": number; // verse like 12 or partial verse like 12.1 
  "CommentLinkTextsAndUrls"?: string[],
  "PreceedingComment"?: string;
  "OriginalMorphemes": Morpheme[]
  "EnglishHeadingsAndWords": (EnglishWordInfo | EnglishInsertion)[];
  "MajorityStart"?: MajorityWord[]; // Majority words before the first word of the verse
}
export interface Chapter {
  "DocumentOrBook": string; // e.g., "Genesis"
  "DocOrBookAbbreviation": string; // e.g., "Gen"
  "PaddedNumWithDocAbbr": string; // e.g., "01-Gen"
  "ChapterNumber": number; // e.g., 3
  "PaddedChapterNumber": string; // e.g., "003"
  "ChapterId": string; // e.g., "Gen3"
  "NumPrecedingVersesToInclude": number; // link text for prev chapter
  "SnippetsAndExplanations": Snippet[]; // verses for now
  "NumFollowingVersesToInclude": number; // link text for next chapter
}
