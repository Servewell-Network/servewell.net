import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commitContactImport } from '../src/contacts/import';
import { readContactTrash } from '../src/contacts/trash';

function fixture(beforeBatch?: (sqlite: Database.Database) => void, onImportPlan?: (details: string[]) => void) {
	const sqlite = new Database(':memory:');
	sqlite.pragma('foreign_keys = ON');
	sqlite.exec('CREATE TABLE auth_users (id TEXT PRIMARY KEY)');
	sqlite.exec(readFileSync('migrations/0001_contacts_lists.sql', 'utf8'));
	sqlite.exec("INSERT INTO auth_users VALUES ('owner-a'), ('owner-b')");
	const insertList = sqlite.prepare(`INSERT INTO contact_lists
		(id, owner_user_id, contact_template_id, contact_template_version, contact_schema_id, group_template_id, group_template_version, group_schema_id, created_at, updated_at)
		VALUES (?, ?, 'contact', 1, ?, 'contact-group', 1, ?, 1, 1)`);
	insertList.run('list-a', 'owner-a', 'schema-a', 'groups-a');
	insertList.run('list-b', 'owner-b', 'schema-b', 'groups-b');
	const database = {
		prepare(sql: string) {
			const statement = sqlite.prepare(sql);
			return {
				bind(...values: unknown[]) {
					if (values.length > 100) throw new Error(`D1 binding limit exceeded: ${values.length}`);
					if (onImportPlan && sql.includes('INSERT INTO contacts') && sql.includes('json_each')) {
						const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values) as { detail: string }[];
						onImportPlan(plan.map(row => row.detail));
					}
					return {
						async first() { return statement.get(...values) ?? null; },
						async all() { return { results: statement.all(...values) }; },
						execute() { return { results: statement.reader ? statement.all(...values) : (statement.run(...values), []) }; }
					};
				}
			};
		},
		async batch(statements: { execute: () => { results: unknown[] } }[]) {
			beforeBatch?.(sqlite);
			return sqlite.transaction(() => statements.map(statement => statement.execute()))();
		}
	} as unknown as D1Database;
	return { sqlite, database };
}

function csv(count: number) {
	return ['Unique Name,Groups', ...Array.from({ length: count }, (_, index) => `Person ${index},Imported`)].join('\n');
}

