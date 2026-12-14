# Bible Plan Phase 1: Review Of The Upstream Refresh

Part of [Bible Plan: December 2026](Bible-Plan-December-2026.md). Inputs and reproduction: [Bible-Plan-Phase1-Baseline-And-Sources.md](Bible-Plan-Phase1-Baseline-And-Sources.md).

**Question:** if we update to the latest STEP data (commit `5de0a47f`, 2026-11-02) and Berean's current `bsb_tables.tsv` (fetched 2026-12-14), what changes on the site, and should we accept it?

**Outcome (2026-12-14):** adopted on branch `bible-plan-dec-2026` with the two fixes below. "dimish" is handled by `bible/corrections/root-glosses.tsv`, and Gen 35:18 by a manual supplement entry. All 14 unused keys were removed; output is unchanged.

**Short answer:** almost all of it is a correction worth taking. Two items should not go through unchanged: an upstream typo in the Hebrew lexicon and one alignment regression in Genesis 35:18. Nothing has been adopted; the refreshed data exists only in `Bible-plan-baselines/2026-12-14-upstream-rebuild/`.

Raw field-level report: `/Users/mreese/Documents/Bible-plan-baselines/2026-12-14-upstream-comparison.json` (1,628 field differences in 296 of 1,189 chapters).

## Summary

| # | Change | Count | Source | Effect on site | Recommendation |
|---|---|---|---|---|---|
| A | Greek transliteration fix for iota subscript | 1,488 words, NT only | STEP TAGNT | `phobēthēas` → `phobēthēs`, `tēa` → `tē`. Old form was wrong. | **Accept** |
| B | Hebrew lexicon gloss typo for H1639 | 22 words + 44 word-study file links | STEP TBESH | "to diminish" → "to dimish"; word-study file names reshuffle (`diminish_2` → `diminish`) | **Reject**: keep "to diminish" (needs a local correction, see below). Report upstream. |
| C | Hebrew word-division fix: "not peoples" → "among the peoples" | Psa 44:14, 57:9, 108:3, 149:7 | STEP TAHOT | Literal interlinear currently shows "NOT … NATIONS/PEOPLES" for בָּלְאֻמִּים; new data reads one word "among the peoples". Later morpheme IDs in those verses shift by one. | **Accept** |
| D | Greek duplicate word removed | Rev 19:10 | STEP TAGNT | ἐχόντων was listed twice ("are" / "holding"); now once ("are having"). All later morpheme IDs in the verse shift by one; traditional alignments shift with them. | **Accept** |
| E | BSB bracket and markup fixes | 18 words in 17 verses | Berean | Mismatched brackets currently visible on the site, e.g. `{Amaziah]`, `[Baruch}:`, `“[Do}`, `[the week[`, `{He`. Also "Province" → "province" (2 Tim 1:15). | **Accept** |
| F | Alignment side effects of E | Jos 9:16, 2 Ki 4:39, Ezk 39:18, Acts 28:14 | Our aligner | Words that are now correctly inside `[supplied]` brackets lose their Hebrew link (`None`); Acts 28:14 "week" gains its correct link. | **Accept** |
| G | Alignment regression from removing a stray `vvv` marker | Gen 35:18 | Our aligner | First "him" (named **him** Ben-oni) moves from `.15` (correct) to `.22` (the "him" of "called him Benjamin"). | **Fix** with a manual supplement entry before adopting |

Totals reconcile with the report: A = 1,488; B = 22 + 44; C, D, F, G account for the 23 single-ID, 28 multi-ID, and 5 whole-array differences; E = 18.

## Details

### B. "to dimish" (reject)

Upstream TBESH line for H1639 (גָּרַע) changed its short gloss from `to diminish` to `to dimish`; the long definition still says "to diminish". H4591 still says "to diminish". This is a typo introduced upstream. It would also change public URLs: word-page file names are built from the gloss plus collision order, so H1639's page would move from `/words/diminish_2` to `/words/dimish`, and `/words/diminish` would start pointing at a different word (22 occurrence links change accordingly). It is the clearest example so far of why the plan says upstream is a suggestion, not an automatic overwrite.

