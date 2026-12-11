# Contacts release readiness

Status: not ready for production deployment. The Contacts MVP release requirements
are in [contacts-mvp.md](contacts-mvp.md); this checklist records the remaining work
identified during the local review on 2026-12-04 and updated on 2026-12-07.
Release fixes are uncommitted and require final review and full pre-deploy
validation. Historical test results below do not prove the latest code is ready.

## Verified locally

- The existing-contact editor displays legacy Other Notes and individual notes
  together as separate textareas with `Private` checkboxes, removal, and `Add
  new note`. Saving sends changes to the author's notes with the
  contact fields under the per-contact lease and revision. A nonempty legacy
  value starts as a non-private row and is cleared from the legacy field on a
  successful save; its submitted row becomes an individual note unless removed.
  The create/API and CSV import paths can still write legacy Other Notes. No
  database migration for this conversion has been deployed.
- Individual notes allow up to 20,000 Unicode code points each, subject to the
  complete request's byte limit. Reference tokens are validated and indexed
  across legacy Other Notes and individual notes. Private notes appear together
  under one initially collapsed `Private notes` disclosure and remain searchable
  by their author. Sharing is not implemented: before it ships, enforce and test
  author-only access to private notes even for authorized contact viewers.
- Standalone note APIs remain available; their writes use the list revision,
  reject an active contact lease, and advance the contact revision. They are
  distinct from the unified editor's lease-protected contact save.
- Owner CSV export includes active and trashed contacts, saved Trash group and
  Friend relationships, and private popover notes. Export remains available
  after Ambassador access is removed; signed-out and ownerless requests are
  denied. Formula-like cells are prefixed with an apostrophe to reduce spreadsheet
  formula injection; this changes the exported text and is not guaranteed to be
  safe in every spreadsheet application.
- CSV export retains separate `Other Notes` and `Popover Notes` columns. It joins
  individual note bodies with newlines without privacy flags or unambiguous note
  boundaries, so lazy conversion can change which column contains the text. It
  is not a restore format: the importer rejects the Status, Friends, and Popover
  Notes columns and cannot restore Trash, relationships, note privacy, note
  boundaries, or stable IDs. Do not treat it as a lossless backup or strip
  apostrophes from imported values automatically. Database recovery remains a
  separate gate.
- Owner-scoped reservations support acquire, heartbeat, expiry and release.
  Contact-field and group-membership saves check the lease and contact revision
  atomically; simultaneous saves and rejected group changes are covered locally.
  Friend changes, group registry changes, and Trash/restore reject changes to
  reserved affected contacts and advance their revisions. A browser test covers
  duplicate tabs, an inactivity warning and draft recovery. A local Worker test
  covers linking, trashing and restoring a contact with 100 Friends.
- Three phrase-search tests passed with offline data. The live phrase-search
  failure remains unresolved; the offline result does not verify the live path.
- The shortened pre-deploy slideshow includes wide and narrow synthetic populated
  Contacts and popovers, a wide reference, a narrow editor, and a wide empty
  state. It reports an error when the
  authenticated sample is unavailable. The synthetic editor does not save or
  send requests to Contacts APIs; browser coverage verifies this isolation.
- The user confirms that visual review of the synthetic Contacts slideshow is
  complete at both viewport sizes.
- Historically, Worker and inventory suites passed 165 tests, including isolated
  migration and private-routing regression tests. Phasing spot checks passed 19
  tests, and typecheck and the app-shell build passed. Rerun relevant tests and
  checks against the final code.
- The signed-in menu item navigates to `/my/`; its browser regression passes.
- On 2026-12-07 UTC, an isolated remote D1 database named
  `servewell-auth-rehearsal` was initialized with a synthetic user and an
  `auth_users` table matching the production table definition. The Contacts
  migration applied all 18 statements; a synthetic list and contact were inserted
  and `PRAGMA foreign_key_check` returned no violations. A pre-migration SQL
  export was saved to `/tmp/servewell-auth-rehearsal-synthetic-20261207.sql`.
  D1 Time Travel then restored the rehearsal database to its pre-migration
  bookmark: the synthetic user remained and the Contacts tables were absent.
  This used only the relevant auth table, not a full production-schema copy;
  the elapsed command time included the confirmation wait, so actual restore
  duration was not measured. The temporary export is not a production backup.
