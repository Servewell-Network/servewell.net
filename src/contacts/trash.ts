import { normalizeNameKey } from './normalization';
import { getFormTemplate } from './templates';
import { validateContactFields } from './validation';

export async function readContactTrash(database: D1Database, ownerId: string) {
	const list = await database.prepare('SELECT id, list_revision AS listRevision FROM contact_lists WHERE owner_user_id = ?')
		.bind(ownerId).first<{ id: string; listRevision: number }>();
	if (!list) return { listRevision: 0, contacts: [] };
	const rows = await database.prepare(`SELECT contacts.id, contacts.unique_name AS uniqueName, contacts.casual_name AS casualName,
		contacts.birthdate, contacts.other_notes AS otherNotes, contacts.deleted_at AS deletedAt,
		trash.group_ids_json AS groupIdsJson, trash.friend_ids_json AS friendIdsJson
		FROM contact_trash AS trash JOIN contacts ON contacts.list_id = trash.list_id AND contacts.id = trash.contact_id
		JOIN contact_lists AS lists ON lists.id = trash.list_id
		WHERE lists.id = ? AND lists.owner_user_id = ? ORDER BY contacts.deleted_at DESC, contacts.normalized_unique_name, contacts.id`)
		.bind(list.id, ownerId).all<{ id: string; uniqueName: string; casualName: string | null; birthdate: string | null; otherNotes: string | null; deletedAt: number; groupIdsJson: string; friendIdsJson: string }>();
	const contactIds = rows.results.map(row => row.id);
	const notesByContact = new Map<string, { id: string; body: string; isPrivate: boolean; createdAt: number }[]>();
	if (contactIds.length) {
		const notes = await database.prepare(`SELECT notes.id, notes.target_contact_id AS targetContactId, notes.body,
			notes.is_private AS isPrivate, notes.created_at AS createdAt FROM contact_popover_notes AS notes
			WHERE notes.list_id = ? AND notes.target_contact_id IN (SELECT value FROM json_each(?))
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = notes.list_id AND owner_user_id = ?)
			ORDER BY notes.target_contact_id, notes.created_at, notes.id`)
			.bind(list.id, JSON.stringify(contactIds), ownerId).all<{ id: string; targetContactId: string; body: string; isPrivate: number; createdAt: number }>();
		for (const note of notes.results) (notesByContact.get(note.targetContactId) || (notesByContact.set(note.targetContactId, []).get(note.targetContactId)!)).push({
			id: note.id, body: note.body, isPrivate: Boolean(note.isPrivate), createdAt: note.createdAt
		});
	}
	return { listRevision: list.listRevision, contacts: rows.results.map(row => ({
		id: row.id,
		uniqueName: row.uniqueName,
		casualName: row.casualName,
		birthdate: row.birthdate,
		otherNotes: row.otherNotes,
		deletedAt: row.deletedAt,
		groupIds: JSON.parse(row.groupIdsJson) as string[],
		friendIds: JSON.parse(row.friendIdsJson) as string[],
		popoverNotes: notesByContact.get(row.id) || []
	})) };
}

