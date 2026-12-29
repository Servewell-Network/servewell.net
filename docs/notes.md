# Notes on Words

Anyone who is signed in can attach a note to words of the Bible, and to words of other notes. Each published note has a page of its own, such as `notes.servewell.net/how-god-loved`.

## What people see

- **On a chapter:** a thin stripe under each word that has notes, whichever interlinears are chosen. The line under the word starts with the number of notes: `2 | oven | ta.Nur`. With a note that only its author can see, it is `2 + 1`.
- **In a word's popover:** "Notes (2)" with links and tags, "Visible only to you" with one's own drafts, and Add Note.
- **Add Note:** a panel beside the chapter (below it on a phone). While it is open, tapping words adds them to the note or leaves them out.
- **On a note's page:** its heading (the link text), its tags, each passage it is about with a link to the chapter, the note, and where it was adapted from. Its words can have notes too.
- **`/my/drafts/`:** one's own notes; `/my/drafts/link-text` shows one, to change, submit, take back, or delete.
- **`/my/note-moderation/`:** for moderators, what is waiting. Imported notes are counted apart, and reviewed one at a time at `/my/note-moderation/?imported`: A approves (and publishes at once), R rejects, S skips.

## From draft to page

| Status | Meaning |
|---|---|
| `draft` | Only its author sees it. Moderators don't. |
| `proposed` | Waiting for a moderator. |
| `scheduled` | Will be published at `publish_after`, unless a moderator decides otherwise first. |
| `published` | Has a page. |
| `rejected` | Its author sees the moderator's reason, and can change and submit it again. |

A published note stays as it is while a changed copy waits: the columns of `notes` are the working copy, and `published_json` is what visitors see. Its address never changes. `note_revisions` keeps every submitted and published copy.

A moderator's own notes are published after the number of hours given in the form (24 at first; 0 publishes at once).

The notes of a word are listed by agreements minus corrections: published notes attached to the note and marked as agreeing with it or correcting it.

## How it fits together

- **Word ids.** Notes are attached to permanent ids: `Jhn3:16.t5` (our text), `Mat5:44.m1` (words only the Majority Text has), `n-….w12` (a word of a note). When a note is changed, the words that stay keep their ids (`assignWordIds`), and an id is never used again.
- **Quotations are built, not stored.** A note keeps the ids of the words it quotes, and its page is built from the chapter's own words (`public/-/_words/Jhn3.json`, written with the chapter pages). So a note can't misquote the Bible.
- **Both texts.** A note can be on Traditional words (`Jhn16:23.t9`), Literal words (an original word by its morpheme id, `Jhn16:23.07`), or both. Each text is quoted separately, with "(Literal)" in the address of the Literal one. A word also shows the notes of the words of the other text that translate the same original word. A Traditional word can translate more than one original word ("cannot" is BE ABLE and NOT); it is paired with each of them.
- **The text of a note** is a small part of Markdown: paragraphs, lists, quotations, bold, italic and links. Everything else is shown as typed (`src/notes/noteText.ts`).
- **Reading needs neither the Worker nor the database.** Publishing writes the note's page and the list of notes of each page it is linked from (`_index/Jhn3.json`) to the bucket behind `notes.servewell.net`. Files that could not be written stay in `note_publish_queue`, and the scheduled run tries again.
- **Pages of notes.servewell.net use the API of servewell.net** with the reader's session. Only that one other origin is allowed.
- **On a developer's computer**, `/notes-preview/…` shows what would be at `notes.servewell.net/…`.

| Part | Where |
|---|---|
| Database | `migrations/0002_notes.sql`, `src/notes/notesStore.ts` |
| Text, tags, word ids | `src/notes/noteText.ts` |
| Passages and quotations | `src/notes/noteContext.ts` |
| Requests | `src/notes/notesApi.ts` |
| Pages and publishing | `src/notes/notePage.ts`, `src/notes/notesPublish.ts`, `src/notes/privateNotesPage.ts` |
| In the browser | `createNotesModule.ts`, `createNotesPagesModule.ts`, `noteForm.ts`, `notesClient.ts`, `notesStyle.ts` in `src/phasingScripts/phase2To3/` |
| Tests | `test/notes-api.spec.ts`, `test/note-text.spec.ts`, `test/e2e/notes.spec.ts` |

## Importing prepared notes

`npm run notes:import -- notes.jsonl notes.sql` checks each note against the chapter's words and writes SQL. It changes nothing by itself. The notes arrive as `proposed`, so a moderator decides on each one, quickly, at `/my/note-moderation/?imported`. Importing the same list again leaves notes that are already there as they are. The format of a line is described in `scripts/import-notes.ts`.

Only use sources whose rights allow it. `attribution` is shown as "Adapted from …".

## Before the first deploy

In this order:

1. Create the bucket: `npx wrangler r2 bucket create servewell-notes`. Without it the deploy fails.
2. Connect the domain `notes.servewell.net` to the bucket, as `words.servewell.net` is connected to its own.
3. Allow `https://servewell.net` to read the bucket: a CORS rule for `GET`, as in `scripts/r2-cors.json`.
4. Back up the database, then apply the migration: `npx wrangler d1 migrations apply servewell-auth --remote`.
5. Deploy. Then add one note, approve it, and look at its page.

Until the migration is applied, the scheduled run skips notes and the rest of the site works as before.

## Decided

- `notes.servewell.net` and `/my/drafts/`, as in the Bible Plan, rather than the names in [Comment Pages and URL Design](comment-pages-url-design.md).
- The public-domain box is unchecked at first, as the [Expansion Plan](Expansion-Plan-October-2026.md) asks.
- Anyone signed in may submit notes. A moderator's own notes wait 24 hours unless the moderator changes that.

## Not decided yet

- The final wording of the agreement, and its legal review (`CONSENT_VERSION` in `notesStore.ts`).
- Email to moderators when a note is submitted, and to authors when one is decided.
