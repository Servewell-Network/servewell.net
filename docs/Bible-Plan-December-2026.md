# Bible Plan: December 2026

## Purpose

Build an accurate, understandable, reviewable Bible resource that can be improved over time. Preserve the existing traditional and literal experiences while developing alternative vocabulary, optional capitalization, commentary excerpts, and a simple modern paraphrase. Make it possible for a small local model to help gather and propose improvements over days or weeks, without allowing it to publish changes on its own.

This plan complements the [Expansion Plan](Expansion-Plan-October-2026.md). It is a working plan, not approval to deploy, replace a source, alter the text, or publish model output without review.

## Principles

- Preserve the source text and distinguish it from editorial choices, alignment, display preferences, and model-generated suggestions.
- Preserve some provenance, source edition and license, original-language references, and some history of human decisions.
- Make proposed changes easy to inspect, accept, reject, defer, and revise. Record uncertainty and disagreements instead of forcing a single answer.
- Keep generated Phase 2 JSON and rendered files as outputs, not hand-edited sources. Preserve public URLs, stable references, word targets, and existing behavior during migration.
- Prefer incremental, reproducible, reversible changes. Test the smallest useful slice before processing or publishing the entire Bible.
- Treat translations, theological interpretations, and commentary selection as editorial judgments, not facts guaranteed by model confidence or by comparison counts.

## Current Starting Point

[The phasing orchestrator](../src/phasingScripts/phasing.ts) currently runs STEP data ingestion, BSB data ingestion and alignment, word-study generation, chapter rendering, and client builds. [Phase 1a](../src/phasingScripts/phase1aTo2.ts) creates Phase 2 data from STEP sources and resets the Phase 2 output directory; [Phase 1b](../src/phasingScripts/phase1bTo2.ts) adds traditional Bible material from BSB tables and applies alignment supplements. [Phase 2 types](../src/phasingScripts/phase1To2/phase2Types.ts) define the current verse, morpheme, traditional word, and insertion contract.

The existing [alignment review generator](../src/phasingScripts/generateAlignmentDoubleCheck.ts) and [review application script](../src/phasingScripts/applyAlignmentReviewSelections.ts) demonstrate how to separate suggestions from accepted overrides. The new workflows can borrow that principle without requiring all new data to use the alignment supplement format.

[The source inventory](../tmpSources/README.md) describes the commentary collection and query scripts. It includes a compiled Historical Christian Faith SQLite database with appended entries, Matthew Henry XML, Wesley notes, Sefaria-sourced commentaries, and Tyndale Open Study Notes. The README identifies Tyndale notes as CC BY-SA 4.0, not public domain. Some commentary entries span passages rather than single verses, and some patristic attribution may need source verification. Verify rights and attribution per edition and translation, not just by author or folder name.

## Phase 1: Establish A Trustworthy Baseline

**Lead:** Large model and human reviewers. Do this before switching authority or starting a large model-generated corpus.

1. Inventory the actual inputs, versions, editions, licenses, download locations, checksums, and existing overrides. Include STEP files, BSB tables, existing literal and traditional outputs, alignments, lexicons, commentary sources, and versification mappings. Record missing or restricted material without copying it into the repository.
2. Decide which upstream sources can lawfully be updated, used as model input, stored, compared, and redistributed. Preserve attribution and license obligations, including any share-alike requirements. Do not assume that material in `free/` has a uniform license or that an old author's modern translation is public domain.
3. Snapshot the current inputs, supplements, generated outputs, tools, and relevant configuration before refreshing anything. Record checksums and provide a rollback path. Do not overwrite or delete the only copy of any source, user data, or approved edits.
4. Propose a final upstream refresh in a separate workspace or staging area. Compare before and after at the book, verse, word, morpheme, grammar, alignment, heading, footnote, and rendering levels. Review unexpected differences and versification changes before accepting an updated baseline; do not silently assume upstream is always correct.
5. Capture a reproducible baseline: build commands, exact source versions, errors and warnings, known discrepancies, and representative chapter, interlinear, popover, word-study, search, and link fixtures. Confirm what actually appears on the current site and what can be regenerated.

