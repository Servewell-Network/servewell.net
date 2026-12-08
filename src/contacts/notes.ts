import { ownedContactReferenceIds, parseContactReferenceIds, validateOwnedContactReferenceIds } from './references';

type NoteInput = { body: unknown; isPrivate: unknown };

const noActiveLease = `NOT EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = ? AND contact_id = ?
	AND lease_until > ?)`;

export function validateNote(input: NoteInput): { body: string; isPrivate: boolean } | null {
	if (typeof input.body !== 'string' || typeof input.isPrivate !== 'boolean') return null;
	if (!input.body.length || input.body.startsWith('\0') || Array.from(input.body).length > 20000) return null;
	return { body: input.body, isPrivate: input.isPrivate };
}

export async function collectNoteReferenceIds(database: D1Database, ownerId: string, listId: string, bodies: { body: string; previousBody?: string }[]): Promise<string[] | null> {
	const ids = new Set<string>();
	for (const { body, previousBody } of bodies) {
		const references = body === previousBody
			? await ownedContactReferenceIds(database, ownerId, listId, parseContactReferenceIds(body))
			: await validateOwnedContactReferenceIds(database, ownerId, listId, body);
		if (!references) return null;
		for (const id of references) ids.add(id);
	}
	return [...ids];
}

export async function backfillContactNoteReferences(database: D1Database, ownerId: string, contactId: string, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const contact = await database.prepare(`SELECT lists.id AS listId, lists.list_revision AS listRevision,
		contacts.revision, contacts.other_notes AS otherNotes FROM contact_lists AS lists
		JOIN contacts ON contacts.list_id = lists.id
		WHERE lists.owner_user_id = ? AND contacts.id = ? AND (contacts.deleted_at IS NULL OR EXISTS
			(SELECT 1 FROM contact_trash WHERE list_id = lists.id AND contact_id = contacts.id))`)
		.bind(ownerId, contactId).first<{ listId: string; listRevision: number; revision: number; otherNotes: string | null }>();
	if (!contact) return { status: 'not-found' as const };
	if (contact.listRevision !== baseRevision) return { status: 'stale' as const };
	const notes = await database.prepare('SELECT body FROM contact_popover_notes WHERE list_id = ? AND target_contact_id = ? AND author_user_id = ?')
		.bind(contact.listId, contactId, ownerId).all<{ body: string }>();
	const ids = new Set<string>();
	for (const body of [contact.otherNotes || '', ...notes.results.map(note => note.body)]) {
		for (const id of parseContactReferenceIds(body)) ids.add(id);
	}
	const references = JSON.stringify(await ownedContactReferenceIds(database, ownerId, contact.listId, [...ids]));
	const guard = `EXISTS (SELECT 1 FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id
		WHERE lists.id = ? AND lists.owner_user_id = ? AND lists.list_revision = ? AND contacts.id = ? AND contacts.revision = ?
		AND (contacts.deleted_at IS NULL OR EXISTS (SELECT 1 FROM contact_trash WHERE list_id = lists.id AND contact_id = contacts.id)))`;
	const values = [contact.listId, ownerId, baseRevision, contactId, contact.revision];
	const results = await database.batch([
		database.prepare(`DELETE FROM contact_note_refs WHERE list_id = ? AND from_contact_id = ?
			AND to_contact_id NOT IN (SELECT value FROM json_each(?)) AND ${guard}`)
			.bind(contact.listId, contactId, references, ...values),
		database.prepare(`INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id)
			SELECT ?, ?, value FROM json_each(?) WHERE ${guard}
			AND NOT EXISTS (SELECT 1 FROM contact_note_refs WHERE list_id = ? AND from_contact_id = ? AND to_contact_id = value)
			ON CONFLICT(list_id, from_contact_id, to_contact_id) DO NOTHING`)
			.bind(contact.listId, contactId, references, ...values, contact.listId, contactId),
		database.prepare(`SELECT 1 AS current WHERE ${guard}`).bind(...values)
	]);
	return results[2].results.length ? { status: 'repaired' as const } : { status: 'stale' as const };
}

async function prepareNoteIndex(database: D1Database, ownerId: string, listId: string, contactId: string, noteId: string, replacement?: string) {
	const contact = await database.prepare('SELECT other_notes AS otherNotes, revision FROM contacts WHERE list_id = ? AND id = ? AND deleted_at IS NULL')
		.bind(listId, contactId).first<{ otherNotes: string | null; revision: number }>();
	if (!contact) return null;
	const notes = await database.prepare('SELECT id, body FROM contact_popover_notes WHERE list_id = ? AND target_contact_id = ? AND author_user_id = ?')
		.bind(listId, contactId, ownerId).all<{ id: string; body: string }>();
	const otherNotes = contact.otherNotes || '';
	const bodies: { body: string; previousBody?: string }[] = [{ body: otherNotes, previousBody: otherNotes },
		...notes.results.filter(note => note.id !== noteId).map(note => ({ body: note.body, previousBody: note.body }))];
	if (replacement !== undefined) bodies.push({ body: replacement, previousBody: notes.results.find(note => note.id === noteId)?.body });
	const references = await collectNoteReferenceIds(database, ownerId, listId, bodies);
	return references ? { references, revision: contact.revision } : null;
}

