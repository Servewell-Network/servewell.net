import { getFormTemplate } from './templates';
import { validateContactFields } from './validation';
import { validateOwnedContactReferenceIds } from './references';

type CreateResult = {
	status: 'created' | 'stale' | 'duplicate' | 'not-found' | 'invalid' | 'reserved';
	id?: string;
	listRevision?: number;
	fieldErrors?: Record<string, string>;
};

export async function createContact(database: D1Database, ownerId: string, fields: Record<string, unknown>, baseRevision: number): Promise<CreateResult> {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' };
	const row = await database.prepare(`SELECT lists.id AS listId, schemas.definition_json AS definition
		FROM contact_lists AS lists JOIN contact_local_schemas AS schemas
		ON schemas.id = lists.contact_schema_id AND schemas.list_id = lists.id
		WHERE lists.owner_user_id = ? AND lists.contact_template_id = 'contact' AND lists.contact_template_version = 1`)
		.bind(ownerId).first<{ listId: string; definition: string }>();
	if (!row) return { status: 'not-found' };
	const template: NonNullable<ReturnType<typeof getFormTemplate>> = JSON.parse(row.definition);
	const validated = validateContactFields(template, fields);
	const fieldErrors = { ...validated.fieldErrors };
	for (const fieldId of ['contact.friends', 'contact.groups']) {
		const value = validated.values[fieldId];
		if (Array.isArray(value) && value.length) fieldErrors[fieldId] = 'Relationships cannot be set during contact creation yet';
	}
	if (Object.keys(fieldErrors).length || !validated.normalizedUniqueName) return { status: 'invalid', fieldErrors };
	const uniqueName = validated.values['contact.unique-name'];
	if (typeof uniqueName !== 'string') return { status: 'invalid', fieldErrors: { 'contact.unique-name': 'Required' } };
	const casualName = validated.values['contact.casual-name'];
	const birthdate = validated.values['contact.birthdate'];
	const otherNotes = validated.values['contact.other-notes'];
	const referenceIds = await validateOwnedContactReferenceIds(database, ownerId, row.listId, typeof otherNotes === 'string' ? otherNotes : '');
	if (!referenceIds) return { status: 'invalid', fieldErrors: { 'contact.other-notes': 'One or more contact references are unavailable' } };
	const contactId = crypto.randomUUID();
	const now = Date.now();
	const statements: D1PreparedStatement[] = [
		database.prepare(`INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, casual_name, birthdate, other_notes, created_at, updated_at)
			SELECT ?, lists.id, ?, ?, ?, ?, ?, ?, ? FROM contact_lists AS lists
			JOIN contact_local_schemas AS schemas ON schemas.id = lists.contact_schema_id AND schemas.list_id = lists.id
			WHERE lists.owner_user_id = ? AND lists.list_revision = ? AND schemas.definition_json = ?
			ON CONFLICT(list_id, normalized_unique_name) WHERE deleted_at IS NULL DO NOTHING RETURNING id`)
			.bind(contactId, uniqueName, validated.normalizedUniqueName, typeof casualName === 'string' ? casualName : null,
				typeof birthdate === 'string' ? birthdate : null, typeof otherNotes === 'string' ? otherNotes : null, now, now, ownerId, baseRevision, row.definition)
	];
	for (const targetId of referenceIds) {
		statements.push(database.prepare('INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id) VALUES (?, ?, ?)')
			.bind(row.listId, contactId, targetId));
	}
	const revisionIndex = statements.length;
	statements.push(database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE owner_user_id = ? AND list_revision = ? AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = contact_lists.id)
			AND (SELECT COUNT(*) FROM contact_note_refs WHERE list_id = contact_lists.id AND from_contact_id = ?) = ?
			RETURNING list_revision AS listRevision`).bind(now, ownerId, baseRevision, contactId, contactId, referenceIds.length));
	statements.push(database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE owner_user_id = ?').bind(ownerId));
	const results = await database.batch(statements);
	const inserted = results[0].results[0] as { id: string } | undefined;
	const updated = results[revisionIndex].results[0] as { listRevision: number } | undefined;
	if (inserted && updated) return { status: 'created', id: inserted.id, listRevision: updated.listRevision };
	const current = results[revisionIndex + 1].results[0] as { listRevision: number } | undefined;
	if (!current) return { status: 'not-found' };
	if (current.listRevision !== baseRevision) return { status: 'stale' };
	return { status: 'duplicate' };
}

export async function createNameOnlyContact(database: D1Database, ownerId: string, name: string, baseRevision: number): Promise<CreateResult> {
	const result = await createContact(database, ownerId, { 'contact.unique-name': name }, baseRevision);
	return {
		status: result.status,
		...(result.id ? { id: result.id } : {}),
		...(result.listRevision !== undefined ? { listRevision: result.listRevision } : {})
	};
}

export async function createFriendContact(database: D1Database, ownerId: string, targetContactId: string, name: string, baseRevision: number): Promise<CreateResult> {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' };
	const row = await database.prepare(`SELECT lists.id AS listId, schemas.definition_json AS definition
		FROM contact_lists AS lists
		JOIN contact_local_schemas AS schemas ON schemas.id = lists.contact_schema_id AND schemas.list_id = lists.id
		JOIN contacts AS target ON target.list_id = lists.id AND target.id = ? AND target.deleted_at IS NULL
		WHERE lists.owner_user_id = ? AND lists.contact_template_id = 'contact' AND lists.contact_template_version = 1`)
		.bind(targetContactId, ownerId).first<{ listId: string; definition: string }>();
	if (!row) return { status: 'not-found' };
	const template: NonNullable<ReturnType<typeof getFormTemplate>> = JSON.parse(row.definition);
	const validated = validateContactFields(template, { 'contact.unique-name': name });
	if (Object.keys(validated.fieldErrors).length || !validated.normalizedUniqueName) return { status: 'invalid', fieldErrors: validated.fieldErrors };
	const contactId = crypto.randomUUID();
	const [lowId, highId] = [contactId, targetContactId].sort();
	const now = Date.now();
	const noActiveLease = 'NOT EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = ? AND contact_id = ? AND lease_until > ?)';
	const results = await database.batch([
		database.prepare(`INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at)
			SELECT ?, lists.id, ?, ?, ?, ? FROM contact_lists AS lists
			JOIN contact_local_schemas AS schemas ON schemas.id = lists.contact_schema_id AND schemas.list_id = lists.id
			WHERE lists.id = ? AND lists.owner_user_id = ? AND lists.list_revision = ? AND schemas.definition_json = ?
			AND EXISTS (SELECT 1 FROM contacts AS target WHERE target.id = ? AND target.list_id = lists.id AND target.deleted_at IS NULL)
			AND ${noActiveLease}
			ON CONFLICT(list_id, normalized_unique_name) WHERE deleted_at IS NULL DO NOTHING RETURNING id`)
			.bind(contactId, name, validated.normalizedUniqueName, now, now, row.listId, ownerId, baseRevision, row.definition, targetContactId, row.listId, targetContactId, now),
		database.prepare(`INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id)
			SELECT lists.id, ?, ? FROM contact_lists AS lists
			WHERE lists.id = ? AND lists.owner_user_id = ? AND lists.list_revision = ?
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = lists.id AND deleted_at IS NULL)
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = lists.id AND deleted_at IS NULL)
			AND ${noActiveLease}
			ON CONFLICT(contact_low_id, contact_high_id) DO NOTHING RETURNING contact_low_id`)
			.bind(lowId, highId, row.listId, ownerId, baseRevision, contactId, targetContactId, row.listId, targetContactId, now),
		database.prepare(`UPDATE contacts SET revision = revision + 1, updated_at = ? WHERE list_id = ? AND id = ? AND deleted_at IS NULL
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND EXISTS (SELECT 1 FROM contact_friends WHERE list_id = ? AND contact_low_id = ? AND contact_high_id = ?)
			AND ${noActiveLease}`)
			.bind(now, row.listId, targetContactId, row.listId, ownerId, baseRevision, row.listId, lowId, highId, row.listId, targetContactId, now),
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ? AND list_revision = ?
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = contact_lists.id)
			AND EXISTS (SELECT 1 FROM contact_friends WHERE list_id = contact_lists.id AND contact_low_id = ? AND contact_high_id = ?)
			AND ${noActiveLease}
			RETURNING list_revision AS listRevision`).bind(now, row.listId, ownerId, baseRevision, contactId, lowId, highId, row.listId, targetContactId, now),
		database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(row.listId, ownerId)
	]);
	const inserted = results[0].results[0] as { id: string } | undefined;
	const updated = results[3].results[0] as { listRevision: number } | undefined;
	if (inserted && updated) return { status: 'created', id: inserted.id, listRevision: updated.listRevision };
	const current = results[4].results[0] as { listRevision: number } | undefined;
	if (!current) return { status: 'not-found' };
	if (current.listRevision !== baseRevision) return { status: 'stale' };
	const active = await database.prepare(`SELECT 1 WHERE NOT (${noActiveLease})`).bind(row.listId, targetContactId, Date.now()).first();
	if (active) return { status: 'reserved' };
	return { status: 'duplicate' };
}

