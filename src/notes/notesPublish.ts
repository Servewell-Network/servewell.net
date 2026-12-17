// Writes notes and the lists of notes on each page to the bucket behind notes.servewell.net, so that reading them
// takes neither the Worker nor the database.
import type { PageWords } from './noteContext';
import { NOTES_SITE, renderNotePage, SITE } from './notePage';
import { pageIndex, pageLoader, publishNote, readNote, type NoteCopy } from './notesStore';

export type NotesEnv = { AUTH_DB?: D1Database; ASSETS: Fetcher; NOTES_BUCKET?: R2Bucket };
const MAX_ATTEMPTS = 10;

export async function sourcesOf(copy: NoteCopy, loadPage: (page: string) => Promise<PageWords | null>): Promise<Map<string, PageWords>> {
	const sources = new Map<string, PageWords>();
	for (const { page } of copy.context.passages) {
		const source = await loadPage(page);
		if (source) sources.set(page, source);
	}
	return sources;
}

async function writeItem(db: D1Database, bucket: R2Bucket, env: NotesEnv, item: string): Promise<void> {
	const [kind, key] = [item.slice(0, item.indexOf(':')), item.slice(item.indexOf(':') + 1)];
	if (kind === 'index') {
		await bucket.put(`_index/${key}.json`, JSON.stringify({ page: key, notes: await pageIndex(db, key) }),
			{ httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'public, max-age=60' } });
		return;
	}
	const note = await readNote(db, key);
	if (!note) return;
	if (!note.published) { await bucket.delete(note.slug); return; }
	const sources = await sourcesOf(note.published, pageLoader(db, env.ASSETS, NOTES_SITE));
	// Keep the page that is there rather than publish one without its quotation.
	if (sources.size < new Set(note.published.context.passages.map(passage => passage.page)).size) throw new Error('a quoted page could not be read');
	await bucket.put(note.slug, renderNotePage(note.id, note.slug, note.published, sources),
		{ httpMetadata: { contentType: 'text/html; charset=utf-8', cacheControl: 'public, max-age=300' } });
}

/** Work through the files that are waiting to be written. What fails stays in the queue for the next run. */
export async function writeQueuedFiles(env: NotesEnv, limit = 40): Promise<{ written: number; failed: number }> {
	const result = { written: 0, failed: 0 };
	const { AUTH_DB: db, NOTES_BUCKET: bucket } = env;
	if (!db || !bucket) return result;
	const rows = await db.prepare('SELECT item, queued_at FROM note_publish_queue WHERE attempts < ? ORDER BY attempts, queued_at LIMIT ?')
		.bind(MAX_ATTEMPTS, limit).all<{ item: string; queued_at: number }>();
	for (const { item, queued_at } of rows.results) {
		try {
			await writeItem(db, bucket, env, item);
			// If it was queued again in the meantime, queued_at differs and it stays.
			await db.prepare('DELETE FROM note_publish_queue WHERE item = ? AND queued_at = ?').bind(item, queued_at).run();
			result.written += 1;
		} catch (error) {
			console.error(`[notes] could not write ${item}:`, error);
			await db.prepare('UPDATE note_publish_queue SET attempts = attempts + 1 WHERE item = ?').bind(item).run();
			result.failed += 1;
		}
	}
	return result;
}

/** Every five minutes: publish the notes whose waiting time is over, then write what is queued. */
export async function runNotesSchedule(env: NotesEnv, now: number): Promise<void> {
	const db = env.AUTH_DB;
	if (!db) return;
	if (!await db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'note_publish_queue'`).first()) return; // before the migration
	const due = await db.prepare(`SELECT id FROM notes WHERE status = 'scheduled' AND publish_after <= ? ORDER BY publish_after LIMIT 20`).bind(now).all<{ id: string }>();
	for (const { id } of due.results) {
		try {
			const note = await readNote(db, id);
			if (note?.status === 'scheduled') await publishNote(db, note, null, now);
		} catch (error) {
			console.error(`[notes] could not publish ${id}:`, error);
		}
	}
	await writeQueuedFiles(env);
}

/** On a developer's computer there is no notes.servewell.net, so /notes-preview/ shows what would be there. */
export async function previewNotes(env: NotesEnv, url: URL): Promise<Response> {
	const key = decodeURIComponent(url.pathname.slice('/notes-preview/'.length));
	const object = await env.NOTES_BUCKET?.get(key);
	if (!object) return new Response('Not found', { status: 404 });
	const type = object.httpMetadata?.contentType ?? 'application/octet-stream';
	const body = type.startsWith('text/html')
		? (await object.text()).replaceAll(`${NOTES_SITE}/`, '/notes-preview/').replaceAll(`${SITE}/`, '/')
		: object.body;
	return new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
}