There is currently no layer where we can override a lexicon gloss; the only override mechanism is for BSB alignment. Options:

1. Keep the old TBESH file while adopting the other nine STEP files (simple, but TBESH also carries any other upstream lexicon improvements, which we would then miss; a line-level diff of TBESH beyond this entry has not been reviewed yet).
2. Adopt the new TBESH and add a small, tracked correction list applied in Phase 1a (e.g., `H1639 gloss: "to diminish"`). This is the first concrete use case for the "our editable source" layer in Phase 2.

Either way, report the typo to STEPBible-Data.

### C. Psalms "bal-'umim" (accept)

Old STEP split בַּל־אֻמִּים into `bal-` ("not") + `'umim`. Upstream now reads one word, `ba/le'umim`, "among the peoples", type code `V` ("Variant in some manuscripts", already mapped in `phase1aTo2.ts`). The BSB already translated these verses "among the peoples", so our traditional words were previously aligned to a morpheme glossed "NOT". After refresh, "among" and "peoples" link to the right morphemes in all four verses (checked by hand).

### G. Genesis 35:18 (fix before adopting)

BSB row 24079 used to read ` vvv him `; upstream removed the `vvv` artifact. With the token gone, our aligner assigns "him" to the nearest remaining match, which is in the next clause. Add a manual entry to `bsb_supplement.json` pinning that word to `Gen35:18.15`, then confirm with `p1b-2`.

## The 14 Unused Supplement Keys

All 14 are in `bsb_supplement_auto_high.json` (automatic suggestions), none in the manual file. They are positional keys (`verse#position-word`) whose position no longer matches. They behave identically before and after the refresh.

| Keys | Finding | Recommendation |
|---|---|---|
| `1Ki20:3#13-mine`, `1Ki20:3#21-mine`, `Amo6:5#14-own`, `Deu25:5#31-his`, `Gen48:5#22-mine`, `Gen48:5#28-mine`, `Isa50:4#33-my`, `Jdg7:1#32-them` | Off by one position. The aligner already produces exactly the morpheme each key wanted. | Removed; output unchanged. |
| `1Ki4:11#14-his`, `1Sa25:40#19-his` | Off by one. On closer inspection, the aligner already links "his" to both morphemes of לוֹ (`ResolvedOriginalMorphemeIds`), which includes what the key wanted. | Removed; output unchanged. |
| `Oba1:8#31-us`, `Oba1:12#55-it`, `Oba1:12#65-i`, `Oba1:13#65-them` | Positions beyond the end of the verse; the words aren't at those places. Probably generated from an older text or a different verse grouping. | Removed; current alignments in those verses are reasonable. |

The underlying lesson for Phase 2: keys based on array position break silently when upstream inserts or removes a token. That happened here, and it will happen again with C, D, and E above, which all shift positions.

## What Was Not Reviewed

- The full line-level diff of each STEP file. The review above covers every difference that **reached our Phase 2 output**. Upstream changes in fields we don't use were not examined.
- Rendered HTML was compared by checksum only (296 pages differ, matching the 296 JSON chapters). No visual check in a browser.
- The Berean table's edition/date beyond the checksum.

## Proposed Adoption Steps (needs your approval)

1. Add the Gen 35:18 supplement entry; decide option 1 or 2 for "dimish".
2. Copy the ten STEP files (morphology files from their new `Morphology codes/` location, same file names) and the new `bsb_tables.tsv` into the repository in one commit. The message should name upstream commit `5de0a47f` and the Berean fetch date.
3. Regenerate (`p1a-2`, `p1b-2`, `test:phasing`, `p2-words`, `p2-3`, `p2-words-html`), rerun the comparison, and confirm only the differences listed here remain.
4. Deploy through the normal process.