function noteIndexStatements(database: D1Database, listId: string, ownerId: string, contactId: string, baseRevision: number,
	contactRevision: number, references: string[], now: number, noteId: string, deleted: boolean): D1PreparedStatement[] {
	const noteState = `${deleted ? 'NOT ' : ''}EXISTS (SELECT 1 FROM contact_popover_notes WHERE id = ? AND list_id = ? AND target_contact_id = ? AND author_user_id = ?)`;
	const guard = `EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
		AND EXISTS (SELECT 1 FROM contacts WHERE list_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL)
		AND ${noActiveLease} AND ${noteState}`;
	const values = [listId, ownerId, baseRevision, listId, contactId, contactRevision, listId, contactId, now, noteId, listId, contactId, ownerId];
	const statements = [database.prepare(`DELETE FROM contact_note_refs WHERE list_id = ? AND from_contact_id = ? AND ${guard}`)
		.bind(listId, contactId, ...values)];
	for (const targetId of references) statements.push(database.prepare(`INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id)
		SELECT ?, ?, ? WHERE ${guard}`).bind(listId, contactId, targetId, ...values));
	statements.push(database.prepare(`UPDATE contacts SET revision = revision + 1, updated_at = ? WHERE list_id = ? AND id = ? AND ${guard}`)
		.bind(now, listId, contactId, ...values));
	return statements;
}

export async function readContactPopoverNotes(database: D1Database, ownerId: string) {
	const rows = await database.prepare(`SELECT notes.id, notes.target_contact_id AS targetContactId, notes.body,
		notes.is_private AS isPrivate, notes.created_at AS createdAt, notes.updated_at AS updatedAt
		FROM contact_popover_notes AS notes
		JOIN contact_lists AS lists ON lists.id = notes.list_id
		JOIN contacts ON contacts.list_id = notes.list_id AND contacts.id = notes.target_contact_id AND contacts.deleted_at IS NULL
		WHERE lists.owner_user_id = ? AND notes.author_user_id = ?
		ORDER BY notes.target_contact_id, notes.created_at, notes.id`).bind(ownerId, ownerId)
		.all<{ id: string; targetContactId: string; body: string; isPrivate: number; createdAt: number; updatedAt: number }>();
	const byTarget: Record<string, { id: string; body: string; isPrivate: boolean; createdAt: number; updatedAt: number }[]> = Object.create(null);
	for (const note of rows.results) {
		(byTarget[note.targetContactId] ||= []).push({ ...note, isPrivate: Boolean(note.isPrivate) });
	}
	return { byTarget };
}

