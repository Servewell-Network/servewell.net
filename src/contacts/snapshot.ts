type ContactRow = { id: string; uniqueName: string; casualName: string | null; birthdate: string | null; otherNotes: string | null; revision: number };
type GroupRow = { id: string; groupName: string };
type MembershipRow = { contactId: string; groupId: string };
type FriendshipRow = { lowId: string; highId: string };
type ListRow = { id: string; listRevision: number; templateVersion: number; schemaId: string };

export async function readContactsSnapshot(database: D1Database, ownerId: string) {
	const migrated = await database.prepare("SELECT 1 AS migrated FROM sqlite_schema WHERE type = 'table' AND name = 'contact_lists'").first<{ migrated: number }>();
	if (!migrated) return null;
	const results = await database.batch([
		database.prepare('SELECT id, list_revision AS listRevision, contact_template_version AS templateVersion, contact_schema_id AS schemaId FROM contact_lists WHERE owner_user_id = ?').bind(ownerId),
		database.prepare(`SELECT contacts.id, contacts.unique_name AS uniqueName, contacts.casual_name AS casualName,
			contacts.birthdate, contacts.other_notes AS otherNotes, contacts.revision
			FROM contacts JOIN contact_lists ON contacts.list_id = contact_lists.id
			WHERE contact_lists.owner_user_id = ? AND contacts.deleted_at IS NULL ORDER BY contacts.normalized_unique_name, contacts.id`).bind(ownerId),
		database.prepare(`SELECT contact_groups.id, contact_groups.group_name AS groupName
			FROM contact_groups JOIN contact_lists ON contact_groups.list_id = contact_lists.id
			WHERE contact_lists.owner_user_id = ? ORDER BY contact_groups.normalized_group_name, contact_groups.id`).bind(ownerId),
		database.prepare(`SELECT contact_group_members.contact_id AS contactId, contact_group_members.group_id AS groupId
			FROM contact_group_members JOIN contact_lists ON contact_group_members.list_id = contact_lists.id
			WHERE contact_lists.owner_user_id = ? ORDER BY contact_group_members.group_id`).bind(ownerId),
		database.prepare(`SELECT contact_friends.contact_low_id AS lowId, contact_friends.contact_high_id AS highId
			FROM contact_friends JOIN contact_lists ON contact_friends.list_id = contact_lists.id
			WHERE contact_lists.owner_user_id = ? ORDER BY contact_friends.contact_low_id, contact_friends.contact_high_id`).bind(ownerId)
	]);
	const list = results[0].results[0] as ListRow | undefined;
	if (!list) return null;
	const contacts = (results[1].results as ContactRow[]).map(contact => ({ ...contact, groupIds: [] as string[], friendIds: [] as string[] }));
	const byId = new Map(contacts.map(contact => [contact.id, contact]));
	for (const membership of results[3].results as MembershipRow[]) byId.get(membership.contactId)?.groupIds.push(membership.groupId);
	for (const friendship of results[4].results as FriendshipRow[]) {
		byId.get(friendship.lowId)?.friendIds.push(friendship.highId);
		byId.get(friendship.highId)?.friendIds.push(friendship.lowId);
	}
	for (const contact of contacts) contact.friendIds.sort();
	return { ...list, contacts, groups: results[2].results as GroupRow[] };
}