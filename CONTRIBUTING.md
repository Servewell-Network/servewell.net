# Contributing

This file is the canonical project guidance for architecture, modularity, and safe change patterns.

## Core Principles

1. Respect phase boundaries.
- `bible/` (tracked TSV files) is the source of truth for Bible text, morphemes, traditional words, and alignments. Edit it directly; see `bible/README.md`.
- Phase 1 (`npm run p1-canonical`, used by `npm run phasing`) generates Phase 2 JSON from `bible/`.
- STEP/BSB ingestion (`p1a-2`, `p1b-2`) is upstream-update tooling only: it feeds `npm run upstream:update`, which proposes changes to `bible/`. It is no longer part of the normal build.
- Phase 2 JSON is the intermediate representation consumed by rendering.
- Phase 3 scripts render static output from Phase 2.

2. Treat generated artifacts as outputs, not authoring surfaces.
- Do not hand-edit generated files under `src/json-Phase2/` or `public/-/`.
- Make changes in source scripts, then regenerate.

3. Keep data contracts explicit and stable.
- `src/phasingScripts/phase1To2/phase2Types.ts` defines cross-phase schema contracts.
- If a contract changes, update all producers and consumers in the same change.

4. Keep runtime concerns separated.
- Worker routing stays minimal and focused in `src/index.ts`.
- Static content is served from `public/` via Wrangler assets config.
- Don't put the Worker in front of pages that can be served without it. Chapter pages (static assets), word pages (words.servewell.net) and note pages (notes.servewell.net) come straight from storage. Keep it that way unless something can't be done otherwise; small conveniences (such as accepting any capitalization in a note address) are not worth the extra requests.
- Data processing and rendering logic stays in `src/phasingScripts/`.

5. Build client features as modules with lifecycle.
- Prefer feature modules with explicit `activate` and `deactivate` behavior.
- Register modules through the module registry; do not hard-wire feature state globally.
- Register UI interactions through delegated listeners with disposers.

6. Preserve deterministic, repeatable generation.
- Generation scripts should be idempotent when rerun.
- Keep chapter/file ordering stable and predictable.
- Avoid hidden side effects in template/base helpers.

7. Keep alignment overrides layered and traceable.
- Manual supplement overrides are authoritative over auto-generated suggestions.
- Supplement keys and normalization logic must match parser lookup behavior.

8. Prefer additive, localized changes.
- Avoid broad refactors unless required by a specific defect or feature.
- Preserve existing public shape and output structure when possible.

9. Defend boundaries and sanitization.
- Treat external/source text as untrusted for direct HTML injection.
- Normalize and sanitize text before rendering.

10. Validate at the right level before commit.
- Run the smallest relevant script/test set for your changes first.
- Regenerate affected outputs and confirm logs are clean enough for merge.

11. Prefer TDD when practical.
- When a bug or behavior change is reported, add or update a focused failing test first.
- Implement the minimal fix, then rerun the same test(s) to confirm they pass.

## Standard Validation Checklist

- Canonical Bible edits (`bible/`): run `npm run phasing` (or `npm run p1-canonical` then later steps).
- Upstream ingestion/alignment tooling changes: run `npm run p1a-2` and/or `npm run p1b-2` in an isolated copy, then `npm run upstream:update -- --dry-run`.
- Alignment review workflow changes: run `npm run p1b-review` and `npm run p1b-apply-review` (or copy variant) as applicable.
- Rendering/output changes: run `npm run p2-3`.
- App shell/browser module changes: run `npm run build:servewell-app-shell`.
- Worker behavior changes: run `npm test`.
- Gloss or page-name changes (`root_gloss` in `bible/lexicon.tsv`, the remaps in `generateWordStudyJson.ts`): word pages are grouped and named by their English gloss, so a change can rename pages and drop their related links. After `npm run phasing`, read "Check these word page link changes" in its log and `git diff word-pages/links.tsv`, and put back any lost link that matters (`RELATED_PAGES` or `WORD_CROSS_REFS`). After deploying the word pages, run `npm run clean:words-r2` and, if the list is right, `npm run clean:words-r2 -- --delete`, so old addresses stop serving old pages.