**Gate:** A reviewer can reproduce the baseline or account for differences, identify source and rights for each input, and restore the prior state. Approval of a refreshed baseline is separate from permission to publish it.

## Phase 2: Make Our Sources Editable Without Losing Upstream Tracking

**Lead:** Large model and human reviewers. This is a staged change in authority, not a bulk rewrite of generated files.

1. Design a versioned, human-editable canonical source for our maintained Bible data. Choose its storage format and repository boundaries after testing representative edits and license constraints. It must support original-language data and morphology, literal renderings, traditional text and alignment, insertions, citations, editorial choices, source provenance, and explicit review history. Keep independently licensed source material and our own annotations distinguishable.
2. Define stable IDs and mappings for books, chapters, verses or partial verses, original morphemes, traditional words and phrases, punctuation, and commentary passages. Preserve existing IDs and public references where possible. Specify how to handle changed segmentation, renumbering, alternate versification, missing verses, split or merged words, many-to-many alignments, and unresolved mappings; do not map by array position alone.
3. Implement a one-time importer from the approved baseline into a staging copy of the proposed canonical source. Preserve existing manual supplements and their precedence over automatic suggestions. Record source versions, field-level provenance, import warnings, and unmapped items.
4. Build an adapter that generates the existing Phase 2 contract from the new source. Run old and new pipelines side by side for a small representative set, then all chapters. Compare normalized semantics and rendered behavior, including word order, punctuation, headings, footnotes, cross-references, alignments, alternate readings, and links. Review every material difference; classify acceptable non-semantic differences explicitly.
5. Build an upstream comparison workflow: import later STEP and BSB releases into separate snapshots, compare them against the recorded upstream baseline and our current canonical source, and produce reviewable additions, changes, deletions, and conflicts. A change to an upstream source is a suggestion, not an automatic overwrite of an accepted local improvement. Show provenance and permit accept, reject, defer, or merge with an audit trail.
6. Only after parity and rights review, explicitly switch the default generator to the new source. Keep a documented rollback to the old pipeline and retain old snapshots and comparison reports. Protect canonical sources from accidental regeneration or reset; run generation idempotently and keep Phase 2 and rendered output generated.

**Gate:** A clean rebuild from the new source meets agreed parity checks, existing references resolve, source and override precedence are traceable, upstream differences are reviewable, and rollback has been exercised. No user-facing translation changes are bundled into the parity switch unless independently reviewed.

## Phase 3: Local Model Runner And Review Queue

**Lead:** Large model builds the runner; local model produces proposals; people review.

### Runner

- Confirm the exact model and machine before choosing runtime, quantization, context limits, and concurrency. Measure performance rather than assume that a smaller model is reliable or fast enough.
- Create separate versioned task definitions and prompts for each job below. Supply relevant text and bounded surrounding context, with explicit instructions to abstain when evidence is insufficient. Treat source text as data, not instructions.
- Queue work by task, verse or passage, and source snapshot. Start with one worker; add concurrency only after measuring memory pressure, speed, and system responsiveness.
- Persist job state and each completed result promptly in a local durable store, such as SQLite. Use atomic claims and writes, checkpoints, bounded retries and timeouts, clear failure states, and a way to pause, resume, and stop. Recovery after interruption must not duplicate or silently lose results.
- Pin model identity and version, prompt and schema versions, inference settings, input hashes, source editions, timestamps, and job status. A changed input or prompt creates a distinguishable new run rather than overwriting old evidence.
- Limit disk and log growth, surface progress and resource usage, and provide configurable resource and temperature limits appropriate to the chosen runtime. Document power, sleep, storage, and restart requirements for overnight work; do not disable system safeguards automatically.
- Keep inputs, outputs, and logs local unless explicitly approved. The runner must not modify canonical sources, generated artifacts, production data, or user accounts, and must not deploy. Prefer a restricted process with only the required filesystem access.

