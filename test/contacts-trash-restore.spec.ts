import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { restoreContact, trashContact } from '../src/contacts/trash';

function fixture(beforeBatch?: (sqlite: Database.Database) => void) {
	const sqlite = new Database(':memory:');
	sqlite.pragma('foreign_keys = ON');
	sqlite.exec('CREATE TABLE auth_users (id TEXT PRIMARY KEY)');
	sqlite.exec(readFileSync('migrations/0001_contacts_lists.sql', 'utf8'));
	sqlite.exec("INSERT INTO auth_users VALUES ('owner'); INSERT INTO contact_lists (id, owner_user_id, contact_template_id, contact_template_version, contact_schema_id, group_template_id, group_template_version, group_schema_id, created_at, updated_at) VALUES ('list', 'owner', 'contact', 1, 'schema', 'group', 1, 'groups', 1, 1)");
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
			beforeBatch?.(sqlite);
			return sqlite.transaction(() => statements.map(statement => statement.execute()))();
		}
	} as unknown as D1Database;
	const addContact = (id: string) => sqlite.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').run(id, 'list', id, id);
	const addFriend = (first: string, second: string) => sqlite.prepare('INSERT INTO contact_friends VALUES (?, ?, ?)').run('list', ...[first, second].sort());
	return { sqlite, database, addContact, addFriend };
}

