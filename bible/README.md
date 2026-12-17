# Canonical Bible Source

This directory is the source of truth for the ServeWell.Net Literal Bible and the ServeWell.Net Traditional Bible. `npm run phasing` builds the site from it. Edit these files directly; do not hand-edit generated output (`src/json-Phase2/`, `public/-/`, `dist/`).

## Files

| File | One row per | Notes |
|---|---|---|
| `chapters.tsv` | chapter | Metadata, in build order |
| `lexicon.tsv` | Strong's ID | Default root gloss, root transliteration, root script, substitution, sense. Editing a row changes every occurrence that uses the default. |
| `grammar.tsv` | grammar code | Readable expansion of each morphology code |
| `text/<book>/<Chapter>.original.tsv` | original-language morpheme | Literal Bible: script, transliteration, gloss, Strong's, grammar code, source |
| `text/<book>/<Chapter>.traditional.tsv` | traditional English word or insertion | Traditional Bible: words (`kind` = `word`), headings, footnotes, cross-references, paragraph markers, and their alignment to morphemes |
| `majority-text.tsv` | difference from the Majority text | New Testament only. With `text/`, this is our Majority text; edit it like the other files. See [below](#new-testament-text-eclectic-majority-or-both). |
| `display/reverent-capitals.tsv` | traditional word | Words capitalized only out of reverence (`id`, `word`). Chapter pages show them in lowercase unless the reader turns on "Reverential capitalization". |
| `word-choices.tsv` | Strong's ID and English word | How often our texts used that word for that original word (`traditional`, `literal`). Search suggests similar words from it. `npm run bible:capture-word-choices` adds new words and never removes any, so it remembers wording that has since been made more consistent. |
| `alternate-words.tsv` | word or phrase of the Traditional text, and alternate | Optional. How another public-domain translation (WEB, ASV, KJV) puts this word in the same verse: `id`, `from` (the first word of a phrase that has one alternate together, such as "loving devotion"; `id` is its last word), `word` (ours, as a check), `alternate`, and `sources`. A verb is in the form of our word, so "preparing" has "making" where the WEB has "I make". The first row of a word is the one that the Alternate words interlinear shows. Only matches that are very likely right are listed. If our word is edited, its rows are skipped with a warning. |
| `compared-words.tsv` | Strong's ID and English word | Optional. How often other public-domain translations (WEB, ASV, KJV) use that word where we use a different one. Also for similar words in search. |
| `definitions/` | meaning of a word | The dictionary on word study pages. **Licensed CC BY-SA 4.0**, unlike our other files; see its [README](definitions/README.md). |
| `corrections/root-glosses.tsv` | correction | Fixes applied to upstream data during upstream updates (e.g., a STEP typo) |
| `upstream/` | — | Record of the last imported upstream release and review files from `npm run upstream:update` |

## Rules

- **Tab-separated.** Inside a cell, tab, newline, carriage return, and backslash are written `\t`, `\n`, `\r`, `\\`.
- **Empty cell** means "absent" for optional fields. In the lexicon columns of `original.tsv` (`root_gloss`, `root_translit`, `root_script`, `substitution`, `sense`), an empty cell means "use `lexicon.tsv`", and `\-` means "absent for this word".
- **IDs never change.** Morpheme IDs (`Gen1:1.3`) and traditional word IDs (`Gen1:1.t5`) are permanent. Don't renumber them. A new word gets a new ID that hasn't been used in that verse; a removed word's ID is not reused.
- **Alignment columns:** `morpheme` is the primary linked morpheme (`None` means deliberately unlinked). `resolved` lists confirmed one-to-many links joined by `+`. `candidates` lists unresolved alternatives joined by `+`.
- **Speeches that cross a chapter break:** `[’’]` at the end of a chapter means the speech goes on, and `[“]` opens the next chapter. The site shows the opening quote and hides the closing one.
- Check an edit with `npm run phasing` (or `npm run p1-canonical` for just the JSON) and `npm run test:phasing`.

## Edit Lists

For many small corrections at once, write an edit list and apply it:

```sh
npm run bible:apply-edits -- edits.tsv --dry-run   # report only
npm run bible:apply-edits -- edits.tsv             # apply, then: npm run phasing && npm run test:phasing
```

An edit list is a TSV file with the header `id	field	current	new	note`:

- `id`: a permanent row id, such as `Gen1:1.3` (original morpheme), `Gen1:1.t5` (traditional English word), or `Mat5:44.d1` (a difference in `majority-text.tsv`).
- `field`: a column of that row's file, such as `english` for a literal gloss or `text` for a traditional word.
- `current`: the value expected now. If the source has a different value, the edit is skipped and reported as stale.
- `new`: the replacement value.
- `note`: a comment for reviewers. It is not stored.

Values use the same escapes as the source files. Edits that are already applied are reported as unchanged, so a list can be applied more than once. Review the resulting diff before committing.

## Reverential Capitalization

The Traditional Bible capitalizes some words only out of reverence for God (`He`, `His`, `Father` in "my Father's house"). Chapter pages show those words in normal English capitalization (proper nouns capitalized, the rest lowercase) unless the reader checks "Reverential capitalization" in the menu; the choice is saved in the browser.

The words are listed in `display/reverent-capitals.tsv` by traditional word id, with the word as a check. To replace the list:

```sh
npm run bible:import-reverent-capitals -- list.tsv --dry-run   # report only
npm run bible:import-reverent-capitals -- list.tsv             # write, then: npm run phasing
```

The input needs `id` and `word` columns. If it has a `label` column, only rows labeled `reverential` are imported; other columns (notes, context) are ignored. Each id must be a traditional word whose text, without punctuation or a possessive `'s`, is that word; otherwise nothing is written. If a later text edit changes a listed word, `npm run phasing` warns and shows that word with its capital.

## New Testament Text: Eclectic, Majority, Or Both

We keep two New Testament texts. `text/` holds the Eclectic (early) text in full. `majority-text.tsv` holds the Majority (common) text as differences from it, so wording that both share is in one place and is corrected once. The reader chooses in the menu; the choice is saved in the browser, and the Eclectic text is the default.

| `kind` | Meaning | Shown |
|---|---|---|
| `add` | Words the Majority text adds after the word `after` (at the start of the verse if empty) | Majority: `words`. Both: `both`, in gray double brackets: ⟦holy⟧. |
| `change` | Words that replace `replaces`; empty `words` means the Majority text leaves them out | Majority: `words`. Both: our words, with the difference in the word's popover, in gray (without brackets) if the common manuscripts do not have their Greek. |
| `footnote` | What is left of a footnote once the part that only repeats an addition is taken out | Majority and Both |

Other columns:

- `id` names the difference (`Mat5:44.d1`) and `word_ids` each of its words (`Mat5:44.m1`). Like the other ids, they never change and are not reused.
- `morphemes` links each word to the Greek (`None` if it has none).
- `reverent` lists which of the words (counted from 1) are capitalized only out of reverence.
- `preceding` names the word before an addition when its punctuation changes, as in "enemies, bless those"; `preceding_common` and `preceding_both` are that word as shown.
- `ours` is our wording that the row was written for, as it was then.

**Editing the Majority text.** Edit the file, or use an edit list with the difference's id and a field such as `words`. Edit lists keep `word_ids` and `morphemes` in step; by hand, keep one of each per word. For an `add` row, change `words` and `both` together.

**Editing our text near a difference.** If you edit words that a row was written for, `npm run phasing` warns and `npm run test:run` fails until the row is looked at. Either correct the row and its `ours` by hand, or take a fresh comparison with the MSB:

```sh
npm run bible:compare-majority                     # list the verses that differ from a fresh comparison
npm run bible:compare-majority -- --take stale     # redo the rows whose words of ours were edited
npm run bible:compare-majority -- --take Mat5:48   # redo one verse, dropping our edits to its Majority text
```

The MSB has the doxology of Romans (16:25–27) after 14:23; here it stays at 16:25–27 in every choice.

## Sources And Licenses

- Original-language text, glosses, grammar, and lexicon data are adapted from [STEPBible Data](https://github.com/STEPBible/STEPBible-Data) by Tyndale House, Cambridge, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We have changed it (reformatted, corrected, and edited); see git history and `corrections/`.
- Traditional English text is based on the Berean Standard Bible translation tables from [berean.bible](https://berean.bible), dedicated to the public domain. Alignments are our own. Because we may edit the wording, this is the ServeWell.Net Traditional Bible, not the unmodified Berean Standard Bible.
- The Majority text is based on the translation tables of the Majority Standard Bible from [majoritybible.com](https://majoritybible.com), by the same publisher and also dedicated to the public domain. As with the Berean Standard Bible, we may edit the wording.
- Word definitions are adapted from the [UBS dictionaries](https://github.com/ubsicap/ubs-open-license), © United Bible Societies, licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `definitions/`, including our changes, keeps that license.
- Mistakes found in upstream files are listed in [`upstream/source-issues.md`](upstream/source-issues.md), with whether they have been reported.
- Upstream releases are compared with this source every quarter by `npm run upstream:update`; upstream changes are suggestions, not automatic overwrites of our edits.