export async function updateContact(database: D1Database, ownerId: string, contactId: string, fields: Record<string, unknown>, baseRevision: number, leaseId: string, tabId: string): Promise<CreateResult | { status: 'lease-expired' } | { status: 'updated'; id: string; listRevision: number; revision: number }> {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) return { status: 'invalid' };
	const row = await database.prepare(`SELECT lists.id AS listId, lists.list_revision AS listRevision, target.revision AS contactRevision, schemas.definition_json AS definition
		FROM contact_lists AS lists
		JOIN contact_local_schemas AS schemas ON schemas.id = lists.contact_schema_id AND schemas.list_id = lists.id
		JOIN contacts AS target ON target.list_id = lists.id AND target.id = ? AND target.deleted_at IS NULL
		WHERE lists.owner_user_id = ? AND lists.contact_template_id = 'contact' AND lists.contact_template_version = 1`)
		.bind(contactId, ownerId).first<{ listId: string; listRevision: number; contactRevision: number; definition: string }>();
	if (!row) return { status: 'not-found' };
	if (row.contactRevision !== baseRevision) return { status: 'stale' };
	if (!leaseId || !tabId) return { status: 'lease-expired' };
	const template: NonNullable<ReturnType<typeof getFormTemplate>> = JSON.parse(row.definition);
	const validated = validateContactFields(template, fields);
	const fieldErrors = { ...validated.fieldErrors };
	for (const fieldId of ['contact.friends', 'contact.groups']) {
		const value = validated.values[fieldId];
		if (Array.isArray(value) && value.length) fieldErrors[fieldId] = 'Relationships cannot be updated here yet';
	}
	const uniqueName = validated.values['contact.unique-name'];
	if (Object.keys(fieldErrors).length || !validated.normalizedUniqueName || typeof uniqueName !== 'string') {
		return { status: 'invalid', fieldErrors };
	}
	const casualName = validated.values['contact.casual-name'];
	const birthdate = validated.values['contact.birthdate'];
	const otherNotes = validated.values['contact.other-notes'];
	const referenceIds = await validateOwnedContactReferenceIds(database, ownerId, row.listId, typeof otherNotes === 'string' ? otherNotes : '');
	if (!referenceIds) return { status: 'invalid', fieldErrors: { 'contact.other-notes': 'One or more contact references are unavailable' } };
	const now = Date.now();
	const writeLeaseId = crypto.randomUUID();
	const statements: D1PreparedStatement[] = [
		database.prepare(`UPDATE contact_reservations SET lease_id = ?
			WHERE list_id = ? AND contact_id = ? AND user_id = ? AND lease_id = ? AND tab_id = ?
			AND lease_until > (julianday('now') - 2440587.5) * 86400000
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND revision = ? AND deleted_at IS NULL)`)
			.bind(writeLeaseId, row.listId, contactId, ownerId, leaseId, tabId, contactId, row.listId, baseRevision),
		database.prepare(`UPDATE contacts SET unique_name = ?, normalized_unique_name = ?, casual_name = ?, birthdate = ?, other_notes = ?, revision = revision + 1, updated_at = ?
			WHERE id = ? AND list_id = ? AND revision = ? AND deleted_at IS NULL
			AND EXISTS (SELECT 1 FROM contact_lists WHERE id = contacts.list_id AND owner_user_id = ?)
			AND EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = contacts.list_id AND contact_id = contacts.id
				AND user_id = ? AND lease_id = ? AND tab_id = ? AND lease_until > (julianday('now') - 2440587.5) * 86400000)
			AND NOT EXISTS (SELECT 1 FROM contacts AS other WHERE other.list_id = contacts.list_id AND other.normalized_unique_name = ? AND other.id <> contacts.id AND other.deleted_at IS NULL)
			RETURNING revision`)
			.bind(uniqueName, validated.normalizedUniqueName, typeof casualName === 'string' ? casualName : null,
				typeof birthdate === 'string' ? birthdate : null, typeof otherNotes === 'string' ? otherNotes : null, now,
				contactId, row.listId, row.contactRevision, ownerId, ownerId, writeLeaseId, tabId, validated.normalizedUniqueName),
		database.prepare(`DELETE FROM contact_note_refs WHERE list_id = ? AND from_contact_id = ?
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND revision = ?)
			AND EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = ? AND contact_id = ? AND lease_id = ?)`)
			.bind(row.listId, contactId, contactId, row.listId, row.contactRevision + 1, row.listId, contactId, writeLeaseId)
	];
	for (const targetId of referenceIds) {
		statements.push(database.prepare(`INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id)
			SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND revision = ?)
			AND EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = ? AND contact_id = ? AND lease_id = ?)`)
			.bind(row.listId, contactId, targetId, contactId, row.listId, row.contactRevision + 1, row.listId, contactId, writeLeaseId));
	}
	const revisionIndex = statements.length;
	statements.push(
		database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
			WHERE id = ? AND owner_user_id = ?
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = contact_lists.id AND revision = ?)
			AND EXISTS (SELECT 1 FROM contact_reservations WHERE list_id = contact_lists.id AND contact_id = ? AND lease_id = ?)
			AND (SELECT COUNT(*) FROM contact_note_refs WHERE list_id = contact_lists.id AND from_contact_id = ?) = ?
			RETURNING list_revision AS listRevision`).bind(now, row.listId, ownerId, contactId, row.contactRevision + 1, contactId, writeLeaseId, contactId, referenceIds.length),
		database.prepare('SELECT list_revision AS listRevision FROM contact_lists WHERE id = ? AND owner_user_id = ?').bind(row.listId, ownerId),
		database.prepare('SELECT id FROM contacts WHERE id = ? AND list_id = ?').bind(contactId, row.listId),
		database.prepare('SELECT id FROM contacts WHERE list_id = ? AND normalized_unique_name = ? AND id <> ? AND deleted_at IS NULL').bind(row.listId, validated.normalizedUniqueName, contactId),
		database.prepare(`DELETE FROM contact_reservations WHERE list_id = ? AND contact_id = ? AND lease_id = ?
			AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ? AND revision = ?)`)
			.bind(row.listId, contactId, writeLeaseId, contactId, row.listId, baseRevision + 1),
		database.prepare('UPDATE contact_reservations SET lease_id = ? WHERE list_id = ? AND contact_id = ? AND lease_id = ?')
			.bind(leaseId, row.listId, contactId, writeLeaseId)
	);
	const results = await database.batch(statements);
	const updated = results[1].results[0] as { revision: number } | undefined;
	const list = results[revisionIndex].results[0] as { listRevision: number } | undefined;
	if (updated && list) return { status: 'updated', id: contactId, listRevision: list.listRevision, revision: updated.revision };
	const current = results[revisionIndex + 1].results[0] as { listRevision: number } | undefined;
	if (!current) return { status: 'not-found' };
	if (!(results[revisionIndex + 2].results[0])) return { status: 'not-found' };
	if (results[revisionIndex + 3].results[0]) return { status: 'duplicate' };
	return { status: 'lease-expired' };
}
