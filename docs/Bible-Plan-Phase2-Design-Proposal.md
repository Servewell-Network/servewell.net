# Bible Plan Phase 2: Design Proposal For An Editable Canonical Source

Part of [Bible Plan: December 2026](Bible-Plan-December-2026.md). Builds on [Phase 1 findings](Bible-Plan-Phase1-Upstream-Review.md). **Status (2026-12-14):** design approved; TSV format chosen. Steps 1–6 below are implemented: importer, adapter and parity (byte-identical for all 1,189 chapters), the upstream workflow (replay-tested on the 2026-11 refresh), the build switch to `bible/`, and protection (the build never writes into `bible/`). Remaining decisions are marked **Decision**.

## The Idea In One Paragraph

Today, every build re-derives the Bible from upstream files (STEP, BSB) and re-runs the alignment algorithm. Our own improvements can only live in narrow side files (alignment supplements). We flip this: import the approved baseline **once** into our own readable, per-chapter files, and treat those as the source of truth. Upstream releases are then compared against the upstream version we last imported, and each upstream change becomes a reviewable **suggestion** against our files. This is the classic "vendor branch" three-way merge: old upstream, new upstream, ours. Our edits, and later moderator-approved reader suggestions, go straight into our files with history in git.

## What Phase 1 Taught Us (Requirements)

1. **Upstream is usually right, but not always.** 1,626 of 1,628 refreshed fields were corrections; the "to dimish" typo was not. Most suggestions should be accepted in batches by category, with exceptions easy to reject.
2. **Positional identity breaks silently.** Removing one duplicate Greek word renumbered 30 alignment references in Rev 19:10. Merging one Hebrew word did the same in four Psalms. 14 alignment supplement keys had already drifted out of position without anyone noticing.
3. **Re-running the aligner on every build creates regressions.** Removing a stray `vvv` token moved an alignment in Gen 35:18 to the wrong clause. Once an alignment has been accepted, it should be **stored data**, not recomputed.
4. **Public identifiers leak.** Morpheme IDs appear in popovers ("Instance ID"); verse keys anchor reader commentary submissions in the database; word-page URLs (`/words/diminish_2`) are derived from glosses and collision order, so a gloss typo would move a public URL.
5. **Most of the 943 MB of Phase 2 JSON is repetition.** Across 682,563 morphemes, grammar fields are fully determined by 2,136 grammar codes and most lexicon fields by 17,308 Strong's entries. Per-morpheme data is ~9 fields. Estimated canonical size: ~100 MB, less than the ~190 MB of STEP and BSB files already tracked in git.

## Layout (As Implemented)

```
chapters.tsv                           one row per chapter: metadata, in build order
lexicon.tsv                            one row per Strong's ID (17,308): default root gloss, root transliteration, root script, substitution, sense
grammar.tsv                            one row per grammar code (2,135): readable expansion
text/01-Gen/Gen001.original.tsv        one row per original-language morpheme
text/01-Gen/Gen001.traditional.tsv     one row per traditional English word, heading, footnote, cross-reference, or paragraph marker
```

Code: `src/phasingScripts/canonical/` (`canonicalFormat.ts`, `importToCanonical.ts`, `canonicalToPhase2.ts`); `npm run canonical:import -- <phase2-docs> <new-dir>` and `npm run canonical:export -- <canonical-dir> <docs-out>`. Tests: `test/canonical-format.spec.ts`. Full import: 682,558 morpheme rows, 775,846 traditional rows, 114 MB.

Cell rules: tab, newline, CR, and backslash are escaped (`\t \n \r \\`). An empty cell means absent for optional fields. In the lexicon columns of `original.tsv`, an empty cell means "same as lexicon.tsv" and `\-` means "absent for this word". Editing a row in `lexicon.tsv` therefore changes every occurrence that uses the default, while occurrence-specific glosses (1,291 rows) keep their own value.

Real Genesis 1:1 rows (columns abbreviated):

```
#original.tsv
verse   id        word script     translit english   strongs ordinal grammar_code language source                              root_gloss …
Gen1:1  Gen1:1.1  1    בְּ         be.      IN        H9003   1       HR           Hebrew   Common Masoretic (e.g., Leningrad)
Gen1:1  Gen1:1.2  1    רֵאשִׁ֖ית    re.Shit  BEGINNING H7225G  2       Ncfsa        Hebrew   Common Masoretic (e.g., Leningrad)
#traditional.tsv
verse   id         kind        text           strongs morpheme  resolved  candidates
Gen1:1  Gen1:1.t1  Heading     The Creation
Gen1:1  Gen1:1.t4  word        In             H7225   Gen1:1.1
Gen1:1  Gen1:1.t5  word        the            H7225                       Gen1:1.6+Gen1:1.10
```