### Evidence And Validation

Every proposal should identify its task, verse or passage, stable targets or explicit unresolved targets, source editions, exact evidence spans and locators, proposed change, rationale, uncertainty, and model/run metadata. Store raw responses separately from validated candidates and accepted edits. Use structured output with schema validation, bounded lengths, and safe rendering in any review interface.

Check references, IDs, quote spans, and source versions deterministically. Verify that quoted commentary or translation text actually occurs in the referenced source and that proposed word mappings point to valid targets. A syntactically valid proposal is not necessarily a correct interpretation; model confidence, consensus, and exact quotation checks do not replace editorial review. Preserve invalid results and errors for diagnosis without publishing them.

### Review

Provide a practical review queue with surrounding context, source text and attribution, existing data, proposed change, evidence, uncertainty, and validation status. Support accept, edit, reject, defer, and disagreement, with reviewer and reason recorded. Batch similar items without making bulk acceptance the default. Separate mechanically verified extraction from semantic, linguistic, and theological decisions. Accepted changes flow through an explicit, versioned import into the maintained source, followed by regeneration and checks; rejected suggestions never change published content.

## Phase 4: Model-Assisted Workstreams

Run the following as separate jobs, initially as small pilots. Keep original texts, independently authored translation alternatives, paraphrase, interpretation, and commentary distinct.

### A. Traditional Alternative Vocabulary

Compare the current traditional Bible with specifically identified, lawfully usable comparison translations. Propose alternatives anchored to exact words or spans in each source, verse reference, edition, and context. Support one-to-many and phrase-level correspondences and a `no reliable correspondence` result; a different translation is not necessarily a synonym or an interchangeable replacement. Preserve meaningful differences in sense, grammar, idiom, and textual basis.

After review, design how traditional-specific alternatives appear in its popovers and interlinear view. They may differ in content and behavior from literal-version popovers. Do not imply that a comparison translation's words are part of the underlying BSB text or alter source text without a separate editorial decision.

### B. Optional Divine-Pronoun Capitalization

Identify exact pronoun occurrences, including first, second, and third person when applicable, that may refer to God, Jesus, or the Spirit. Supply the verse, nearby context, proposed referent, source evidence, competing readings, and an uncertain or ambiguous outcome. Distinguish references by a speaker from references to a speaker; a capitalized form in one translation is evidence of that edition's practice, not proof of the referent.

After review, design an optional display preference that changes only approved occurrences. Preserve source casing and sentence-initial capitalization, and handle accessibility, copied text, search, and interlinear or popover presentation deliberately. Never treat a styling preference as a textual correction.

### C. Commentary Excerpts

Use the collection and query tools listed in [the source inventory](../tmpSources/README.md). Associate each candidate with the actual commentary passage range, author, work, edition, translator, source location or URL, text span, and rights. A passage covering several verses is not automatically a comment about each verse. Check source context and attribution, including whether a historical commentator is quoting someone else to refute them.

Have the model select useful verbatim excerpts rather than invent quotations or mix sources. Verify exact source spans mechanically; require review for context, attribution, relevance, diversity, and suitability. Keep public-domain and licensed sources separate, with applicable attribution and share-alike obligations. Do not publish, relicense, or combine excerpts until the rights and presentation approach have been reviewed.

### D. Simple Modern Paraphrase

Using approved translations and commentary as evidence, suggest a readable, simple modern paraphrase for each verse in context. Label it clearly as a proposed paraphrase, not the existing traditional or literal translation and not a substitute for the original-language text. Record interpretive choices, uncertainty, the sources consulted, and potential differences among sources; request review for omissions, additions, doctrinal framing, and loss of meaning.

Word-for-word correspondence is not required: English words may be added for readability, and original words or morphemes may be omitted. For the words or spans represented, propose explicit links to the relevant original morpheme IDs, allowing one-to-many and many-to-many relationships. Mark genuinely added or unresolved English spans and unrepresented original material explicitly rather than inventing mappings. Review and validate the links separately from the wording.