describe('contact trash relationship restoration', () => {
	it.each([['alice', 'bob'], ['bob', 'alice']])('preserves friends when restoring %s before %s', async (first, second) => {
		const { sqlite, database, addContact, addFriend } = fixture();
		try {
			addContact('alice'); addContact('bob'); addFriend('alice', 'bob');
			expect((await trashContact(database, 'owner', 'alice', 0)).status).toBe('trashed');
			expect((await trashContact(database, 'owner', 'bob', 1)).status).toBe('trashed');
			expect((await restoreContact(database, 'owner', first, 2)).status).toBe('restored');
			expect((await restoreContact(database, 'owner', second, 3)).status).toBe('restored');
			expect(sqlite.prepare('SELECT contact_low_id, contact_high_id FROM contact_friends').all()).toEqual([{ contact_low_id: 'alice', contact_high_id: 'bob' }]);
		} finally { sqlite.close(); }
	});

	it.each([
		['alice', 'bob', 'carol'], ['alice', 'carol', 'bob'],
		['bob', 'alice', 'carol'], ['bob', 'carol', 'alice'],
		['carol', 'alice', 'bob'], ['carol', 'bob', 'alice']
	])('preserves all friendships when restoring %s, %s, then %s', async (...order) => {
		const { sqlite, database, addContact, addFriend } = fixture();
		try {
			for (const id of ['alice', 'bob', 'carol']) addContact(id);
			addFriend('alice', 'bob'); addFriend('alice', 'carol'); addFriend('bob', 'carol');
			for (const [revision, id] of ['alice', 'bob', 'carol'].entries()) {
				expect((await trashContact(database, 'owner', id, revision)).status).toBe('trashed');
			}
			for (const [index, id] of order.entries()) {
				expect((await restoreContact(database, 'owner', id, index + 3)).status).toBe('restored');
			}
			expect(sqlite.prepare('SELECT contact_low_id, contact_high_id FROM contact_friends ORDER BY contact_low_id, contact_high_id').all()).toEqual([
				{ contact_low_id: 'alice', contact_high_id: 'bob' },
				{ contact_low_id: 'alice', contact_high_id: 'carol' },
				{ contact_low_id: 'bob', contact_high_id: 'carol' }
			]);
		} finally { sqlite.close(); }
	});

	it('leaves the contact and all relationships in trash when an active friend is at the limit', async () => {
		const { sqlite, database, addContact, addFriend } = fixture();
		try {
			addContact('alice'); addContact('bob'); addFriend('alice', 'bob');
			expect((await trashContact(database, 'owner', 'alice', 0)).status).toBe('trashed');
			for (let index = 0; index < 100; index += 1) {
				const id = `friend-${index}`;
				addContact(id); addFriend('bob', id);
			}
			expect((await restoreContact(database, 'owner', 'alice', 1)).status).toBe('invalid');
			expect(sqlite.prepare("SELECT deleted_at IS NOT NULL AS deleted FROM contacts WHERE id = 'alice'").get()).toEqual({ deleted: 1 });
			expect(sqlite.prepare("SELECT friend_ids_json FROM contact_trash WHERE contact_id = 'alice'").get()).toEqual({ friend_ids_json: '["bob"]' });
			expect(sqlite.prepare("SELECT count(*) AS count FROM contact_friends WHERE contact_low_id = 'bob' OR contact_high_id = 'bob'").get()).toEqual({ count: 100 });
			expect(sqlite.prepare("SELECT list_revision FROM contact_lists WHERE id = 'list'").get()).toEqual({ list_revision: 1 });
			sqlite.prepare("DELETE FROM contact_friends WHERE contact_low_id = 'bob' AND contact_high_id = 'friend-0'").run();
			expect((await restoreContact(database, 'owner', 'alice', 1)).status).toBe('restored');
			expect(sqlite.prepare("SELECT count(*) AS count FROM contact_friends WHERE contact_low_id = 'bob' OR contact_high_id = 'bob'").get()).toEqual({ count: 100 });
		} finally { sqlite.close(); }
	});

	it('checks the friend limit inside the restore batch before transferring any snapshots', async () => {
		let race = false;
		const { sqlite, database, addContact, addFriend } = fixture(db => {
			if (race) db.prepare("INSERT INTO contact_friends VALUES ('list', 'bob', 'last-friend')").run();
		});
		try {
			addContact('alice'); addContact('bob'); addContact('carol'); addFriend('alice', 'bob'); addFriend('alice', 'carol');
			await trashContact(database, 'owner', 'alice', 0);
			await trashContact(database, 'owner', 'carol', 1);
			for (let index = 0; index < 99; index += 1) {
				const id = `friend-${index}`;
				addContact(id); addFriend('bob', id);
			}
			addContact('last-friend');
			race = true;
			expect((await restoreContact(database, 'owner', 'alice', 2)).status).toBe('invalid');
			expect(sqlite.prepare('SELECT contact_id, friend_ids_json FROM contact_trash ORDER BY contact_id').all()).toEqual([
				{ contact_id: 'alice', friend_ids_json: '["bob","carol"]' }, { contact_id: 'carol', friend_ids_json: '[]' }
			]);
			expect(sqlite.prepare("SELECT deleted_at IS NOT NULL AS deleted FROM contacts WHERE id = 'alice'").get()).toEqual({ deleted: 1 });
			expect(sqlite.prepare("SELECT list_revision FROM contact_lists WHERE id = 'list'").get()).toEqual({ list_revision: 2 });
		} finally { sqlite.close(); }
	});

	it('rejects a snapshot that would restore more than 100 friends to the contact', async () => {
		const { sqlite, database, addContact } = fixture();
		try {
			addContact('alice');
			const friendIds = Array.from({ length: 101 }, (_, index) => `friend-${index}`);
			for (const id of friendIds) addContact(id);
			expect((await trashContact(database, 'owner', 'alice', 0)).status).toBe('trashed');
			sqlite.prepare('UPDATE contact_trash SET friend_ids_json = ? WHERE contact_id = ?').run(JSON.stringify(friendIds), 'alice');
			expect((await restoreContact(database, 'owner', 'alice', 1)).status).toBe('invalid');
			expect(sqlite.prepare('SELECT count(*) AS count FROM contact_friends').get()).toEqual({ count: 0 });
			expect(sqlite.prepare("SELECT deleted_at IS NOT NULL AS deleted FROM contacts WHERE id = 'alice'").get()).toEqual({ deleted: 1 });
			expect(sqlite.prepare("SELECT friend_ids_json FROM contact_trash WHERE contact_id = 'alice'").get()).toEqual({ friend_ids_json: JSON.stringify(friendIds) });
		} finally { sqlite.close(); }
	});

	it('rolls back contact restoration and snapshot transfer on a batch error', async () => {
		const { sqlite, database, addContact, addFriend } = fixture();
		try {
			addContact('alice'); addContact('bob'); addFriend('alice', 'bob');
			await trashContact(database, 'owner', 'alice', 0);
			await trashContact(database, 'owner', 'bob', 1);
			sqlite.exec("CREATE TRIGGER fail_transfer BEFORE UPDATE ON contact_trash BEGIN SELECT RAISE(ABORT, 'injected failure'); END");
			await expect(restoreContact(database, 'owner', 'alice', 2)).rejects.toThrow('injected failure');
			expect(sqlite.prepare('SELECT id FROM contacts WHERE deleted_at IS NOT NULL ORDER BY id').all()).toEqual([{ id: 'alice' }, { id: 'bob' }]);
			expect(sqlite.prepare('SELECT contact_id, friend_ids_json FROM contact_trash ORDER BY contact_id').all()).toEqual([
				{ contact_id: 'alice', friend_ids_json: '["bob"]' }, { contact_id: 'bob', friend_ids_json: '[]' }
			]);
			expect(sqlite.prepare("SELECT list_revision FROM contact_lists WHERE id = 'list'").get()).toEqual({ list_revision: 2 });
		} finally { sqlite.close(); }
	});

	it('does not transfer snapshots when another write changes the revision before the batch', async () => {
		let race = false;
		const { sqlite, database, addContact, addFriend } = fixture(db => {
			if (race) db.prepare("UPDATE contact_lists SET list_revision = list_revision + 1 WHERE id = 'list'").run();
		});
		try {
			addContact('alice'); addContact('bob'); addFriend('alice', 'bob');
			await trashContact(database, 'owner', 'alice', 0);
			await trashContact(database, 'owner', 'bob', 1);
			race = true;
			expect((await restoreContact(database, 'owner', 'alice', 2)).status).toBe('stale');
			expect(sqlite.prepare('SELECT contact_id, friend_ids_json FROM contact_trash ORDER BY contact_id').all()).toEqual([
				{ contact_id: 'alice', friend_ids_json: '["bob"]' }, { contact_id: 'bob', friend_ids_json: '[]' }
			]);
			expect(sqlite.prepare('SELECT count(*) AS count FROM contacts WHERE deleted_at IS NOT NULL').get()).toEqual({ count: 2 });
		} finally { sqlite.close(); }
	});

	it('does not restore while a related active contact is reserved', async () => {
		const { sqlite, database, addContact, addFriend } = fixture();
		try {
			addContact('alice'); addContact('bob'); addFriend('alice', 'bob');
			await trashContact(database, 'owner', 'alice', 0);
			sqlite.prepare(`INSERT INTO contact_reservations (list_id, contact_id, user_id, tab_id, lease_id, lease_until, heartbeat_at, revision_on_acquire, created_at, updated_at)
				VALUES ('list', 'bob', 'owner', 'tab', 'lease', ?, 1, 0, 1, 1)`).run(Date.now() + 60000);
			expect((await restoreContact(database, 'owner', 'alice', 1)).status).toBe('reserved');
			expect(sqlite.prepare("SELECT deleted_at IS NOT NULL AS deleted FROM contacts WHERE id = 'alice'").get()).toEqual({ deleted: 1 });
			expect(sqlite.prepare('SELECT count(*) AS count FROM contact_friends').get()).toEqual({ count: 0 });
		} finally { sqlite.close(); }
	});
});