type NoteInput = { body: unknown; isPrivate: unknown };

function validateNote(input: NoteInput): { body: string; isPrivate: boolean } | null {
	if (typeof input.body !== 'string' || typeof input.isPrivate !== 'boolean') return null;
	if (!input.body.trim() || Array.from(input.body).length > 1000) return null;
	return { body: input.body, isPrivate: input.isPrivate };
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
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`INSERT INTO contact_popover_notes (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at)
			SELECT ?, lists.id, contacts.id, lists.owner_user_id, ?, ?, ?, ?
			FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id
			WHERE lists.id = ? AND lists.owner_user_id = ? AND lists.list_revision = ? AND contacts.id = ? AND contacts.deleted_at IS NULL
			RETURNING id`).bind(id, note.body, Number(note.isPrivate), now, now, target.listId, ownerId, baseRevision, targetContactId),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			AND EXISTS (SELECT 1 FROM contact_popover_notes WHERE id = ? AND list_id = contact_lists.id)
			RETURNING list_revision AS listRevision`).bind(now, target.listId, ownerId, baseRevision, id)
	]);
	const inserted = results[0].results[0] as { id: string } | undefined;
	const revision = results[1].results[0] as { listRevision: number } | undefined;
	if (!inserted || !revision) return { status: 'stale' as const };
	return { status: 'created' as const, id, targetContactId, ...note, listRevision: revision.listRevision, createdAt: now, updatedAt: now };
}

export async function updateContactPopoverNote(database: D1Database, ownerId: string, noteId: string, input: NoteInput, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const note = validateNote(input);
	if (!note) return { status: 'invalid' as const };
	const owned = await database.prepare(`SELECT notes.list_id AS listId, lists.list_revision AS listRevision
		FROM contact_popover_notes AS notes JOIN contact_lists AS lists ON lists.id = notes.list_id
		WHERE lists.owner_user_id = ? AND notes.author_user_id = ? AND notes.id = ?`).bind(ownerId, ownerId, noteId)
		.first<{ listId: string; listRevision: number }>();
	if (!owned) return { status: 'not-found' as const };
	if (owned.listRevision !== baseRevision) return { status: 'stale' as const };
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`UPDATE contact_popover_notes SET body = ?, is_private = ?, updated_at = ?
			WHERE id = ? AND list_id = ? AND author_user_id = ?
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = contact_popover_notes.list_id AND owner_user_id = ? AND list_revision = ?)
			RETURNING id, target_contact_id AS targetContactId`).bind(note.body, Number(note.isPrivate), now, noteId, owned.listId, ownerId, ownerId, baseRevision),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			AND EXISTS (SELECT 1 FROM contact_popover_notes WHERE id = ? AND updated_at = ?)
			RETURNING list_revision AS listRevision`).bind(now, owned.listId, ownerId, baseRevision, noteId, now)
	]);
	const updated = results[0].results[0] as { id: string; targetContactId: string } | undefined;
	const revision = results[1].results[0] as { listRevision: number } | undefined;
	if (!updated || !revision) return { status: 'stale' as const };
	return { status: 'updated' as const, ...updated, ...note, listRevision: revision.listRevision, updatedAt: now };
}

export async function deleteContactPopoverNote(database: D1Database, ownerId: string, noteId: string, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const owned = await database.prepare(`SELECT notes.list_id AS listId, lists.list_revision AS listRevision
		FROM contact_popover_notes AS notes JOIN contact_lists AS lists ON lists.id = notes.list_id
		WHERE lists.owner_user_id = ? AND notes.author_user_id = ? AND notes.id = ?`).bind(ownerId, ownerId, noteId)
		.first<{ listId: string; listRevision: number }>();
	if (!owned) return { status: 'not-found' as const };
	if (owned.listRevision !== baseRevision) return { status: 'stale' as const };
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`DELETE FROM contact_popover_notes WHERE id = ? AND list_id = ? AND author_user_id = ?
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = contact_popover_notes.list_id AND owner_user_id = ? AND list_revision = ?)
			RETURNING id`).bind(noteId, owned.listId, ownerId, ownerId, baseRevision),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			AND NOT EXISTS (SELECT 1 FROM contact_popover_notes WHERE id = ?)
			RETURNING list_revision AS listRevision`).bind(now, owned.listId, ownerId, baseRevision, noteId)
	]);
	const deleted = results[0].results[0] as { id: string } | undefined;
	const revision = results[1].results[0] as { listRevision: number } | undefined;
	return deleted && revision ? { status: 'deleted' as const, deleted: true as const, listRevision: revision.listRevision } : { status: 'stale' as const };
}