// The page of a note, as published at notes.servewell.net/link-text.
import { renderPassage, type PageWords } from './noteContext';
import type { NoteCopy } from './notesStore';
import { escapeHtml, NOTE_TAGS, renderNoteBody } from './noteText';

export const SITE = 'https://servewell.net';
export const NOTES_SITE = 'https://notes.servewell.net';

export const NOTE_STYLE = `
:root { color-scheme: light; --page-bg: #f4f6f9; --page-fg: #0f172a; --muted: #475467; --pane-bg: #ffffff; --pane-border: #dbe3ea; --link: #1d4ed8; --note-mark: #fde68a; }
:root[data-theme="dark"] { color-scheme: dark; --page-bg: #0b1220; --page-fg: #e5edf7; --muted: #a6b3c5; --pane-bg: #101a2a; --pane-border: #2a3b52; --link: #8ab4ff; --note-mark: #6b4f12; }
body { margin: 0; font-family: sans-serif; font-size: large; line-height: 1.6; background: var(--page-bg); color: var(--page-fg); }
a { color: var(--link); }
main { max-width: 42rem; margin: 2rem auto 4rem; padding: 0 1.25rem; }
main h1 { font-size: 1.75rem; line-height: 1.25; margin: 0 0 1rem; }
.note-context h2 { font-size: 1rem; font-weight: 600; margin: 1rem 0 .25rem; }
.note-context blockquote { margin: 0; padding: .6rem 1rem; border-left: 4px solid var(--pane-border); background: var(--pane-bg); font-family: Georgia, serif; }
.note-significant { background: var(--note-mark); border-radius: 3px; padding: 0 .15em; }
html:not(.reverent-capitals) .reverent-capital { text-transform: lowercase; }
.note-hint, .note-attribution, .note-tags, .note-legal { color: var(--muted); font-size: .9rem; }
.note-tags span { display: inline-block; margin-right: .4rem; padding: 0 .5rem; border: 1px solid var(--pane-border); border-radius: 1rem; background: var(--pane-bg); }
.note-body blockquote { margin: 1rem 0; padding-left: 1rem; border-left: 4px solid var(--pane-border); }
`;

export function renderTags(copy: Pick<NoteCopy, 'tags' | 'correction' | 'agreement'>): string {
	const labels: string[] = [...copy.tags, ...(copy.correction ? ['Correction'] : []), ...(copy.agreement ? ['Agreement'] : [])];
	return labels.length ? `<p class="note-tags">${labels.map(label => `<span>${escapeHtml(label)}</span>`).join('')}</p>` : '';
}

/** The parts of a note that its page, its draft and the moderator's view all show. */
export function renderNoteArticle(copy: NoteCopy, sources: Map<string, PageWords>, origin = ''): string {
	const attribution = copy.attribution
		? `<p class="note-attribution">Adapted from ${copy.attributionUrl ? `<a href="${escapeHtml(copy.attributionUrl)}" rel="noopener">${escapeHtml(copy.attribution)}</a>` : escapeHtml(copy.attribution)}</p>`
		: '';
	return [
		renderTags(copy),
		...copy.context.passages.map(passage => {
			const source = sources.get(passage.page);
			return source ? renderPassage(source, passage, origin) : '';
		}),
		`<p class="note-hint" data-note-hint hidden>Tap any word or words to add a note or to see links to existing notes.</p>`,
		`<article class="note-body">${renderNoteBody(copy.body, copy.words)}</article>`,
		attribution,
	].filter(Boolean).join('\n');
}

export function renderNotePage(id: string, slug: string, copy: NoteCopy, sources: Map<string, PageWords>): string {
	const title = escapeHtml(copy.linkText);
	const summary = copy.words.slice(0, 30).map(([, text]) => text).join(' ');
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | ServeWell.Net</title>
<meta name="description" content="${escapeHtml(summary)}${copy.words.length > 30 ? '…' : ''}">
<link rel="canonical" href="${NOTES_SITE}/${slug}">
<script src="${SITE}/js/early-theme.js"></script>
<style>${NOTE_STYLE}</style></head><body>
<main class="note-page" data-note-page="${escapeHtml(id)}">
<h1>${title}</h1>
${renderNoteArticle(copy, sources, SITE)}
<p class="note-legal">The text of this note is in the public domain. <a href="${SITE}/">ServeWell.Net</a></p>
</main>
<script src="${SITE}/js/servewell-app-shell.js"></script>
</body></html>`;
}
