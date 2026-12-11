import { getFormTemplate } from './templates';
import { normalizeNameKey } from './normalization';
import { validateContactFields } from './validation';
import { parseContactReferenceIds, validateOwnedContactReferenceIds } from './references';

export type ParsedImport = {
	delimiter: ',' | '\t';
	headers: string[];
	rows: { line: number; values: string[] }[];
};

function detectDelimiter(source: string): ',' | '\t' {
	let commas = 0;
	let tabs = 0;
	let quoted = false;
	for (let index = 0; index < source.length; index += 1) {
		const character = source[index];
		if (character === '"') {
			if (quoted && source[index + 1] === '"') index += 1;
			else quoted = !quoted;
		} else if (!quoted && (character === '\n' || character === '\r')) break;
		else if (!quoted && character === ',') commas += 1;
		else if (!quoted && character === '\t') tabs += 1;
	}
	return tabs > commas ? '\t' : ',';
}

function parseRows(source: string, delimiter: ',' | '\t'): { line: number; values: string[] }[] {
	const rows: { line: number; values: string[] }[] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	let closedQuote = false;
	let line = 1;
	let rowLine = 1;
	let rowHasContent = false;
	for (let index = 0; index < source.length; index += 1) {
		const character = source[index];
		if (quoted) {
			if (character === '"') {
				if (source[index + 1] === '"') {
					cell += '"';
					index += 1;
				} else {
					quoted = false;
					closedQuote = true;
				}
			} else if (character === '\r' && source[index + 1] === '\n') {
				cell += '\n';
				index += 1;
				line += 1;
			} else {
				cell += character;
				if (character === '\n' || character === '\r') line += 1;
			}
			rowHasContent = true;
			continue;
		}
		if (closedQuote && character !== delimiter && character !== '\r' && character !== '\n' && character !== ' ' && character !== '\t') {
			throw new Error(`Unexpected character after quoted value at row ${line}`);
		}
		if (character === '"' && !cell && !closedQuote) {
			quoted = true;
			rowHasContent = true;
		} else if (character === delimiter) {
			row.push(cell);
			cell = '';
			closedQuote = false;
			rowHasContent = true;
		} else if (character === '\r' || character === '\n') {
			row.push(cell);
			if (rowHasContent || row.some(value => value.length)) rows.push({ line: rowLine, values: row });
			row = [];
			cell = '';
			closedQuote = false;
			rowHasContent = false;
			if (character === '\r' && source[index + 1] === '\n') index += 1;
			line += 1;
			rowLine = line;
		} else if (closedQuote && (character === ' ' || character === '\t')) {
			continue;
		} else {
			cell += character;
			if (character.trim()) rowHasContent = true;
		}
	}
	if (quoted) throw new Error(`Unclosed quoted value at row ${rowLine}`);
	row.push(cell);
	if (rowHasContent || row.some(value => value.length)) rows.push({ line: rowLine, values: row });
	return rows;
}

export function parseContactImport(source: string): ParsedImport {
	if (!source.trim()) throw new Error('Import file is empty');
	const delimiter = detectDelimiter(source);
	const rows = parseRows(source.replace(/^\uFEFF/, ''), delimiter);
	if (!rows.length) throw new Error('Import file has no header row');
	const headers = rows[0].values.map(value => value.trim());
	return { delimiter, headers, rows: rows.slice(1).filter(row => row.values.some(value => value.length > 0)) };
}

const importFields = new Map([
	['unique name', 'contact.unique-name'],
	['casual name', 'contact.casual-name'],
	['birthdate', 'contact.birthdate'],
	['groups', 'contact.groups'],
	['other notes', 'contact.other-notes']
]);

type ImportRow = { line: number; values: Record<string, unknown>; errors: { column?: string; message: string }[]; groupNames: string[] };
type ImportPreview = { status: 'valid' | 'invalid' | 'stale' | 'not-found'; listRevision?: number; delimiter?: ',' | '\t'; rows?: ImportRow[]; newGroups?: string[]; errors?: { line: number; column?: string; message: string }[] };

