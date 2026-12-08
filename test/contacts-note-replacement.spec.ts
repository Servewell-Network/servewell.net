import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { updateContact } from '../src/contacts/create';

const ownedId = '123e4567-e89b-12d3-a456-426614174000';
const foreignId = '123e4567-e89b-12d3-a456-426614174001';
const missingId = '123e4567-e89b-12d3-a456-426614174002';
const legacyBody = `[Owned](#contact-${ownedId}) [Foreign](#contact-${foreignId}) [Missing](#contact-${missingId})`;

function fixture() {
	const sqlite = new Database(':memory:');
	sqlite.pragma('foreign_keys = ON');
	sqlite.exec('CREATE TABLE auth_users (id TEXT PRIMARY KEY)');
	sqlite.exec(readFileSync('migrations/0001_contacts_lists.sql', 'utf8'));
	sqlite.exec("INSERT INTO auth_users VALUES ('owner-a'), ('owner-b')");
	const insertList = sqlite.prepare(`INSERT INTO contact_lists
		(id, owner_user_id, contact_template_id, contact_template_version, contact_schema_id, group_template_id, group_template_version, group_schema_id, created_at, updated_at)
		VALUES (?, ?, 'contact', 1, ?, 'contact-group', 1, ?, 1, 1)`);
	insertList.run('list-a', 'owner-a', 'schema-a', 'group-a');
	insertList.run('list-b', 'owner-b', 'schema-b', 'group-b');
	const insertSchema = sqlite.prepare('INSERT INTO contact_local_schemas (id, list_id, definition_json) VALUES (?, ?, ?)');
	const definition = readFileSync('src/contacts/contact-v1.json', 'utf8');
	insertSchema.run('schema-a', 'list-a', definition);
	insertSchema.run('schema-b', 'list-b', definition);
	const insertContact = sqlite.prepare(`INSERT INTO contacts
		(id, list_id, unique_name, normalized_unique_name, other_notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)`);
	insertContact.run('target', 'list-a', 'Target', 'target', legacyBody);
	insertContact.run(ownedId, 'list-a', 'Owned', 'owned', null);
	insertContact.run(foreignId, 'list-b', 'Foreign', 'foreign', null);
	sqlite.prepare(`INSERT INTO contact_reservations
		(list_id, contact_id, user_id, tab_id, lease_id, lease_until, heartbeat_at, revision_on_acquire, created_at, updated_at)
		VALUES ('list-a', 'target', 'owner-a', 'tab', 'lease', ?, 1, 0, 1, 1)`).run(Date.now() + 300000);
	const database = {
		prepare(sql: string) {
			const statement = sqlite.prepare(sql);
			return {
				bind(...values: unknown[]) {
					return {
						async first() { return statement.get(...values) ?? null; },
						async all() { return { results: statement.all(...values) }; },
						execute() { return { results: statement.reader ? statement.all(...values) : (statement.run(...values), []) }; }
					};
				}
			};
		},
		async batch(statements: { execute: () => { results: unknown[] } }[]) {
			return sqlite.transaction(() => statements.map(statement => statement.execute()))();
		}
	} as unknown as D1Database;
	return { sqlite, database };
}

describe('contact legacy note conversion', () => {
	it.each(['replacement', 'incremental'])('converts unchanged legacy text with %s and indexes only owned references', async mode => {
		const { sqlite, database } = fixture();
		try {
			const note = { body: legacyBody, isPrivate: true };
			const result = await updateContact(database, 'owner-a', 'target', {
				'contact.unique-name': 'Target', 'contact.other-notes': ''
			}, 0, 'lease', 'tab', mode === 'replacement' ? [note] : undefined,
			mode === 'incremental' ? { upsert: [note], deleteIds: [] } : undefined);
			expect(result.status).toBe('updated');
			expect(sqlite.prepare('SELECT other_notes, revision FROM contacts WHERE id = ?').get('target')).toEqual({ other_notes: '', revision: 1 });
			expect(sqlite.prepare('SELECT body, is_private, author_user_id FROM contact_popover_notes').all()).toEqual([
				{ body: legacyBody, is_private: 1, author_user_id: 'owner-a' }
			]);
			expect(sqlite.prepare('SELECT to_contact_id FROM contact_note_refs').all()).toEqual([{ to_contact_id: ownedId }]);
		} finally {
			sqlite.close();
		}
	});

	it.each(['replacement', 'incremental'])('rejects altered or copied legacy references with %s', async mode => {
		for (const [body, otherNotes] of [[`${legacyBody} changed`, ''], [legacyBody, legacyBody]]) {
			const { sqlite, database } = fixture();
			try {
				const note = { body, isPrivate: false };
				const result = await updateContact(database, 'owner-a', 'target', {
					'contact.unique-name': 'Target', 'contact.other-notes': otherNotes
				}, 0, 'lease', 'tab', mode === 'replacement' ? [note] : undefined,
				mode === 'incremental' ? { upsert: [note], deleteIds: [] } : undefined);
				expect(result.status).toBe('invalid');
				expect(sqlite.prepare('SELECT other_notes, revision FROM contacts WHERE id = ?').get('target')).toEqual({ other_notes: legacyBody, revision: 0 });
				expect(sqlite.prepare('SELECT id FROM contact_popover_notes').all()).toEqual([]);
			} finally {
				sqlite.close();
			}
		}
	});

	it('does not bypass ownership, note ID, or lease checks during replacement', async () => {
		const { sqlite, database } = fixture();
		try {
			const fields = { 'contact.unique-name': 'Target', 'contact.other-notes': '' };
			const note = { body: legacyBody, isPrivate: false };
			expect((await updateContact(database, 'owner-b', 'target', fields, 0, 'lease', 'tab', [note])).status).toBe('not-found');
			expect((await updateContact(database, 'owner-a', 'target', fields, 0, 'lease', 'tab', [{ ...note, id: 'foreign-note' }])).status).toBe('invalid');
			expect((await updateContact(database, 'owner-a', 'target', fields, 0, 'wrong-lease', 'tab', [note])).status).toBe('lease-expired');
			expect(sqlite.prepare('SELECT other_notes, revision FROM contacts WHERE id = ?').get('target')).toEqual({ other_notes: legacyBody, revision: 0 });
			expect(sqlite.prepare('SELECT id FROM contact_popover_notes').all()).toEqual([]);
		} finally {
			sqlite.close();
		}
	});
});