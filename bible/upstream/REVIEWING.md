# Reviewing An Upstream Update

Every quarter, `.github/workflows/bible-upstream-update.yml` runs `npm run upstream:update`. If STEPBible-Data, the BSB or MSB tables, or the UBS dictionaries changed, it opens a pull request named "Bible upstream update YYYY-MM-DD" and emails the report, along with a retrospective of the quarter (see `docs/quarterly-review.md`). Nothing reaches the site until that pull request is merged and you deploy with `npm run pre-deploy`.

## What was already applied

Changes in places we never edited were applied automatically, e.g., transliteration fixes, bracket fixes, and words merged or split in verses we never touched. The report lists them. Spot-check them in the pull request diff. Upstream is usually right but not always (2026's "to dimish" typo is the example). To undo one, edit `bible/` on the pull request branch, or add a correction to `bible/corrections/`.

## What needs a decision

The pull request includes `bible/upstream/review/<date>.json`. Each item has a `category`:

| Category | Meaning | Usual decision |
|---|---|---|
| `conflict` | Upstream changed a value we had also edited | Usually `reject` (keep ours), unless upstream fixed something our edit missed; `edit` to combine |
| `alignment` | The English word is unchanged, but re-running the aligner linked it differently | Check the verse; `accept` only if the new link is better. The aligner is noisy (Gen 35:18 in 2026). |
| `structural` | Words were added or removed in a verse we had edited | Compare `currentRows` and `proposedRows`; `accept` replaces the verse rows and retires removed IDs |
| `verse-added`, `verse-removed`, `chapter` | Versification or chapter-level change | Needs a person; edit `bible/` by hand if needed, then `reject` to close |
| `majority` | The Majority text of a verse changed (the MSB, or our own text under it), and we had edited that verse in `majority-text.tsv` | Compare `ours` and `theirs`; `accept` replaces the verse's rows, `reject` keeps ours |
| `definition` | UBS changed part of a word's meaning that we had also edited (`rowId`, `column`), or removed the meaning (`column` is `removed`) | `accept` takes theirs, `reject` keeps ours, `edit` combines |
| `grammar` | A grammar code's expansion changed where we had edited it | Usually `accept` |

Set `decision` to `accept`, `reject`, or `edit` (with `"value": "..."`). Leave `pending` to decide later. Then:

```sh
npm run upstream:apply-review -- bible/upstream/review/<date>.json --by "<your name>"
npm run phasing && npm run test:phasing
```

Decisions are logged in `bible/upstream/history.tsv`. Items whose target changed since the review was written are left pending and marked stale.

## Files

- `last-import.json`: STEP commit, file checksums, and BSB, MSB, and UBS checksums of the last import. Only the tool writes it.
- `id-map.tsv`: upstream positional IDs that differ from our permanent IDs. Only the tool writes it.
- `retired-ids.tsv`: IDs that must never be reused.
- `reports/`: one Markdown report per run.
