const contactIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isEscaped(value: string, index: number): boolean {
	let slashes = 0;
	for (let cursor = index - 1; cursor >= 0 && value[cursor] === '\\'; cursor -= 1) slashes += 1;
	return slashes % 2 === 1;
}

export function serializeContactReference(fallbackLabel: string, contactId: string): string {
	if (!contactIdPattern.test(contactId)) throw new Error('Invalid contact ID');
	const escapedLabel = fallbackLabel.replace(/[\\[\]]/g, character => `\\${character}`);
	return `[${escapedLabel}](#contact-${contactId})`;
}

export function parseContactReferenceIds(text: string): string[] {
	const found = new Set<string>();
	for (let start = 0; start < text.length; start += 1) {
		if (text[start] !== '[' || isEscaped(text, start)) continue;
		let cursor = start + 1;
		let closed = false;
		while (cursor < text.length) {
			if (text[cursor] === '\\') {
				cursor += cursor + 1 < text.length ? 2 : 1;
				continue;
			}
			if (text[cursor] === '\n' || text[cursor] === '\r') break;
			if (text[cursor] === ']') {
				closed = true;
				break;
			}
			cursor += 1;
		}
		if (!closed || text.slice(cursor + 1, cursor + 11) !== '(#contact-') continue;
		const idStart = cursor + 11;
		const id = text.slice(idStart, idStart + 36);
		if (contactIdPattern.test(id) && text[idStart + 36] === ')') {
			found.add(id);
			start = idStart + 36;
		}
	}
	return [...found];
}

export async function ownedContactReferenceIds(database: D1Database, ownerId: string, listId: string, ids: string[]): Promise<string[]> {
	const owned = new Set<string>();
	for (let offset = 0; offset < ids.length; offset += 48) {
		const chunk = ids.slice(offset, offset + 48);
		const placeholders = chunk.map(() => '?').join(',');
		const result = await database.prepare(`SELECT contacts.id AS id FROM contacts
			JOIN contact_lists AS lists ON lists.id = contacts.list_id
			WHERE lists.owner_user_id = ? AND lists.id = ? AND contacts.id IN (${placeholders})
			AND (contacts.deleted_at IS NULL OR EXISTS (SELECT 1 FROM contact_trash WHERE contact_trash.list_id = contacts.list_id AND contact_trash.contact_id = contacts.id))
			UNION SELECT retired.contact_id AS id FROM contact_retired_ids AS retired
			JOIN contact_lists AS lists ON lists.id = retired.list_id
			WHERE lists.owner_user_id = ? AND lists.id = ? AND retired.contact_id IN (${placeholders})`)
			.bind(ownerId, listId, ...chunk, ownerId, listId, ...chunk).all<{ id: string }>();
		for (const row of result.results) owned.add(row.id);
	}
	return ids.filter(id => owned.has(id));
}

export async function validateOwnedContactReferenceIds(database: D1Database, ownerId: string, listId: string, notes: string): Promise<string[] | null> {
	const ids = parseContactReferenceIds(notes);
	if (ids.length > 100) return null;
	const owned = await ownedContactReferenceIds(database, ownerId, listId, ids);
	return owned.length === ids.length ? ids : null;
}