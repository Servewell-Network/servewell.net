# Legacy note reference index repair

Standalone note bodies created before reference indexing may contain references
missing from `contact_note_refs`. The authenticated owner must run this workflow
for each affected Contacts list; deploying the code alone does not backfill any
list. No database migration or GET request performs this repair.

1. First validate the change on a non-production environment. Make sure a
   recoverable database backup is available before any production operation.
   This change does not itself deploy or run the repair.
2. Sign in as the list owner on the target site's own origin. Open the browser
   developer console and paste and run the complete, locally reviewed contents of
   `scripts/backfill-contact-note-references.js`. Do not paste code from an
   untrusted source or share session cookies or note contents.
3. Wait for `Contact reference index checked for N contacts.` A rate-limited
   request waits and retries. The script stops on other errors; rerunning is safe.
   If edits keep occurring, stop editing and rerun. Keep the tab open until it
   finishes. No note bodies or IDs are logged by the script.
4. Repeat for each owner. A successful pass covers active contacts and contacts
   in Trash at one unchanged list revision. In the non-production rehearsal,
   compare representative `contact_note_refs` rows with their source note bodies
   and repeat the focused tests before release. Contacts changed afterward are
   maintained by the normal note/contact mutation paths.

Each POST reconciles one source contact atomically, retaining references to
owned active, trashed, and retired IDs, ignoring unknown or cross-owner IDs, and
removing stale index entries. It includes both Other Notes and all owner-authored
standalone notes, including private notes. It does not modify note contents,
timestamps, contact revisions, or list revisions. A concurrent mutation makes
the repair stale and the script restarts its scan. An interrupted pass is safe
to rerun. The operation assumes all ordinary writers advance the list revision
as the current application does; out-of-band database writes must be stopped.

This uses existing snapshot and Trash APIs, so their response-size and query
limits apply. A failed or interrupted pass is not proof of completeness. The
workflow is owner-by-owner, not a global administrator backfill; lists whose
owners cannot sign in require a separately designed, reviewed operational path.