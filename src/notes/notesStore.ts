// Notes in the database. See docs/notes.md and migrations/0002_notes.sql.
import { chapterPageWords, isLiteralWord, isNotePage, MAX_PASSAGES, MAX_SIGNIFICANT, pageOfWord, passageAround, type NoteContext, type PageWords } from './noteContext';
import { assignWordIds, bodyWords, cleanTags, MAX_BODY, MAX_LINK_TEXT, slugify, type NoteTag, type Word } from './noteText';

export type NoteStatus = 'draft' | 'proposed' | 'scheduled' | 'published' | 'rejected';
/** What visitors see of a note, and what a moderator approves. */
export type NoteCopy = {
	linkText: string;
	body: string;
	words: Word[];
	context: NoteContext;
	tags: NoteTag[];
	correction: boolean;
	agreement: boolean;
	attribution?: string;
	attributionUrl?: string;
};
export type Note = NoteCopy & {
	id: string;
	slug: string;
	authorUserId: string | null;
	status: NoteStatus;
	revision: number;
	publishAfter: number | null;
	published: NoteCopy | null;
	publishedAt: number | null;
	moderationNotes: string | null;
	updatedAt: number;
	nextWord: number;
};
export type NoteFields = { linkText: string; body: string; tags: NoteTag[]; correction: boolean; agreement: boolean };
export type LoadPage = (page: string) => Promise<PageWords | null>;

export class NoteError extends Error {
	constructor(readonly code: string, message: string, readonly status = 400) { super(message); }
}

export const CONSENT_VERSION = 'public-domain-1';
const MAX_UNPUBLISHED = 200;

type NoteRow = {
	id: string; slug: string; author_user_id: string | null; link_text: string; body: string; words_json: string; next_word: number;
	context_json: string; tags_json: string; is_correction: number; is_agreement: number; attribution: string | null; attribution_url: string | null;
	status: NoteStatus; publish_after: number | null; revision: number; published_json: string | null; published_at: number | null;
	moderation_notes: string | null; updated_at: number;
};

function fromRow(row: NoteRow): Note {
	return {
		id: row.id, slug: row.slug, authorUserId: row.author_user_id, linkText: row.link_text, body: row.body,
		words: JSON.parse(row.words_json), nextWord: row.next_word, context: JSON.parse(row.context_json), tags: JSON.parse(row.tags_json),
		correction: row.is_correction === 1, agreement: row.is_agreement === 1,
		...(row.attribution ? { attribution: row.attribution } : {}), ...(row.attribution_url ? { attributionUrl: row.attribution_url } : {}),
		status: row.status, publishAfter: row.publish_after, revision: row.revision,
		published: row.published_json ? JSON.parse(row.published_json) : null, publishedAt: row.published_at,
		moderationNotes: row.moderation_notes, updatedAt: row.updated_at,
	};
}

export function copyOf({ linkText, body, words, context, tags, correction, agreement, attribution, attributionUrl }: NoteCopy): NoteCopy {
	return { linkText, body, words, context, tags, correction, agreement, ...(attribution ? { attribution } : {}), ...(attributionUrl ? { attributionUrl } : {}) };
}

const newId = (prefix: string) => `${prefix}${[...crypto.getRandomValues(new Uint8Array(12))].map(byte => (byte % 36).toString(36)).join('')}`;

export function readFields(payload: Record<string, unknown>): NoteFields {
	const linkText = typeof payload.linkText === 'string' ? payload.linkText.replace(/\s+/g, ' ').trim() : '';
	const body = typeof payload.body === 'string' ? payload.body.replace(/\r\n?/g, '\n').trim() : '';
	if (!linkText) throw new NoteError('LINK_TEXT_REQUIRED', 'Link text is required.');
	if (linkText.length > MAX_LINK_TEXT) throw new NoteError('LINK_TEXT_TOO_LONG', `Link text can be at most ${MAX_LINK_TEXT} characters.`);
	if (!body || !bodyWords(body).length) throw new NoteError('BODY_REQUIRED', 'The note is empty.');
	if (body.length > MAX_BODY) throw new NoteError('BODY_TOO_LONG', `A note can be at most ${MAX_BODY.toLocaleString('en-US')} characters.`);
	return { linkText, body, tags: cleanTags(payload.tags), correction: payload.correction === true, agreement: payload.agreement === true };
}