export async function trashContact(database: D1Database, ownerId: string, contactId: string, baseRevision: number, expectedContactRevision?: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 || (expectedContactRevision !== undefined && (!Number.isSafeInteger(expectedContactRevision) || expectedContactRevision < 0))) return { status: 'invalid' as const };
	const target = await database.prepare(`SELECT lists.id AS listId, lists.list_revision AS listRevision
		FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id
		WHERE lists.owner_user_id = ? AND contacts.id = ? AND contacts.deleted_at IS NULL`).bind(ownerId, contactId)
		.first<{ listId: string; listRevision: number }>();
	if (!target) return { status: 'not-found' as const };
	if (target.listRevision !== baseRevision) return { status: 'stale' as const };
	const [groups, friends] = await Promise.all([
		database.prepare('SELECT group_id AS id FROM contact_group_members WHERE list_id = ? AND contact_id = ? ORDER BY group_id').bind(target.listId, contactId).all<{ id: string }>(),
		database.prepare(`SELECT CASE WHEN contact_low_id = ? THEN contact_high_id ELSE contact_low_id END AS id
			FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?) ORDER BY id`).bind(contactId, target.listId, contactId, contactId).all<{ id: string }>()
	]);
	const now = Date.now();
	const affectedIds = [contactId, ...friends.results.map(row => row.id)];
	const affectedJson = JSON.stringify(affectedIds);
	const noActiveLease = `NOT EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = ? AND contact_id IN (SELECT value FROM json_each(?))
		AND lease_until > ?)`;
	const results = await database.batch([
		database.prepare(`INSERT INTO contact_trash (list_id, contact_id, deleted_at, group_ids_json, friend_ids_json)
			SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL AND (? IS NULL OR revision = ?))
			AND ${noActiveLease}
			ON CONFLICT(list_id, contact_id) DO NOTHING RETURNING contact_id`)
			.bind(target.listId, contactId, now, JSON.stringify(groups.results.map(row => row.id)), JSON.stringify(friends.results.map(row => row.id)), target.listId, ownerId, baseRevision, contactId, target.listId, expectedContactRevision ?? null, expectedContactRevision ?? null, target.listId, affectedJson, now),
		database.prepare(`UPDATE contacts SET revision = revision + 1, updated_at = ? WHERE list_id = ? AND id IN (SELECT value FROM json_each(?))
			AND id <> ? AND deleted_at IS NULL
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND EXISTS (SELECT 1 FROM contact_trash WHERE list_id = ? AND contact_id = ? AND deleted_at = ?)
			AND ${noActiveLease}`)
			.bind(now, target.listId, affectedJson, contactId, target.listId, ownerId, baseRevision, target.listId, contactId, now, target.listId, affectedJson, now),
		database.prepare(`DELETE FROM contact_group_members WHERE list_id = ? AND contact_id = ?
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND EXISTS (SELECT 1 FROM contact_trash WHERE list_id = ? AND contact_id = ? AND deleted_at = ?) AND ${noActiveLease}`)
			.bind(target.listId, contactId, target.listId, ownerId, baseRevision, target.listId, contactId, now, target.listId, affectedJson, now),
		database.prepare(`DELETE FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?)
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND EXISTS (SELECT 1 FROM contact_trash WHERE list_id = ? AND contact_id = ? AND deleted_at = ?) AND ${noActiveLease}`)
			.bind(target.listId, contactId, contactId, target.listId, ownerId, baseRevision, target.listId, contactId, now, target.listId, affectedJson, now),
		database.prepare(`UPDATE contacts SET deleted_at = ?, revision = revision + 1, updated_at = ?
			WHERE id = ? AND list_id = ? AND deleted_at IS NULL
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = contacts.list_id AND owner_user_id = ? AND list_revision = ?)
			AND EXISTS (SELECT 1 FROM contact_trash WHERE list_id = contacts.list_id AND contact_id = contacts.id AND deleted_at = ?)
			AND ${noActiveLease}
			RETURNING id`).bind(now, now, contactId, target.listId, ownerId, baseRevision, now, target.listId, affectedJson, now),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = contact_lists.id AND deleted_at = ?)
			AND ${noActiveLease}
			RETURNING list_revision AS listRevision`).bind(now, target.listId, ownerId, baseRevision, contactId, now, target.listId, affectedJson, now),
		database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(target.listId, ownerId)
	]);
	const trashed = results[4].results[0] as { id: string } | undefined;
	const revision = results[5].results[0] as { listRevision: number } | undefined;
	if (trashed && revision) return { status: 'trashed' as const, deleted: true as const, listRevision: revision.listRevision };
	const current = results[6].results[0] as { listRevision: number } | undefined;
	if (current && current.listRevision === baseRevision) {
		if (expectedContactRevision !== undefined) {
			const unchanged = await database.prepare('SELECT 1 FROM contacts WHERE list_id = ? AND id = ? AND deleted_at IS NULL AND revision = ?').bind(target.listId, contactId, expectedContactRevision).first();
			if (!unchanged) return { status: 'stale' as const };
		}
		const active = await database.prepare(`SELECT 1 WHERE NOT (${noActiveLease})`).bind(target.listId, affectedJson, Date.now()).first();
		if (active) return { status: 'reserved' as const };
	}
	return current ? { status: current.listRevision === baseRevision ? 'conflict' as const : 'stale' as const } : { status: 'not-found' as const };
}

export async function restoreContact(database: D1Database, ownerId: string, contactId: string, baseRevision: number, requestedName?: unknown) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const row = await database.prepare(`SELECT lists.id AS listId, lists.list_revision AS listRevision, contacts.unique_name AS uniqueName, contacts.normalized_unique_name AS normalizedName
		FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id JOIN contact_trash AS trash ON trash.list_id = lists.id AND trash.contact_id = contacts.id
		WHERE lists.owner_user_id = ? AND contacts.id = ? AND contacts.deleted_at IS NOT NULL`).bind(ownerId, contactId)
		.first<{ listId: string; listRevision: number; uniqueName: string; normalizedName: string }>();
	if (!row) return { status: 'not-found' as const };
	if (row.listRevision !== baseRevision) return { status: 'stale' as const };
	let uniqueName = row.uniqueName;
	let normalizedName = row.normalizedName;
	if (requestedName !== undefined) {
		const template = getFormTemplate('contact', 1);
		if (!template || typeof requestedName !== 'string') return { status: 'invalid' as const };
		const validated = validateContactFields(template, { 'contact.unique-name': requestedName });
		if (validated.fieldErrors['contact.unique-name'] || !validated.normalizedUniqueName) return { status: 'invalid' as const };
		uniqueName = requestedName;
		normalizedName = validated.normalizedUniqueName;
	}
	const duplicate = await database.prepare(`SELECT id FROM contacts WHERE list_id = ? AND normalized_unique_name = ? AND deleted_at IS NULL`)
		.bind(row.listId, normalizedName).first();
	if (duplicate) return { status: 'duplicate' as const };
	const trash = await database.prepare('SELECT group_ids_json AS groupIdsJson, friend_ids_json AS friendIdsJson FROM contact_trash WHERE list_id = ? AND contact_id = ?')
		.bind(row.listId, contactId).first<{ groupIdsJson: string; friendIdsJson: string }>();
	if (!trash) return { status: 'not-found' as const };
	const groupIds = JSON.parse(trash.groupIdsJson) as string[];
	const friendIds = JSON.parse(trash.friendIdsJson) as string[];
	const now = Date.now();
	const affectedIds = [...new Set([contactId, ...friendIds])];
	const affectedJson = JSON.stringify(affectedIds);
	const noActiveLease = 'NOT EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = ? AND contact_id IN (SELECT value FROM json_each(?)) AND lease_until > ?)';
	const friendsJson = JSON.stringify([...new Set(friendIds.filter(id => id !== contactId))]);
	const withinFriendLimit = `
		(SELECT COUNT(*) FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?)) +
		(SELECT COUNT(DISTINCT friends.id) FROM contacts AS friends JOIN json_each(?) AS incoming ON incoming.value = friends.id
		 WHERE friends.list_id = ? AND friends.deleted_at IS NULL
		 AND NOT EXISTS (SELECT 1 FROM contact_friends WHERE list_id = friends.list_id AND
			((contact_low_id = ? AND contact_high_id = friends.id) OR (contact_high_id = ? AND contact_low_id = friends.id)))) <= 100
		AND NOT EXISTS (SELECT 1 FROM contacts AS friends JOIN json_each(?) AS incoming ON incoming.value = friends.id
		 WHERE friends.list_id = ? AND friends.deleted_at IS NULL
		 AND NOT EXISTS (SELECT 1 FROM contact_friends WHERE list_id = friends.list_id AND
			((contact_low_id = ? AND contact_high_id = friends.id) OR (contact_high_id = ? AND contact_low_id = friends.id)))
		 AND (SELECT COUNT(*) FROM contact_friends WHERE list_id = friends.list_id AND
			(contact_low_id = friends.id OR contact_high_id = friends.id)) >= 100)`;
	const friendLimitValues = [row.listId, contactId, contactId, friendsJson, row.listId, contactId, contactId, friendsJson, row.listId, contactId, contactId];
	const statements: D1PreparedStatement[] = [database.prepare(`UPDATE contacts SET unique_name = ?, normalized_unique_name = ?, deleted_at = NULL, revision = revision + 1, updated_at = ?
		WHERE id = ? AND list_id = ? AND deleted_at IS NOT NULL
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = contacts.list_id AND owner_user_id = ? AND list_revision = ?)
		AND NOT EXISTS (SELECT 1 FROM contacts AS other WHERE other.list_id = contacts.list_id AND other.normalized_unique_name = ? AND other.deleted_at IS NULL)
		AND ${withinFriendLimit}
		AND ${noActiveLease}
		RETURNING id`).bind(uniqueName, normalizedName, now, contactId, row.listId, ownerId, baseRevision, normalizedName, ...friendLimitValues, row.listId, affectedJson, now)];
	statements.push(database.prepare(`UPDATE contact_trash SET friend_ids_json = json_insert(friend_ids_json, '$[#]', ?)
		WHERE list_id = ? AND contact_id IN (SELECT value FROM json_each(?))
		AND NOT EXISTS (SELECT 1 FROM json_each(contact_trash.friend_ids_json) WHERE value = ?)
		AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL AND updated_at = ?)
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
		AND ${noActiveLease}`)
		.bind(contactId, row.listId, friendsJson, contactId, contactId, row.listId, now, row.listId, ownerId, baseRevision, row.listId, affectedJson, now));
	for (const groupId of groupIds) statements.push(database.prepare(`INSERT INTO contact_group_members (list_id, group_id, contact_id)
		SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)
		AND EXISTS (SELECT 1 FROM contact_groups WHERE id = ? AND list_id = ?)
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
		AND ${noActiveLease}
		ON CONFLICT(group_id, contact_id) DO NOTHING`).bind(row.listId, groupId, contactId, contactId, row.listId, groupId, row.listId, row.listId, ownerId, baseRevision, row.listId, affectedJson, now));
	for (const friendId of friendIds) {
		const [lowId, highId] = [contactId, friendId].sort();
		statements.push(database.prepare(`INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id)
			SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND ${noActiveLease}
			ON CONFLICT(contact_low_id, contact_high_id) DO NOTHING`).bind(row.listId, lowId, highId, lowId, row.listId, highId, row.listId, row.listId, ownerId, baseRevision, row.listId, affectedJson, now));
	}
	statements.push(database.prepare(`UPDATE contacts SET revision = revision + 1, updated_at = ? WHERE list_id = ? AND id IN (SELECT value FROM json_each(?))
		AND id <> ? AND deleted_at IS NULL
		AND EXISTS (SELECT 1 FROM contact_friends WHERE list_id = contacts.list_id
			AND ((contact_low_id = contacts.id AND contact_high_id = ?) OR (contact_high_id = contacts.id AND contact_low_id = ?)))
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
		AND ${noActiveLease}`)
		.bind(now, row.listId, affectedJson, contactId, contactId, contactId, row.listId, ownerId, baseRevision, row.listId, affectedJson, now));
	const revisionIndex = statements.length;
	statements.push(database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
		WHERE id = ? AND owner_user_id = ? AND list_revision = ? AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = contact_lists.id AND deleted_at IS NULL)
		AND ${noActiveLease}
		RETURNING list_revision AS listRevision`).bind(now, row.listId, ownerId, baseRevision, contactId, row.listId, affectedJson, now));
	statements.push(database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(row.listId, ownerId));
	statements.push(database.prepare(`DELETE FROM contact_trash WHERE list_id = ? AND contact_id = ?
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND list_revision = ?)
		AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)`)
		.bind(row.listId, contactId, row.listId, baseRevision + 1, contactId, row.listId));
	const results = await database.batch(statements);
	const restored = results[0].results[0] as { id: string } | undefined;
	const revision = results[revisionIndex].results[0] as { listRevision: number } | undefined;
	if (restored && revision) return { status: 'restored' as const, id: contactId, uniqueName, listRevision: revision.listRevision };
	const current = results[revisionIndex + 1].results[0] as { listRevision: number } | undefined;
	if (current && current.listRevision === baseRevision) {
		const active = await database.prepare(`SELECT 1 WHERE NOT (${noActiveLease})`).bind(row.listId, affectedJson, Date.now()).first();
		if (active) return { status: 'reserved' as const };
		const withinLimit = await database.prepare(`SELECT ${withinFriendLimit} AS valid`).bind(...friendLimitValues).first<{ valid: number }>();
		if (!withinLimit?.valid) return { status: 'invalid' as const, fieldErrors: { 'contact.friends': 'A contact cannot have more than 100 friends' } };
	}
	return current ? { status: current.listRevision === baseRevision ? 'conflict' as const : 'stale' as const } : { status: 'not-found' as const };
}

