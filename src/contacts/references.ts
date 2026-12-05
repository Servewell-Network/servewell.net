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

export async function validateOwnedContactReferenceIds(database: D1Database, ownerId: string, listId: string, notes: string): Promise<string[] | null> {
	const ids = parseContactReferenceIds(notes);
	if (ids.length > 100) return null;
	if (!ids.length) return [];
	const placeholders = ids.map(() => '?').join(',');
	const result = await database.prepare(`SELECT
		(SELECT COUNT(DISTINCT contacts.id) FROM contacts WHERE contacts.list_id = lists.id AND contacts.deleted_at IS NULL AND contacts.id IN (${placeholders})) +
		(SELECT COUNT(DISTINCT contacts.id) FROM contacts JOIN contact_trash ON contact_trash.list_id = contacts.list_id AND contact_trash.contact_id = contacts.id WHERE contacts.list_id = lists.id AND contacts.id IN (${placeholders})) +
		(SELECT COUNT(DISTINCT contact_retired_ids.contact_id) FROM contact_retired_ids WHERE contact_retired_ids.list_id = lists.id AND contact_retired_ids.contact_id IN (${placeholders})) AS count
		FROM contact_lists AS lists WHERE lists.owner_user_id = ? AND lists.id = ?`)
		.bind(...ids, ...ids, ...ids, ownerId, listId).first<{ count: number }>();
	return result?.count === ids.length ? ids : null;
}