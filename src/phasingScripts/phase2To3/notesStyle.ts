const STYLE_ID = 'notes-style';

export function ensureNotesStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.note-word { cursor: pointer; border-radius: 2px; }
.note-word:hover { background: rgba(217, 119, 6, .15); }
.note-word[data-notes]::after { content: attr(data-notes); margin-left: .15em; font-size: .6em; vertical-align: super; color: var(--muted, #475467); }
/* On a note's page, under the public-domain line */
.note-suggest { margin: .25rem 0 1rem; padding: .35rem .8rem; border: 1px solid var(--pane-border, #dbe3ea); border-radius: .4rem; background: var(--pane-bg, #fff); color: inherit; font: inherit; cursor: pointer; }
/* No numbers in the quotation of the Bible at the top of a note's page */
.note-context .note-word[data-notes]::after { content: none; }
.word-note-count { font-weight: 600; }
.word-note-count .own { opacity: .6; font-weight: 400; }
.word-token.note-chosen-word, .note-word.note-chosen-word { background: #fbbf24; color: #1f2937; }
.note-popover-section { margin-top: .6rem; padding-top: .5rem; border-top: 1px solid var(--pane-border, #dbe3ea); }
.note-popover-section ul { margin: .3rem 0; padding-left: 1.2rem; }
.note-popover-section summary { cursor: pointer; font-weight: 600; }
.note-popover-section a { color: var(--link, #1d4ed8); }
.note-link-tags, .note-own-heading { color: var(--muted, #475467); font-size: .85em; }
.note-own-heading { margin: .9rem 0 0; }
.note-word-popover { width: min(26rem, 92vw); box-sizing: border-box; padding: .7rem .9rem; border: 1px solid var(--pane-border, #dbe3ea); border-radius: .6rem; background: var(--pane-bg, #fff); color: inherit; font-size: 1rem; }
.note-popover-section button, .note-panel button, .notes-actions button { font: inherit; cursor: pointer; padding: .35rem .8rem; border: 1px solid var(--pane-border, #94a3b8); border-radius: .35rem; background: var(--pane-bg, #fff); color: inherit; }
.note-panel button.note-primary, .notes-actions button.note-primary { background: #1d4ed8; border-color: #1d4ed8; color: #fff; justify-self: start; }
.note-panel { position: fixed; z-index: 54; right: 0; bottom: 0; left: 0; height: 55vh; overflow: auto; box-sizing: border-box; padding: .75rem 1rem 2rem; background: var(--pane-bg, #fff); color: var(--page-fg, inherit); border-top: 2px solid #d97706; box-shadow: 0 -8px 24px rgba(15, 23, 42, .25); font-size: 1rem; line-height: 1.45; }
.note-panel-open body { padding-bottom: 55vh; }
.note-panel-head { display: flex; justify-content: space-between; align-items: center; }
.note-chosen { margin: .5rem 0 0; font-weight: 600; }
.note-panel-hint, .note-form small { color: var(--muted, #475467); font-size: .85rem; }
.note-panel-hint { margin: .2rem 0 .8rem; }
.note-form, .note-new-fields { display: grid; gap: .8rem; }
.note-form [hidden], .note-form[hidden] { display: none; }
.note-field { display: grid; gap: .25rem; }
.note-field-label, .note-tag-choices legend { font-weight: 600; }
.note-form input[type="text"], .note-form input[type="number"], .note-form textarea { font: inherit; min-width: 0; box-sizing: border-box; padding: .45rem; border: 1px solid var(--pane-border, #94a3b8); border-radius: .3rem; background: var(--page-bg, #fff); color: inherit; }
.note-form input[type="number"] { width: 5rem; }
.note-check { display: flex; gap: .5rem; align-items: baseline; }
.note-tag-choices { display: flex; flex-wrap: wrap; gap: .3rem 1rem; margin: 0; border: 1px solid var(--pane-border, #dbe3ea); border-radius: .35rem; }
.note-stance-choices { margin: 0; padding: 0; border: 0; }
.note-form-status { margin: 0; min-height: 1.4em; }
.notes-list { list-style: none; padding: 0; display: grid; gap: .6rem; }
.notes-list li, .notes-review { padding: .7rem .9rem; border: 1px solid var(--pane-border, #dbe3ea); border-radius: .4rem; background: var(--pane-bg, #fff); }
.notes-state { color: var(--muted, #475467); font-size: .9rem; margin: .2rem 0 0; }
.notes-actions { display: flex; flex-wrap: wrap; gap: .6rem; align-items: center; margin: 1rem 0; }
.notes-actions input { font: inherit; width: 5rem; padding: .3rem; }
@media (min-width: 56rem) {
  .note-panel { top: 0; left: auto; width: 26rem; height: auto; padding-top: 4.2rem; border-top: 0; border-left: 2px solid #d97706; }
  .note-panel-open body { padding-bottom: 0; padding-right: 26rem; }
}
`;
  document.head.appendChild(style);
}