describe('Contacts import D1 limits and atomicity', () => {
	it('uses incoming rows to drive indexed active-name lookups', async () => {
		let plan: string[] = [];
		const { sqlite, database } = fixture(undefined, details => { plan = details; });
		try {
			expect((await commitContactImport(database, 'owner-a', csv(200), 0)).status).toBe('imported');
			const incoming = plan.findIndex(detail => /SCAN incoming\b/.test(detail));
			const lookup = plan.findIndex(detail => /SEARCH existing USING INDEX idx_contacts_active_unique_name \(list_id=\? AND normalized_unique_name=\?\)/.test(detail));
			expect(incoming).toBeGreaterThanOrEqual(0);
			expect(lookup).toBeGreaterThan(incoming);
		} finally { sqlite.close(); }
	});

	it('imports against a populated list while ignoring deleted and foreign names', async () => {
		const { sqlite, database } = fixture();
		try {
			const insert = sqlite.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, deleted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)');
			for (let index = 0; index < 1000; index += 1) insert.run(`existing-${index}`, 'list-a', `Existing ${index}`, `existing ${index}`, null);
			insert.run('deleted', 'list-a', 'Person 0', 'person 0', 1);
			insert.run('foreign', 'list-b', 'Person 1', 'person 1', null);
			expect(await commitContactImport(database, 'owner-a', csv(200), 0)).toEqual({ status: 'imported', count: 200, listRevision: 1 });
			expect(sqlite.prepare("SELECT COUNT(*) AS count FROM contacts WHERE list_id = 'list-a' AND deleted_at IS NULL").get()).toEqual({ count: 1200 });
			expect(sqlite.prepare("SELECT COUNT(*) AS count FROM contact_group_members WHERE list_id = 'list-a'").get()).toEqual({ count: 200 });
		} finally { sqlite.close(); }
	});

	it('rejects duplicate normalized names without importing any rows', async () => {
		const { sqlite, database } = fixture();
		try {
			const result = await commitContactImport(database, 'owner-a', 'Unique Name,Groups\nAlice,Imported\nALICE,Imported', 0);
			expect(result.status).toBe('invalid');
			expect(sqlite.prepare('SELECT id FROM contacts').all()).toEqual([]);
			expect(sqlite.prepare('SELECT id FROM contact_groups').all()).toEqual([]);
			expect(sqlite.prepare("SELECT list_revision FROM contact_lists WHERE id = 'list-a'").get()).toEqual({ list_revision: 0 });
		} finally { sqlite.close(); }
	});

	it.each([94, 95, 101, 200])('imports all %i rows with bounded bindings', async count => {
		const { sqlite, database } = fixture();
		try {
			expect(await commitContactImport(database, 'owner-a', csv(count), 0)).toEqual({ status: 'imported', count, listRevision: 1 });
			expect(sqlite.prepare("SELECT COUNT(*) AS count FROM contacts WHERE list_id = 'list-a'").get()).toEqual({ count });
			expect(sqlite.prepare("SELECT COUNT(*) AS count FROM contact_group_members WHERE list_id = 'list-a'").get()).toEqual({ count });
			expect(sqlite.prepare("SELECT list_revision FROM contact_lists WHERE id = 'list-b'").get()).toEqual({ list_revision: 0 });
		} finally { sqlite.close(); }
	});

	it.each(['revision', 'name'])('does not partially import after a concurrent %s change', async race => {
		const { sqlite, database } = fixture(db => {
			if (race === 'revision') db.prepare("UPDATE contact_lists SET list_revision = 1 WHERE id = 'list-a'").run();
			else db.prepare("INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES ('racer', 'list-a', 'Person 50', 'person 50', 1, 1)").run();
		});
		try {
			expect((await commitContactImport(database, 'owner-a', csv(95), 0)).status).toBe('stale');
			expect(sqlite.prepare("SELECT id FROM contacts WHERE list_id = 'list-a'").all()).toEqual(race === 'name' ? [{ id: 'racer' }] : []);
			expect(sqlite.prepare("SELECT id FROM contact_groups WHERE list_id = 'list-a'").all()).toEqual([]);
			expect(sqlite.prepare("SELECT list_revision FROM contact_lists WHERE id = 'list-a'").get()).toEqual({ list_revision: race === 'revision' ? 1 : 0 });
		} finally { sqlite.close(); }
	});

	it('rolls back the entire batch on a database error', async () => {
		const { sqlite, database } = fixture();
		try {
			sqlite.exec("CREATE TRIGGER fail_import BEFORE INSERT ON contacts WHEN NEW.unique_name = 'Person 50' BEGIN SELECT RAISE(ABORT, 'injected failure'); END");
			await expect(commitContactImport(database, 'owner-a', csv(95), 0)).rejects.toThrow('injected failure');
			expect(sqlite.prepare('SELECT id FROM contacts').all()).toEqual([]);
			expect(sqlite.prepare('SELECT id FROM contact_groups').all()).toEqual([]);
			expect(sqlite.prepare("SELECT list_revision FROM contact_lists WHERE id = 'list-a'").get()).toEqual({ list_revision: 0 });
		} finally { sqlite.close(); }
	});

	it('does not import into another owner list or accept an unknown owner', async () => {
		const { sqlite, database } = fixture();
		try {
			expect((await commitContactImport(database, 'unknown', csv(95), 0)).status).toBe('not-found');
			expect((await commitContactImport(database, 'owner-a', csv(95), 1)).status).toBe('stale');
			expect(sqlite.prepare('SELECT id FROM contacts').all()).toEqual([]);
		} finally { sqlite.close(); }
	});

	it('commits at most one concurrent import at the same revision', async () => {
		const { sqlite, database } = fixture();
		try {
			const results = await Promise.all([
				commitContactImport(database, 'owner-a', csv(95), 0),
				commitContactImport(database, 'owner-a', csv(95), 0)
			]);
			expect(results.map(result => result.status).sort()).toEqual(['imported', 'stale']);
			expect(sqlite.prepare("SELECT COUNT(*) AS count FROM contacts WHERE list_id = 'list-a'").get()).toEqual({ count: 95 });
			expect(sqlite.prepare("SELECT COUNT(*) AS count FROM contact_group_members WHERE list_id = 'list-a'").get()).toEqual({ count: 95 });
			expect(sqlite.prepare("SELECT list_revision FROM contact_lists WHERE id = 'list-a'").get()).toEqual({ list_revision: 1 });
		} finally { sqlite.close(); }
	});

	it('rejects foreign references and indexes owned references in large imports', async () => {
		const { sqlite, database } = fixture();
		try {
			const owned = '123e4567-e89b-12d3-a456-426614174000';
			const foreign = '123e4567-e89b-12d3-a456-426614174001';
			const insert = sqlite.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)');
			insert.run(owned, 'list-a', 'Owned', 'owned');
			insert.run(foreign, 'list-b', 'Foreign', 'foreign');
			const source = (id: string) => ['Unique Name,Other Notes', `Referenced,[Reference](#contact-${id})`, ...Array.from({ length: 94 }, (_, index) => `Person ${index},`)].join('\n');
			expect((await commitContactImport(database, 'owner-a', source(foreign), 0)).status).toBe('invalid');
			expect(sqlite.prepare("SELECT COUNT(*) AS count FROM contacts WHERE list_id = 'list-a'").get()).toEqual({ count: 1 });
			expect((await commitContactImport(database, 'owner-a', source(owned), 0)).status).toBe('imported');
			expect(sqlite.prepare('SELECT list_id, to_contact_id FROM contact_note_refs').all()).toEqual([{ list_id: 'list-a', to_contact_id: owned }]);
		} finally { sqlite.close(); }
	});
});