## Change Placement Guide

- Canonical Bible source and its format: `bible/`, `src/phasingScripts/canonical/*`, `src/phasingScripts/phase1FromCanonical.ts`
- Bulk text corrections (edit lists): `src/phasingScripts/canonical/applyEditList.ts`, documented in `bible/README.md`
- Reverential capitalization display list: `bible/display/reverent-capitals.tsv`, imported by `src/phasingScripts/canonical/importReverentCapitals.ts`, rendered via `ReverentCapital` in Phase 2 and `createReverentCapitalsModule.ts`
- Majority text of the New Testament: `bible/majority-text.tsv`, compared and merged by `src/phasingScripts/canonical/majorityText.ts` (`npm run bible:compare-majority`), rendered via `Majority` in Phase 2 and `createNtTextSetting.ts`
- Word definitions: `bible/definitions/` (its own license, CC BY-SA 4.0), imported and merged by `src/phasingScripts/canonical/importDefinitions.ts`, read by `src/phasingScripts/wordDefinitions.ts`, shown by `wordPageEntry.ts`
- Alternate words: `bible/alternate-words.tsv`, rendered via `Alternates` in Phase 2 (word popover) and `data-alt`, which `createInterlinearModules.ts` shows together with the transliteration
- Notes on words: `src/notes/*` (Worker and shared logic), `createNotesModule.ts`, `createNotesPagesModule.ts` and `noteForm.ts` (browser), `scripts/import-notes.ts`, explained in `docs/notes.md`
- Bible Progress Tracker (`/my/Bible-progress`, and "I completed …" at the end of chapters): `src/bibleProgress.ts` (Worker and page), `src/shared/bibleBooks.ts` (books and numbers of chapters, checked against the chapter pages by a test), `createBibleProgressModule.ts` (browser), and `renderChapterNavFooter` in `phase2To3.ts`; its table is in `TABLES_SQL` in `src/index.ts`
- Word page links: `word-pages/links.tsv` (checked in, generated), written by `generateWordStudyJson.ts` with `src/phasingScripts/wordPageLinks.ts`; links are made two-way there, and the build stops on a one-way link; stale pages in storage: `scripts/clean-stale-words-r2.mjs`
- Search data: `src/phasingScripts/generateWordStudyJson.ts` writes `public/_word_index.json`, `_trad_index.json`, and `_majority_text.json` (verses whose Majority text differs); `src/phasingScripts/generateSimilarWords.ts` writes `_similar_words.json` ("Try also") from `bible/word-choices.tsv`, the STEPBible lexicons, and `bible/compared-words.tsv` if present
- Deploys: `scripts/pre-deploy.mjs` on the MacBook (`npm run pre-deploy`); `.github/workflows/deploy.yml` runs the same steps on GitHub, without the visual inspection, when started by hand (its comments list the secrets it needs)
- Upstream refresh workflow: `src/phasingScripts/canonical/upstreamUpdate.ts`, `upstreamMerge.ts`, `applyUpstreamReview.ts`, `.github/workflows/bible-upstream-update.yml`, `bible/upstream/REVIEWING.md`
- Quarterly retrospective: `src/siteReview.ts` (saves daily totals, answers `/api/site-review`), `scripts/quarterly-retrospective.mjs` (writes it), `scripts/send-upstream-report-email.mjs` (sends it), explained in `docs/quarterly-review.md`
- Upstream source parsing logic: `src/phasingScripts/phase1aTo2.ts`, `src/phasingScripts/phase1bTo2.ts`
- Review tooling and supplement management: `src/phasingScripts/generateAlignmentDoubleCheck.ts`, `src/phasingScripts/applyAlignmentReviewSelections.ts`
- Rendering/generation: `src/phasingScripts/phase2To3.ts`, `src/phasingScripts/phase2To3/*`
- Runtime edge worker entry: `src/index.ts`
- Static shell/assets/templates: `public/`, `src/phasingScripts/phase2To3/makeHtmlBase.ts`

## Decision Rule

When in doubt:
- Choose the smallest change that preserves current contracts.
- Keep source-of-truth layers clean.
- Regenerate instead of patching generated output by hand.