### E. Traditional Tagging And Consistency

Double-check the existing traditional Bible's word-to-original-language tagging and consistency. Compare the current word and phrase, surrounding verse, existing alignment candidates and resolved mappings, source evidence, grammar, and applicable manual overrides. Suggest corrections or unresolved cases without treating a different rendering as an error by itself.

Handle inserted words, omissions, punctuation, multiword expressions, repeated words, ambiguous references, and one-to-many or many-to-many alignments. Keep manually reviewed decisions authoritative until a new review explicitly changes them. Evaluate proposals against a human-reviewed sample, including known difficult cases.

### F. Literal Translation Consistency

Inventory the diversity of English renderings currently used for each original lexeme or other appropriately defined unit, with all occurrences and grammatical contexts. First build an occurrence report deterministically; use the local model to propose consistent English words or word families and explain exceptions in context.

The goal is that readers can increasingly predict or reverse-engineer the original wording and grammar from the English, while keeping the result understandable and accurate. Do not assume every original form has one English equivalent: distinguish roots, lexemes, homographs, senses, morphology, idioms, and Hebrew, Aramaic, and Greek. Consider collisions where multiple originals share an English word, and use documented grammar conventions or annotations where necessary. Review global effects and exceptions before changing any rendering; compare representative verses and whole-word families, not isolated sentences alone.

## Phase 5: Pilot, Measurement, And Expansion

1. Choose 20-50 passages across Hebrew, Aramaic where relevant, and Greek; narrative, poetry, dialogue, and difficult pronoun cases; and single-verse and multi-verse commentary. Include known alignment edge cases and different versifications. Confirm usable licensed sources exist for each task.
2. Prepare a small human-reviewed evaluation set, including expected abstentions and difficult or disputed cases. Run each job independently and review a random sample, not only the most confident proposals. Keep test examples separate from prompt examples where practical.
3. Measure useful proposals, incorrect or misleading proposals, missed opportunities, unsupported claims, invalid citations or alignments, uncertainty and abstention, review time, throughput, memory, storage, and recovery after interruption. For omissions, sample cases where the model produced no suggestion. Set task-specific quality and review-capacity thresholds before scaling.
4. Test restart, retries, deduplication, logging, resource limits, and reconciliation of accepted suggestions with new upstream data. Reject or pause any job whose failure or hallucination rate creates more review work than value.
5. Expand by task and corpus slice, not all jobs over the whole Bible at once. Estimate total runtime from the pilot, retain checkpoints, and periodically review output and resource use during long runs.

## Phase 6: Future Reader Suggestions And Moderation

Later, let readers suggest improvements to translations, word mappings, paraphrases, and commentary associations from the relevant verse or word. Build on the shared permissions, references, and moderation ideas in the [Expansion Plan](Expansion-Plan-October-2026.md), after the canonical source and review workflow are stable.

A suggestion should identify the exact target and source version, proposed change, rationale and evidence; preserve the original and show a contextual diff. A moderator can accept, edit, reject, defer, or request clarification, with attribution, audit history, conflict detection, and re-review if the underlying text has changed. Define authentication, abuse and privacy protections, contributor permissions and licensing, appeals or correction, and safe rendering before accepting public submissions. Approved suggestions enter a versioned editorial queue and publication pipeline; they do not directly mutate production text.

## Decisions To Make Before Implementation

- Which exact local model and runtime, and which Mac or other machine, memory, storage, and availability constraints?
- Which source editions and commentary translations are available, and what are their actual rights and attribution requirements?
- What should our canonical source format, repository placement, versioning, and backup policy be?
- Which stable verse, word, and morpheme identifiers can survive upstream segmentation and versification changes?
- Who reviews linguistic and theological judgments, and what evidence and quality thresholds are required?
- Which workstream should be piloted first, and what level of human review is practical before expanding?