- A second rehearsal used isolated remote database ID
  `ff57062f-3acc-4098-9ed2-f3733f6f3b02` and imported the production schema
  only, with no production records. Before migration, all ten application table
  names and nine named index names matched production; the synthetic user was
  retained. A fresh synthetic pre-migration SQL export and Time Travel bookmark
  were captured. The Contacts migration applied all 18 statements; the expected
  tables and user were present and `PRAGMA foreign_key_check` was clear. After
  restoring to the new bookmark, the original application table and index names
  and synthetic user were present, Contacts tables were absent, and the foreign
  key check was clear. The restore request took 1,548.387 ms, and the baseline
  was verified at 13.431 s; neither is an exact server-side restore duration.
  This checks schema compatibility and synthetic data, not a copy of production
  records. No production action was taken.

## Current issues and measurements

- Local changes cover lazy popovers, D1 parameter limits for imports and Trash,
  former-Ambassador reservation release, reconnect checks, and account-bound
  mutations and exports. The standard inventory includes the new boundary tests.
  Review and rerun full checks before release.
- Contacts mutation and export requests now require the expected owner and list
  headers. Old open Contacts tabs and API clients without these headers cannot
  save or export; users must reload or update clients after deployment. Drafts
  held in an old tab must be preserved before reloading.
- In a local synthetic 1,000-contact test, the initial page had 3,000 DOM nodes;
  opening one popover raised this to 4,222. Opened popovers still accumulate.
  Real D1 billing counters were not measured, and local D1 internal errors remain
  unexplained.
- The user reports no previous production Contacts notes. A backfill is unnecessary
  for the first launch provided that absence is verified before migration; if it
  is not verified, reassess the backfill requirement before proceeding.

## Before release

- Rerun focused unified-notes tests for full replacement, legacy conversion,
  Unicode code-point limits, references across notes, lease/revision conflicts,
  private disclosure/search, authorization, and CSV limitations. Verify the
  full-request byte limit with multiple large notes. Do not deploy sharing until
  private notes are enforced author-only for all shared access paths.
- Verify CSV handling in supported spreadsheet applications and all former-Ambassador
  read/export/delete behavior; document account deletion, backup expiry and
  exceptional privacy erasure policies.
- Review reservation and revision handling against the complete contract and
  verify it under production-like D1 limits. Verify reconnect, activity renewal,
  expiry, draft preservation and same-user messaging across tabs and devices;
  implement committed-update push or its specified fallback. Friend changes use
  list revisions and reject active leases rather than acquiring a contact lease.
- Review and validate the lazy-popover, 100-parameter import/Trash, former
  Ambassador reservation, and account-binding changes. Investigate the accumulating popovers and local
  D1 internal errors, and resolve or explicitly disposition the live phrase-search
  failure before release.
- Measure representative snapshot transfer/rendering, note-block parse time and
  actual D1 billed rows read/written; verify indexes for the specified access
  patterns.
- Verify that there are no existing production Contacts notes before deciding
  that first-launch backfill is unnecessary.
- Assess whether the observed non-production recovery timings meet the recovery
  objective, accounting for the lack of an exact server-side duration. Before
  production migration, separately export and secure a production backup and
  capture its Time Travel bookmark. Do not copy production personal data into
  the rehearsal database without an approved handling plan.
- Rerun the complete browser suite and full pre-deploy checks after fixes. Review
  the changes and commit them only when authorized.

## Deployment precautions

No production migration or deployment was performed during this review. The
`pre-deploy` script can create commits, deploy the Worker and sync word pages to
R2 after its prompts; `--yes` automatically approves those actions. Do not use
automatic approval while release gates remain open. After the gates are complete,
coordinate the production migration and deployment, then check private routing,
authorization, Contacts workflows, public chapter pages and D1 usage.

## Rehearsal Recovery

The synthetic rehearsal used `npx wrangler d1 time-travel info
servewell-auth-rehearsal --json` to record a bookmark before migration, then
`npx wrangler d1 time-travel restore servewell-auth-rehearsal --bookmark
<pre-migration-bookmark>` and confirmed the target database at the prompt.
After restoration, a read-only query verified the synthetic user and absence of
Contacts tables. Time Travel restores the entire target database and cancels
in-flight operations; always verify the database name and ID before confirming.
Bookmarks have limited retention, and a production rollback requires a fresh
production bookmark and separately secured backup, not the rehearsal bookmark.