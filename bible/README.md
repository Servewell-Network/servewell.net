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
| `display/reverent-capitals.tsv` | traditional word | Words capitalized only out of reverence (`id`, `word`). Chapter pages show them in lowercase unless the reader turns on "Reverential capitalization". |
| `display/majority-text.tsv` | difference from the Majority Text | New Testament only. Used when the reader chooses "Majority" or "Both". Written by `npm run bible:compare-majority`. |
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

- `id`: a permanent row id, such as `Gen1:1.3` (original morpheme) or `Gen1:1.t5` (traditional English word).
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

`text/` holds the Eclectic (early) text. `display/majority-text.tsv` lists where the Majority (common) text differs, by traditional word id, so the text itself and its ids stay as they are. The reader chooses in the menu; the choice is saved in the browser, and the Eclectic text is the default.

| `kind` | Meaning | Shown |
|---|---|---|
| `add` | Words the Majority Text adds after the word `after` (at the start of the verse if empty) | Majority: `words`. Both: `both`, in gray double brackets: ⟦holy⟧. |
| `change` | Words that replace `replaces`; empty `words` means the Majority Text leaves them out | Majority: `words`. Both: our words, with the difference in the word's popover, in gray (without brackets) if the common manuscripts do not have their Greek. |
| `footnote` | What is left of a footnote once the part that only repeats an addition is taken out | Majority and Both |

`morphemes` links each word to the Greek (`None` if it has none), and `reverent` lists which of the words (counted from 1) are capitalized only out of reverence. `preceding` names the word before an addition when its punctuation changes, as in "enemies, bless those".

An added word is marked `add` when our Greek source says its Greek is in the common manuscripts but not the early ones; other differences are `change`. After editing the New Testament text or getting a newer MSB table, write the file again and review the diff:

```sh
npm run bible:compare-majority -- <msb_nt_tables.tsv> NT           # report only
npm run bible:compare-majority -- <msb_nt_tables.tsv> NT --write   # write, then: npm run phasing
```

The MSB has the doxology of Romans (16:25–27) after 14:23; here it stays at 16:25–27 in every choice.

## Sources And Licenses

- Original-language text, glosses, grammar, and lexicon data are adapted from [STEPBible Data](https://github.com/STEPBible/STEPBible-Data) by Tyndale House, Cambridge, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We have changed it (reformatted, corrected, and edited); see git history and `corrections/`.
- Traditional English text is based on the Berean Standard Bible translation tables from [berean.bible](https://berean.bible), dedicated to the public domain. Alignments are our own. Because we may edit the wording, this is the ServeWell.Net Traditional Bible, not the unmodified Berean Standard Bible.
- Majority Text differences come from the translation tables of the Majority Standard Bible, also from [berean.bible](https://berean.bible) and dedicated to the public domain.
- Mistakes found in upstream files are listed in [`upstream/source-issues.md`](upstream/source-issues.md), with whether they have been reported.
- Upstream releases are compared with this source every quarter by `npm run upstream:update`; upstream changes are suggestions, not automatic overwrites of our edits.
