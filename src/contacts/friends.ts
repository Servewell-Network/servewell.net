type FriendMutationResult = { status: 'updated' | 'stale' | 'not-found' | 'invalid'; listRevision?: number; fieldErrors?: Record<string, string> };

export async function replaceContactFriends(database: D1Database, ownerId: string, contactId: string, friendIds: unknown, baseRevision: number): Promise<FriendMutationResult> {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' };
	if (!Array.isArray(friendIds) || friendIds.length > 100 || !friendIds.every(id => typeof id === 'string' && id.length > 0)) {
		return { status: 'invalid', fieldErrors: { 'contact.friends': 'Choose up to 100 contacts' } };
	}
	const uniqueFriendIds = [...new Set(friendIds as string[])];
	if (uniqueFriendIds.includes(contactId)) return { status: 'invalid', fieldErrors: { 'contact.friends': 'A contact cannot be their own Friend' } };
	const target = await database.prepare(`SELECT lists.id AS listId, lists.list_revision AS listRevision
		FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id
		WHERE lists.owner_user_id = ? AND contacts.id = ? AND contacts.deleted_at IS NULL`).bind(ownerId, contactId)
		.first<{ listId: string; listRevision: number }>();
	if (!target) return { status: 'not-found' };
	if (target.listRevision !== baseRevision) return { status: 'stale' };
	if (uniqueFriendIds.length) {
		const placeholders = uniqueFriendIds.map(() => '?').join(',');
		const valid = await database.prepare(`SELECT COUNT(DISTINCT contacts.id) AS count FROM contacts
			JOIN contact_lists ON contact_lists.id = contacts.list_id
			WHERE contact_lists.owner_user_id = ? AND contact_lists.id = ? AND contacts.id IN (${placeholders}) AND contacts.deleted_at IS NULL`)
			.bind(ownerId, target.listId, ...uniqueFriendIds).first<{ count: number }>();
		if (valid?.count !== uniqueFriendIds.length) return { status: 'invalid', fieldErrors: { 'contact.friends': 'One or more selected contacts are unavailable' } };
	}
	const statements: D1PreparedStatement[] = [database.prepare(`DELETE FROM contact_friends WHERE list_id = ?
		AND (contact_low_id = ? OR contact_high_id = ?)
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)`)
		.bind(target.listId, contactId, contactId, target.listId, ownerId, baseRevision)];
	for (const friendId of uniqueFriendIds) {
		const [lowId, highId] = [contactId, friendId].sort();
		statements.push(database.prepare(`INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id)
			SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)
			ON CONFLICT(contact_low_id, contact_high_id) DO NOTHING`)
			.bind(target.listId, lowId, highId, target.listId, ownerId, baseRevision, lowId, target.listId, highId, target.listId));
	}
	statements.push(database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
		WHERE id = ? AND owner_user_id = ? AND list_revision = ? AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = contact_lists.id AND deleted_at IS NULL)
		RETURNING list_revision AS listRevision`).bind(Date.now(), target.listId, ownerId, baseRevision, contactId));
	statements.push(database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(target.listId, ownerId));
	const results = await database.batch(statements);
	const revisionResult = results[statements.length - 2].results[0] as { listRevision: number } | undefined;
	if (revisionResult) return { status: 'updated', listRevision: revisionResult.listRevision };
	const current = results[statements.length - 1].results[0] as { listRevision: number } | undefined;
	return current ? { status: 'stale' } : { status: 'not-found' };
}