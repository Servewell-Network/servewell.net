// /my/drafts/ and /my/note-moderation/: empty frames that the notes module of the page script fills in.
import { NOTE_STYLE } from './notePage';

export function notesPage(kind: 'drafts' | 'moderation'): string {
	const title = kind === 'drafts' ? 'My Notes' : 'Notes to Review';
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script src="/js/early-theme.js"></script><title>${title} | ServeWell.Net</title><style>${NOTE_STYLE}</style></head><body>
<main data-notes-page="${kind}"><h1>${title}</h1><div data-notes-content><p role="status">Loading…</p></div></main>
<script src="/js/servewell-app-shell.js"></script></body></html>`;
}