export async function createContactPopoverNote(database: D1Database, ownerId: string, targetContactId: string, input: NoteInput, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const note = validateNote(input);
	if (!note) return { status: 'invalid' as const };
	const target = await database.prepare(`SELECT lists.id AS listId, lists.list_revision AS listRevision
		FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id
		WHERE lists.owner_user_id = ? AND contacts.id = ? AND contacts.deleted_at IS NULL`).bind(ownerId, targetContactId)
		.first<{ listId: string; listRevision: number }>();
	if (!target) return { status: 'not-found' as const };
	if (target.listRevision !== baseRevision) return { status: 'stale' as const };
	const id = crypto.randomUUID();
	const index = await prepareNoteIndex(database, ownerId, target.listId, targetContactId, id, note.body);
	if (!index) return { status: 'invalid' as const };
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`INSERT INTO contact_popover_notes (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at)
			SELECT ?, lists.id, contacts.id, lists.owner_user_id, ?, ?, ?, ?
			FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id
			WHERE lists.id = ? AND lists.owner_user_id = ? AND lists.list_revision = ? AND contacts.id = ? AND contacts.deleted_at IS NULL
			AND ${noActiveLease} AND contacts.revision = ?
			RETURNING id`).bind(id, note.body, Number(note.isPrivate), now, now, target.listId, ownerId, baseRevision, targetContactId, target.listId, targetContactId, now, index.revision),
		...noteIndexStatements(database, target.listId, ownerId, targetContactId, baseRevision, index.revision, index.references, now, id, false),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			AND EXISTS (SELECT 1 FROM contact_popover_notes WHERE id = ? AND list_id = contact_lists.id)
			AND ${noActiveLease} AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND revision = ?)
			RETURNING list_revision AS listRevision`).bind(now, target.listId, ownerId, baseRevision, id, target.listId, targetContactId, now, targetContactId, target.listId, index.revision + 1),
		database.prepare(`SELECT 1 AS reserved WHERE NOT (${noActiveLease})`).bind(target.listId, targetContactId, now)
	]);
	const inserted = results[0].results[0] as { id: string } | undefined;
	const revision = results[results.length - 2].results[0] as { listRevision: number } | undefined;
	if (!inserted || !revision) return { status: results[results.length - 1].results.length ? 'reserved' as const : 'stale' as const };
	return { status: 'created' as const, id, targetContactId, ...note, listRevision: revision.listRevision, createdAt: now, updatedAt: now };
}

export async function updateContactPopoverNote(database: D1Database, ownerId: string, noteId: string, input: NoteInput, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const note = validateNote(input);
	if (!note) return { status: 'invalid' as const };
	const owned = await database.prepare(`SELECT notes.list_id AS listId, notes.target_contact_id AS targetContactId, lists.list_revision AS listRevision
		FROM contact_popover_notes AS notes JOIN contact_lists AS lists ON lists.id = notes.list_id
		WHERE lists.owner_user_id = ? AND notes.author_user_id = ? AND notes.id = ?`).bind(ownerId, ownerId, noteId)
		.first<{ listId: string; targetContactId: string; listRevision: number }>();
	if (!owned) return { status: 'not-found' as const };
	if (owned.listRevision !== baseRevision) return { status: 'stale' as const };
	const index = await prepareNoteIndex(database, ownerId, owned.listId, owned.targetContactId, noteId, note.body);
	if (!index) return { status: 'invalid' as const };
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`UPDATE contact_popover_notes SET body = ?, is_private = ?, updated_at = ?
			WHERE id = ? AND list_id = ? AND author_user_id = ?
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = contact_popover_notes.list_id AND owner_user_id = ? AND list_revision = ?)
			AND ${noActiveLease} AND EXISTS (SELECT 1 FROM contacts WHERE list_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL)
			RETURNING id, target_contact_id AS targetContactId`).bind(note.body, Number(note.isPrivate), now, noteId, owned.listId, ownerId, ownerId, baseRevision, owned.listId, owned.targetContactId, now, owned.listId, owned.targetContactId, index.revision),
		...noteIndexStatements(database, owned.listId, ownerId, owned.targetContactId, baseRevision, index.revision, index.references, now, noteId, false),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			AND EXISTS (SELECT 1 FROM contact_popover_notes WHERE id = ? AND updated_at = ?)
			AND ${noActiveLease} AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND revision = ?)
			RETURNING list_revision AS listRevision`).bind(now, owned.listId, ownerId, baseRevision, noteId, now, owned.listId, owned.targetContactId, now, owned.targetContactId, owned.listId, index.revision + 1),
		database.prepare(`SELECT 1 AS reserved WHERE NOT (${noActiveLease})`).bind(owned.listId, owned.targetContactId, now)
	]);
	const updated = results[0].results[0] as { id: string; targetContactId: string } | undefined;
	const revision = results[results.length - 2].results[0] as { listRevision: number } | undefined;
	if (!updated || !revision) return { status: results[results.length - 1].results.length ? 'reserved' as const : 'stale' as const };
	return { status: 'updated' as const, ...updated, ...note, listRevision: revision.listRevision, updatedAt: now };
}

export async function deleteContactPopoverNote(database: D1Database, ownerId: string, noteId: string, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const owned = await database.prepare(`SELECT notes.list_id AS listId, notes.target_contact_id AS targetContactId, lists.list_revision AS listRevision
		FROM contact_popover_notes AS notes JOIN contact_lists AS lists ON lists.id = notes.list_id
		WHERE lists.owner_user_id = ? AND notes.author_user_id = ? AND notes.id = ?`).bind(ownerId, ownerId, noteId)
		.first<{ listId: string; targetContactId: string; listRevision: number }>();
	if (!owned) return { status: 'not-found' as const };
	if (owned.listRevision !== baseRevision) return { status: 'stale' as const };
	const index = await prepareNoteIndex(database, ownerId, owned.listId, owned.targetContactId, noteId);
	if (!index) return { status: 'invalid' as const };
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`DELETE FROM contact_popover_notes WHERE id = ? AND list_id = ? AND author_user_id = ?
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = contact_popover_notes.list_id AND owner_user_id = ? AND list_revision = ?)
			AND ${noActiveLease} AND EXISTS (SELECT 1 FROM contacts WHERE list_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL)
			RETURNING id`).bind(noteId, owned.listId, ownerId, ownerId, baseRevision, owned.listId, owned.targetContactId, now, owned.listId, owned.targetContactId, index.revision),
		...noteIndexStatements(database, owned.listId, ownerId, owned.targetContactId, baseRevision, index.revision, index.references, now, noteId, true),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			AND NOT EXISTS (SELECT 1 FROM contact_popover_notes WHERE id = ?)
			AND ${noActiveLease} AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND revision = ?)
			RETURNING list_revision AS listRevision`).bind(now, owned.listId, ownerId, baseRevision, noteId, owned.listId, owned.targetContactId, now, owned.targetContactId, owned.listId, index.revision + 1),
		database.prepare(`SELECT 1 AS reserved WHERE NOT (${noActiveLease})`).bind(owned.listId, owned.targetContactId, now)
	]);
	const deleted = results[0].results[0] as { id: string } | undefined;
	const revision = results[results.length - 2].results[0] as { listRevision: number } | undefined;
	return deleted && revision ? { status: 'deleted' as const, deleted: true as const, listRevision: revision.listRevision } : { status: results[results.length - 1].results.length ? 'reserved' as const : 'stale' as const };
}