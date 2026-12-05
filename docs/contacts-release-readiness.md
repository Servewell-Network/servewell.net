# Contacts release readiness

Status: not ready for production deployment. The Contacts MVP release requirements
are in [contacts-mvp.md](contacts-mvp.md); this checklist records the remaining work
identified during the local review on 2026-12-04.

## Verified locally

- Worker and inventory suites: 153 tests passed, including isolated migration and
  private-routing regression tests.
- Phasing spot checks: 19 tests passed. Typecheck and app-shell build passed.
- The signed-in menu item navigates to `/my/`; its browser regression passes.
- The complete browser suite passed 11 of 14 tests. Three Bible phrase-search
  tests failed because verse data was unavailable to the browser. The external
  word-data host did not return an `Access-Control-Allow-Origin` header for the
  local test origin. Verify the cause and rerun successfully under appropriate
  conditions before release.

## Before release

- Implement and verify the specified owner export and former-Ambassador
  read/export/delete behavior; document account deletion, backup expiry and
  exceptional privacy erasure policies.
- Implement and test the owner-only reservation and duplicate-tab behavior in the
  MVP contract, including lease expiry, stale saves and reconnect behavior.
- Add the synthetic Contacts fixture to the pre-deploy slideshow, including wide
  and narrow populated, editor, popover/reference, and empty or validation states.
  Review both viewport sizes before approving deployment.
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