export async function previewContactImport(database: D1Database, ownerId: string, source: string, baseRevision: number): Promise<ImportPreview> {
	if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 || new TextEncoder().encode(source).byteLength > 128 * 1024) {
		return { status: 'invalid', errors: [{ line: 1, message: 'Import is invalid or exceeds 128 KB' }] };
	}
	let parsed: ParsedImport;
	try {
		parsed = parseContactImport(source);
	} catch (error) {
		return { status: 'invalid', errors: [{ line: 1, message: error instanceof Error ? error.message : 'Could not parse import file' }] };
	}
	const list = await database.prepare(`SELECT id, list_revision AS listRevision FROM contact_lists WHERE owner_user_id = ?`)
		.bind(ownerId).first<{ id: string; listRevision: number }>();
	if (!list) return { status: 'not-found' };
	if (list.listRevision !== baseRevision) return { status: 'stale', listRevision: list.listRevision };
	const template = getFormTemplate('contact', 1);
	if (!template) return { status: 'invalid', errors: [{ line: 1, message: 'Contact template unavailable' }] };
	const errors: { line: number; column?: string; message: string }[] = [];
	const headerKeys = parsed.headers.map(header => normalizeNameKey(header));
	const normalizedHeaders = headerKeys.map(key => importFields.get(key));
	for (let index = 0; index < parsed.headers.length; index += 1) {
		const header = parsed.headers[index];
		if (!header) errors.push({ line: 1, column: String(index + 1), message: 'Header name is required' });
		else if (!normalizedHeaders[index]) errors.push({ line: 1, column: header, message: headerKeys[index] === 'friends' ? 'Friends cannot be imported yet' : 'Unknown column' });
		if (headerKeys.indexOf(headerKeys[index]) !== index) errors.push({ line: 1, column: header, message: 'Duplicate column' });
	}
	const uniqueNameIndex = normalizedHeaders.indexOf('contact.unique-name');
	if (uniqueNameIndex < 0) errors.push({ line: 1, column: 'Unique Name', message: 'Unique Name column is required' });
	if (!parsed.rows.length) errors.push({ line: 2, message: 'Import has no contact rows' });
	const existing = await database.prepare('SELECT normalized_unique_name FROM contacts WHERE list_id = ? AND deleted_at IS NULL').bind(list.id).all<{ normalized_unique_name: string }>();
	const seenNames = new Set(existing.results.map(row => row.normalized_unique_name));
	const existingGroups = await database.prepare('SELECT normalized_group_name FROM contact_groups WHERE list_id = ?').bind(list.id).all<{ normalized_group_name: string }>();
	const existingGroupKeys = new Set(existingGroups.results.map(group => group.normalized_group_name));
	const rows: ImportRow[] = [];
	const newGroups = new Map<string, string>();
	for (const row of parsed.rows) {
		const rowErrors: ImportRow['errors'] = [];
		if (row.values.length !== parsed.headers.length) rowErrors.push({ message: 'Column count does not match the header' });
		const input: Record<string, unknown> = {};
		for (let index = 0; index < parsed.headers.length; index += 1) {
			const fieldId = normalizedHeaders[index];
			if (!fieldId || fieldId === 'contact.friends') continue;
			const value = row.values[index] ?? '';
			input[fieldId] = fieldId === 'contact.groups' ? (value ? value.split(';').map(name => name.trim()).filter(Boolean) : []) : value;
		}
		const validated = validateContactFields(template, input);
		for (const [fieldId, message] of Object.entries(validated.fieldErrors)) rowErrors.push({ column: parsed.headers[normalizedHeaders.indexOf(fieldId)] || fieldId, message });
		const uniqueName = input['contact.unique-name'];
		if (typeof uniqueName === 'string') {
			const key = normalizeNameKey(uniqueName);
			if (key && seenNames.has(key)) rowErrors.push({ column: 'Unique Name', message: 'Duplicate normalized unique name' });
			if (key) seenNames.add(key);
		}
		const groupNames = Array.isArray(input['contact.groups']) ? input['contact.groups'] as string[] : [];
		const notes = typeof input['contact.other-notes'] === 'string' ? input['contact.other-notes'] : '';
		if (parseContactReferenceIds(notes).length && !await validateOwnedContactReferenceIds(database, ownerId, list.id, notes)) {
			rowErrors.push({ column: 'Other Notes', message: 'One or more contact references are unavailable' });
		}
		for (const groupName of groupNames) {
			const key = normalizeNameKey(groupName);
			if (!key || Array.from(groupName).length > 200 || groupName.includes(':')) rowErrors.push({ column: 'Groups', message: `Invalid group name: ${groupName}` });
			else if (!existingGroupKeys.has(key) && !newGroups.has(key)) newGroups.set(key, groupName);
		}
		for (const error of rowErrors) errors.push({ line: row.line, ...error });
		rows.push({ line: row.line, values: validated.values, errors: rowErrors, groupNames });
	}
	return {
		status: errors.length ? 'invalid' : 'valid',
		listRevision: list.listRevision,
		delimiter: parsed.delimiter,
		rows,
		newGroups: [...newGroups.values()],
		errors
	};
}

