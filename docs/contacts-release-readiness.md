# Contacts release readiness

Status: not ready for production deployment. The Contacts MVP release requirements
are in [contacts-mvp.md](contacts-mvp.md); this checklist records the remaining work
identified during the local review on 2026-12-04.

## Verified locally

- Owner CSV export includes active and trashed contacts, saved Trash group and
  Friend relationships, and private popover notes. Export remains available
  after Ambassador access is removed; signed-out and ownerless requests are
  denied. Formula-like cells are prefixed with an apostrophe to reduce spreadsheet
  formula injection; this changes the exported text and is not guaranteed to be
  safe in every spreadsheet application.
- CSV export is not a restore format: the importer rejects the Status, Friends,
  and Popover Notes columns and cannot restore Trash, relationships, note privacy,
  or stable IDs. Do not treat it as a lossless backup or strip apostrophes from
  imported values automatically. Database recovery remains a separate gate.
- Owner-scoped reservations support acquire, heartbeat, expiry and release.
  Contact-field and group-membership saves check the lease and contact revision
  atomically; simultaneous saves and rejected group changes are covered locally.
  Friend changes, group registry changes, and Trash/restore reject changes to
  reserved affected contacts and advance their revisions. A browser test covers
  duplicate tabs, an inactivity warning and draft recovery. A local Worker test
  covers linking, trashing and restoring a contact with 100 Friends.
- The complete browser suite passed all 16 tests locally, including the three
  phrase-search tests previously blocked by unavailable verse data.
- The pre-deploy slideshow includes wide and narrow read-only populated, popover,
  and empty Contacts sample slides. It reports an error when the authenticated
  sample is not available. The editor state is not yet included.
- Worker and inventory suites: 164 tests passed, including isolated migration and
  private-routing regression tests.
- Phasing spot checks: 19 tests passed. Typecheck and app-shell build passed.
- The signed-in menu item navigates to `/my/`; its browser regression passes.

## Before release

- Verify CSV handling in supported spreadsheet applications and all former-Ambassador
  read/export/delete behavior; document account deletion, backup expiry and
  exceptional privacy erasure policies.
- Review reservation and revision handling against the complete contract and
  verify it under production-like D1 limits. Verify reconnect, activity renewal,
  expiry, draft preservation and same-user messaging across tabs and devices;
  implement committed-update push or its specified fallback. Friend changes use
  list revisions and reject active leases rather than acquiring a contact lease.
- Add a synthetic editor state to the pre-deploy slideshow, and include a
  reference in the popover review. The existing
  authenticated preview is read-only and does not provide editor states.
  Review all states at both viewport sizes before approving deployment.
- Measure representative snapshot transfer/rendering, note-block parse time and
  D1 rows read/written; verify indexes for the specified access patterns.
- Test the migration on an isolated database copy, export a pre-migration backup,
  rehearse restore in a non-production environment, and record the recovery steps
  and elapsed time. The existing migration tests do not replace this rehearsal.
- Rerun the complete browser suite and full pre-deploy checks after fixes. Review
  the changes and commit them only when authorized.

## Deployment precautions

No production migration or deployment was performed during this review. The
`pre-deploy` script can create commits, deploy the Worker and sync word pages to
R2 after its prompts; `--yes` automatically approves those actions. Do not use
automatic approval while release gates remain open. After the gates are complete,
coordinate the production migration and deployment, then check private routing,
authorization, Contacts workflows, public chapter pages and D1 usage.