# Issues Found In Our Sources

Mistakes we found in upstream files, so they can be reported to the publisher and so we know why our text differs. Checked against the copy named in each section. Fixes are made in `bible/`; `npm run upstream:update` keeps them and only asks about a fix if the publisher later changes the same cell to something else.

## Berean: `bsb_tables.tsv` (fetched 2026-12-14)

Not reported yet.

### Broken italics in footnotes

| Verse | In the file | Should be | Ours |
|---|---|---|---|
| 1 Chronicles 6:27 | `other names for Elihu</i>` | `other names for <i>Elihu</i>` | fixed |
| 1 Chronicles 6:34 | `other names for Elihu</i>` | `other names for <i>Elihu</i>` | fixed |
| 1 Chronicles 7:28 | `another name for </i>Gaza</i>` | `another name for <i>Gaza</i>` | fixed |