`resolved` holds confirmed one-to-many links; `candidates` holds today's unresolved alternatives. They are kept in separate columns so the two are never confused.

## Stable Identifiers

- **Freeze current IDs at import.** Every existing morpheme keeps its current `Book C:V.N` ID forever. Same for verses (`Gen1:1`) and chapters.
- **Never renumber.** A new morpheme inserted later gets a fresh ID (e.g., `Rev19:10.22a`, or the next unused number). A removed morpheme is **retired**: its ID is kept in a retirement list with "replaced by" so old links and saved references still resolve.
- **Give traditional English words IDs** (`…t1`, `…t2`, …) at import, replacing today's position-in-array keys. The supplement files' `verse#position-word` keys become direct references to these IDs. This is exactly what fixes the 14 drifted keys.
- **Display order is a separate column** from identity. Reordering or inserting never changes an ID.
- **Word-page URLs:** out of scope for the parity switch, but record the gloss-based naming as a known risk. A later change could freeze current word-page names as a mapping table so gloss edits don't move URLs.

## Upstream Comparison Workflow

```
recorded upstream (bible/upstream-baseline.json → old STEP/BSB files)
        │  diff, matched by verse + original script + Strong's (not by position)
new upstream release ──► list of upstream changes
        │  compare each change against our canonical files
        ▼
  clean:     we never edited that field   → suggestion, batch-acceptable by category
  conflict:  we edited it too             → needs a person
  structural: words added/removed/merged  → proposed new/retired IDs + proposed alignment (aligner runs here, only)
        ▼
review queue (accept / reject / defer / edit, with reason) → writes to bible/ and history/
```

The Phase 1 refresh is a ready-made test case with known answers: the workflow should batch the 1,488 transliteration fixes, flag "dimish" for rejection, handle the Psalms merge and Rev 19:10 duplicate as structural changes **without** renumbering anything, and leave Gen 35:18 alone because the accepted alignment is stored.

## Migration Steps (Each Reversible)

1. **Importer** (done: `importToCanonical.ts`): approved baseline Phase 2 JSON + current supplements → `bible/` in a staging directory. Report every field it could not place.
2. **Adapter** (done: `canonicalToPhase2.ts`): `bible/` → the existing Phase 2 JSON contract (`phase2Types.ts` unchanged), so `p2-3`, word pages, and the site need no changes.
3. **Parity check** (done, byte-identical for all 1,189 chapters): adapter output vs current Phase 2 JSON using `scripts/compare-bible-baselines.mjs`. Target: **byte-identical** for all 1,189 chapters. This is achievable because nothing semantic changes.
4. **Upstream workflow** (above), tested on the 2026-11 refresh.
5. **Switch** the build to `bible/` → adapter → existing Phase 3. Keep `npm run p1a-2`/`p1b-2` working as a documented rollback path for at least one release.
6. **Protect:** the build never writes into `bible/`; only the importer (one-time) and the review tool do.

The existing aligner and review tools (`generateAlignmentDoubleCheck.ts`, `applyAlignmentReviewSelections.ts`) are kept but run only in step 4, to propose alignments for new or changed words.

## Ordering Question

**Decided: before.** The refresh was adopted in the current pipeline on 2026-12-14 (see the progress log). The considerations were:

- **Before (recommended if Phase 2 won't start for weeks):** adopt the refresh in the current pipeline now (with the two fixes from the review). Visible errors like "NOT NATIONS" and `{Amaziah]` get fixed soon. The flip then imports already-corrected data.
- **After (recommended if Phase 2 starts now):** import today's baseline, then use the refresh as the first real run of the new workflow, with known expected results.

## Rights And Repository Boundaries

- The canonical files contain STEP-derived (CC BY 4.0) and BSB-derived (public domain) data, so `bible/README.md` must carry STEP attribution and note that we modify it. The site footer or an "about the text" page should do the same if it doesn't already.
- Commentary sources stay out of `bible/`. Licensed and share-alike material (Tyndale CC BY-SA; Sefaria mixed) must never be merged into the canonical text files.
- Per Berean's request, if our traditional text diverges from the BSB through our own edits, the published name should not present it as the BSB unmodified. **Decision:** what to call the traditional text once it carries our edits (e.g., "based on the Berean Standard Bible").

## Phase 6 Fit (Reader Suggestions)

Because every word and morpheme has a stable ID and lives on one line of a tracked file, a reader suggestion can name its exact target (`Psa44:14.t17`), show a one-line diff, and become a review-queue item using the same accept/reject/defer machinery as upstream suggestions. A moderator's acceptance becomes a commit to `bible/`. The existing `verse_commentary_submissions` table already keys by verse, which remains valid under this scheme.