export async function commitContactImport(database: D1Database, ownerId: string, source: string, baseRevision: number) {
	const preview = await previewContactImport(database, ownerId, source, baseRevision);
	if (preview.status !== 'valid') return preview;
	const list = await database.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ? AND list_revision = ?')
		.bind(ownerId, baseRevision).first<{ id: string }>();
	if (!list) return { status: 'stale' as const };
	const rows = preview.rows || [];
	const now = Date.now();
	const statements: D1PreparedStatement[] = [];
	const contactRows = rows.map(row => {
		const values = row.values;
		const uniqueName = values['contact.unique-name'] as string;
		return {
			id: crypto.randomUUID(), uniqueName, normalizedName: normalizeNameKey(uniqueName),
			casualName: values['contact.casual-name'] || null, birthdate: values['contact.birthdate'] || null,
			otherNotes: values['contact.other-notes'] || null, groupNames: row.groupNames
		};
	});
	const contactsJson = JSON.stringify(contactRows);
	const contactIdsJson = JSON.stringify(contactRows.map(contact => contact.id));
	statements.push(database.prepare(`INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, casual_name, birthdate, other_notes, created_at, updated_at)
		SELECT json_extract(import.value, '$.id'), ?, json_extract(import.value, '$.uniqueName'), json_extract(import.value, '$.normalizedName'),
			json_extract(import.value, '$.casualName'), json_extract(import.value, '$.birthdate'), json_extract(import.value, '$.otherNotes'), ?, ?
		FROM json_each(?) AS import
		WHERE EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
		AND NOT EXISTS (SELECT 1 FROM json_each(?) AS incoming CROSS JOIN contacts AS existing
			WHERE existing.list_id = ? AND existing.deleted_at IS NULL
			AND existing.normalized_unique_name = json_extract(incoming.value, '$.normalizedName'))`)
		.bind(list.id, now, now, contactsJson, list.id, ownerId, baseRevision, contactsJson, list.id));
	for (const groupName of preview.newGroups || []) {
		statements.push(database.prepare(`INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at)
			SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM contact_lists WHERE id = ? AND owner_user_id = ? AND list_revision = ?)
			AND (SELECT COUNT(*) FROM contacts WHERE list_id = ? AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))) = ?
			ON CONFLICT(list_id, normalized_group_name) DO NOTHING`)
			.bind(crypto.randomUUID(), list.id, groupName, normalizeNameKey(groupName), now, now,
				list.id, ownerId, baseRevision, list.id, contactIdsJson, contactRows.length));
	}
	for (let index = 0; index < rows.length; index += 1) {
		const notes = typeof rows[index].values['contact.other-notes'] === 'string' ? rows[index].values['contact.other-notes'] as string : '';
		for (const targetId of parseContactReferenceIds(notes)) {
			statements.push(database.prepare(`INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id)
				SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = ?)`)
				.bind(list.id, contactRows[index].id, targetId, contactRows[index].id, list.id));
		}
	}
	for (const contact of contactRows) {
		for (const groupName of contact.groupNames) {
			statements.push(database.prepare(`INSERT INTO contact_group_members (list_id, group_id, contact_id)
				SELECT groups.list_id, groups.id, ? FROM contact_groups AS groups
				WHERE groups.list_id = ? AND groups.normalized_group_name = ? AND EXISTS (SELECT 1 FROM contacts WHERE id = ? AND list_id = groups.list_id)`)
				.bind(contact.id, list.id, normalizeNameKey(groupName), contact.id));
		}
	}
	statements.push(database.prepare(`UPDATE contact_lists SET list_revision = list_revision + 1, updated_at = ?
		WHERE id = ? AND owner_user_id = ? AND list_revision = ?
		AND (SELECT COUNT(*) FROM contacts WHERE list_id = ? AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))) = ?
		RETURNING list_revision AS listRevision`)
		.bind(now, list.id, ownerId, baseRevision, list.id, contactIdsJson, contactRows.length));
	const results = await database.batch(statements);
	const updated = results[results.length - 1].results[0] as { listRevision: number } | undefined;
	if (!updated) return { status: 'stale' as const };
	return { status: 'imported' as const, count: contactRows.length, listRevision: updated.listRevision };
}