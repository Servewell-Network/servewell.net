import { getFormTemplate } from './templates';

export async function initializeContactsList(database: D1Database, ownerId: string): Promise<{ id: string; listRevision: number }> {
	const contactTemplate = getFormTemplate('contact', 1);
	const groupTemplate = getFormTemplate('contact-group', 1);
	if (!contactTemplate || !groupTemplate) throw new Error('Contacts templates unavailable');
	const listId = crypto.randomUUID();
	const contactSchemaId = crypto.randomUUID();
	const groupSchemaId = crypto.randomUUID();
	const now = Date.now();
	const results = await database.batch([
		database.prepare(`INSERT INTO contact_lists
			(id, owner_user_id, contact_template_id, contact_template_version, contact_schema_id,
			 group_template_id, group_template_version, group_schema_id, list_revision, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
			ON CONFLICT(owner_user_id) DO NOTHING`)
			.bind(listId, ownerId, contactTemplate.templateId, contactTemplate.version, contactSchemaId, groupTemplate.templateId, groupTemplate.version, groupSchemaId, now, now),
		database.prepare('INSERT INTO contact_local_schemas (id, list_id, definition_json) SELECT ?, id, ? FROM contact_lists WHERE id = ?')
			.bind(contactSchemaId, JSON.stringify(contactTemplate), listId),
		database.prepare('INSERT INTO contact_local_schemas (id, list_id, definition_json) SELECT ?, id, ? FROM contact_lists WHERE id = ?')
			.bind(groupSchemaId, JSON.stringify(groupTemplate), listId),
		database.prepare('SELECT id, list_revision AS listRevision FROM contact_lists WHERE owner_user_id = ?').bind(ownerId)
	]);
	const list = results[3].results[0] as { id: string; listRevision: number } | undefined;
	if (!list) throw new Error('Contacts initialization failed');
	return list;
}