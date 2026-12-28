// /api/my/notes… for the notes of the signed-in person, and /api/moderation/notes… for moderators.
import { NOTES_SITE, renderNoteArticle, renderTags } from './notePage';
import { sourcesOf, writeQueuedFiles, type NotesEnv } from './notesPublish';
import {
	contextFor, copyOf, countImportedNotes, createNote, decideLink, discardNote, listImportedNotes, listOwnLinks, listOwnNotes, listProposedLinks, listProposedNotes, NoteError, pageLoader, proposeLinks,
	publishNote, readFields, CONSENT_VERSION, readNote, rejectNote, scheduleNote, submitNote, updateNote, withdrawLink, withdrawNote, type LoadPage, type Note,
} from './notesStore';

export type NotesAuth = { userId: string; moderator: boolean };
const HOUR = 60 * 60 * 1000;
const DEFAULT_HOURS = 24;
const MAX_BODY_BYTES = 64 * 1024;

const isLocal = (url: URL) => url.hostname === 'localhost' || url.hostname === '127.0.0.1';

/** Note pages are on notes.servewell.net and use the API of servewell.net, with the reader's own session. */
function corsHeaders(request: Request): Record<string, string> {
	return request.headers.get('Origin') === NOTES_SITE
		? { 'Access-Control-Allow-Origin': NOTES_SITE, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' }
		: { Vary: 'Origin' };
}

async function readPayload(request: Request, url: URL): Promise<Record<string, unknown>> {
	// Only our own pages may change notes. A browser always sends Origin with these requests.
	const origin = request.headers.get('Origin');
	if (origin !== url.origin && origin !== NOTES_SITE) throw new NoteError('FORBIDDEN', 'This request did not come from ServeWell.Net.', 403);
	if (!(request.headers.get('Content-Type') ?? '').startsWith('application/json')) throw new NoteError('JSON_REQUIRED', 'JSON is required.', 415);
	const text = await request.text();
	if (text.length > MAX_BODY_BYTES) throw new NoteError('TOO_LARGE', 'The note is too long.', 413);
	try {
		const parsed: unknown = JSON.parse(text);
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
	} catch { /* handled below */ }
	throw new NoteError('INVALID_JSON', 'The request could not be read.');
}

const revisionOf = (payload: Record<string, unknown>) => {
	if (!Number.isInteger(payload.revision)) throw new NoteError('REVISION_REQUIRED', 'The revision of the note is required.');
	return payload.revision as number;
};

function hoursOf(value: unknown): number {
	const hours = value === undefined || value === '' ? DEFAULT_HOURS : Number(value);
	if (!Number.isFinite(hours) || hours < 0 || hours > 24 * 30) throw new NoteError('INVALID_HOURS', 'Hours must be from 0 to 720.');
	return hours;
}

const summary = (note: Note) => ({
	id: note.id, slug: note.slug, linkText: note.linkText, tags: note.tags, correction: note.correction, agreement: note.agreement, status: note.status,
	publishAfter: note.publishAfter, live: note.published !== null, revision: note.revision, updatedAt: note.updatedAt, moderationNotes: note.moderationNotes,
	words: note.context.passages.flatMap(passage => passage.significant), imported: note.authorUserId === null,
});

async function detail(note: Note, loadPage: LoadPage) {
	const article = async (copy: Note | NonNullable<Note['published']>) => renderNoteArticle(copy, await sourcesOf(copy, loadPage));
	return {
		...summary(note), body: note.body, attribution: note.attribution ?? null, html: await article(note), tagsHtml: renderTags(note),
		...(note.published && JSON.stringify(copyOf(note)) !== JSON.stringify(copyOf(note.published)) ? { publishedLinkText: note.published.linkText, publishedHtml: await article(note.published) } : {}),
	};
}

type Context = { request: Request; url: URL; db: D1Database; env: NotesEnv; auth: NotesAuth; loadPage: LoadPage; now: number };

async function submit({ db, env, auth, now }: Context, note: Note, payload: Record<string, unknown>): Promise<void> {
	if (payload.consent !== true) throw new NoteError('CONSENT_REQUIRED', 'To submit a note, contribute it to the public domain by checking the box.');
	if (!auth.moderator) return submitNote(db, note, auth.userId, now);
	const hours = hoursOf(payload.autoApproveHours);
	await submitNote(db, note, auth.userId, now, now + hours * HOUR);
	if (hours === 0) {
		await publishNote(db, (await readNote(db, note.id))!, auth.userId, now);
		await writeQueuedFiles(env);
	}
}

/** A suggested change to a published note goes to the moderators with the site's other suggestions. */
async function suggestChange({ db, auth, now }: Context, note: Note, payload: Record<string, unknown>): Promise<unknown> {
	if (payload.consent !== true) throw new NoteError('CONSENT_REQUIRED', 'To suggest a change, contribute your text to the public domain by checking the box.');
	const fields = readFields(payload);
	const comment = typeof payload.comment === 'string' ? payload.comment.trim().slice(0, 2000) : '';
	const stance = fields.correction ? 'Corrects the words it is on' : fields.agreement ? 'Agrees with the words it is on' : 'Neither corrects nor agrees';
	const description = [
		`Suggested change to the note ${NOTES_SITE}/${note.slug}`,
		`(To use it, open that page while signed in as a moderator and choose "Suggest an improvement".)`,
		'', `Link text: ${fields.linkText}`, `Tags: ${fields.tags.join(', ') || 'none'}`, stance, '', fields.body, '',
		...(comment ? [`Comment for moderators: ${comment}`, ''] : []),
		`The suggester contributed this text to the public domain (agreement ${CONSENT_VERSION}).`,
	].join('\n');
	await db.prepare(`INSERT INTO general_suggestions (id, user_id, title, description, categories, status, notify_submitter, created_at, updated_at)
		VALUES (?, ?, ?, ?, '["content"]', 'pending', 1, ?, ?)`)
		.bind(crypto.randomUUID(), auth.userId, `Change to the note "${note.published!.linkText}"`.slice(0, 200), description, now, now).run();
	return { ok: true };
}

async function handleMine(context: Context): Promise<unknown> {
	const { request, url, db, auth, loadPage, now } = context;
	const { method } = request;
	const [, id, action] = /^\/api\/my\/notes(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(url.pathname) ?? [];

	if (!id) {
		if (method === 'GET') return { moderator: auth.moderator, notes: (await listOwnNotes(db, auth.userId)).map(summary), links: await listOwnLinks(db, auth.userId) };
		if (method !== 'POST') return null;
		const payload = await readPayload(request, url);
		if (payload.submit === true && payload.consent !== true) throw new NoteError('CONSENT_REQUIRED', 'To submit a note, contribute it to the public domain by checking the box.');
		const note = await createNote(db, auth.userId, readFields(payload), await contextFor(payload.words, loadPage), now);
		if (payload.submit === true) await submit(context, note, payload);
		return { note: summary((await readNote(db, note.id))!) };
	}

	if (id === 'links') {
		if (method === 'DELETE' && action) { await readPayload(request, url); await withdrawLink(db, action, auth.userId); return { ok: true }; }
		if (method !== 'POST' || action) return null;
		const payload = await readPayload(request, url);
		const slug = typeof payload.note === 'string' ? payload.note.trim().replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/^.*\//, '') : '';
		if (!slug) throw new NoteError('NOTE_REQUIRED', 'Enter the address of the note page.');
		const links = await proposeLinks(db, slug, payload.words, loadPage, auth.userId, now);
		if (auth.moderator && hoursOf(payload.autoApproveHours) === 0) {
			for (const link of links) await decideLink(db, link, true, now);
			await writeQueuedFiles(context.env);
		}
		return { links };
	}

	const note = await readNote(db, id);
	// Any published note: its text, for a moderator to change it or for anyone signed in to suggest a change.
	if (note?.published && action === 'published' && method === 'GET') {
		const copy = note.published;
		return {
			note: { id: note.id, slug: note.slug, revision: note.revision, linkText: copy.linkText, body: copy.body, tags: copy.tags, correction: copy.correction, agreement: copy.agreement },
			// Changes of its author or a moderator's are waiting, so a moderator should review those first.
			pending: note.status !== 'published', mine: note.authorUserId === auth.userId, moderator: auth.moderator,
		};
	}
	if (note?.published && action === 'suggest' && method === 'POST') return await suggestChange(context, note, await readPayload(request, url));
	if (!note || note.authorUserId !== auth.userId) return null;
	if (method === 'GET' && !action) return { note: await detail(note, loadPage), moderator: auth.moderator };
	if (method === 'GET') return null;
	const payload = await readPayload(request, url);
	const revision = revisionOf(payload);
	if (revision !== note.revision) throw new NoteError('CHANGED', 'This note was changed in the meantime. Reload the page to see the latest version.', 409);
	if (method === 'DELETE' && !action) { await discardNote(db, note, now); return { ok: true }; }
	if (method === 'PUT' && !action) {
		// A submitted note that changes must be read again, so it goes back to its author until it is submitted again.
		const open = note.status === 'proposed' || note.status === 'scheduled';
		const updated = await updateNote(db, note, revision, readFields(payload), payload.words === undefined ? note.context : await contextFor(payload.words, loadPage), now);
		if (payload.submit === true) await submit(context, updated, payload);
		else if (open) await withdrawNote(db, updated, now);
	} else if (method === 'POST' && action === 'submit') {
		if (note.status === 'published') throw new NoteError('NOTHING_TO_SUBMIT', 'This note is already published.');
		await submit(context, note, payload);
	} else if (method === 'POST' && action === 'withdraw') await withdrawNote(db, note, now);
	else return null;
	return { note: summary((await readNote(db, id))!) };
}

async function handleModeration({ request, url, db, env, auth, loadPage, now }: Context): Promise<unknown> {
	const { method } = request;
	const path = url.pathname.slice('/api/moderation/notes'.length);
	if (method === 'GET' && path === '') {
		return { notes: (await listProposedNotes(db)).map(summary), links: await listProposedLinks(db), imported: await countImportedNotes(db) };
	}
	if (method === 'GET' && path === '/imported') return { notes: (await listImportedNotes(db)).map(summary) };
	const linkId = /^\/links\/([^/]+)$/.exec(path)?.[1];
	if (linkId && method === 'POST') {
		const payload = await readPayload(request, url);
		if (payload.decision !== 'approve' && payload.decision !== 'reject') throw new NoteError('DECISION_REQUIRED', 'Approve or reject the link.');
		await decideLink(db, linkId, payload.decision === 'approve', now);
		await writeQueuedFiles(env);
		return { ok: true };
	}
	const id = /^\/(n-[^/]+)$/.exec(path)?.[1];
	let note = id ? await readNote(db, id) : null;
	if (!note || (note.status === 'draft' && !note.published)) return null; // unsubmitted drafts are visible only to their authors
	if (method === 'GET') return { note: await detail(note, loadPage) };
	if (method !== 'POST') return null;

	const payload = await readPayload(request, url);
	const revision = revisionOf(payload);
	if (revision !== note.revision) throw new NoteError('CHANGED', 'This note was changed in the meantime. Reload the page to see the latest version.', 409);
	if (payload.decision === 'edit') {
		// A moderator changes a published note directly, whoever wrote it.
		if (!note.published) throw new NoteError('NOT_PUBLISHED', 'Only a published note can be changed here.', 409);
		if (note.status !== 'published') throw new NoteError('PENDING_CHANGES', 'This note has changes that are not published yet. Review them on the moderation page first.', 409);
		const context = payload.words === undefined ? note.context : await contextFor(payload.words, loadPage);
		note = await updateNote(db, note, revision, readFields({ ...copyOf(note), ...payload }), context, now);
		const hours = hoursOf(payload.hours ?? 0);
		if (hours > 0) await scheduleNote(db, note, auth.userId, now + hours * HOUR, now);
		else await publishNote(db, note, auth.userId, now);
	} else if (payload.decision === 'take-down' && note.published) await rejectNote(db, note, auth.userId, String(payload.reason ?? '').slice(0, 1000), true, now);
	else if (note.status !== 'proposed' && note.status !== 'scheduled') throw new NoteError('NOT_PROPOSED', 'This note is not waiting for a moderator.', 409);
	else if (payload.decision === 'reject') await rejectNote(db, note, auth.userId, String(payload.reason ?? '').slice(0, 1000), false, now);
	else if (payload.decision === 'approve') {
		if (payload.linkText !== undefined || payload.body !== undefined || payload.words !== undefined) {
			const context = payload.words === undefined ? note.context : await contextFor(payload.words, loadPage);
			note = await updateNote(db, note, revision, readFields({ ...note, ...payload }), context, now);
		}
		const hours = hoursOf(payload.hours ?? 0);
		if (hours > 0) await scheduleNote(db, note, auth.userId, now + hours * HOUR, now);
		else await publishNote(db, note, auth.userId, now);
	} else throw new NoteError('DECISION_REQUIRED', 'Approve or reject the note.');
	await writeQueuedFiles(env);
	return { note: summary((await readNote(db, note.id))!) };
}

export const isNotesApi = (pathname: string) => /^\/api\/(my|moderation)\/notes(\/|$)/.test(pathname);

export async function handleNotesApi(request: Request, env: NotesEnv, url: URL, authenticate: () => Promise<NotesAuth | null>): Promise<Response> {
	const cors = corsHeaders(request);
	const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ...cors } });
	const refuse = (code: string, message: string, status: number) => respond({ error: { code, message } }, status);
	if (request.method === 'OPTIONS') {
		return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
	}
	const db = env.AUTH_DB;
	if (!db) return refuse('UNAVAILABLE', 'Notes are not available right now.', 503);
	const moderation = url.pathname.startsWith('/api/moderation/');
	const auth = await authenticate();
	if (!auth) return refuse('UNAUTHENTICATED', 'Sign-in required', 401);
	if (moderation && !auth.moderator) return refuse('FORBIDDEN', 'Moderators only', 403);
	const context = { request, url, db, env, auth, loadPage: pageLoader(db, env.ASSETS, isLocal(url) ? '/notes-preview' : NOTES_SITE), now: Date.now() };
	try {
		const data = await (moderation ? handleModeration(context) : handleMine(context));
		return data ? respond(data) : refuse('NOT_FOUND', 'Not found', 404);
	} catch (error) {
		if (error instanceof NoteError) return refuse(error.code, error.message, error.status);
		console.error('[notes]', error);
		return refuse('UNAVAILABLE', 'Something went wrong. Please try again.', 500);
	}
}