/** Chapters come from the site's own files, notes from the database. */
export function pageLoader(db: D1Database, assets: Fetcher, notesOrigin: string): LoadPage {
	const loaded = new Map<string, Promise<PageWords | null>>();
	const load: LoadPage = async page => {
		if (isNotePage(page)) {
			const row = await db.prepare('SELECT slug, published_json FROM notes WHERE id = ? AND published_json IS NOT NULL').bind(page).first<{ slug: string; published_json: string }>();
			if (!row) return null;
			const copy = JSON.parse(row.published_json) as NoteCopy;
			return { page, label: copy.linkText, url: `${notesOrigin}/${row.slug}`, words: copy.words.map(([id, text]) => ({ id, text })) };
		}
		if (!/^[1-3]?[A-Z][A-Za-z]{1,2}\d{1,3}$/.test(page)) return null;
		const response = await assets.fetch(`https://servewell.net/-/_words/${page}.json`);
		if (!response.ok) { await response.body?.cancel(); return null; }
		return chapterPageWords(page, await response.json());
	};
	return page => {
		if (!loaded.has(page)) loaded.set(page, load(page));
		return loaded.get(page)!;
	};
}

/** Word ids from a request, by page, in the order the pages were first chosen. */
export function wordsByPage(value: unknown): Map<string, string[]> {
	const ids = Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length < 60 && /^[\w:-]+\.(?:[a-z]?\d+)$/.test(id)))] : [];
	if (!ids.length) throw new NoteError('WORDS_REQUIRED', 'Choose at least one word for the note.');
	if (ids.length > MAX_SIGNIFICANT) throw new NoteError('TOO_MANY_WORDS', `A note can be linked from at most ${MAX_SIGNIFICANT} words at once.`);
	const pages = new Map<string, string[]>();
	for (const id of ids) pages.set(pageOfWord(id), [...(pages.get(pageOfWord(id)) ?? []), id]);
	if (pages.size > MAX_PASSAGES) throw new NoteError('TOO_MANY_PAGES', `A note can be linked from at most ${MAX_PASSAGES} chapters or notes at once.`);
	return pages;
}

export async function contextFor(chosen: unknown, loadPage: LoadPage): Promise<NoteContext> {
	// The Traditional and the Literal words of a chapter are quoted separately, each from its own text.
	const passages = await Promise.all([...wordsByPage(chosen)].map(async ([page, ids]) => {
		const source = await loadPage(page);
		return [false, true].flatMap(literal => {
			const side = ids.filter(id => isLiteralWord(id) === literal);
			if (!side.length) return [];
			const passage = source && passageAround(source, side, literal);
			if (!passage || passage.significant.length !== side.length) throw new NoteError('UNKNOWN_WORD', 'Some of the chosen words are no longer on the page. Reload it and choose them again.', 409);
			return [passage];
		});
	}));
	return { passages: passages.flat() };
}

export async function readNote(db: D1Database, id: string): Promise<Note | null> {
	const row = await db.prepare('SELECT * FROM notes WHERE id = ?').bind(id).first<NoteRow>();
	return row && fromRow(row);
}

export async function readNoteBySlug(db: D1Database, slug: string): Promise<Note | null> {
	// Addresses keep their capitals, but two that differ only in capitals are the same address.
	const row = await db.prepare('SELECT * FROM notes WHERE lower(slug) = lower(?)').bind(slug).first<NoteRow>();
	return row && fromRow(row);
}

export async function freeSlug(db: D1Database, linkText: string, ownId = ''): Promise<string> {
	const wanted = slugify(linkText);
	for (let number = 1; number <= 30; number += 1) {
		const slug = number === 1 ? wanted : `${wanted}-${number}`;
		if (!await db.prepare('SELECT 1 FROM notes WHERE lower(slug) = lower(?) AND id <> ?').bind(slug, ownId).first()) return slug;
	}
	return `${wanted}-${newId('')}`;
}

/** Any change to a note takes its current revision, so that two people can't overwrite each other's work. */
function requireChange(result: D1Result): void {
	if (!result.meta.changes) throw new NoteError('CHANGED', 'This note was changed in the meantime. Reload the page to see the latest version.', 409);
}

export async function createNote(db: D1Database, userId: string, fields: NoteFields, context: NoteContext, now: number): Promise<Note> {
	const count = await db.prepare('SELECT COUNT(*) AS total FROM notes WHERE author_user_id = ? AND published_json IS NULL').bind(userId).first<{ total: number }>();
	if ((count?.total ?? 0) >= MAX_UNPUBLISHED) throw new NoteError('TOO_MANY_DRAFTS', `You have ${MAX_UNPUBLISHED} unpublished notes. Delete some first.`, 429);
	const id = newId('n-');
	const { words, nextWord } = assignWordIds(id, [], bodyWords(fields.body), 1);
	await db.prepare(`INSERT INTO notes (id, slug, author_user_id, link_text, body, words_json, next_word, context_json, tags_json, is_correction, is_agreement, status, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`)
		.bind(id, await freeSlug(db, fields.linkText), userId, fields.linkText, fields.body, JSON.stringify(words), nextWord, JSON.stringify(context),
			JSON.stringify(fields.tags), Number(fields.correction), Number(fields.agreement), now, now).run();
	return (await readNote(db, id))!;
}

