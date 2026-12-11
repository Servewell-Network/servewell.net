type FriendMutationResult = { status: 'updated' | 'stale' | 'not-found' | 'invalid' | 'reserved'; listRevision?: number; fieldErrors?: Record<string, string> };

export function friendLimitCheck(listId: string, contactId: string, friendsJson: string) {
	return {
		sql: `NOT EXISTS (SELECT 1 FROM json_each(?) AS incoming
			WHERE NOT EXISTS (SELECT 1 FROM contact_friends WHERE list_id = ? AND
				((contact_low_id = ? AND contact_high_id = incoming.value) OR (contact_high_id = ? AND contact_low_id = incoming.value)))
			AND (json_array_length(?) > 100 OR (SELECT COUNT(*) FROM contact_friends WHERE list_id = ?
				AND (contact_low_id = incoming.value OR contact_high_id = incoming.value)) >= 100))`,
		values: [friendsJson, listId, contactId, contactId, friendsJson, listId]
	};
}

export async function replaceContactFriends(database: D1Database, ownerId: string, contactId: string, friendIds: unknown, baseRevision: number): Promise<FriendMutationResult> {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' };
	if (!Array.isArray(friendIds) || !friendIds.every(id => typeof id === 'string' && id.length > 0)) {
		return { status: 'invalid', fieldErrors: { 'contact.friends': 'Choose valid contacts' } };
	}
	const uniqueFriendIds = [...new Set(friendIds as string[])];
	if (uniqueFriendIds.includes(contactId)) return { status: 'invalid', fieldErrors: { 'contact.friends': 'A contact cannot be their own Friend' } };
	const target = await database.prepare(`SELECT lists.id AS listId, lists.list_revision AS listRevision
		FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id
		WHERE lists.owner_user_id = ? AND contacts.id = ? AND contacts.deleted_at IS NULL`).bind(ownerId, contactId)
		.first<{ listId: string; listRevision: number }>();
	if (!target) return { status: 'not-found' };
	if (target.listRevision !== baseRevision) return { status: 'stale' };
	const limit = friendLimitCheck(target.listId, contactId, JSON.stringify(uniqueFriendIds));
	const withinLimit = await database.prepare(`SELECT ${limit.sql} AS valid`).bind(...limit.values).first<{ valid: number }>();
	if (!withinLimit?.valid) return { status: 'invalid', fieldErrors: { 'contact.friends': 'A contact cannot have more than 100 friends' } };
	if (uniqueFriendIds.length) {
		const valid = await database.prepare(`SELECT COUNT(DISTINCT contacts.id) AS count FROM contacts
			JOIN contact_lists ON contact_lists.id = contacts.list_id
			WHERE contact_lists.owner_user_id = ? AND contact_lists.id = ? AND contacts.id IN (SELECT value FROM json_each(?)) AND contacts.deleted_at IS NULL`)
			.bind(ownerId, target.listId, JSON.stringify(uniqueFriendIds)).first<{ count: number }>();
		if (valid?.count !== uniqueFriendIds.length) return { status: 'invalid', fieldErrors: { 'contact.friends': 'One or more selected contacts are unavailable' } };
	}
	const existing = await database.prepare(`SELECT CASE WHEN contact_low_id = ? THEN contact_high_id ELSE contact_low_id END AS id
		FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?)`)
		.bind(contactId, target.listId, contactId, contactId).all<{ id: string }>();
	const existingIds = new Set(existing.results.map(row => row.id));
	const requestedIds = new Set(uniqueFriendIds);
	const addedIds = uniqueFriendIds.filter(id => !existingIds.has(id));
	const removedIds = existing.results.map(row => row.id).filter(id => !requestedIds.has(id));
	const affectedIds = [contactId, ...addedIds, ...removedIds];
	const affectedJson = JSON.stringify(affectedIds);
	const noActiveLeases = 'NOT EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = ? AND contact_id IN (SELECT value FROM json_each(?)) AND lease_until > ?)';
	const now = Date.now();
	const statements: D1PreparedStatement[] = [database.prepare(`UPDATE contacts SET revision = revision + 1, updated_at = ?
		WHERE list_id = ? AND id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
		AND ${noActiveLeases}`)
		.bind(now, target.listId, affectedJson, target.listId, ownerId, baseRevision, target.listId, affectedJson, now),
		database.prepare(`DELETE FROM contact_friends WHERE list_id = ?
		AND (contact_low_id = ? OR contact_high_id = ?)
		AND (CASE WHEN contact_low_id = ? THEN contact_high_id ELSE contact_low_id END) IN (SELECT value FROM json_each(?))
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
		AND ${noActiveLeases}`)
		.bind(target.listId, contactId, contactId, contactId, JSON.stringify(removedIds), target.listId, ownerId, baseRevision, target.listId, affectedJson, now)];
	for (const friendId of addedIds) {
		const [lowId, highId] = [contactId, friendId].sort();
		statements.push(database.prepare(`INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id)
			SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)
			AND ${noActiveLeases}
			ON CONFLICT(contact_low_id, contact_high_id) DO NOTHING`)
			.bind(target.listId, lowId, highId, target.listId, ownerId, baseRevision, lowId, target.listId, highId, target.listId, target.listId, affectedJson, now));
	}
	statements.push(database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
		WHERE id = ? AND owner_user_id = ? AND list_revision = ? AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = contact_lists.id AND deleted_at IS NULL)
		AND ${noActiveLeases}
		RETURNING list_revision AS listRevision`).bind(now, target.listId, ownerId, baseRevision, contactId, target.listId, affectedJson, now));
	statements.push(database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(target.listId, ownerId));
	const results = await database.batch(statements);
	const revisionResult = results[statements.length - 2].results[0] as { listRevision: number } | undefined;
	if (revisionResult) return { status: 'updated', listRevision: revisionResult.listRevision };
	const current = results[statements.length - 1].results[0] as { listRevision: number } | undefined;
	if (current && current.listRevision === baseRevision) {
		const reserved = await database.prepare(`SELECT 1 WHERE NOT (${noActiveLeases})`).bind(target.listId, affectedJson, Date.now()).first();
		if (reserved) return { status: 'reserved' };
	}
	return current ? { status: 'stale' } : { status: 'not-found' };
}