import { normalizeNameKey } from './normalization';

type GroupMutationResult = {
	status: 'updated' | 'stale' | 'not-found' | 'invalid';
	listRevision?: number;
	fieldErrors?: Record<string, string>;
	groups?: { id: string; groupName: string }[];
};

export async function replaceContactGroups(database: D1Database, ownerId: string, contactId: string, groupNames: unknown, baseRevision: number): Promise<GroupMutationResult> {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' };
	if (!Array.isArray(groupNames) || groupNames.length > 200 || !groupNames.every(name => typeof name === 'string')) {
		return { status: 'invalid', fieldErrors: { 'contact.groups': 'Expected up to 200 group names' } };
	}
	const normalizedNames = new Map<string, string>();
	for (const name of groupNames as string[]) {
		const key = normalizeNameKey(name);
		if (!key || Array.from(name).length > 200 || name.includes(':')) {
			return { status: 'invalid', fieldErrors: { 'contact.groups': 'Group names must be nonempty, at most 200 characters, and cannot contain :' } };
		}
		if (!normalizedNames.has(key)) normalizedNames.set(key, name);
	}
	const list = await database.prepare(`SELECT lists.id AS listId
		FROM contact_lists AS lists JOIN contacts ON contacts.list_id = lists.id
		WHERE lists.owner_user_id = ? AND contacts.id = ? AND contacts.deleted_at IS NULL`).bind(ownerId, contactId).first<{ listId: string }>();
	if (!list) return { status: 'not-found' };
	const now = Date.now();
	const statements: D1PreparedStatement[] = [];
	for (const [normalizedName, groupName] of normalizedNames) {
		statements.push(database.prepare(`INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at)
			SELECT ?, id, ?, ?, ?, ? FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			ON CONFLICT(list_id, normalized_group_name) DO NOTHING`)
			.bind(crypto.randomUUID(), groupName, normalizedName, now, now, list.listId, ownerId, baseRevision));
	}
	statements.push(database.prepare(`DELETE FROM contact_group_members
		WHERE list_id = ? AND contact_id = ?
		AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
		AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND deleted_at IS NULL)`)
		.bind(list.listId, contactId, list.listId, ownerId, baseRevision, contactId, list.listId));
	for (const normalizedName of normalizedNames.keys()) {
		statements.push(database.prepare(`INSERT INTO contact_group_members (list_id, group_id, contact_id)
			SELECT groups.list_id, groups.id, ? FROM contact_groups AS groups
			JOIN contact_lists AS lists ON lists.id = groups.list_id
			WHERE groups.list_id = ? AND groups.normalized_group_name = ? AND lists.owner_user_id = ? AND lists.list_revision = ?
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = groups.list_id AND deleted_at IS NULL)
			ON CONFLICT(group_id, contact_id) DO NOTHING`)
			.bind(contactId, list.listId, normalizedName, ownerId, baseRevision, contactId));
	}
	statements.push(database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
		WHERE id = ? AND owner_user_id = ? AND list_revision = ? AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = contact_lists.id AND deleted_at IS NULL)
		RETURNING list_revision AS listRevision`).bind(now, list.listId, ownerId, baseRevision, contactId));
	statements.push(database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(list.listId, ownerId));
	const results = await database.batch(statements);
	const revisionResult = results[statements.length - 2].results[0] as { listRevision: number } | undefined;
	if (!revisionResult) {
		const current = results[statements.length - 1].results[0] as { listRevision: number } | undefined;
		return current ? { status: 'stale' } : { status: 'not-found' };
	}
	const groups = await database.prepare(`SELECT id, group_name AS groupName FROM contact_groups
		WHERE list_id = ? AND normalized_group_name IN (${Array.from(normalizedNames.keys(), () => '?').join(',') || "''"})
		ORDER BY normalized_group_name, id`).bind(list.listId, ...normalizedNames.keys()).all<{ id: string; groupName: string }>();
	return { status: 'updated', listRevision: revisionResult.listRevision, groups: groups.results };
}

function validateGroupName(value: unknown): { name: string; key: string } | null {
	if (typeof value !== 'string' || Array.from(value).length > 200 || value.includes(':')) return null;
	const key = normalizeNameKey(value);
	return key ? { name: value, key } : null;
}

export async function createContactGroup(database: D1Database, ownerId: string, value: unknown, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const group = validateGroupName(value);
	if (!group) return { status: 'invalid' as const };
	const groupId = crypto.randomUUID();
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at)
			SELECT ?, contact_lists.id, ?, ?, ?, ? FROM contact_lists WHERE owner_user_id = ? AND list_revision = ?
			ON CONFLICT(list_id, normalized_group_name) DO NOTHING RETURNING id, group_name AS groupName`)
			.bind(groupId, group.name, group.key, now, now, ownerId, baseRevision),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE owner_user_id = ? AND list_revision = ? AND EXISTS (SELECT 1 FROM contact_groups WHERE id = ?)
			RETURNING list_revision AS listRevision`).bind(now, ownerId, baseRevision, groupId),
		database.prepare('SELECT id, list_revision AS listRevision FROM contact_lists WHERE owner_user_id = ?').bind(ownerId),
		database.prepare(`SELECT contact_groups.id, contact_groups.group_name AS groupName FROM contact_groups
			JOIN contact_lists ON contact_lists.id = contact_groups.list_id
			WHERE contact_lists.owner_user_id = ? AND normalized_group_name = ?`).bind(ownerId, group.key)
	]);
	const inserted = results[0].results[0] as { id: string; groupName: string } | undefined;
	const revision = results[1].results[0] as { listRevision: number } | undefined;
	if (inserted && revision) return { status: 'created' as const, ...inserted, listRevision: revision.listRevision };
	const current = results[2].results[0] as { id: string; listRevision: number } | undefined;
	if (!current) return { status: 'not-found' as const };
	if (current.listRevision !== baseRevision) return { status: 'stale' as const };
	const existing = results[3].results[0] as { id: string; groupName: string } | undefined;
	return existing ? { status: 'duplicate' as const } : { status: 'not-found' as const };
}

export async function renameContactGroup(database: D1Database, ownerId: string, groupId: string, value: unknown, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const group = validateGroupName(value);
	if (!group) return { status: 'invalid' as const };
	const owned = await database.prepare(`SELECT groups.list_id AS listId
		FROM contact_groups AS groups JOIN contact_lists AS lists ON lists.id = groups.list_id
		WHERE lists.owner_user_id = ? AND groups.id = ?`).bind(ownerId, groupId).first<{ listId: string }>();
	if (!owned) return { status: 'not-found' as const };
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`UPDATE contact_groups SET group_name = ?, normalized_group_name = ?, updated_at = ?
			WHERE id = ? AND list_id = ?
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = contact_groups.list_id AND owner_user_id = ? AND list_revision = ?)
			AND NOT EXISTS (SELECT 1 FROM contact_groups AS other WHERE other.list_id = contact_groups.list_id AND other.normalized_group_name = ? AND other.id <> contact_groups.id)
			RETURNING id, group_name AS groupName`)
			.bind(group.name, group.key, now, groupId, owned.listId, ownerId, baseRevision, group.key),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ? AND EXISTS (SELECT 1 FROM contact_groups WHERE id = ? AND updated_at = ?)
			RETURNING list_revision AS listRevision`).bind(now, owned.listId, ownerId, baseRevision, groupId, now),
		database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(owned.listId, ownerId),
		database.prepare('SELECT id FROM contact_groups WHERE list_id = ? AND normalized_group_name = ? AND id <> ?').bind(owned.listId, group.key, groupId)
	]);
	const renamed = results[0].results[0] as { id: string; groupName: string } | undefined;
	const revision = results[1].results[0] as { listRevision: number } | undefined;
	if (renamed && revision) return { status: 'renamed' as const, ...renamed, listRevision: revision.listRevision };
	const current = results[2].results[0] as { listRevision: number } | undefined;
	if (current && current.listRevision !== baseRevision) return { status: 'stale' as const };
	if (results[3].results[0]) return { status: 'duplicate' as const };
	return { status: 'not-found' as const };
}

