# Bible Plan Phase 2: Design Proposal For An Editable Canonical Source

Part of [Bible Plan: December 2026](Bible-Plan-December-2026.md). Builds on [Phase 1 findings](Bible-Plan-Phase1-Upstream-Review.md). **Status: proposal for review. Nothing here has been implemented.** Decisions needing your input are marked **Decision**.

## The Idea In One Paragraph

Today, every build re-derives the Bible from upstream files (STEP, BSB) and re-runs the alignment algorithm. Our own improvements can only live in narrow side files (alignment supplements). We flip this: import the approved baseline **once** into our own readable, per-chapter files, and treat those as the source of truth. Upstream releases are then compared against the upstream version we last imported, and each upstream change becomes a reviewable **suggestion** against our files. This is the classic "vendor branch" three-way merge: old upstream, new upstream, ours. Our edits, and later moderator-approved reader suggestions, go straight into our files with history in git.

## What Phase 1 Taught Us (Requirements)

1. **Upstream is usually right, but not always.** 1,626 of 1,628 refreshed fields were corrections; the "to dimish" typo was not. Most suggestions should be accepted in batches by category, with exceptions easy to reject.
2. **Positional identity breaks silently.** Removing one duplicate Greek word renumbered 30 alignment references in Rev 19:10. Merging one Hebrew word did the same in four Psalms. 14 alignment supplement keys had already drifted out of position without anyone noticing.
3. **Re-running the aligner on every build creates regressions.** Removing a stray `vvv` token moved an alignment in Gen 35:18 to the wrong clause. Once an alignment has been accepted, it should be **stored data**, not recomputed.
4. **Public identifiers leak.** Morpheme IDs appear in popovers ("Instance ID"); verse keys anchor reader commentary submissions in the database; word-page URLs (`/words/diminish_2`) are derived from glosses and collision order, so a gloss typo would move a public URL.
5. **Most of the 943 MB of Phase 2 JSON is repetition.** Across 682,563 morphemes, grammar fields are fully determined by 2,136 grammar codes and most lexicon fields by 17,308 Strong's entries. Per-morpheme data is ~9 fields. Estimated canonical size: ~100 MB, less than the ~190 MB of STEP and BSB files already tracked in git.

## Proposed Layout

```
bible/                                  # new canonical source (tracked)
  README.md                             # editing rules, field meanings
  upstream-baseline.json                # exactly which upstream files/commits/checksums we last imported
  lexicon/hebrew.tsv, greek.tsv         # one row per Strong's ID: glosses, transliteration, definitions
  grammar/hebrew.tsv, greek.tsv         # one row per grammar code: readable expansions
  text/01-Gen/Gen001.tsv …              # one file per chapter: morphemes, then traditional words
  corrections.tsv                       # optional: tiny overrides of upstream-derived fields with reason + reviewer
  history/                              # review decisions log (who, when, why) for accepted/rejected upstream suggestions
src/step-Phase1a/, bsb_tables.tsv       # stay, unchanged, as the recorded upstream baseline (read-only)
```

**Decision: file format.** Recommendation: **tab-separated, one row per morpheme / per English word**, same style as STEP's own files. Each word edit is then a one-line git diff, files open in a spreadsheet, and moderators' tools can patch one row. Alternative: JSON Lines (better for nested fields like many-to-many alignments, worse in spreadsheets). Many-to-many alignments fit in TSV as a `+`-joined ID column, which is how STEP already does it.

Chapter file sketch, using real Genesis 1:1 data (fields abbreviated; `source` stores the short code, expanded at build time):

```
#morphemes
id          word  script      translit  gloss        strongs  code     source
Gen1:1.1    1     בְּ          be.       in           H9003    HR       L
Gen1:1.2    1     רֵאשִׁ֖ית     re.Shit   beginning    H7225G   Ncfsa    L
Gen1:1.3    2     בָּרָ֣א       ba.Ra'    he created   H1254A   HVqp3ms  L
Gen1:1.4    3     אֱלֹהִ֑ים     'E.lo.Him God          H0430G   HNcmpa   L
#traditional
id          order  text        morphemes            status
Gen1:1.t1   1      In          Gen1:1.1             accepted
Gen1:1.t2   2      the         ?Gen1:1.6|Gen1:1.10  ambiguous
Gen1:1.t3   3      beginning   Gen1:1.2             accepted
Gen1:1.t4   4      God         Gen1:1.4             accepted
Gen1:1.t5   5      created     Gen1:1.3             accepted
```

`?a|b` marks today's "candidate" alignments (`OriginalMorphemeIds`) as unresolved, distinct from resolved one-to-many links written `a+b`.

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

1. **Importer** (new script): approved baseline Phase 2 JSON + current supplements → `bible/` in a staging directory. Report every field it could not place.
2. **Adapter** (new script): `bible/` → the existing Phase 2 JSON contract (`phase2Types.ts` unchanged), so `p2-3`, word pages, and the site need no changes.
3. **Parity check:** adapter output vs current Phase 2 JSON using `scripts/compare-bible-baselines.mjs`. Target: **byte-identical** for all 1,189 chapters. This is achievable because nothing semantic changes.
4. **Upstream workflow** (above), tested on the 2026-11 refresh.
5. **Switch** the build to `bible/` → adapter → existing Phase 3. Keep `npm run p1a-2`/`p1b-2` working as a documented rollback path for at least one release.
6. **Protect:** the build never writes into `bible/`; only the importer (one-time) and the review tool do.

The existing aligner and review tools (`generateAlignmentDoubleCheck.ts`, `applyAlignmentReviewSelections.ts`) are kept but run only in step 4, to propose alignments for new or changed words.

## Ordering Question

**Decision: adopt the upstream refresh before or after the flip?**

- **Before (recommended if Phase 2 won't start for weeks):** adopt the refresh in the current pipeline now (with the two fixes from the review). Visible errors like "NOT NATIONS" and `{Amaziah]` get fixed soon. The flip then imports already-corrected data.
- **After (recommended if Phase 2 starts now):** import today's baseline, then use the refresh as the first real run of the new workflow, with known expected results.

## Rights And Repository Boundaries

- The canonical files contain STEP-derived (CC BY 4.0) and BSB-derived (public domain) data, so `bible/README.md` must carry STEP attribution and note that we modify it. The site footer or an "about the text" page should do the same if it doesn't already.
- Commentary sources stay out of `bible/`. Licensed and share-alike material (Tyndale CC BY-SA; Sefaria mixed) must never be merged into the canonical text files.
- Per Berean's request, if our traditional text diverges from the BSB through our own edits, the published name should not present it as the BSB unmodified. **Decision:** what to call the traditional text once it carries our edits (e.g., "based on the Berean Standard Bible").

## Phase 6 Fit (Reader Suggestions)

Because every word and morpheme has a stable ID and lives on one line of a tracked file, a reader suggestion can name its exact target (`Psa44:14.t17`), show a one-line diff, and become a review-queue item using the same accept/reject/defer machinery as upstream suggestions. A moderator's acceptance becomes a commit to `bible/`. The existing `verse_commentary_submissions` table already keys by verse, which remains valid under this scheme.
