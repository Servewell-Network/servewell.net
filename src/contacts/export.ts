type ExportRow = {
	uniqueName: string;
	casualName: string | null;
	birthdate: string | null;
	groups: string[];
	otherNotes: string | null;
	status: 'Active' | 'Trashed';
	friends: string[];
	popoverNotes: string[];
};

export function escapeCsvField(value: unknown): string {
	let text = value == null ? '' : String(value);
	if (/^[\t\r\n]|^\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/u.test(text)) text = `'${text}`;
	return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function serializeContactsCsv(rows: ExportRow[]): string {
	const header = ['Unique Name', 'Casual Name', 'Birthdate', 'Groups', 'Other Notes', 'Status', 'Friends', 'Popover Notes'];
	const lines = [header.join(',')];
	for (const row of rows) {
		lines.push([
			escapeCsvField(row.uniqueName),
			escapeCsvField(row.casualName),
			escapeCsvField(row.birthdate),
			escapeCsvField(row.groups.join('; ')),
			escapeCsvField(row.otherNotes),
			escapeCsvField(row.status),
			escapeCsvField(row.friends.join('; ')),
			escapeCsvField(row.popoverNotes.join('\n'))
		].join(','));
	}
	return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export async function readContactsExport(database: D1Database, ownerId: string): Promise<{ csv: string } | null> {
	const list = await database.prepare(`SELECT id FROM contact_lists WHERE owner_user_id = ?`).bind(ownerId)
		.first<{ id: string }>();
	if (!list) return null;

	const [contacts, groups, memberships, friendships, notes, trash] = await Promise.all([
		database.prepare(`SELECT id, unique_name AS uniqueName, casual_name AS casualName, birthdate,
			other_notes AS otherNotes, deleted_at AS deletedAt
			FROM contacts WHERE list_id = ? ORDER BY deleted_at DESC, normalized_unique_name, id`)
			.bind(list.id).all<{ id: string; uniqueName: string; casualName: string | null; birthdate: string | null; otherNotes: string | null; deletedAt: number | null }>(),
		database.prepare('SELECT id, group_name AS groupName FROM contact_groups WHERE list_id = ?').bind(list.id)
			.all<{ id: string; groupName: string }>(),
		database.prepare('SELECT contact_id AS contactId, group_id AS groupId FROM contact_group_members WHERE list_id = ?').bind(list.id)
			.all<{ contactId: string; groupId: string }>(),
		database.prepare('SELECT contact_low_id AS lowId, contact_high_id AS highId FROM contact_friends WHERE list_id = ?').bind(list.id)
			.all<{ lowId: string; highId: string }>(),
		database.prepare('SELECT target_contact_id AS contactId, body, is_private AS isPrivate FROM contact_popover_notes WHERE list_id = ? ORDER BY target_contact_id, created_at, id').bind(list.id)
			.all<{ contactId: string; body: string; isPrivate: number }>(),
		database.prepare('SELECT contact_id AS contactId, group_ids_json AS groupIdsJson, friend_ids_json AS friendIdsJson FROM contact_trash WHERE list_id = ?').bind(list.id)
			.all<{ contactId: string; groupIdsJson: string; friendIdsJson: string }>()
	]);

	const groupNames = new Map((groups.results as { id: string; groupName: string }[]).map(group => [group.id, group.groupName]));
	const groupIdsByContact = new Map<string, string[]>();
	for (const membership of memberships.results as { contactId: string; groupId: string }[]) {
		const ids = groupIdsByContact.get(membership.contactId) || [];
		ids.push(membership.groupId);
		groupIdsByContact.set(membership.contactId, ids);
	}
	const namesById = new Map((contacts.results as { id: string; uniqueName: string }[]).map(contact => [contact.id, contact.uniqueName]));
	const friendIdsByContact = new Map<string, string[]>();
	for (const friendship of friendships.results as { lowId: string; highId: string }[]) {
		friendIdsByContact.set(friendship.lowId, [...(friendIdsByContact.get(friendship.lowId) || []), friendship.highId]);
		friendIdsByContact.set(friendship.highId, [...(friendIdsByContact.get(friendship.highId) || []), friendship.lowId]);
	}
	for (const entry of trash.results) {
		groupIdsByContact.set(entry.contactId, JSON.parse(entry.groupIdsJson) as string[]);
		friendIdsByContact.set(entry.contactId, JSON.parse(entry.friendIdsJson) as string[]);
	}
	const notesByContact = new Map<string, string[]>();
	for (const note of notes.results as { contactId: string; body: string; isPrivate: number }[]) {
		const values = notesByContact.get(note.contactId) || [];
		values.push(note.body);
		notesByContact.set(note.contactId, values);
	}

	const rows: ExportRow[] = (contacts.results as { id: string; uniqueName: string; casualName: string | null; birthdate: string | null; otherNotes: string | null; deletedAt: number | null }[]).map(contact => ({
		uniqueName: contact.uniqueName,
		casualName: contact.casualName,
		birthdate: contact.birthdate,
		groups: (groupIdsByContact.get(contact.id) || []).map(id => groupNames.get(id) || '').filter(Boolean).sort(),
		otherNotes: contact.otherNotes,
		status: contact.deletedAt == null ? 'Active' : 'Trashed',
		friends: (friendIdsByContact.get(contact.id) || []).map(id => namesById.get(id) || '').filter(Boolean).sort(),
		popoverNotes: notesByContact.get(contact.id) || []
	}));
	return { csv: serializeContactsCsv(rows) };
}
