# Word Definitions

Meanings of Hebrew, Aramaic, and Greek words, shown on word study pages.

**These files have a different license from the rest of this repository.** They are adapted from the dictionaries below and are licensed under [Creative Commons Attribution-ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/). If you share them or anything adapted from them, credit the source and use the same license.

- UBS Dictionary of Biblical Hebrew, © United Bible Societies, 2026. Adapted from Semantic Dictionary of Biblical Hebrew, © 2000-2026 United Bible Societies.
- UBS Dictionary of New Testament Greek, © United Bible Societies, 2023. Adapted from Semantic Dictionary of Biblical Greek, © United Bible Societies 2018-2023, which is adapted from *Greek-English Lexicon of the New Testament: Based on Semantic Domains*, eds. J. P. Louw and Eugene Albert Nida, © United Bible Societies 1988, 1989.

Source: https://github.com/ubsicap/ubs-open-license

**Changes from the source:** dictionary markup is removed (links, footnote marks, and signs such as `=` and `►`), and Hebrew verse numbers are converted to the English numbering our texts use. Later edits to the wording are in this repository's history.

## Files

| File | One row per | Columns |
|---|---|---|
| `definitions.tsv` | meaning | `id`, `strongs` (joined by `+` if several), `lemma`, `glosses` (separated by `; `), `definition` |
| `verses.tsv` | meaning | `id`, `refs` (verses where the word has that meaning, separated by spaces) |
| `upstream/` | | The same two files exactly as last received. Only the import writes them; don't edit them. |

## Editing

Edit `definitions.tsv` and `verses.tsv` directly, then run `npm run phasing`. Word pages show the meaning with the most verses first.

- `id` is the UBS's own, with `H` or `G` in front. Don't change it: updates find a meaning by it.
- To add a meaning of your own, add a row to both files with an id such as `H2617.our1`, which UBS will never use.
- To remove a meaning, delete its row from both files. It stays deleted when UBS is updated.

## Updates

`npm run upstream:update` checks for new UBS releases every quarter. It changes only cells we have not edited. If we and UBS both changed a cell, ours stays and the difference goes to the review file (see [`../upstream/REVIEWING.md`](../upstream/REVIEWING.md)). To import a release by hand:

```sh
npm run bible:import-definitions -- UBSHebrewDic-v0.9.4-en.JSON UBSGreekNTDic-v1.1-en.JSON
```

UBS files some Greek words under a neighboring Strong's number. The import finds those by their spelling. Some very common Hebrew words, such as כֹּל (all) and כִּי (for), and the prefixes and endings are not in the UBS dictionary yet.