export async function purgeExpiredContactTrash(database: D1Database, now = Date.now()): Promise<number> {
	const table = await database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'contact_trash'").first();
	if (!table) return 0;
	const cutoff = now - 365 * 24 * 60 * 60 * 1000;
	const expired = await database.prepare(`SELECT trash.list_id AS listId, trash.contact_id AS contactId
		FROM contact_trash AS trash WHERE trash.deleted_at <= ? ORDER BY trash.deleted_at LIMIT 100`).bind(cutoff)
		.all<{ listId: string; contactId: string }>();
	if (!expired.results.length) return 0;
	const listIds = [...new Set(expired.results.map(row => row.listId))];
	const statements: D1PreparedStatement[] = [];
	for (const row of expired.results) {
		statements.push(database.prepare(`INSERT INTO contact_retired_ids (list_id, contact_id, retired_at)
			VALUES (?, ?, ?) ON CONFLICT(list_id, contact_id) DO NOTHING`).bind(row.listId, row.contactId, now));
		statements.push(database.prepare('DELETE FROM contact_popover_notes WHERE list_id = ? AND target_contact_id = ?').bind(row.listId, row.contactId));
		statements.push(database.prepare('DELETE FROM contact_trash WHERE list_id = ? AND contact_id = ? AND deleted_at <= ?').bind(row.listId, row.contactId, cutoff));
		statements.push(database.prepare('DELETE FROM contacts WHERE list_id = ? AND id = ? AND deleted_at IS NOT NULL').bind(row.listId, row.contactId));
	}
	for (const listId of listIds) statements.push(database.prepare('UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ? WHERE id = ?').bind(now, listId));
	await database.batch(statements);
	return expired.results.length;
}