describe('Contacts Trash D1 limits and ownership', () => {
	it.each([100, 101, 205])('returns %i trashed contacts with their ordered notes only', async count => {
		const { sqlite, database } = fixture();
		try {
			const contact = sqlite.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, deleted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)');
			const trash = sqlite.prepare("INSERT INTO contact_trash (list_id, contact_id, deleted_at, group_ids_json, friend_ids_json) VALUES (?, ?, ?, '[]', '[]')");
			const note = sqlite.prepare('INSERT INTO contact_popover_notes (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1)');
			for (let index = 0; index < count; index += 1) {
				const id = `contact-${index}`;
				contact.run(id, 'list-a', `Person ${index}`, `person ${index}`, index + 1);
				trash.run('list-a', id, index + 1);
				note.run(`note-${index}-b`, 'list-a', id, 'owner-a', 'Second', 1, 2);
				note.run(`note-${index}-a`, 'list-a', id, 'owner-a', 'First', 0, 1);
			}
			contact.run('foreign', 'list-b', 'Foreign', 'foreign', 1);
			trash.run('list-b', 'foreign', 1);
			note.run('foreign-note', 'list-b', 'foreign', 'owner-b', 'Secret', 1, 1);
			const result = await readContactTrash(database, 'owner-a');
			expect(result.contacts).toHaveLength(count);
			expect(result.contacts.map(row => row.id)).toEqual(Array.from({ length: count }, (_, index) => `contact-${count - index - 1}`));
			for (const row of result.contacts) expect(row.popoverNotes.map(item => [item.body, item.isPrivate])).toEqual([['First', false], ['Second', true]]);
			expect((await readContactTrash(database, 'owner-b')).contacts.map(row => row.id)).toEqual(['foreign']);
			expect(await readContactTrash(database, 'unknown')).toEqual({ listRevision: 0, contacts: [] });
		} finally { sqlite.close(); }
	});
});