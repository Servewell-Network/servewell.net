import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Contacts list migration', () => {
  it('prevents duplicate names and cross-list group membership', () => {
    const database = new Database(':memory:');
    try {
      database.pragma('foreign_keys = ON');
      database.exec('CREATE TABLE auth_users (id TEXT PRIMARY KEY)');
      database.exec(readFileSync('migrations/0001_contacts_lists.sql', 'utf8'));
      database.exec("INSERT INTO auth_users (id) VALUES ('owner-a'), ('owner-b')");
      const insertList = database.prepare(`INSERT INTO contact_lists
        (id, owner_user_id, contact_template_id, contact_template_version, contact_schema_id, group_template_id, group_template_version, group_schema_id, created_at, updated_at)
        VALUES (?, ?, 'contact', 1, ?, 'contact-group', 1, ?, 1, 1)`);
      insertList.run('list-a', 'owner-a', 'schema-a', 'groups-a');
      insertList.run('list-b', 'owner-b', 'schema-b', 'groups-b');
      const insertContact = database.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)');
      insertContact.run('contact-a', 'list-a', 'Alice', 'alice');
      insertContact.run('contact-c', 'list-a', 'Cara', 'cara');
      insertContact.run('contact-b', 'list-b', 'Alice', 'alice');
      expect(() => insertContact.run('contact-duplicate', 'list-a', 'ALICE', 'alice')).toThrow();
      database.prepare('UPDATE contacts SET deleted_at = 10 WHERE id = ?').run('contact-a');
      expect(() => insertContact.run('contact-reused', 'list-a', 'Alice', 'alice')).not.toThrow();
      const insertGroup = database.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)');
      insertGroup.run('group-a', 'list-a', 'Friends', 'friends');
      expect(() => insertGroup.run('group-duplicate', 'list-a', 'FRIENDS', 'friends')).toThrow();
      const membership = database.prepare('INSERT INTO contact_group_members (list_id, group_id, contact_id) VALUES (?, ?, ?)');
      membership.run('list-a', 'group-a', 'contact-a');
      expect(() => membership.run('list-a', 'group-a', 'contact-a')).toThrow();
      expect(() => membership.run('list-a', 'group-a', 'contact-b')).toThrow();
      const friendship = database.prepare('INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id) VALUES (?, ?, ?)');
      friendship.run('list-a', 'contact-a', 'contact-c');
      expect(() => friendship.run('list-a', 'contact-a', 'contact-c')).toThrow();
      expect(() => friendship.run('list-a', 'contact-c', 'contact-a')).toThrow();
      expect(() => friendship.run('list-a', 'contact-a', 'contact-a')).toThrow();
      expect(() => friendship.run('list-a', 'contact-a', 'contact-b')).toThrow();
      const noteRef = database.prepare('INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id) VALUES (?, ?, ?)');
      noteRef.run('list-a', 'contact-a', 'retired-contact-id');
      expect(() => noteRef.run('list-a', 'contact-a', 'retired-contact-id')).toThrow();
      expect(() => noteRef.run('list-b', 'contact-a', 'contact-b')).toThrow();
      const insertPopoverNote = database.prepare(`INSERT INTO contact_popover_notes
        (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, 1)`);
      insertPopoverNote.run('popover-a', 'list-a', 'contact-a', 'owner-a', 'Private text', 1);
      expect(() => insertPopoverNote.run('popover-invalid', 'list-a', 'contact-b', 'owner-a', 'Cross-list target', 0)).toThrow();
      expect(() => insertPopoverNote.run('popover-invalid-private', 'list-a', 'contact-a', 'owner-b', 'Cross-owner author', 0)).toThrow();
      expect(database.prepare('SELECT is_private FROM contact_popover_notes WHERE id = ?').get('popover-a')).toEqual({ is_private: 1 });
    } finally {
      database.close();
    }
  });

  it('pins list definitions once per owner and enforces owner existence', () => {
    const database = new Database(':memory:');
    try {
      database.pragma('foreign_keys = ON');
      database.exec('CREATE TABLE auth_users (id TEXT PRIMARY KEY)');
      database.exec(readFileSync('migrations/0001_contacts_lists.sql', 'utf8'));
      database.prepare('INSERT INTO auth_users (id) VALUES (?)').run('owner-a');
      const insert = database.prepare(`INSERT INTO contact_lists
        (id, owner_user_id, contact_template_id, contact_template_version, contact_schema_id,
         group_template_id, group_template_version, group_schema_id, list_revision, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      insert.run('list-a', 'owner-a', 'contact', 1, 'schema-a', 'contact-group', 1, 'groups-a', 0, 1, 1);
      expect(() => insert.run('list-b', 'owner-a', 'contact', 1, 'schema-b', 'contact-group', 1, 'groups-b', 0, 1, 1)).toThrow();
      expect(() => insert.run('list-c', 'missing-owner', 'contact', 1, 'schema-c', 'contact-group', 1, 'groups-c', 0, 1, 1)).toThrow();
      expect(database.prepare('SELECT contact_template_version, group_template_version FROM contact_lists WHERE owner_user_id = ?').get('owner-a')).toEqual({ contact_template_version: 1, group_template_version: 1 });
      const insertSchema = database.prepare('INSERT INTO contact_local_schemas (id, list_id, definition_json) VALUES (?, ?, ?)');
      const contactDefinition = readFileSync('src/contacts/contact-v1.json', 'utf8');
      const groupDefinition = readFileSync('src/contacts/contact-group-v1.json', 'utf8');
      insertSchema.run('schema-a', 'list-a', contactDefinition);
      insertSchema.run('groups-a', 'list-a', groupDefinition);
      expect(JSON.parse((database.prepare('SELECT definition_json FROM contact_local_schemas WHERE id = ? AND list_id = ?').get('schema-a', 'list-a') as { definition_json: string }).definition_json).fields).toHaveLength(6);
      expect(() => insertSchema.run('schema-missing', 'missing-list', contactDefinition)).toThrow();
      expect(() => insertSchema.run('schema-invalid', 'list-a', 'not json')).toThrow();
    } finally {
      database.close();
    }
  });
});