export async function deleteContactGroup(database: D1Database, ownerId: string, groupId: string, baseRevision: number) {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' as const };
	const owned = await database.prepare(`SELECT groups.list_id AS listId
		FROM contact_groups AS groups JOIN contact_lists AS lists ON lists.id = groups.list_id
		WHERE lists.owner_user_id = ? AND groups.id = ?`).bind(ownerId, groupId).first<{ listId: string }>();
	if (!owned) return { status: 'not-found' as const };
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`DELETE FROM contact_group_members WHERE group_id = ? AND list_id = ?
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)`)
			.bind(groupId, owned.listId, owned.listId, ownerId, baseRevision),
		database.prepare(`DELETE FROM contact_groups WHERE id = ? AND list_id = ?
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			RETURNING id`).bind(groupId, owned.listId, owned.listId, ownerId, baseRevision),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ? AND NOT EXISTS (SELECT 1 FROM contact_groups WHERE id = ? AND list_id = ?)
			RETURNING list_revision AS listRevision`).bind(now, owned.listId, ownerId, baseRevision, groupId, owned.listId),
		database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(owned.listId, ownerId)
	]);
	const deleted = results[1].results[0] as { id: string } | undefined;
	const revision = results[2].results[0] as { listRevision: number } | undefined;
	if (deleted && revision) return { status: 'deleted' as const, listRevision: revision.listRevision };
	const current = results[3].results[0] as { listRevision: number } | undefined;
	return current && current.listRevision !== baseRevision ? { status: 'stale' as const } : { status: 'not-found' as const };
}