export async function updateNote(db: D1Database, note: Note, revision: number, fields: NoteFields, context: NoteContext, now: number): Promise<Note> {
	const { words, nextWord } = assignWordIds(note.id, note.words, bodyWords(fields.body), note.nextWord);
	// The address of a published note never changes.
	const slug = note.published || fields.linkText === note.linkText ? note.slug : await freeSlug(db, fields.linkText, note.id);
	requireChange(await db.prepare(`UPDATE notes SET slug = ?, link_text = ?, body = ?, words_json = ?, next_word = ?, context_json = ?, tags_json = ?,
		is_correction = ?, is_agreement = ?, status = CASE WHEN status IN ('published', 'rejected') THEN 'draft' ELSE status END, revision = revision + 1, updated_at = ?
		WHERE id = ? AND revision = ?`)
		.bind(slug, fields.linkText, fields.body, JSON.stringify(words), nextWord, JSON.stringify(context), JSON.stringify(fields.tags),
			Number(fields.correction), Number(fields.agreement), now, note.id, revision).run());
	return (await readNote(db, note.id))!;
}

const logRevision = (db: D1Database, note: Note, editor: string | null, action: string, now: number) => db.prepare(
	'INSERT OR REPLACE INTO note_revisions (note_id, revision, editor_user_id, action, copy_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
	.bind(note.id, note.revision, editor, action, JSON.stringify(copyOf(note)), now);

export async function submitNote(db: D1Database, note: Note, userId: string, now: number, publishAfter?: number): Promise<void> {
	const [result] = await db.batch([
		db.prepare(`UPDATE notes SET status = ?, publish_after = ?, consent_version = ?, consent_at = ?, moderation_notes = NULL, updated_at = ? WHERE id = ? AND revision = ?`)
			.bind(publishAfter === undefined ? 'proposed' : 'scheduled', publishAfter ?? null, CONSENT_VERSION, now, now, note.id, note.revision),
		logRevision(db, note, userId, 'submitted', now),
	]);
	requireChange(result);
}

export async function withdrawNote(db: D1Database, note: Note, now: number): Promise<void> {
	requireChange(await db.prepare(`UPDATE notes SET status = 'draft', publish_after = NULL, updated_at = ? WHERE id = ? AND revision = ? AND status IN ('proposed', 'scheduled')`)
		.bind(now, note.id, note.revision).run());
}

/** Delete a note that was never published; for a published one, go back to the published copy. */
export async function discardNote(db: D1Database, note: Note, now: number): Promise<void> {
	if (!note.published) {
		await db.batch(['note_links', 'note_revisions'].map(table => db.prepare(`DELETE FROM ${table} WHERE note_id = ?`).bind(note.id))
			.concat(db.prepare('DELETE FROM notes WHERE id = ? AND published_json IS NULL').bind(note.id)));
		return;
	}
	const copy = note.published;
	await db.prepare(`UPDATE notes SET link_text = ?, body = ?, words_json = ?, context_json = ?, tags_json = ?, is_correction = ?, is_agreement = ?,
		status = 'published', publish_after = NULL, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?`)
		.bind(copy.linkText, copy.body, JSON.stringify(copy.words), JSON.stringify(copy.context), JSON.stringify(copy.tags), Number(copy.correction), Number(copy.agreement),
			now, note.id, note.revision).run();
}

const queue = (db: D1Database, item: string, now: number) => db.prepare(
	'INSERT INTO note_publish_queue (item, queued_at) VALUES (?, ?) ON CONFLICT (item) DO UPDATE SET queued_at = excluded.queued_at, attempts = 0').bind(item, now);

/** Pages whose list of notes changes with this one: where it is linked from, and where a note that it corrects or agrees with is. */
async function pagesToIndex(db: D1Database, note: Note): Promise<Set<string>> {
	const linked = await db.prepare(`SELECT DISTINCT page FROM note_links WHERE note_id = ? AND status = 'published'`).bind(note.id).all<{ page: string }>();
	const pages = new Set([...linked.results.map(row => row.page), ...note.context.passages.map(passage => passage.page)]);
	for (const page of [...pages].filter(isNotePage)) {
		const ranked = await db.prepare(`SELECT DISTINCT page FROM note_links WHERE note_id = ? AND status = 'published'`).bind(page).all<{ page: string }>();
		for (const row of ranked.results) pages.add(row.page);
	}
	return pages;
}

export async function publishNote(db: D1Database, note: Note, moderatorId: string | null, now: number): Promise<void> {
	const pages = await pagesToIndex(db, note);
	const [result] = await db.batch([
		db.prepare(`UPDATE notes SET status = 'published', published_json = ?, published_at = COALESCE(published_at, ?), publish_after = NULL,
			moderator_user_id = COALESCE(?, moderator_user_id), updated_at = ? WHERE id = ? AND revision = ?`)
			.bind(JSON.stringify(copyOf(note)), now, moderatorId, now, note.id, note.revision),
	]);
	requireChange(result);
	await db.batch([
		db.prepare('DELETE FROM note_links WHERE note_id = ? AND from_context = 1').bind(note.id),
		...note.context.passages.map(passage => db.prepare(`INSERT INTO note_links (id, note_id, page, words_json, from_context, proposer_user_id, status, created_at, updated_at)
			VALUES (?, ?, ?, ?, 1, ?, 'published', ?, ?)`).bind(newId('l-'), note.id, passage.page, JSON.stringify(passage.significant), note.authorUserId, now, now)),
		logRevision(db, note, moderatorId, 'published', now),
		queue(db, `note:${note.id}`, now),
		...[...pages].map(page => queue(db, `index:${page}`, now)),
	]);
}

export async function scheduleNote(db: D1Database, note: Note, moderatorId: string, publishAfter: number, now: number): Promise<void> {
	requireChange(await db.prepare(`UPDATE notes SET status = 'scheduled', publish_after = ?, moderator_user_id = ?, updated_at = ? WHERE id = ? AND revision = ?`)
		.bind(publishAfter, moderatorId, now, note.id, note.revision).run());
}

/** Reject the proposed copy. With takeDown, the published copy goes too. */
export async function rejectNote(db: D1Database, note: Note, moderatorId: string, reason: string, takeDown: boolean, now: number): Promise<void> {
	const pages = takeDown ? await pagesToIndex(db, note) : new Set<string>();
	const [result] = await db.batch([
		db.prepare(`UPDATE notes SET status = 'rejected', publish_after = NULL, moderator_user_id = ?, moderation_notes = ?, ${takeDown ? 'published_json = NULL, ' : ''}updated_at = ? WHERE id = ? AND revision = ?`)
			.bind(moderatorId, reason || null, now, note.id, note.revision),
		logRevision(db, note, moderatorId, takeDown ? 'taken down' : 'rejected', now),
	]);
	requireChange(result);
	if (takeDown) await db.batch([queue(db, `note:${note.id}`, now), ...[...pages].map(page => queue(db, `index:${page}`, now))]);
}

export async function listOwnNotes(db: D1Database, userId: string): Promise<Note[]> {
	const rows = await db.prepare('SELECT * FROM notes WHERE author_user_id = ? ORDER BY updated_at DESC LIMIT 500').bind(userId).all<NoteRow>();
	return rows.results.map(fromRow);
}

/** Notes that people submitted and that wait for a moderator. */
export async function listProposedNotes(db: D1Database): Promise<Note[]> {
	const rows = await db.prepare(`SELECT * FROM notes WHERE status IN ('proposed', 'scheduled') AND author_user_id IS NOT NULL ORDER BY status, updated_at LIMIT 100`).all<NoteRow>();
	return rows.results.map(fromRow);
}

/** Imported notes that wait for a moderator, in the order of the imported list. */
export async function listImportedNotes(db: D1Database, limit = 500): Promise<Note[]> {
	const rows = await db.prepare(`SELECT * FROM notes WHERE status = 'proposed' AND author_user_id IS NULL ORDER BY created_at, rowid LIMIT ?`).bind(limit).all<NoteRow>();
	return rows.results.map(fromRow);
}

export async function countImportedNotes(db: D1Database): Promise<number> {
	return (await db.prepare(`SELECT COUNT(*) AS total FROM notes WHERE status = 'proposed' AND author_user_id IS NULL`).first<{ total: number }>())?.total ?? 0;
}

// ---- "Use existing note page" ----

export type NoteLink = { id: string; noteId: string; slug: string; linkText: string; page: string; words: string[]; status: string };

export async function proposeLinks(db: D1Database, slug: string, chosen: unknown, loadPage: LoadPage, userId: string, now: number): Promise<string[]> {
	const note = await readNoteBySlug(db, slug);
	if (!note?.published) throw new NoteError('NOTE_NOT_FOUND', 'There is no published note at that address.', 404);
	const { passages } = await contextFor(chosen, loadPage);
	if (passages.some(passage => passage.page === note.id)) throw new NoteError('LINK_TO_ITSELF', 'A note can’t be linked from its own words.');
	const waiting = await db.prepare(`SELECT COUNT(*) AS total FROM note_links WHERE proposer_user_id = ? AND status = 'proposed'`).bind(userId).first<{ total: number }>();
	if ((waiting?.total ?? 0) >= MAX_UNPUBLISHED) throw new NoteError('TOO_MANY_DRAFTS', 'Too many of your links are waiting for a moderator.', 429);
	const ids = passages.map(() => newId('l-'));
	await db.batch(passages.map((passage, index) => db.prepare(`INSERT INTO note_links (id, note_id, page, words_json, proposer_user_id, status, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, 'proposed', ?, ?)`).bind(ids[index], note.id, passage.page, JSON.stringify(passage.significant), userId, now, now)));
	return ids;
}

const LINK_SELECT = `SELECT l.id, l.note_id AS noteId, n.slug, n.link_text AS linkText, l.page, l.words_json, l.status FROM note_links l JOIN notes n ON n.id = l.note_id`;
const toLink = ({ words_json, ...row }: Omit<NoteLink, 'words'> & { words_json: string }): NoteLink => ({ ...row, words: JSON.parse(words_json) });

export async function listProposedLinks(db: D1Database): Promise<NoteLink[]> {
	return (await db.prepare(`${LINK_SELECT} WHERE l.status = 'proposed' ORDER BY l.created_at LIMIT 100`).all<Omit<NoteLink, 'words'> & { words_json: string }>()).results.map(toLink);
}

export async function listOwnLinks(db: D1Database, userId: string): Promise<NoteLink[]> {
	return (await db.prepare(`${LINK_SELECT} WHERE l.proposer_user_id = ? AND l.from_context = 0 AND l.status <> 'published' ORDER BY l.created_at DESC LIMIT 200`)
		.bind(userId).all<Omit<NoteLink, 'words'> & { words_json: string }>()).results.map(toLink);
}

export async function withdrawLink(db: D1Database, id: string, userId: string): Promise<void> {
	await db.prepare(`DELETE FROM note_links WHERE id = ? AND proposer_user_id = ? AND from_context = 0 AND status <> 'published'`).bind(id, userId).run();
}

export async function decideLink(db: D1Database, id: string, approve: boolean, now: number): Promise<void> {
	const link = await db.prepare(`UPDATE note_links SET status = ?, updated_at = ? WHERE id = ? AND status = 'proposed' RETURNING page`)
		.bind(approve ? 'published' : 'rejected', now, id).first<{ page: string }>();
	if (!link) throw new NoteError('CHANGED', 'That link has already been decided.', 409);
	if (approve) await queue(db, `index:${link.page}`, now).run();
}

// ---- what visitors see ----

export type PageIndexEntry = { slug: string; linkText: string; tags: NoteTag[]; correction?: true; agreement?: true; words: string[] };

/** The published notes of a page, best first: agreement counts for a note, and correction counts against it. */
export async function pageIndex(db: D1Database, page: string): Promise<PageIndexEntry[]> {
	const rows = await db.prepare(`SELECT n.id, n.slug, n.published_json, l.words_json,
		(SELECT COALESCE(SUM(COALESCE(json_extract(r.published_json, '$.agreement'), 0) - COALESCE(json_extract(r.published_json, '$.correction'), 0)), 0)
			FROM notes r WHERE r.published_json IS NOT NULL AND r.id IN (SELECT note_id FROM note_links WHERE page = n.id AND status = 'published')) AS score
		FROM note_links l JOIN notes n ON n.id = l.note_id
		WHERE l.page = ? AND l.status = 'published' AND n.published_json IS NOT NULL
		ORDER BY score DESC, n.published_at, n.id`).bind(page).all<{ id: string; slug: string; published_json: string; words_json: string }>();
	const entries = new Map<string, PageIndexEntry>();
	for (const row of rows.results) {
		const words = JSON.parse(row.words_json) as string[];
		const entry = entries.get(row.id);
		if (entry) { entry.words = [...new Set([...entry.words, ...words])]; continue; }
		const copy = JSON.parse(row.published_json) as NoteCopy;
		entries.set(row.id, { slug: row.slug, linkText: copy.linkText, tags: copy.tags, ...(copy.correction ? { correction: true as const } : {}), ...(copy.agreement ? { agreement: true as const } : {}), words });
	}
	return [...entries.values()];
}
