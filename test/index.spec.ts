import { SELF, env } from 'cloudflare:test';
import { describe, it, expect, vi } from 'vitest';
import { jsonRequest, workerFetch as rawWorkerFetch } from './helpers';
import contactsMigration from '../migrations/0001_contacts_lists.sql?raw';
import { initializeContactsList } from '../src/contacts/initialize';
import { createFriendContact, createNameOnlyContact, updateContact } from '../src/contacts/create';
import { replaceContactFriends } from '../src/contacts/friends';
import { renameContactGroup } from '../src/contacts/groups';
import { backfillContactNoteReferences, createContactPopoverNote, deleteContactPopoverNote, updateContactPopoverNote } from '../src/contacts/notes';
import { acquireContactReservation } from '../src/contacts/reservations';
import { purgeExpiredContactTrash, trashContact } from '../src/contacts/trash';

async function workerFetch(path: string, init?: RequestInit): Promise<Response> {
	const headers = new Headers(init?.headers);
	if (path.startsWith('/api/my/contacts') && init?.method && !['GET', 'HEAD'].includes(init.method) && headers.has('cookie') && !headers.has('x-contacts-owner')) {
		const auth = await rawWorkerFetch('/api/auth/me', { headers: { cookie: headers.get('cookie')! } });
		const account = await auth.json() as { userId?: string };
		if (account.userId) {
			headers.set('x-contacts-owner', account.userId);
			if (!(path === '/api/my/contacts' && init.method === 'POST')) {
				const list = await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(account.userId).first<{ id: string }>();
				headers.set('x-contacts-list', list?.id || 'missing-list');
			}
		}
	}
	return rawWorkerFetch(path, { ...init, headers });
}

async function signInTestUser(): Promise<{ email: string; cookie: string }> {
	const email = `dev-${crypto.randomUUID()}@example.com`;
	const requestLink = await workerFetch('/api/auth/request-link', jsonRequest({ email }));
	expect(requestLink.status).toBe(200);
	const requestJson = await requestLink.json() as { dev_magic_link?: string; success?: boolean };
	expect(requestJson.success).toBe(true);
	expect(typeof requestJson.dev_magic_link).toBe('string');

	const magicLink = new URL(requestJson.dev_magic_link || 'http://localhost/auth/verify?token=');
	const token = magicLink.searchParams.get('token');
	expect(token).toBeTruthy();

	const consume = await workerFetch('/api/auth/consume', jsonRequest({ token }));
	expect(consume.status).toBe(200);
	const cookie = consume.headers.get('set-cookie') || '';
	expect(cookie).toContain('servewell_session=');

	return { email, cookie };
}

async function grantRole(cookie: string, role: string): Promise<string> {
	const me = await workerFetch('/api/auth/me', {
		headers: { cookie }
	});
	expect(me.status).toBe(200);
	const meJson = await me.json() as { userId?: string };
	const userId = meJson.userId || '';
	expect(userId).toBeTruthy();

	await env.AUTH_DB.prepare(
		'INSERT OR IGNORE INTO auth_user_roles (user_id, role, created_at) VALUES (?, ?, ?)'
	)
		.bind(userId, role, Date.now())
		.run();

	return userId;
}

describe('servewell worker', () => {
	it('requires matching owner and list identities for CSV export', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const ownerList = await initializeContactsList(env.AUTH_DB, ownerId);
		const otherList = await initializeContactsList(env.AUTH_DB, otherId);
		await createNameOnlyContact(env.AUTH_DB, otherId, 'Other private contact', 0);
		const exportCsv = (headers: Record<string, string>) => rawWorkerFetch('/api/my/contacts/export.csv', { headers });
		for (const headers of [{ cookie: other.cookie }, { cookie: other.cookie, 'x-contacts-owner': otherId }, { cookie: other.cookie, 'x-contacts-list': otherList.id }]) {
			const response = await exportCsv(headers);
			expect(response.status).toBe(428);
			expect(await response.text()).not.toContain('Other private contact');
		}
		for (const headers of [
			{ cookie: other.cookie, 'x-contacts-owner': ownerId, 'x-contacts-list': ownerList.id },
			{ cookie: other.cookie, 'x-contacts-owner': otherId, 'x-contacts-list': ownerList.id }
		]) {
			const response = await exportCsv(headers);
			expect(response.status).toBe(409);
			expect(await response.text()).not.toContain('Other private contact');
		}
		const response = await exportCsv({ cookie: other.cookie, 'x-contacts-owner': otherId, 'x-contacts-list': otherList.id });
		expect(response.status).toBe(200);
		expect(await response.text()).toContain('Other private contact');
	});

	it('rejects contact mutations when the expected owner or list differs from the session', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const ownerList = await initializeContactsList(env.AUTH_DB, ownerId);
		const otherList = await initializeContactsList(env.AUTH_DB, otherId);
		const create = (cookie: string, expectedOwner: string, expectedList: string) => workerFetch('/api/my/contacts/contact', {
			method: 'POST', headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json', 'x-contacts-owner': expectedOwner, 'x-contacts-list': expectedList },
			body: JSON.stringify({ baseRevision: 0, fields: { 'contact.unique-name': 'Sensitive draft' } })
		});
		expect(ownerList.listRevision).toBe(otherList.listRevision);
		expect((await create(other.cookie, ownerId, ownerList.id)).status).toBe(409);
		expect((await create(other.cookie, otherId, ownerList.id)).status).toBe(409);
		for (const [method, path] of [
			['POST', '/api/my/contacts/import'], ['POST', '/api/my/contacts/groups'],
			['PUT', '/api/my/contacts/groups/group'], ['DELETE', '/api/my/contacts/groups/group'],
			['PUT', '/api/my/contacts/contact/contact'], ['DELETE', '/api/my/contacts/contact/contact'],
			['POST', '/api/my/contacts/contact/contact/friends'], ['PUT', '/api/my/contacts/contact/contact/friends'],
			['PUT', '/api/my/contacts/contact/contact/groups'], ['POST', '/api/my/contacts/contact/contact/reservation'],
			['PUT', '/api/my/contacts/contact/contact/reservation'], ['DELETE', '/api/my/contacts/contact/contact/reservation'],
			['POST', '/api/my/contacts/notes'], ['PUT', '/api/my/contacts/notes/note'], ['DELETE', '/api/my/contacts/notes/note'],
			['POST', '/api/my/contacts/note-references/backfill'], ['POST', '/api/my/contacts/trash/contact/restore']
		]) {
			const response = await workerFetch(path, { method, headers: { cookie: other.cookie, origin: 'http://localhost', 'content-type': 'application/json', 'x-contacts-owner': otherId, 'x-contacts-list': ownerList.id }, body: '{}' });
			expect(response.status, `${method} ${path}`).toBe(409);
		}
		expect((await workerFetch('/api/my/contacts/notes', { headers: { cookie: other.cookie, 'x-contacts-owner': ownerId } })).status).toBe(409);
		expect((await rawWorkerFetch('/api/my/contacts/contact', { method: 'POST', headers: { cookie: other.cookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: '{}' })).status).toBe(428);
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ?').bind(otherList.id).first<{ count: number }>())?.count).toBe(0);
		expect((await create(other.cookie, otherId, otherList.id)).status).toBe(201);
	});

	it('binds initial list creation to the page owner', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const initialize = (cookie: string, expectedOwner: string) => workerFetch('/api/my/contacts', { method: 'POST', headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json', 'x-contacts-owner': expectedOwner }, body: '{}' });
		expect((await initialize(other.cookie, ownerId)).status).toBe(409);
		expect(await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(otherId).first()).toBeNull();
		expect((await initialize(owner.cookie, ownerId)).status).toBe(200);
	});

	it('creates name-only contacts atomically without crossing owners or accepting stale revisions', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const created = await createNameOnlyContact(env.AUTH_DB, ownerId, '  Stra\u00dfe  ', 0);
		expect(created.status).toBe('created');
		expect(created.listRevision).toBe(1);
		expect(await createNameOnlyContact(env.AUTH_DB, ownerId, 'Another', 0)).toEqual({ status: 'stale' });
		expect(await createNameOnlyContact(env.AUTH_DB, ownerId, 'STRASSE', 1)).toEqual({ status: 'duplicate' });
		expect(await createNameOnlyContact(env.AUTH_DB, otherId, 'Intruder', 0)).toEqual({ status: 'not-found' });
		expect(await createNameOnlyContact(env.AUTH_DB, ownerId, '  ', 1)).toEqual({ status: 'invalid' });
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_contact_revision BEFORE UPDATE ON contact_lists BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(createNameOnlyContact(env.AUTH_DB, ownerId, 'Rolled back', 1)).rejects.toThrow();
		expect(await env.AUTH_DB.prepare('SELECT id FROM contacts WHERE unique_name = ?').bind('Rolled back').first()).toBeNull();
		await env.AUTH_DB.prepare('DROP TRIGGER reject_contact_revision').run();
		const contacts = await env.AUTH_DB.prepare('SELECT unique_name, normalized_unique_name FROM contacts WHERE list_id = ?').bind(list.id).all();
		expect(contacts.results).toEqual([{ unique_name: '  Stra\u00dfe  ', normalized_unique_name: 'strasse' }]);
		expect((await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first<{ list_revision: number }>())?.list_revision).toBe(1);
		const competing = await Promise.all([
			createNameOnlyContact(env.AUTH_DB, ownerId, 'Carol', 1),
			createNameOnlyContact(env.AUTH_DB, ownerId, 'Dave', 1)
		]);
		expect(competing.map(result => result.status).sort()).toEqual(['created', 'stale']);
		expect((await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first<{ list_revision: number }>())?.list_revision).toBe(2);
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ?').bind(list.id).first<{ count: number }>())?.count).toBe(2);
	});

	it('publishes the immutable Contact template and resolves its latest alias', async () => {
		const latest = await workerFetch('/form-templates/contact/latest');
		expect(latest.status).toBe(302);
		expect(latest.headers.get('location')).toBe('/form-templates/contact/v1');
		const template = await workerFetch('/form-templates/contact/v1');
		expect(template.status).toBe(200);
		expect(template.headers.get('cache-control')).toContain('immutable');
		const html = await template.text();
		expect(html).toContain('Unique Name');
		expect(html).toContain('Other Notes');
		expect(html).toContain('unknown components: ?');
		expect((await workerFetch('/form-templates/contact/v2')).status).toBe(404);
	});

	it('initializes one pinned Contacts list only for an authorized owner', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const initialize = (cookie: string, origin?: string, ownerUserId?: string) => workerFetch('/api/my/contacts', {
			method: 'POST', headers: { 'content-type': 'application/json', cookie, ...(origin ? { origin } : {}) }, body: JSON.stringify({ ownerUserId })
		});
		expect((await initialize(owner.cookie)).status).toBe(403);
		expect((await initialize(owner.cookie, 'https://evil.example')).status).toBe(403);
		const oversized = await workerFetch('/api/my/contacts', { method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ value: 'x'.repeat(128 * 1024) }) });
		expect(oversized.status).toBe(413);
		const malformed = await workerFetch('/api/my/contacts', { method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: '{' });
		expect(malformed.status).toBe(400);
		const wrongType = await workerFetch('/api/my/contacts', { method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json-incorrect' }, body: '{}' });
		expect(wrongType.status).toBe(400);
		expect(await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first()).toBeNull();
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_group_schema BEFORE INSERT ON contact_local_schemas WHEN json_extract(NEW.definition_json, '$.templateId') = 'contact-group' BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(initializeContactsList(env.AUTH_DB, ownerId)).rejects.toThrow();
		expect(await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first()).toBeNull();
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_local_schemas').first<{ count: number }>())?.count).toBe(0);
		await env.AUTH_DB.prepare('DROP TRIGGER reject_group_schema').run();
		await env.AUTH_DB.prepare('INSERT INTO contact_mutation_limits (owner_user_id, window_start, mutation_count) VALUES (?, ?, 60)').bind(ownerId, Math.floor(Date.now() / 60000) * 60000).run();
		expect((await initialize(owner.cookie, 'http://localhost')).status).toBe(429);
		expect(await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first()).toBeNull();
		await env.AUTH_DB.prepare('DELETE FROM contact_mutation_limits WHERE owner_user_id = ?').bind(ownerId).run();
		const responses = await Promise.all([initialize(owner.cookie, 'http://localhost', otherId), initialize(owner.cookie, 'http://localhost')]);
		expect(responses.map(response => response.status)).toEqual([200, 200]);
		const results = await Promise.all(responses.map(response => response.json())) as { id: string }[];
		expect(results[0].id).toBeTruthy();
		expect(results[0].id).toBe(results[1].id);
		const list = await env.AUTH_DB.prepare('SELECT * FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first<{ id: string; contact_schema_id: string; group_schema_id: string; contact_template_version: number; group_template_version: number }>();
		expect(list?.id).toBe(results[0].id);
		expect(list?.contact_template_version).toBe(1);
		expect(list?.group_template_version).toBe(1);
		const schemas = await env.AUTH_DB.prepare('SELECT id, definition_json FROM contact_local_schemas WHERE list_id = ?').bind(list?.id).all<{ id: string; definition_json: string }>();
		expect(schemas.results.map(schema => schema.id).sort()).toEqual([list?.contact_schema_id, list?.group_schema_id].sort());
		expect(schemas.results.map(schema => JSON.parse(schema.definition_json).templateId).sort()).toEqual(['contact', 'contact-group']);
		expect(await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(otherId).first()).toBeNull();
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, other_notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)').bind('contact-a', list!.id, 'Alice', 'alice', 'Personal note'),
			env.AUTH_DB.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').bind('contact-b', list!.id, 'Bob', 'bob'),
			env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').bind('group-a', list!.id, 'Friends', 'friends'),
			env.AUTH_DB.prepare('INSERT INTO contact_group_members (list_id, group_id, contact_id) VALUES (?, ?, ?)').bind(list!.id, 'group-a', 'contact-a'),
			env.AUTH_DB.prepare('INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id) VALUES (?, ?, ?)').bind(list!.id, 'contact-a', 'contact-b')
		]);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(snapshot.status).toBe(200);
		expect(snapshot.headers.get('cache-control')).toContain('no-store');
		expect(await snapshot.json()).toMatchObject({
			id: list!.id, listRevision: 0,
			contacts: [
				{ id: 'contact-a', uniqueName: 'Alice', otherNotes: 'Personal note', groupIds: ['group-a'], friendIds: ['contact-b'] },
				{ id: 'contact-b', uniqueName: 'Bob', groupIds: [], friendIds: ['contact-a'] }
			],
			groups: [{ id: 'group-a', groupName: 'Friends' }]
		});
		const otherSnapshot = await workerFetch(`/api/my/contacts?ownerUserId=${ownerId}&listId=${list!.id}`, { headers: { cookie: other.cookie } });
		expect(otherSnapshot.status).toBe(404);
		expect(await otherSnapshot.text()).not.toContain('Alice');
		const revision = await workerFetch('/api/my/contacts/revision', { headers: { cookie: owner.cookie } });
		expect(revision.status).toBe(200);
		expect(revision.headers.get('cache-control')).toContain('no-store');
		expect(await revision.json()).toEqual({ id: list!.id, listRevision: 0 });
		expect((await workerFetch(`/api/my/contacts/revision?ownerUserId=${ownerId}`, { headers: { cookie: other.cookie } })).status).toBe(404);
		const fields = await workerFetch('/my/contacts/_fields', { headers: { cookie: owner.cookie } });
		expect(fields.status).toBe(200);
		expect(fields.headers.get('cache-control')).toContain('no-store');
		const fieldsHtml = await fields.text();
		expect(fieldsHtml).toContain('Unique Name');
		expect(fieldsHtml).toContain('Other Notes');
		expect(fieldsHtml).toContain('/form-templates/contact/v1');
		const otherFields = await workerFetch(`/my/contacts/_fields?ownerUserId=${ownerId}`, { headers: { cookie: other.cookie } });
		expect(otherFields.status).toBe(200);
		expect(await otherFields.text()).toContain('/form-templates/contact/v1');
		await env.AUTH_DB.prepare("DELETE FROM auth_user_roles WHERE user_id = ? AND role = 'ambassador'").bind(ownerId).run();
		expect((await workerFetch('/my/contacts/trash/', { headers: { cookie: owner.cookie } })).status).toBe(200);
		expect((await workerFetch('/my/contacts/_fields', { headers: { cookie: owner.cookie } })).status).toBe(200);
		expect((await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } })).status).toBe(200);
		expect((await initialize(owner.cookie, 'http://localhost')).status).toBe(403);
	});

	it('creates an owner contact through the private API with revision and validation checks', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const create = (cookie: string, fields: Record<string, unknown>, baseRevision = 0, origin = 'http://localhost') => workerFetch('/api/my/contacts/contact', {
			method: 'POST',
			headers: { cookie, origin, 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, fields })
		});

		const created = await create(owner.cookie, { 'contact.unique-name': 'Alice', 'contact.casual-name': 'Al', 'contact.other-notes': 'first line\nsecond line' });
		expect(created.status).toBe(201);
		expect(created.headers.get('cache-control')).toContain('no-store');
		const contact = await created.json() as { id: string; uniqueName: string; casualName: string; otherNotes: string; revision: number; listRevision: number };
		expect(contact).toMatchObject({ uniqueName: 'Alice', casualName: 'Al', otherNotes: 'first line\nsecond line', revision: 0, listRevision: 1 });
		expect(contact.id).toBeTruthy();
		expect((await create(owner.cookie, { 'contact.unique-name': 'Bob' }, 0)).status).toBe(409);
		const duplicate = await create(owner.cookie, { 'contact.unique-name': 'alice' }, 1);
		expect(duplicate.status).toBe(400);
		expect(await duplicate.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' }, fieldErrors: { 'contact.unique-name': expect.any(String) } });
		expect((await create(other.cookie, { 'contact.unique-name': 'Intruder' })).status).toBe(404);
		expect((await create(owner.cookie, { 'contact.unique-name': 'Eve' }, 1, 'https://evil.example')).status).toBe(403);
	});

	it('preserves partially known birthdates through create, edit, import, and export', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const created = await workerFetch('/api/my/contacts/contact', { method: 'POST', headers, body: JSON.stringify({ baseRevision: 0, fields: { 'contact.unique-name': 'Alice', 'contact.birthdate': '1990-??-??' } }) });
		expect(created.status).toBe(201);
		const contact = await created.json() as { id: string; birthdate: string };
		expect(contact.birthdate).toBe('1990-??-??');
		const reservation = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, { method: 'POST', headers, body: JSON.stringify({ tabId: 'date-test' }) });
		const lease = await reservation.json() as { leaseId: string };
		const updated = await workerFetch(`/api/my/contacts/contact/${contact.id}`, { method: 'PUT', headers, body: JSON.stringify({ baseRevision: 0, leaseId: lease.leaseId, tabId: 'date-test', fields: { 'contact.unique-name': 'Alice', 'contact.birthdate': '????-02-29' } }) });
		expect(updated.status).toBe(200);
		expect(await updated.json()).toMatchObject({ birthdate: '????-02-29' });
		const imported = await workerFetch('/api/my/contacts/import', { method: 'POST', headers, body: JSON.stringify({ baseRevision: 2, csv: 'Unique Name,Birthdate\nBob,????-04-??', confirm: true }) });
		expect(imported.status).toBe(200);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await snapshot.json()).toMatchObject({ contacts: [{ uniqueName: 'Alice', birthdate: '????-02-29' }, { uniqueName: 'Bob', birthdate: '????-04-??' }] });
		const exported = await workerFetch('/api/my/contacts/export.csv', { headers: { cookie: owner.cookie, 'x-contacts-owner': ownerId, 'x-contacts-list': list.id } });
		expect(await exported.text()).toContain('????-04-??');
	});

	it('creates and links a name-only Friend atomically and exposes the symmetric relationship', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const targetResponse = await workerFetch('/api/my/contacts/contact', {
			method: 'POST',
			headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, fields: { 'contact.unique-name': 'Alice' } })
		});
		const target = await targetResponse.json() as { id: string };
		const createFriend = (cookie: string, name: string, baseRevision = 1) => workerFetch(`/api/my/contacts/contact/${target.id}/friends`, {
			method: 'POST',
			headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, uniqueName: name })
		});

		const created = await createFriend(owner.cookie, 'Bob');
		expect(created.status).toBe(201);
		expect(await created.json()).toMatchObject({ uniqueName: 'Bob', friendIds: [target.id], listRevision: 2 });
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await snapshot.json()).toMatchObject({
			contacts: [
				{ id: target.id, uniqueName: 'Alice', friendIds: [expect.any(String)] },
				{ uniqueName: 'Bob', friendIds: [target.id] }
			]
		});
		expect((await createFriend(other.cookie, 'Mallory')).status).toBe(404);
	});

	it('replaces existing Friend links symmetrically and removes them from both contacts', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const create = async (name: string, baseRevision: number) => {
			const response = await workerFetch('/api/my/contacts/contact', {
				method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
				body: JSON.stringify({ baseRevision, fields: { 'contact.unique-name': name } })
			});
			return await response.json() as { id: string };
		};
		const alice = await create('Alice', 0);
		const bob = await create('Bob', 1);
		const replace = (contactId: string, friendIds: string[], baseRevision: number) => workerFetch(`/api/my/contacts/contact/${contactId}/friends`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, friendIds })
		});

		const linked = await replace(alice.id, [bob.id], 2);
		expect(linked.status).toBe(200);
		const afterLink = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await afterLink.json()).toMatchObject({ contacts: [{ id: alice.id, friendIds: [bob.id] }, { id: bob.id, friendIds: [alice.id] }], listRevision: 3 });
		const reservation = await acquireContactReservation(env.AUTH_DB, ownerId, bob.id, 'related');
		if (reservation.status !== 'acquired') throw new Error('Missing lease');
		expect((await replace(alice.id, [bob.id], 3)).status).toBe(200);
		expect((await replace(alice.id, [], 4)).status).toBe(409);
		expect(await env.AUTH_DB.prepare('SELECT revision FROM contacts WHERE id = ?').bind(bob.id).first()).toEqual({ revision: 1 });
		await env.AUTH_DB.prepare('DELETE FROM contact_reservations WHERE contact_id = ? AND lease_id = ?').bind(bob.id, reservation.leaseId).run();
		const removed = await replace(bob.id, [], 4);
		expect(removed.status).toBe(200);
		const afterRemove = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await afterRemove.json()).toMatchObject({ contacts: [{ id: alice.id, friendIds: [] }, { id: bob.id, friendIds: [] }], listRevision: 5 });
		expect((await replace(alice.id, [alice.id], 5)).status).toBe(400);
	});

	it('saves contact fields, note changes, and friends together', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Missing fixture');
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const lease = await (await workerFetch(`/api/my/contacts/contact/${alice.id}/reservation`, {
			method: 'POST', headers, body: JSON.stringify({ tabId: 'mixed' })
		})).json() as { leaseId: string; revision: number };
		const response = await workerFetch(`/api/my/contacts/contact/${alice.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: lease.revision, leaseId: lease.leaseId, tabId: 'mixed', fields: { 'contact.unique-name': 'Alice updated' },
			friendIds: [bob.id], noteChanges: { upsert: [{ body: 'hello', isPrivate: true }], deleteIds: [] }
		}) });
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ uniqueName: 'Alice updated', revision: 1, listRevision: 3, friendIds: [bob.id] });
		const snapshot = await (await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } })).json();
		expect(snapshot).toMatchObject({ listRevision: 3, contacts: [{ id: alice.id, revision: 1, friendIds: [bob.id] }, { id: bob.id, revision: 1, friendIds: [alice.id] }] });
		expect((await env.AUTH_DB.prepare('SELECT body FROM contact_popover_notes WHERE target_contact_id = ?').bind(alice.id).first<{ body: string }>())?.body).toBe('hello');
		expect(await env.AUTH_DB.prepare('SELECT lease_id FROM contact_reservations WHERE contact_id = ?').bind(alice.id).first()).toBeNull();
	});

	it('saves staged groups and new friends with the rest of a contact edit', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Missing fixture');
		await env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
			.bind('group-one', list.id, 'Choir', 'choir', 1, 1).run();
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const lease = await (await workerFetch(`/api/my/contacts/contact/${alice.id}/reservation`, {
			method: 'POST', headers, body: JSON.stringify({ tabId: 'mixed' })
		})).json() as { leaseId: string; revision: number };
		const response = await workerFetch(`/api/my/contacts/contact/${alice.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: lease.revision, leaseId: lease.leaseId, tabId: 'mixed', fields: { 'contact.unique-name': 'Alice updated' },
			friendIds: [bob.id], groupIds: ['group-one'], newFriendNames: ['Carol'], noteChanges: { upsert: [{ body: 'hello', isPrivate: true }], deleteIds: [] }
		}) });
		expect(response.status).toBe(200);
		const result = await response.json() as { groupIds: string[]; friendIds: string[]; listRevision: number };
		expect(result).toMatchObject({ groupIds: ['group-one'], listRevision: 3 });
		expect(result.friendIds).toHaveLength(2);
		const snapshot = await (await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } })).json() as { contacts: { id: string; uniqueName: string; friendIds: string[] }[] };
		const carol = snapshot.contacts.find(contact => contact.uniqueName === 'Carol');
		expect(carol?.friendIds).toEqual([alice.id]);
		expect(result.friendIds).toContain(carol?.id);
	});

	it('rejects invalid staged relationships without writing any part of the edit', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const foreignList = await initializeContactsList(env.AUTH_DB, otherId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Missing fixture');
		await env.AUTH_DB.batch([list.id, foreignList.id].map((id, index) => env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)')
			.bind(`group-${index}`, id, `Group ${index}`, `group ${index}`)));
		await env.AUTH_DB.prepare('INSERT INTO contact_group_members (list_id, group_id, contact_id) VALUES (?, ?, ?)').bind(list.id, 'group-0', alice.id).run();
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const lease = await (await workerFetch(`/api/my/contacts/contact/${alice.id}/reservation`, { method: 'POST', headers, body: JSON.stringify({ tabId: 'staged' }) })).json() as { leaseId: string; revision: number };
		const save = (extra: Record<string, unknown>, revision = lease.revision) => workerFetch(`/api/my/contacts/contact/${alice.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: revision, leaseId: lease.leaseId, tabId: 'staged', fields: { 'contact.unique-name': 'Changed' },
			friendIds: [bob.id], groupIds: ['group-0'], newFriendNames: ['Carol'], noteChanges: { upsert: [{ body: 'draft', isPrivate: true }], deleteIds: [] }, ...extra
		}) });
		for (const groupIds of [null, ['missing'], ['group-1'], ['group-0', 'group-0'], Array.from({ length: 201 }, (_, index) => `g${index}`)]) {
			expect((await save({ groupIds })).status).toBe(400);
		}
		for (const newFriendNames of [null, [''], ['Bob'], [' CAROL ', 'carol'], ['Changed'], ['line\nbreak'], [42], Array(101).fill('X')]) {
			expect((await save({ newFriendNames })).status).toBe(400);
		}
		expect((await save({}, lease.revision + 1)).status).toBe(409);
		await env.AUTH_DB.prepare('UPDATE contact_reservations SET lease_until = ? WHERE lease_id = ?').bind(Date.now() - 1, lease.leaseId).run();
		const expired = await save({});
		expect(expired.status).toBe(409);
		expect(await expired.json()).toMatchObject({ error: { code: 'LEASE_EXPIRED' } });
		expect(await env.AUTH_DB.prepare('SELECT unique_name, revision FROM contacts WHERE id = ?').bind(alice.id).first()).toEqual({ unique_name: 'Alice', revision: 0 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 2 });
		expect(await env.AUTH_DB.prepare('SELECT group_id FROM contact_group_members WHERE contact_id = ?').bind(alice.id).all()).toMatchObject({ results: [{ group_id: 'group-0' }] });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 2 });
	});

	it('guards staged relationship races and rolls back interrupted batches', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!alice.id) throw new Error('Missing fixture');
		await env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').bind('choir', list.id, 'Choir', 'choir').run();
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, alice.id, 'editor');
		if (lease.status !== 'acquired') throw new Error('Missing lease');
		const save = (database: D1Database) => updateContact(database, ownerId, alice.id!, { 'contact.unique-name': 'Changed' }, lease.revision, lease.leaseId, 'editor',
			undefined, { upsert: [{ body: 'draft', isPrivate: true }], deleteIds: [] }, [], ['choir'], ['Carol']);
		const race = (action: (database: D1Database) => Promise<unknown>) => new Proxy(env.AUTH_DB, { get(target, property) {
			if (property === 'batch') return async (statements: D1PreparedStatement[]) => { await action(target); return target.batch(statements); };
			const value = Reflect.get(target, property, target);
			return typeof value === 'function' ? value.bind(target) : value;
		} });
		expect(await save(race(database => database.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)')
			.bind('racer', list.id, 'CAROL', 'carol').run()))).toMatchObject({ status: 'invalid', fieldErrors: { 'contact.friends': expect.any(String) } });
		await env.AUTH_DB.prepare('DELETE FROM contacts WHERE id = ?').bind('racer').run();
		expect(await save(race(database => database.prepare('DELETE FROM contact_groups WHERE id = ?').bind('choir').run())))
			.toMatchObject({ status: 'invalid', fieldErrors: { 'contact.groups': expect.any(String) } });
		await env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').bind('choir', list.id, 'Choir', 'choir').run();
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_staged_save BEFORE INSERT ON contact_popover_notes BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(save(env.AUTH_DB)).rejects.toThrow();
		await env.AUTH_DB.prepare('DROP TRIGGER reject_staged_save').run();
		expect(await save(race(database => database.prepare('UPDATE contact_reservations SET lease_until = ? WHERE lease_id = ?').bind(Date.now() - 1, lease.leaseId).run())))
			.toEqual({ status: 'lease-expired' });
		expect(await env.AUTH_DB.prepare('SELECT unique_name, revision FROM contacts WHERE id = ?').bind(alice.id).first()).toEqual({ unique_name: 'Alice', revision: 0 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 1 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_group_members WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
	});

	it('serializes competing staged friend names across contact edits', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Missing fixture');
		const aliceLease = await acquireContactReservation(env.AUTH_DB, ownerId, alice.id, 'alice');
		const bobLease = await acquireContactReservation(env.AUTH_DB, ownerId, bob.id, 'bob');
		if (aliceLease.status !== 'acquired' || bobLease.status !== 'acquired') throw new Error('Missing lease');
		const results = await Promise.all([
			updateContact(env.AUTH_DB, ownerId, alice.id, { 'contact.unique-name': 'Alice' }, aliceLease.revision, aliceLease.leaseId, 'alice', undefined, undefined, [], undefined, ['Carol']),
			updateContact(env.AUTH_DB, ownerId, bob.id, { 'contact.unique-name': 'Bob' }, bobLease.revision, bobLease.leaseId, 'bob', undefined, undefined, [], undefined, [' CAROL '])
		]);
		expect(results.map(result => result.status).sort()).toEqual(['invalid', 'updated']);
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ? AND normalized_unique_name = ?').bind(list.id, 'carol').first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 3 });
	});

	it('enforces both staged friend limits and preserves omitted relationships', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Missing fixture');
		const aliceId = alice.id;
		const bobId = bob.id;
		const ids = Array.from({ length: 100 }, (_, index) => `cap-${index}`);
		await env.AUTH_DB.batch(ids.map(id => env.AUTH_DB.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').bind(id, list.id, id, id)));
		await env.AUTH_DB.batch(ids.map(id => env.AUTH_DB.prepare('INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id) VALUES (?, MIN(?, ?), MAX(?, ?))').bind(list.id, bobId, id, bobId, id)));
		await env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').bind('choir', list.id, 'Choir', 'choir').run();
		await env.AUTH_DB.prepare('INSERT INTO contact_group_members (list_id, group_id, contact_id) VALUES (?, ?, ?)').bind(list.id, 'choir', aliceId).run();
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, aliceId, 'editor');
		if (lease.status !== 'acquired') throw new Error('Missing lease');
		const save = (friends: string[] | undefined, names: string[]) => updateContact(env.AUTH_DB, ownerId, aliceId, { 'contact.unique-name': 'Alice' }, lease.revision,
			lease.leaseId, 'editor', undefined, undefined, friends, undefined, names);
		expect(await save([bobId], ['Carol'])).toMatchObject({ status: 'invalid', fieldErrors: { 'contact.friends': expect.any(String) } });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 102 });
		await env.AUTH_DB.prepare('DELETE FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?)').bind(list.id, ids[0], ids[0]).run();
		expect((await save([bobId], ['Carol'])).status).toBe('updated');
		const second = await acquireContactReservation(env.AUTH_DB, ownerId, aliceId, 'editor');
		if (second.status !== 'acquired') throw new Error('Missing second lease');
		const names = Array.from({ length: 98 }, (_, index) => `New friend ${index}`);
		expect((await updateContact(env.AUTH_DB, ownerId, aliceId, { 'contact.unique-name': 'Alice' }, second.revision, second.leaseId, 'editor', undefined, undefined, undefined, undefined, names)).status).toBe('updated');
		const third = await acquireContactReservation(env.AUTH_DB, ownerId, aliceId, 'editor');
		if (third.status !== 'acquired') throw new Error('Missing third lease');
		expect((await updateContact(env.AUTH_DB, ownerId, aliceId, { 'contact.unique-name': 'Alice' }, third.revision, third.leaseId, 'editor', undefined, undefined, undefined, undefined, ['Extra'])).status).toBe('invalid');
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?)').bind(list.id, aliceId, aliceId).first()).toEqual({ count: 100 });
		expect(await env.AUTH_DB.prepare('SELECT group_id FROM contact_group_members WHERE contact_id = ?').bind(aliceId).first()).toEqual({ group_id: 'choir' });
		expect((await updateContact(env.AUTH_DB, ownerId, aliceId, { 'contact.unique-name': 'Alice' }, third.revision, third.leaseId, 'editor', undefined, undefined, [], [], [])).status).toBe('updated');
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_group_members WHERE contact_id = ?').bind(aliceId).first()).toEqual({ count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?)').bind(list.id, aliceId, aliceId).first()).toEqual({ count: 0 });
	});

	it('rejects invalid unified friend saves and releases the reservation on cancellation', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		const foreign = await createNameOnlyContact(env.AUTH_DB, otherId, 'Foreign', 0);
		if (!alice.id || !bob.id || !foreign.id) throw new Error('Missing fixture');
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const reserve = async (id: string, tabId: string) => (await workerFetch(`/api/my/contacts/contact/${id}/reservation`, {
			method: 'POST', headers, body: JSON.stringify({ tabId })
		})).json() as Promise<{ leaseId: string; revision: number }>;
		const lease = await reserve(alice.id, 'editor');
		const save = (friendIds: unknown, revision = lease.revision, leaseId = lease.leaseId) => workerFetch(`/api/my/contacts/contact/${alice.id}`, {
			method: 'PUT', headers, body: JSON.stringify({ baseRevision: revision, leaseId, tabId: 'editor', fields: { 'contact.unique-name': 'Changed' },
				friendIds, noteChanges: { upsert: [{ body: 'new', isPrivate: true }], deleteIds: [] } })
		});
		for (const invalid of [null, {}, [alice.id], [bob.id, bob.id], [foreign.id], ['missing'], Array(101).fill(bob.id), [42]]) {
			expect((await save(invalid)).status).toBe(400);
		}
		expect((await workerFetch(`/api/my/contacts/contact/${alice.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: lease.revision, leaseId: lease.leaseId, tabId: 'editor', fields: { 'contact.unique-name': 'Changed' },
			friendIds: [bob.id], noteChanges: { upsert: [{ body: '', isPrivate: true }], deleteIds: [] }
		}) })).status).toBe(400);
		expect((await save([bob.id], lease.revision + 1)).status).toBe(409);
		expect((await save([bob.id], lease.revision, 'wrong')).status).toBe(409);
		const relatedLease = await reserve(bob.id, 'related');
		const blocked = await save([bob.id]);
		expect(blocked.status).toBe(409);
		expect(await blocked.json()).toMatchObject({ error: { code: 'RESERVED_SAME_USER' } });
		expect(await env.AUTH_DB.prepare('SELECT unique_name, revision FROM contacts WHERE id = ?').bind(alice.id).first()).toEqual({ unique_name: 'Alice', revision: 0 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 2 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT lease_id FROM contact_reservations WHERE contact_id = ?').bind(alice.id).first()).toEqual({ lease_id: lease.leaseId });
		expect((await workerFetch(`/api/my/contacts/contact/${alice.id}/reservation`, { method: 'DELETE', headers,
			body: JSON.stringify({ tabId: 'editor', leaseId: lease.leaseId }) })).status).toBe(200);
		expect((await workerFetch(`/api/my/contacts/contact/${bob.id}/reservation`, { method: 'DELETE', headers,
			body: JSON.stringify({ tabId: 'related', leaseId: relatedLease.leaseId }) })).status).toBe(200);
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 2 });
	});

	it('preserves omitted friends and only revises contacts whose friendships change', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		const carol = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Carol', 2);
		if (!alice.id || !bob.id || !carol.id) throw new Error('Missing fixture');
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const reserve = async (id: string, tabId: string) => (await workerFetch(`/api/my/contacts/contact/${id}/reservation`, {
			method: 'POST', headers, body: JSON.stringify({ tabId })
		})).json() as Promise<{ leaseId: string; revision: number }>;
		const save = async (friends: Record<string, unknown>) => {
			const lease = await reserve(alice.id!, 'editor');
			return workerFetch(`/api/my/contacts/contact/${alice.id}`, { method: 'PUT', headers, body: JSON.stringify({
				baseRevision: lease.revision, leaseId: lease.leaseId, tabId: 'editor', fields: { 'contact.unique-name': 'Alice' }, ...friends
			}) });
		};
		expect((await save({ friendIds: [bob.id] })).status).toBe(200);
		expect((await save({ friendIds: [bob.id] })).status).toBe(200);
		expect(await env.AUTH_DB.prepare('SELECT revision FROM contacts WHERE id = ?').bind(bob.id).first()).toEqual({ revision: 1 });
		const related = await reserve(bob.id, 'related');
		expect((await save({})).status).toBe(200);
		const blockedLease = await reserve(alice.id, 'editor');
		const unchangedBlocked = await workerFetch(`/api/my/contacts/contact/${alice.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: blockedLease.revision, leaseId: blockedLease.leaseId, tabId: 'editor', fields: { 'contact.unique-name': 'Alice' }, friendIds: [bob.id]
		}) });
		expect(unchangedBlocked.status).toBe(200);
		expect((await save({ friendIds: [bob.id, carol.id] })).status).toBe(200);
		const changedLease = await reserve(alice.id, 'editor');
		const blocked = await workerFetch(`/api/my/contacts/contact/${alice.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: changedLease.revision, leaseId: changedLease.leaseId, tabId: 'editor', fields: { 'contact.unique-name': 'Alice' }, friendIds: [carol.id]
		}) });
		expect(blocked.status).toBe(409);
		await workerFetch(`/api/my/contacts/contact/${bob.id}/reservation`, { method: 'DELETE', headers, body: JSON.stringify({ tabId: 'related', leaseId: related.leaseId }) });
		const changed = await workerFetch(`/api/my/contacts/contact/${alice.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: changedLease.revision, leaseId: changedLease.leaseId, tabId: 'editor', fields: { 'contact.unique-name': 'Alice' }, friendIds: [carol.id]
		}) });
		expect(changed.status).toBe(200);
		const snapshot = await (await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } })).json();
		expect(snapshot).toMatchObject({ listRevision: 9, contacts: [
			{ id: alice.id, revision: 6, friendIds: [carol.id] }, { id: bob.id, revision: 2, friendIds: [] }, { id: carol.id, revision: 1, friendIds: [alice.id] }
		] });
	});

	it('guards unified friends against races and rolls back failed batches', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Missing fixture');
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, alice.id, 'editor');
		if (lease.status !== 'acquired') throw new Error('Missing lease');
		const save = (database: D1Database) => updateContact(database, ownerId, alice.id!, { 'contact.unique-name': 'Changed' }, lease.revision,
			lease.leaseId, 'editor', undefined, { upsert: [{ body: 'new', isPrivate: true }], deleteIds: [] }, [bob.id]);
		const database = new Proxy(env.AUTH_DB, { get(target, property) {
			if (property === 'batch') return async (statements: D1PreparedStatement[]) => {
				expect((await acquireContactReservation(target, ownerId, bob.id!, 'related')).status).toBe('acquired');
				return target.batch(statements);
			};
			const value = Reflect.get(target, property, target);
			return typeof value === 'function' ? value.bind(target) : value;
		} });
		expect(await save(database)).toEqual({ status: 'reserved' });
		await env.AUTH_DB.prepare('DELETE FROM contact_reservations WHERE list_id = ? AND contact_id = ?').bind(list.id, bob.id).run();
		const unavailable = new Proxy(env.AUTH_DB, { get(target, property) {
			if (property === 'batch') return async (statements: D1PreparedStatement[]) => {
				await target.prepare('UPDATE contacts SET deleted_at = ? WHERE id = ?').bind(Date.now(), bob.id).run();
				return target.batch(statements);
			};
			const value = Reflect.get(target, property, target);
			return typeof value === 'function' ? value.bind(target) : value;
		} });
		expect(await save(unavailable)).toMatchObject({ status: 'invalid', fieldErrors: { 'contact.friends': expect.any(String) } });
		await env.AUTH_DB.prepare('UPDATE contacts SET deleted_at = NULL WHERE id = ?').bind(bob.id).run();
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_friend_save BEFORE INSERT ON contact_popover_notes BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(save(env.AUTH_DB)).rejects.toThrow();
		await env.AUTH_DB.prepare('DROP TRIGGER reject_friend_save').run();
		expect(await env.AUTH_DB.prepare('SELECT unique_name, revision FROM contacts WHERE id = ?').bind(alice.id).first()).toEqual({ unique_name: 'Alice', revision: 0 });
		expect(await env.AUTH_DB.prepare('SELECT revision FROM contacts WHERE id = ?').bind(bob.id).first()).toEqual({ revision: 0 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 2 });
		expect(await env.AUTH_DB.prepare('SELECT lease_id FROM contact_reservations WHERE contact_id = ?').bind(alice.id).first()).toEqual({ lease_id: lease.leaseId });
		expect((await save(env.AUTH_DB)).status).toBe('updated');
	});

	it('commits only one of concurrent unified friend saves and rejects a revision changed before the batch', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Missing fixture');
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, alice.id, 'editor');
		if (lease.status !== 'acquired') throw new Error('Missing lease');
		const save = (database: D1Database, name: string) => updateContact(database, ownerId, alice.id!, { 'contact.unique-name': name }, lease.revision,
			lease.leaseId, 'editor', undefined, { upsert: [{ body: name, isPrivate: true }], deleteIds: [] }, [bob.id]);
		const results = await Promise.all([save(env.AUTH_DB, 'First'), save(env.AUTH_DB, 'Second')]);
		expect(results.map(result => result.status).sort()).toEqual(['stale', 'updated']);
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 3 });
		const next = await acquireContactReservation(env.AUTH_DB, ownerId, alice.id, 'next');
		if (next.status !== 'acquired') throw new Error('Missing next lease');
		const database = new Proxy(env.AUTH_DB, { get(target, property) {
			if (property === 'batch') return async (statements: D1PreparedStatement[]) => {
				await target.prepare('UPDATE contacts SET revision = revision + 1 WHERE id = ?').bind(alice.id).run();
				return target.batch(statements);
			};
			const value = Reflect.get(target, property, target);
			return typeof value === 'function' ? value.bind(target) : value;
		} });
		expect(await updateContact(database, ownerId, alice.id, { 'contact.unique-name': 'Stale' }, next.revision, next.leaseId, 'next',
			undefined, { upsert: [{ body: 'stale', isPrivate: true }], deleteIds: [] }, [])).toEqual({ status: 'stale' });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 3 });
		expect(await env.AUTH_DB.prepare('SELECT lease_id FROM contact_reservations WHERE contact_id = ?').bind(alice.id).first()).toEqual({ lease_id: next.leaseId });
	});

	it('saves the maximum number of unified friends without exceeding D1 parameter limits', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!alice.id) throw new Error('Missing fixture');
		const friendIds = Array.from({ length: 100 }, (_, index) => `unified-${index}`);
		await env.AUTH_DB.batch(friendIds.map(id => env.AUTH_DB.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
			.bind(id, list.id, id, id, 1, 1)));
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, alice.id, 'editor');
		if (lease.status !== 'acquired') throw new Error('Missing lease');
		expect((await updateContact(env.AUTH_DB, ownerId, alice.id, { 'contact.unique-name': 'Alice' }, lease.revision, lease.leaseId, 'editor', undefined, undefined, friendIds)).status).toBe('updated');
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 100 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ? AND revision = 1').bind(list.id).first()).toEqual({ count: 101 });
	});

	it('reduces oversized legacy friend sets without allowing new over-limit friendships', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 0);
		const outsider = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Outsider', 1);
		if (!target.id || !outsider.id) throw new Error('Missing fixture');
		const friends = Array.from({ length: 105 }, (_, index) => `legacy-${index}`);
		const friendsJson = JSON.stringify(friends);
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare(`INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at)
				SELECT value, ?, value, value, 1, 1 FROM json_each(?)`).bind(list.id, friendsJson),
			env.AUTH_DB.prepare(`INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id)
				SELECT ?, MIN(?, value), MAX(?, value) FROM json_each(?)`).bind(list.id, target.id, target.id, friendsJson)
		]);
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const reserve = async () => {
			const lease = await acquireContactReservation(env.AUTH_DB, ownerId, target.id!, 'legacy');
			if (lease.status !== 'acquired') throw new Error('Missing lease');
			return lease;
		};
		const save = (lease: Awaited<ReturnType<typeof reserve>>, friendIds: string[], cookie = owner.cookie) => workerFetch(`/api/my/contacts/contact/${target.id}`, {
			method: 'PUT', headers: { ...headers, cookie }, body: JSON.stringify({ baseRevision: lease.revision, leaseId: lease.leaseId,
				tabId: 'legacy', fields: { 'contact.unique-name': 'Target' }, friendIds })
		});
		let lease = await reserve();
		expect((await save(lease, friends, other.cookie)).status).toBe(404);
		expect((await save(lease, friends)).status).toBe(200);
		lease = await reserve();
		expect((await save(lease, friends.slice(0, 104))).status).toBe(200);
		lease = await reserve();
		expect((await save(lease, [...friends.slice(0, 103), outsider.id])).status).toBe(400);
		expect((await save(lease, friends.slice(0, 103))).status).toBe(200);
		const replace = (contactId: string, friendIds: string[], baseRevision: number) => workerFetch(`/api/my/contacts/contact/${contactId}/friends`, {
			method: 'PUT', headers, body: JSON.stringify({ baseRevision, friendIds })
		});
		expect((await replace(target.id, friends.slice(0, 102), 5)).status).toBe(200);
		expect((await replace(outsider.id, [target.id], 6)).status).toBe(400);
		expect((await workerFetch(`/api/my/contacts/contact/${target.id}/friends`, { method: 'POST', headers,
			body: JSON.stringify({ baseRevision: 6, uniqueName: 'Rejected' }) })).status).toBe(400);
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 102 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 6 });
		expect(await env.AUTH_DB.prepare("SELECT id FROM contacts WHERE unique_name = 'Rejected' AND list_id = ?").bind(list.id).first()).toBeNull();
	});

	it('serializes competing friend additions at the cap and rolls back name-only friend failures', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 0);
		const first = await createNameOnlyContact(env.AUTH_DB, ownerId, 'First', 1);
		const second = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Second', 2);
		if (!target.id || !first.id || !second.id) throw new Error('Missing fixture');
		const friendsJson = JSON.stringify(Array.from({ length: 99 }, (_, index) => `cap-${index}`));
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare(`INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at)
				SELECT value, ?, value, value, 1, 1 FROM json_each(?)`).bind(list.id, friendsJson),
			env.AUTH_DB.prepare(`INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id)
				SELECT ?, MIN(?, value), MAX(?, value) FROM json_each(?)`).bind(list.id, target.id, target.id, friendsJson)
		]);
		const firstLease = await acquireContactReservation(env.AUTH_DB, ownerId, first.id, 'first');
		const secondLease = await acquireContactReservation(env.AUTH_DB, ownerId, second.id, 'second');
		if (firstLease.status !== 'acquired' || secondLease.status !== 'acquired') throw new Error('Missing lease');
		const results = await Promise.all([
			updateContact(env.AUTH_DB, ownerId, first.id, { 'contact.unique-name': 'First' }, firstLease.revision, firstLease.leaseId, 'first', undefined, undefined, [target.id]),
			updateContact(env.AUTH_DB, ownerId, second.id, { 'contact.unique-name': 'Second' }, secondLease.revision, secondLease.leaseId, 'second', undefined, undefined, [target.id])
		]);
		expect(results.map(result => result.status).sort()).toEqual(['invalid', 'updated']);
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?)')
			.bind(list.id, target.id, target.id).first()).toEqual({ count: 100 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 4 });
		expect((await createFriendContact(env.AUTH_DB, ownerId, target.id, 'Over limit', 4)).status).toBe('invalid');
		expect(await env.AUTH_DB.prepare("SELECT id FROM contacts WHERE list_id = ? AND unique_name = 'Over limit'").bind(list.id).first()).toBeNull();
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_created_friend BEFORE INSERT ON contact_friends BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(createFriendContact(env.AUTH_DB, ownerId, 'cap-0', 'Rolled back', 4)).rejects.toThrow();
		await env.AUTH_DB.prepare('DROP TRIGGER reject_created_friend').run();
		expect(await env.AUTH_DB.prepare("SELECT id FROM contacts WHERE list_id = ? AND unique_name = 'Rolled back'").bind(list.id).first()).toBeNull();
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 4 });
	});

	it('guards replacement friend limits against concurrent changes and rolls back failed replacements', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 0);
		const source = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Source', 1);
		if (!target.id || !source.id) throw new Error('Missing fixture');
		const friendsJson = JSON.stringify(Array.from({ length: 99 }, (_, index) => `race-${index}`));
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare(`INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, created_at, updated_at)
				SELECT value, ?, value, value, 1, 1 FROM json_each(?)`).bind(list.id, friendsJson),
			env.AUTH_DB.prepare(`INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id)
				SELECT ?, MIN(?, value), MAX(?, value) FROM json_each(?)`).bind(list.id, target.id, target.id, friendsJson)
		]);
		const racingDatabase = new Proxy(env.AUTH_DB, { get(database, property) {
			if (property === 'batch') return async (statements: D1PreparedStatement[]) => {
				expect((await createFriendContact(database, ownerId, target.id!, 'Racer', 2)).status).toBe('created');
				return database.batch(statements);
			};
			const value = Reflect.get(database, property, database);
			return typeof value === 'function' ? value.bind(database) : value;
		} });
		expect((await replaceContactFriends(racingDatabase, ownerId, source.id, [target.id], 2)).status).toBe('stale');
		expect(await env.AUTH_DB.prepare('SELECT revision FROM contacts WHERE id = ?').bind(source.id).first()).toEqual({ revision: 0 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ? AND (contact_low_id = ? OR contact_high_id = ?)')
			.bind(list.id, target.id, target.id).first()).toEqual({ count: 100 });
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_replacement BEFORE INSERT ON contact_friends BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(replaceContactFriends(env.AUTH_DB, ownerId, source.id, ['race-0'], 3)).rejects.toThrow();
		await env.AUTH_DB.prepare('DROP TRIGGER reject_replacement').run();
		expect(await env.AUTH_DB.prepare('SELECT revision FROM contacts WHERE id = ?').bind(source.id).first()).toEqual({ revision: 0 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 3 });
	});

	it('protects both contacts when a Friend link is edited', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Could not create fixture');
		const reservation = await workerFetch(`/api/my/contacts/contact/${bob.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'friend-tab' })
		});
		const lease = await reservation.json() as { leaseId: string };
		const createFriend = () => workerFetch(`/api/my/contacts/contact/${bob.id}/friends`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 2, uniqueName: 'New Friend' })
		});
		expect((await createFriend()).status).toBe(409);
		const link = () => workerFetch(`/api/my/contacts/contact/${alice.id}/friends`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 2, friendIds: [bob.id] })
		});
		expect((await link()).status).toBe(409);
		const before = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await before.json()).toMatchObject({ listRevision: 2, contacts: [{ revision: 0, friendIds: [] }, { revision: 0, friendIds: [] }] });
		await workerFetch(`/api/my/contacts/contact/${bob.id}/reservation`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'friend-tab', leaseId: lease.leaseId })
		});
		expect((await link()).status).toBe(200);
		const after = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await after.json()).toMatchObject({ listRevision: 3, contacts: [{ revision: 1, friendIds: [bob.id] }, { revision: 1, friendIds: [alice.id] }] });
		const secondReservation = await workerFetch(`/api/my/contacts/contact/${bob.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'friend-tab' })
		});
		const secondLease = await secondReservation.json() as { leaseId: string };
		const trash = () => workerFetch(`/api/my/contacts/contact/${alice.id}`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 3 })
		});
		expect((await trash()).status).toBe(409);
		await workerFetch(`/api/my/contacts/contact/${bob.id}/reservation`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'friend-tab', leaseId: secondLease.leaseId })
		});
		expect((await trash()).status).toBe(200);
		const afterTrash = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await afterTrash.json()).toMatchObject({ listRevision: 4, contacts: [{ id: bob.id, revision: 2, friendIds: [] }] });
		const thirdReservation = await workerFetch(`/api/my/contacts/contact/${bob.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'friend-tab' })
		});
		const thirdLease = await thirdReservation.json() as { leaseId: string };
		const restore = () => workerFetch(`/api/my/contacts/trash/${alice.id}/restore`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 4 })
		});
		expect((await restore()).status).toBe(409);
		await workerFetch(`/api/my/contacts/contact/${bob.id}/reservation`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'friend-tab', leaseId: thirdLease.leaseId })
		});
		expect((await restore()).status).toBe(200);
		const afterRestore = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await afterRestore.json()).toMatchObject({ listRevision: 5, contacts: [{ id: alice.id, friendIds: [bob.id] }, { id: bob.id, revision: 3, friendIds: [alice.id] }] });
	});

	it('handles the 100-Friend limit through link, Trash, and restore', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 0);
		if (!target.id) throw new Error('Could not create fixture');
		const list = await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first<{ id: string }>();
		if (!list) throw new Error('Could not find Contacts list');
		const friendIds = Array.from({ length: 100 }, (_, index) => `friend-${String(index).padStart(3, '0')}`);
		await env.AUTH_DB.batch(friendIds.map(id => env.AUTH_DB.prepare(`INSERT INTO contacts
			(id, list_id, unique_name, normalized_unique_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
			.bind(id, list.id, id, id, 1, 1)));
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const linked = await workerFetch(`/api/my/contacts/contact/${target.id}/friends`, {
			method: 'PUT', headers, body: JSON.stringify({ baseRevision: 1, friendIds })
		});
		expect(linked.status).toBe(200);
		const trashed = await workerFetch(`/api/my/contacts/contact/${target.id}`, {
			method: 'DELETE', headers, body: JSON.stringify({ baseRevision: 2 })
		});
		expect(trashed.status).toBe(200);
		const restored = await workerFetch(`/api/my/contacts/trash/${target.id}/restore`, {
			method: 'POST', headers, body: JSON.stringify({ baseRevision: 3 })
		});
		expect(restored.status).toBe(200);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		const data = await snapshot.json() as { contacts: { id: string; friendIds: string[] }[] };
		expect(data.contacts.find(contact => contact.id === target.id)?.friendIds).toHaveLength(100);
	});

	it('updates only an owned contact using the current contact revision', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const createdResponse = await workerFetch('/api/my/contacts/contact', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, fields: { 'contact.unique-name': 'Alice' } })
		});
		const created = await createdResponse.json() as { id: string };
		const reserve = () => workerFetch(`/api/my/contacts/contact/${created.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'test-tab' })
		}).then(response => response.json()) as Promise<{ leaseId: string }>;
		let lease = await reserve();
		const update = (cookie: string, baseRevision: number, fields: Record<string, unknown>) => workerFetch(`/api/my/contacts/contact/${created.id}`, {
			method: 'PUT',
			headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, fields, leaseId: lease.leaseId, tabId: 'test-tab' })
		});

		const updated = await update(owner.cookie, 0, { 'contact.unique-name': 'Alice Updated', 'contact.other-notes': 'updated notes' });
		expect(updated.status).toBe(200);
		expect(await updated.json()).toMatchObject({ uniqueName: 'Alice Updated', otherNotes: 'updated notes', revision: 1, listRevision: 2 });
		expect((await update(owner.cookie, 0, { 'contact.unique-name': 'Stale' })).status).toBe(409);
		expect((await update(other.cookie, 1, { 'contact.unique-name': 'Intruder' })).status).toBe(404);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await snapshot.json()).toMatchObject({ contacts: [{ id: created.id, uniqueName: 'Alice Updated' }], listRevision: 2 });
		const secondResponse = await workerFetch('/api/my/contacts/contact', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 2, fields: { 'contact.unique-name': 'Bob' } })
		});
		expect(secondResponse.status).toBe(201);
		const second = await secondResponse.json() as { id: string };
		lease = await reserve();
		const duplicateUpdate = await update(owner.cookie, 1, { 'contact.unique-name': 'Bob' });
		expect(duplicateUpdate.status).toBe(400);
		const afterDuplicate = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		const afterDuplicateData = await afterDuplicate.json() as { listRevision: number; contacts: { id: string; uniqueName: string }[] };
		expect(afterDuplicateData.listRevision).toBe(3);
		expect(afterDuplicateData.contacts.map(({ id, uniqueName }) => ({ id, uniqueName }))).toEqual([
			{ id: created.id, uniqueName: 'Alice Updated' },
			{ id: second.id, uniqueName: 'Bob' }
		]);
	});

	it('requires a current owner-tab lease and contact revision when saving a contact', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (alice.status !== 'created' || !alice.id) throw new Error('Could not create fixture');
		const reserve = await workerFetch(`/api/my/contacts/contact/${alice.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'owner-tab' })
		});
		const lease = await reserve.json() as { leaseId: string; revision: number };
		expect(lease.revision).toBe(0);
		const save = (leaseId: string, tabId: string, baseRevision: number, name: string) => workerFetch(`/api/my/contacts/contact/${alice.id}`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, leaseId, tabId, fields: { 'contact.unique-name': name } })
		});
		expect((await save('', 'owner-tab', 0, 'Missing lease')).status).toBe(409);
		expect((await save(lease.leaseId, 'wrong-tab', 0, 'Wrong tab')).status).toBe(409);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		expect(bob.status).toBe('created');
		const updated = await save(lease.leaseId, 'owner-tab', 0, 'Alice Updated');
		expect(updated.status).toBe(200);
		expect(await updated.json()).toMatchObject({ uniqueName: 'Alice Updated', revision: 1, listRevision: 3 });
		expect((await save(lease.leaseId, 'owner-tab', 0, 'Stale')).status).toBe(409);
		const renewed = await workerFetch(`/api/my/contacts/contact/${alice.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'owner-tab' })
		});
		const nextLease = await renewed.json() as { leaseId: string; revision: number };
		expect(nextLease.revision).toBe(1);
		await env.AUTH_DB.prepare('UPDATE contact_reservations SET lease_until = ? WHERE lease_id = ?').bind(Date.now() - 1, nextLease.leaseId).run();
		expect((await save(nextLease.leaseId, 'owner-tab', 1, 'Expired')).status).toBe(409);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await snapshot.json()).toMatchObject({ listRevision: 3, contacts: [{ id: alice.id, uniqueName: 'Alice Updated' }, { id: bob.id, uniqueName: 'Bob' }] });
	});

	it('commits only one of two simultaneous saves using the same lease', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const reservation = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'race-tab' })
		});
		const lease = await reservation.json() as { leaseId: string };
		const save = (name: string) => workerFetch(`/api/my/contacts/contact/${contact.id}`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, leaseId: lease.leaseId, tabId: 'race-tab', fields: { 'contact.unique-name': name } })
		});
		const responses = await Promise.all([save('First'), save('Second')]);
		expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		const data = await snapshot.json() as { listRevision: number; contacts: { uniqueName: string; revision: number }[] };
		expect(data.listRevision).toBe(2);
		expect(data.contacts[0].revision).toBe(1);
		expect(['First', 'Second']).toContain(data.contacts[0].uniqueName);
	});

	it('requires a current contact lease for group membership changes', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const reserve = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'group-tab' })
		});
		const lease = await reserve.json() as { leaseId: string };
		const save = (leaseId: string, tabId: string, baseRevision: number) => workerFetch(`/api/my/contacts/contact/${contact.id}/groups`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, leaseId, tabId, groupNames: ['Choir'] })
		});
		expect((await save('', 'group-tab', 0)).status).toBe(409);
		expect((await save(lease.leaseId, 'other-tab', 0)).status).toBe(409);
		const beforeSave = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await beforeSave.json()).toMatchObject({ listRevision: 1, groups: [], contacts: [{ id: contact.id, revision: 0, groupIds: [] }] });
		expect((await save(lease.leaseId, 'group-tab', 0)).status).toBe(200);
		expect((await save(lease.leaseId, 'group-tab', 0)).status).toBe(409);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await snapshot.json()).toMatchObject({ listRevision: 2, contacts: [{ id: contact.id, revision: 1 }] });
	});

	it('commits only one of concurrent field and group changes using the same lease', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const reservation = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'mixed-race' })
		});
		const lease = await reservation.json() as { leaseId: string };
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const responses = await Promise.all([
			workerFetch(`/api/my/contacts/contact/${contact.id}`, {
				method: 'PUT', headers, body: JSON.stringify({ baseRevision: 0, leaseId: lease.leaseId, tabId: 'mixed-race', fields: { 'contact.unique-name': 'Changed' } })
			}),
			workerFetch(`/api/my/contacts/contact/${contact.id}/groups`, {
				method: 'PUT', headers, body: JSON.stringify({ baseRevision: 0, leaseId: lease.leaseId, tabId: 'mixed-race', groupNames: ['Choir'] })
			})
		]);
		expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		const data = await snapshot.json() as { listRevision: number; contacts: { uniqueName: string; revision: number; groupIds: string[] }[]; groups: unknown[] };
		expect(data.listRevision).toBe(2);
		expect(data.contacts[0].revision).toBe(1);
		if (data.contacts[0].uniqueName === 'Changed') expect(data.groups).toHaveLength(0);
		else expect(data.contacts[0].groupIds).toHaveLength(1);
	});

	it('creates and updates group memberships atomically from normalized group names', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const createdResponse = await workerFetch('/api/my/contacts/contact', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, fields: { 'contact.unique-name': 'Alice' } })
		});
		const created = await createdResponse.json() as { id: string };
		const assignGroups = async (names: string[], baseRevision: number) => {
			const reserved = await workerFetch(`/api/my/contacts/contact/${created.id}/reservation`, {
				method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
				body: JSON.stringify({ tabId: 'group-test' })
			});
			const lease = await reserved.json() as { leaseId: string };
			return workerFetch(`/api/my/contacts/contact/${created.id}/groups`, {
				method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
				body: JSON.stringify({ baseRevision, groupNames: names, leaseId: lease.leaseId, tabId: 'group-test' })
			});
		};

		const first = await assignGroups(['Choir', 'Youth'], 0);
		expect(first.status).toBe(200);
		expect(await first.json()).toMatchObject({ listRevision: 2, groups: expect.arrayContaining([expect.objectContaining({ groupName: 'Choir' }), expect.objectContaining({ groupName: 'Youth' })]) });
		const duplicateSpelling = await assignGroups([' choir ', 'YOUTH'], 1);
		expect(duplicateSpelling.status).toBe(200);
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		const data = await snapshot.json() as { contacts: { groupIds: string[] }[]; groups: { id: string; groupName: string }[]; listRevision: number };
		expect(data.listRevision).toBe(3);
		expect(data.groups).toHaveLength(2);
		expect(data.groups.map(group => group.groupName).sort()).toEqual(['Choir', 'Youth']);
		expect(data.contacts[0].groupIds).toHaveLength(2);
		expect((await assignGroups(['bad:name'], 2)).status).toBe(400);
		expect((await assignGroups([], 1)).status).toBe(409);
	});

	it('protects reserved members when renaming or deleting a group', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const reserve = () => workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'registry-tab' })
		});
		const initialLease = await (await reserve()).json() as { leaseId: string };
		const assigned = await workerFetch(`/api/my/contacts/contact/${contact.id}/groups`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, leaseId: initialLease.leaseId, tabId: 'registry-tab', groupNames: ['Choir'] })
		});
		const group = (await assigned.json() as { groups: { id: string }[] }).groups[0];
		const activeLease = await (await reserve()).json() as { leaseId: string };
		const change = (method: 'PUT' | 'DELETE', baseRevision: number) => workerFetch(`/api/my/contacts/groups/${group.id}`, {
			method, headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, ...(method === 'PUT' ? { groupName: 'Chorus' } : {}) })
		});
		expect((await change('PUT', 2)).status).toBe(409);
		expect((await change('DELETE', 2)).status).toBe(409);
		const before = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await before.json()).toMatchObject({ listRevision: 2, groups: [{ groupName: 'Choir' }], contacts: [{ revision: 1, groupIds: [group.id] }] });
		await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'registry-tab', leaseId: activeLease.leaseId })
		});
		expect((await change('PUT', 2)).status).toBe(200);
		const renamed = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await renamed.json()).toMatchObject({ listRevision: 3, groups: [{ groupName: 'Chorus' }], contacts: [{ revision: 2 }] });
		expect((await change('DELETE', 3)).status).toBe(200);
		const deleted = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await deleted.json()).toMatchObject({ listRevision: 4, groups: [], contacts: [{ revision: 3, groupIds: [] }] });
	});

	it('does not advance revisions when a duplicate group rename shares a timestamp', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const list = await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first<{ id: string }>();
		if (!list) throw new Error('Could not find Contacts list');
		for (const [id, name] of [['group-a', 'Choir'], ['group-b', 'Chorus']]) {
			await env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
				.bind(id, list.id, name, name.toLowerCase(), 123456, 123456).run();
		}
		await env.AUTH_DB.prepare('INSERT INTO contact_group_members (list_id, group_id, contact_id) VALUES (?, ?, ?)').bind(list.id, 'group-a', contact.id).run();
		const clock = vi.spyOn(Date, 'now').mockReturnValue(123456);
		try {
			expect(await renameContactGroup(env.AUTH_DB, ownerId, 'group-a', 'Chorus', 1)).toMatchObject({ status: 'duplicate' });
		} finally { clock.mockRestore(); }
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await snapshot.json()).toMatchObject({ listRevision: 1, contacts: [{ id: contact.id, revision: 0 }] });
	});

	it('creates, renames, and deletes groups through the owner registry', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const createdContact = await workerFetch('/api/my/contacts/contact', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, fields: { 'contact.unique-name': 'Alice' } })
		});
		const contact = await createdContact.json() as { id: string };
		const reservation = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'group-registry-test' })
		});
		const groupLease = await reservation.json() as { leaseId: string };
		const groupCreate = await workerFetch('/api/my/contacts/groups', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 1, groupName: 'Choir' })
		});
		expect(groupCreate.status).toBe(201);
		const group = await groupCreate.json() as { id: string; groupName: string; listRevision: number };
		expect(group).toMatchObject({ groupName: 'Choir', listRevision: 2 });
		const assign = await workerFetch(`/api/my/contacts/contact/${contact.id}/groups`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, groupNames: ['Choir'], leaseId: groupLease.leaseId, tabId: 'group-registry-test' })
		});
		expect(assign.status).toBe(200);
		const rename = await workerFetch(`/api/my/contacts/groups/${group.id}`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 3, groupName: 'Choir Members' })
		});
		expect(rename.status).toBe(200);
		expect(await rename.json()).toMatchObject({ groupName: 'Choir Members', listRevision: 4 });
		const afterRename = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await afterRename.json()).toMatchObject({ groups: [{ id: group.id, groupName: 'Choir Members' }], contacts: [{ groupIds: [group.id] }] });
		const deleted = await workerFetch(`/api/my/contacts/groups/${group.id}`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 4 })
		});
		expect(deleted.status).toBe(200);
		expect(await deleted.json()).toEqual({ deleted: true, listRevision: 5 });
		const afterDelete = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await afterDelete.json()).toMatchObject({ groups: [], contacts: [{ id: contact.id, groupIds: [] }] });
	});

	it('imports 215 synthetic contacts with multiple groups through the ordinary API', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		await env.AUTH_DB.prepare(`INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?)`).bind('synthetic-existing-group', list.id, 'Group A', 'group a', 1, 1).run();
		const source = [
			'Unique Name,Casual Name,Birthdate,Groups,Other Notes',
			...Array.from({ length: 215 }, (_, index) => `Synthetic ${index},Name ${index},2000-01-01,Group A; Group ${index % 2 ? 'B' : 'C'},Synthetic note ${index}`)
		].join('\n');
		const requestImport = (confirm: boolean) => workerFetch('/api/my/contacts/import', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, csv: source, confirm })
		});
		const preview = await requestImport(false);
		expect(preview.status).toBe(200);
		const previewResult = await preview.json() as { status: string; rows: { line: number }[]; newGroups: string[] };
		expect(previewResult.status).toBe('valid');
		expect(previewResult.rows).toHaveLength(215);
		expect(previewResult.rows[214].line).toBe(216);
		expect(previewResult.newGroups).toEqual(['Group C', 'Group B']);
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_groups WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 1 });
		const committed = await requestImport(true);
		expect(committed.status).toBe(200);
		expect(await committed.json()).toEqual({ status: 'imported', count: 215, listRevision: 1 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 215 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_groups WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 3 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_group_members WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 430 });
		const memberships = await env.AUTH_DB.prepare(`SELECT groups.group_name AS groupName, COUNT(*) AS count
			FROM contact_group_members AS members JOIN contact_groups AS groups ON groups.id = members.group_id
			WHERE members.list_id = ? GROUP BY groups.group_name ORDER BY groups.group_name`).bind(list.id).all();
		expect(memberships.results).toEqual([{ groupName: 'Group A', count: 215 }, { groupName: 'Group B', count: 107 }, { groupName: 'Group C', count: 108 }]);
	});

	it('previews imports without writes and commits a valid contact/group batch atomically', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const source = 'Unique Name,Casual Name,Birthdate,Groups,Other Notes\r\nAlice,Al,2000-02-29,Choir,first line\r\nBob,,,"Choir; Youth","note, with comma"';
		const requestImport = (confirm: boolean, csv: string, baseRevision = 0) => workerFetch('/api/my/contacts/import', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, csv, confirm })
		});

		const preview = await requestImport(false, source);
		expect(preview.status).toBe(200);
		expect(await preview.json()).toMatchObject({ status: 'valid', delimiter: ',', newGroups: ['Choir', 'Youth'], rows: [{ line: 2 }, { line: 3 }] });
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts').first<{ count: number }>())?.count).toBe(0);
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_groups').first<{ count: number }>())?.count).toBe(0);

		const committed = await requestImport(true, source);
		expect(committed.status).toBe(200);
		expect(await committed.json()).toMatchObject({ status: 'imported', count: 2, listRevision: 1 });
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await snapshot.json()).toMatchObject({
			contacts: [
				{ uniqueName: 'Alice', casualName: 'Al', birthdate: '2000-02-29', groupIds: [expect.any(String)], otherNotes: 'first line' },
				{ uniqueName: 'Bob', groupIds: [expect.any(String), expect.any(String)], otherNotes: 'note, with comma' }
			],
			groups: [{ groupName: 'Choir' }, { groupName: 'Youth' }]
		});

		const invalid = await requestImport(false, 'Unique Name,Birthdate\nCarol,2025-02-29\nALICE,2001-01-01', 1);
		expect(invalid.status).toBe(200);
		expect(await invalid.json()).toMatchObject({ status: 'invalid', errors: expect.arrayContaining([expect.objectContaining({ line: 2, message: 'Invalid date' }), expect.objectContaining({ line: 3, message: 'Duplicate normalized unique name' })]) });
		const rejectedCommit = await requestImport(true, 'Unique Name,Birthdate\nCarol,2025-02-29\nDave,2001-01-01', 1);
		expect(rejectedCommit.status).toBe(400);
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contacts').first<{ count: number }>())?.count).toBe(2);
	});

	it('accepts stable contact references only within the owner list and updates the impact index atomically', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const create = (cookie: string, name: string, notes: string, baseRevision: number) => workerFetch('/api/my/contacts/contact', {
			method: 'POST', headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, fields: { 'contact.unique-name': name, 'contact.other-notes': notes } })
		});
		const targetResponse = await create(owner.cookie, 'Target', '', 0);
		const target = await targetResponse.json() as { id: string };
		const foreignResponse = await create(other.cookie, 'Private Target', '', 0);
		const foreign = await foreignResponse.json() as { id: string };
		const token = (id: string) => `[fallback](#contact-${id})`;

		const denied = await create(owner.cookie, 'Denied', token(foreign.id), 1);
		expect(denied.status).toBe(400);
		expect((await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } }).then(response => response.json()) as { contacts: unknown[]; listRevision: number }).contacts).toHaveLength(1);
		const sourceResponse = await create(owner.cookie, 'Source', token(target.id), 1);
		expect(sourceResponse.status).toBe(201);
		const source = await sourceResponse.json() as { id: string };
		const list = await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first<{ id: string }>();
		expect(await env.AUTH_DB.prepare('SELECT list_id, from_contact_id, to_contact_id FROM contact_note_refs').all()).toMatchObject({ results: [{ list_id: list!.id, from_contact_id: source.id, to_contact_id: target.id }] });
		const reservation = await workerFetch(`/api/my/contacts/contact/${source.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'reference-test' })
		});
		const lease = await reservation.json() as { leaseId: string };

		const invalidUpdate = await workerFetch(`/api/my/contacts/contact/${source.id}`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, leaseId: lease.leaseId, tabId: 'reference-test', fields: { 'contact.unique-name': 'Source', 'contact.other-notes': token(foreign.id) } })
		});
		expect(invalidUpdate.status).toBe(400);
		const clearNotes = await workerFetch(`/api/my/contacts/contact/${source.id}`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, leaseId: lease.leaseId, tabId: 'reference-test', fields: { 'contact.unique-name': 'Source', 'contact.other-notes': '' } })
		});
		expect(clearNotes.status).toBe(200);
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(0);
	});

	it('atomically replaces unified notes while retaining legacy compatibility and validating ownership', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Reference target', 0);
		const foreign = await createNameOnlyContact(env.AUTH_DB, otherId, 'Foreign target', 0);
		const sourceResponse = await workerFetch('/api/my/contacts/contact', { method: 'POST', headers, body: JSON.stringify({
			baseRevision: 1, fields: { 'contact.unique-name': 'Source', 'contact.other-notes': '  ' }
		}) });
		const source = await sourceResponse.json() as { id: string };
		if (!target.id || !foreign.id || !source.id) throw new Error('Missing fixture');
		const reference = (id: string) => `[Target](#contact-${id})`;
		const first = await createContactPopoverNote(env.AUTH_DB, ownerId, source.id, { body: reference(target.id), isPrivate: true }, 2);
		const second = await createContactPopoverNote(env.AUTH_DB, ownerId, source.id, { body: 'remove me', isPrivate: false }, 3);
		if (first.status !== 'created' || second.status !== 'created') throw new Error('Missing notes');
		const foreignNote = await createContactPopoverNote(env.AUTH_DB, otherId, foreign.id, { body: 'foreign', isPrivate: true }, 1);
		if (foreignNote.status !== 'created') throw new Error('Missing foreign note');
		const reserve = async () => {
			const response = await workerFetch(`/api/my/contacts/contact/${source.id}/reservation`, { method: 'POST', headers, body: JSON.stringify({ tabId: 'unified' }) });
			return response.json() as Promise<{ leaseId: string; revision: number }>;
		};
		const lease = await reserve();
		const save = (notes: unknown, revision = lease.revision, leaseId = lease.leaseId) => workerFetch(`/api/my/contacts/contact/${source.id}`, {
			method: 'PUT', headers, body: JSON.stringify({ baseRevision: revision, leaseId, tabId: 'unified', fields: {
				'contact.unique-name': 'Source updated', 'contact.other-notes': ''
			}, notes })
		});
		const conflicting = await workerFetch(`/api/my/contacts/contact/${source.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: lease.revision, leaseId: lease.leaseId, tabId: 'unified', fields: { 'contact.unique-name': 'Source' },
			notes: [], noteChanges: { upsert: [], deleteIds: [] }
		}) });
		expect(conflicting.status).toBe(400);
		for (const invalid of [null, [{ id: foreignNote.id, body: 'x', isPrivate: false }],
			[{ id: first.id, body: 'x', isPrivate: true }, { id: first.id, body: 'x', isPrivate: true }],
			[{ body: reference(foreign.id), isPrivate: false }], [{ body: 'x'.repeat(20001), isPrivate: false }]]) {
			expect((await save(invalid)).status).toBe(400);
		}
		expect((await save([], lease.revision - 1)).status).toBe(409);
		expect((await save([], lease.revision, 'wrong-lease')).status).toBe(409);
		expect(await env.AUTH_DB.prepare('SELECT other_notes, revision FROM contacts WHERE id = ?').bind(source.id).first()).toEqual({ other_notes: '  ', revision: lease.revision });
		const replacement = [{ id: first.id, body: reference(target.id), isPrivate: true }, { body: '  ', isPrivate: false }, { body: '😀'.repeat(20000), isPrivate: false }, { body: '😀'.repeat(20000), isPrivate: false }];
		const saved = await save(replacement);
		expect(saved.status).toBe(200);
		const result = await saved.json() as { revision: number; otherNotes: string; notes: { id: string; body: string; isPrivate: boolean; createdAt: number; updatedAt: number }[] };
		expect(result).toMatchObject({ revision: lease.revision + 1, otherNotes: '', notes: replacement });
		expect(result.notes[0].id).toBe(first.id);
		expect(result.notes[1].id).toBeTruthy();
		expect(result.notes[1].createdAt).toBe(result.notes[1].updatedAt);
		expect(result.notes.map(note => note.id)).not.toContain(second.id);
		expect((await env.AUTH_DB.prepare('SELECT to_contact_id FROM contact_note_refs WHERE list_id = ? AND from_contact_id = ?').bind(list.id, source.id).all()).results).toEqual([{ to_contact_id: target.id }]);
		const csv = await workerFetch('/api/my/contacts/export.csv', { headers: { cookie: owner.cookie, 'x-contacts-owner': ownerId, 'x-contacts-list': list.id } });
		expect(await csv.text()).toContain(reference(target.id));
		const next = await reserve();
		expect((await save([{ id: second.id, body: 'stale', isPrivate: false }], next.revision, next.leaseId)).status).toBe(400);
		const omitted = await workerFetch(`/api/my/contacts/contact/${source.id}`, { method: 'PUT', headers, body: JSON.stringify({
			baseRevision: next.revision, leaseId: next.leaseId, tabId: 'unified', fields: { 'contact.unique-name': 'Source updated', 'contact.other-notes': '' }
		}) });
		expect(omitted.status).toBe(200);
		expect((await omitted.json() as { notes?: unknown }).notes).toBeUndefined();
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE target_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(4);
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(1);
		const rollback = await reserve();
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_unified_note BEFORE INSERT ON contact_popover_notes BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(updateContact(env.AUTH_DB, ownerId, source.id, { 'contact.unique-name': 'Rollback', 'contact.other-notes': '' }, rollback.revision, rollback.leaseId, 'unified', [{ body: 'new', isPrivate: false }])).rejects.toThrow();
		await env.AUTH_DB.prepare('DROP TRIGGER reject_unified_note').run();
		expect(await env.AUTH_DB.prepare('SELECT unique_name, revision FROM contacts WHERE id = ?').bind(source.id).first()).toEqual({ unique_name: 'Source updated', revision: rollback.revision });
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE target_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(4);
		const empty = await save([], rollback.revision, rollback.leaseId);
		expect(empty.status).toBe(200);
		expect(await empty.json()).toMatchObject({ notes: [] });
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(0);
		const competingLease = await reserve();
		const competing = await Promise.all(['one', 'two'].map(body => save([{ body, isPrivate: false }], competingLease.revision, competingLease.leaseId)));
		expect(competing.map(response => response.status).sort()).toEqual([200, 409]);
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE target_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(1);
	});

	it('applies incremental note changes atomically to oversized collections', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 0);
		const source = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Source', 1);
		const foreign = await createNameOnlyContact(env.AUTH_DB, otherId, 'Foreign', 0);
		if (!target.id || !source.id || !foreign.id) throw new Error('Missing fixture');
		const foreignNote = await createContactPopoverNote(env.AUTH_DB, otherId, foreign.id, { body: 'foreign note', isPrivate: true }, 1);
		if (foreignNote.status !== 'created') throw new Error('Missing foreign note');
		const reference = (id: string) => `[Target](#contact-${id})`;
		const legacy = reference(foreign.id);
		await env.AUTH_DB.prepare('UPDATE contacts SET other_notes = ? WHERE id = ?').bind(legacy, source.id).run();
		const largeBody = '😀'.repeat(20000);
		const targetId = target.id;
		await env.AUTH_DB.batch(Array.from({ length: 54 }, (_, index) => env.AUTH_DB.prepare(`INSERT INTO contact_popover_notes
			(id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
			.bind(`large-${index}`, list.id, source.id, ownerId, index === 0 ? reference(targetId) + legacy : largeBody, index % 2, index + 1, index + 1)));
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const reserve = async () => (await workerFetch(`/api/my/contacts/contact/${source.id}/reservation`, {
			method: 'POST', headers, body: JSON.stringify({ tabId: 'delta' })
		})).json() as Promise<{ leaseId: string; revision: number }>;
		const lease = await reserve();
		const save = (noteChanges: unknown, revision = lease.revision, leaseId = lease.leaseId) => workerFetch(`/api/my/contacts/contact/${source.id}`, {
			method: 'PUT', headers, body: JSON.stringify({ baseRevision: revision, leaseId, tabId: 'delta',
				fields: { 'contact.unique-name': 'Changed', 'contact.other-notes': '' }, noteChanges })
		});
		const oversized = { upsert: Array.from({ length: 54 }, () => ({ body: largeBody, isPrivate: false })), deleteIds: [] };
		expect(new TextEncoder().encode(JSON.stringify(oversized)).length).toBeGreaterThan(4 * 1024 * 1024);
		expect((await save(oversized)).status).toBe(413);
		for (const invalid of [null, {}, { upsert: [], deleteIds: ['missing'] }, { upsert: [], deleteIds: [foreignNote.id] }, { upsert: [], deleteIds: ['large-1', 'large-1'] },
			{ upsert: [{ id: 'large-1', body: 'x', isPrivate: true }], deleteIds: ['large-1'] },
			{ upsert: [{ id: foreignNote.id, body: 'x', isPrivate: true }], deleteIds: [] },
			{ upsert: [{ id: 'large-1', body: 'x', isPrivate: true }, { id: 'large-1', body: 'y', isPrivate: false }], deleteIds: [] },
			{ upsert: [{ id: 'missing', body: 'x', isPrivate: true }], deleteIds: [] },
			{ upsert: [{ body: 'x', isPrivate: 'true' }], deleteIds: [] },
			{ upsert: [{ id: 'large-2', body: '', isPrivate: true }], deleteIds: [] },
			{ upsert: [{ body: reference(foreign.id) + ' changed', isPrivate: true }], deleteIds: [] }]) {
			expect((await save(invalid)).status).toBe(400);
		}
		expect((await save({ upsert: [], deleteIds: [] }, lease.revision + 1)).status).toBe(409);
		expect((await save({ upsert: [], deleteIds: [] }, lease.revision, 'wrong')).status).toBe(409);
		expect(await env.AUTH_DB.prepare('SELECT unique_name, other_notes, revision FROM contacts WHERE id = ?').bind(source.id).first())
			.toEqual({ unique_name: 'Source', other_notes: legacy, revision: lease.revision });
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_delta_note BEFORE INSERT ON contact_popover_notes BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(updateContact(env.AUTH_DB, ownerId, source.id, { 'contact.unique-name': 'Changed', 'contact.other-notes': '' }, lease.revision,
			lease.leaseId, 'delta', undefined, { upsert: [{ body: 'new', isPrivate: true }], deleteIds: ['large-1'] })).rejects.toThrow();
		await env.AUTH_DB.prepare('DROP TRIGGER reject_delta_note').run();
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE target_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(54);
		expect((await env.AUTH_DB.prepare('SELECT revision FROM contacts WHERE id = ?').bind(source.id).first<{ revision: number }>())?.revision).toBe(lease.revision);
		const saved = await save({ upsert: [{ body: legacy, isPrivate: false }, { id: 'large-2', body: 'edited', isPrivate: true },
			{ body: 'new private', isPrivate: true }], deleteIds: ['large-1'] });
		expect(saved.status).toBe(200);
		expect(await saved.json()).toMatchObject({ uniqueName: 'Changed', otherNotes: '', revision: lease.revision + 1 });
		const notes = await env.AUTH_DB.prepare('SELECT id, body, is_private, created_at, updated_at FROM contact_popover_notes WHERE target_contact_id = ? ORDER BY id')
			.bind(source.id).all<{ id: string; body: string; is_private: number; created_at: number; updated_at: number }>();
		expect(notes.results).toHaveLength(55);
		expect(notes.results.find(note => note.id === 'large-1')).toBeUndefined();
		expect(notes.results.find(note => note.id === 'large-3')).toEqual({ id: 'large-3', body: largeBody, is_private: 1, created_at: 4, updated_at: 4 });
		expect(notes.results.find(note => note.id === 'large-2')).toMatchObject({ body: 'edited', is_private: 1, created_at: 3 });
		expect(notes.results).toEqual(expect.arrayContaining([expect.objectContaining({ body: legacy, is_private: 0 }), expect.objectContaining({ body: 'new private', is_private: 1 })]));
		expect((await env.AUTH_DB.prepare('SELECT to_contact_id FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).all()).results).toEqual([{ to_contact_id: target.id }]);
		const next = await reserve();
		const competing = await Promise.all(['one', 'two'].map(body => save({ upsert: [{ body, isPrivate: false }], deleteIds: [] }, next.revision, next.leaseId)));
		expect(competing.map(response => response.status).sort()).toEqual([200, 409]);
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE target_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(56);
	});

	it('retains omitted legacy notes on old contact updates', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const created = await workerFetch('/api/my/contacts/contact', { method: 'POST', headers, body: JSON.stringify({ baseRevision: 0,
			fields: { 'contact.unique-name': 'Legacy', 'contact.other-notes': 'Existing text' } }) });
		const contact = await created.json() as { id: string };
		const reserved = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, { method: 'POST', headers, body: JSON.stringify({ tabId: 'legacy' }) });
		const lease = await reserved.json() as { revision: number; leaseId: string };
		const updated = await workerFetch(`/api/my/contacts/contact/${contact.id}`, { method: 'PUT', headers, body: JSON.stringify({ baseRevision: lease.revision,
			leaseId: lease.leaseId, tabId: 'legacy', fields: { 'contact.unique-name': 'Legacy changed' } }) });
		expect(updated.status).toBe(200);
		expect(await updated.json()).toMatchObject({ otherNotes: 'Existing text' });
	});

	it('handles legacy invalid note references without trusting new or changed text', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 0);
		const source = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Source', 1);
		const foreign = await createNameOnlyContact(env.AUTH_DB, otherId, 'Foreign', 0);
		if (!target.id || !source.id || !foreign.id) throw new Error('Missing fixture');
		const retiredId = crypto.randomUUID();
		const trashedId = crypto.randomUUID();
		const unknownId = crypto.randomUUID();
		const token = (id: string) => `[ref](#contact-${id})`;
		const legacy = [target.id, retiredId, trashedId, unknownId, foreign.id, ...Array.from({ length: 101 }, () => crypto.randomUUID())].map(token).join(' ');
		const legacyId = crypto.randomUUID();
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare('INSERT INTO contact_retired_ids (list_id, contact_id, retired_at) VALUES (?, ?, 1)').bind(list.id, retiredId),
			env.AUTH_DB.prepare('INSERT INTO contacts (id, list_id, unique_name, normalized_unique_name, deleted_at, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1, 1)').bind(trashedId, list.id, 'Trashed', 'trashed'),
			env.AUTH_DB.prepare("INSERT INTO contact_trash (list_id, contact_id, deleted_at, group_ids_json, friend_ids_json) VALUES (?, ?, 1, '[]', '[]')").bind(list.id, trashedId),
			env.AUTH_DB.prepare('UPDATE contacts SET other_notes = ? WHERE id = ?').bind(legacy, source.id),
			env.AUTH_DB.prepare('INSERT INTO contact_popover_notes (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1, 1)').bind(legacyId, list.id, source.id, ownerId, legacy),
			env.AUTH_DB.prepare('INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id) VALUES (?, ?, ?)').bind(list.id, source.id, unknownId)
		]);
		const assertIndex = async () => {
			const rows = await env.AUTH_DB.prepare('SELECT to_contact_id FROM contact_note_refs WHERE list_id = ? AND from_contact_id = ?').bind(list.id, source.id).all<{ to_contact_id: string }>();
			expect(rows.results.map(row => row.to_contact_id).sort()).toEqual([target.id, retiredId, trashedId].sort());
		};
		expect(await createContactPopoverNote(env.AUTH_DB, ownerId, source.id, { body: token(unknownId), isPrivate: false }, 2)).toEqual({ status: 'invalid' });
		expect(await createContactPopoverNote(env.AUTH_DB, ownerId, source.id, { body: token(foreign.id), isPrivate: false }, 2)).toEqual({ status: 'invalid' });
		const added = await createContactPopoverNote(env.AUTH_DB, ownerId, source.id, { body: 'unrelated', isPrivate: false }, 2);
		if (added.status !== 'created') throw new Error(`Unexpected create status: ${added.status}`);
		await assertIndex();
		expect(await updateContactPopoverNote(env.AUTH_DB, otherId, legacyId, { body: 'intrusion', isPrivate: false }, 3)).toEqual({ status: 'not-found' });
		expect(await deleteContactPopoverNote(env.AUTH_DB, otherId, legacyId, 3)).toEqual({ status: 'not-found' });
		expect(await updateContactPopoverNote(env.AUTH_DB, ownerId, legacyId, { body: `${legacy} changed`, isPrivate: true }, 3)).toEqual({ status: 'invalid' });
		expect(await updateContactPopoverNote(env.AUTH_DB, ownerId, added.id, { body: token(unknownId), isPrivate: true }, 3)).toEqual({ status: 'invalid' });
		expect((await updateContactPopoverNote(env.AUTH_DB, ownerId, legacyId, { body: legacy, isPrivate: false }, 3)).status).toBe('updated');
		expect((await updateContactPopoverNote(env.AUTH_DB, ownerId, added.id, { body: 'updated', isPrivate: true }, 4)).status).toBe('updated');
		expect((await deleteContactPopoverNote(env.AUTH_DB, ownerId, added.id, 5)).status).toBe('deleted');
		await assertIndex();
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, source.id, 'legacy-test');
		if (lease.status !== 'acquired') throw new Error('Missing lease');
		const fields = { 'contact.unique-name': 'Source updated', 'contact.other-notes': legacy };
		expect((await updateContact(env.AUTH_DB, ownerId, source.id, fields, lease.revision, lease.leaseId, 'legacy-test', [{ id: legacyId, body: `${legacy} changed`, isPrivate: false }])).status).toBe('invalid');
		expect((await updateContact(env.AUTH_DB, ownerId, source.id, fields, lease.revision, lease.leaseId, 'legacy-test', [{ id: legacyId, body: legacy, isPrivate: false }, { body: token(unknownId), isPrivate: false }])).status).toBe('invalid');
		expect((await updateContact(env.AUTH_DB, ownerId, source.id, fields, lease.revision, lease.leaseId, 'legacy-test', [{ id: legacyId, body: legacy, isPrivate: false }, { body: token(foreign.id), isPrivate: false }])).status).toBe('invalid');
		expect((await updateContact(env.AUTH_DB, ownerId, source.id, { ...fields, 'contact.other-notes': `${legacy} changed` }, lease.revision, lease.leaseId, 'legacy-test')).status).toBe('invalid');
		expect((await updateContact(env.AUTH_DB, ownerId, source.id, { ...fields, 'contact.other-notes': token(unknownId) }, lease.revision, lease.leaseId, 'legacy-test')).status).toBe('invalid');
		expect((await updateContact(env.AUTH_DB, ownerId, source.id, fields, lease.revision, lease.leaseId, 'legacy-test', [{ id: legacyId, body: legacy, isPrivate: true }, { body: token(retiredId), isPrivate: false }])).status).toBe('updated');
		await assertIndex();
		const nextLease = await acquireContactReservation(env.AUTH_DB, ownerId, source.id, 'legacy-test');
		if (nextLease.status !== 'acquired') throw new Error('Missing second lease');
		expect((await updateContact(env.AUTH_DB, ownerId, source.id, { 'contact.unique-name': 'Source again' }, nextLease.revision, nextLease.leaseId, 'legacy-test')).status).toBe('updated');
		await assertIndex();
		await env.AUTH_DB.prepare("DELETE FROM auth_user_roles WHERE user_id = ? AND role = 'ambassador'").bind(ownerId).run();
		const current = await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first<{ list_revision: number }>();
		const deleted = await workerFetch(`/api/my/contacts/notes/${legacyId}`, { method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ baseRevision: current!.list_revision }) });
		expect(deleted.status).toBe(200);
		await assertIndex();
	});

	it('backfills legacy note references without changing revisions', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 0);
		const source = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Source', 1);
		const foreign = await createNameOnlyContact(env.AUTH_DB, otherId, 'Foreign', 0);
		if (!target.id || !source.id || !foreign.id) throw new Error('Missing fixture');
		const retired = crypto.randomUUID();
		const missing = crypto.randomUUID();
		const token = (id: string) => `[ref](#contact-${id})`;
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare('INSERT INTO contact_retired_ids (list_id, contact_id, retired_at) VALUES (?, ?, 1)').bind(list.id, retired),
			env.AUTH_DB.prepare('UPDATE contacts SET other_notes = ? WHERE id = ?').bind(token(retired), source.id),
			...[[token(target.id), 1], [[target.id, missing, foreign.id, ...Array.from({ length: 101 }, () => crypto.randomUUID())].map(token).join(' '), 0]].map(([body, isPrivate]) =>
				env.AUTH_DB.prepare('INSERT INTO contact_popover_notes (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1)')
					.bind(crypto.randomUUID(), list.id, source.id, ownerId, body, isPrivate)),
			env.AUTH_DB.prepare('INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id) VALUES (?, ?, ?)').bind(list.id, source.id, missing)
		]);
		const notesBefore = await env.AUTH_DB.prepare('SELECT id, body, is_private, created_at, updated_at FROM contact_popover_notes WHERE list_id = ? ORDER BY id').bind(list.id).all();
		expect(await backfillContactNoteReferences(env.AUTH_DB, otherId, source.id, 0)).toEqual({ status: 'not-found' });
		expect(await backfillContactNoteReferences(env.AUTH_DB, ownerId, source.id, 1)).toEqual({ status: 'stale' });
		expect(await backfillContactNoteReferences(env.AUTH_DB, ownerId, source.id, 2)).toEqual({ status: 'repaired' });
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_repeat BEFORE INSERT ON contact_note_refs BEGIN SELECT RAISE(ABORT, 'unexpected insert'); END").run();
		expect(await backfillContactNoteReferences(env.AUTH_DB, ownerId, source.id, 2)).toEqual({ status: 'repaired' });
		await env.AUTH_DB.prepare('DROP TRIGGER reject_repeat').run();
		const rows = await env.AUTH_DB.prepare('SELECT to_contact_id FROM contact_note_refs WHERE list_id = ? AND from_contact_id = ?').bind(list.id, source.id).all<{ to_contact_id: string }>();
		expect(rows.results.map(row => row.to_contact_id).sort()).toEqual([target.id, retired].sort());
		expect((await env.AUTH_DB.prepare('SELECT id, body, is_private, created_at, updated_at FROM contact_popover_notes WHERE list_id = ? ORDER BY id').bind(list.id).all()).results).toEqual(notesBefore.results);
		expect(await env.AUTH_DB.prepare('SELECT revision FROM contacts WHERE id = ?').bind(source.id).first()).toEqual({ revision: 0 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 2 });
	});

	it('repairs trashed legacy notes through the owner-only POST without writing on GET', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const source = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Source', 0);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 1);
		if (!source.id || !target.id) throw new Error('Missing fixture');
		const now = Date.now();
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare('UPDATE contacts SET deleted_at = ? WHERE list_id = ? AND id IN (?, ?)').bind(now, list.id, source.id, target.id),
			...([source.id, target.id].map(id => env.AUTH_DB.prepare("INSERT INTO contact_trash (list_id, contact_id, deleted_at, group_ids_json, friend_ids_json) VALUES (?, ?, ?, '[]', '[]')").bind(list.id, id, now))),
			env.AUTH_DB.prepare('INSERT INTO contact_popover_notes (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1, 1)')
				.bind(crypto.randomUUID(), list.id, source.id, ownerId, `[target](#contact-${target.id})`)
		]);
		const rows = () => env.AUTH_DB.prepare('SELECT to_contact_id FROM contact_note_refs WHERE list_id = ? AND from_contact_id = ?').bind(list.id, source.id).all();
		expect((await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } })).status).toBe(200);
		expect((await workerFetch('/api/my/contacts/trash', { headers: { cookie: owner.cookie } })).status).toBe(200);
		expect((await workerFetch('/api/my/contacts/notes', { headers: { cookie: owner.cookie } })).status).toBe(200);
		expect((await rows()).results).toEqual([]);
		const post = (cookie: string, origin = 'http://localhost') => workerFetch('/api/my/contacts/note-references/backfill', {
			method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ contactId: source.id, baseRevision: 2 })
		});
		expect((await post('', 'http://localhost')).status).toBe(401);
		expect((await post(owner.cookie, 'https://other.example')).status).toBe(403);
		expect((await post(other.cookie)).status).toBe(404);
		await env.AUTH_DB.prepare("DELETE FROM auth_user_roles WHERE user_id = ? AND role = 'ambassador'").bind(ownerId).run();
		expect((await post(owner.cookie)).status).toBe(200);
		expect((await rows()).results).toEqual([{ to_contact_id: target.id }]);
	});

	it('rejects a racing note edit and rolls back an interrupted index repair', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const source = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Source', 0);
		const first = await createNameOnlyContact(env.AUTH_DB, ownerId, 'First', 1);
		const second = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Second', 2);
		if (!source.id || !first.id || !second.id) throw new Error('Missing fixture');
		const noteId = crypto.randomUUID();
		const token = (id: string) => `[ref](#contact-${id})`;
		await env.AUTH_DB.prepare('INSERT INTO contact_popover_notes (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1, 1)')
			.bind(noteId, list.id, source.id, ownerId, token(first.id)).run();
		await env.AUTH_DB.prepare('INSERT INTO contact_note_refs (list_id, from_contact_id, to_contact_id) VALUES (?, ?, ?)').bind(list.id, source.id, second.id).run();
		await env.AUTH_DB.prepare("CREATE TRIGGER reject_backfill BEFORE INSERT ON contact_note_refs BEGIN SELECT RAISE(ABORT, 'test failure'); END").run();
		await expect(backfillContactNoteReferences(env.AUTH_DB, ownerId, source.id, 3)).rejects.toThrow();
		expect((await env.AUTH_DB.prepare('SELECT to_contact_id FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).all()).results).toEqual([{ to_contact_id: second.id }]);
		await env.AUTH_DB.prepare('DROP TRIGGER reject_backfill').run();
		const database = new Proxy(env.AUTH_DB, {
			get(target, property) {
				if (property === 'batch') return async (statements: D1PreparedStatement[]) => {
					expect((await updateContactPopoverNote(target, ownerId, noteId, { body: token(second.id!), isPrivate: true }, 3)).status).toBe('updated');
					return target.batch(statements);
				};
				const value = Reflect.get(target, property, target);
				return typeof value === 'function' ? value.bind(target) : value;
			}
		});
		expect(await backfillContactNoteReferences(database, ownerId, source.id, 3)).toEqual({ status: 'stale' });
		expect((await env.AUTH_DB.prepare('SELECT to_contact_id FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).all()).results).toEqual([{ to_contact_id: second.id }]);
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 4 });
	});

	it('does not recreate index rows for a trashed source purged during repair', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const source = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Source', 0);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 1);
		if (!source.id || !target.id) throw new Error('Missing fixture');
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare('UPDATE contacts SET deleted_at = 1, other_notes = ? WHERE list_id = ? AND id = ?').bind(`[ref](#contact-${target.id})`, list.id, source.id),
			env.AUTH_DB.prepare("INSERT INTO contact_trash (list_id, contact_id, deleted_at, group_ids_json, friend_ids_json) VALUES (?, ?, 1, '[]', '[]')").bind(list.id, source.id)
		]);
		const database = new Proxy(env.AUTH_DB, {
			get(targetDatabase, property) {
				if (property === 'batch') return async (statements: D1PreparedStatement[]) => {
					expect(await purgeExpiredContactTrash(targetDatabase)).toBe(1);
					return targetDatabase.batch(statements);
				};
				const value = Reflect.get(targetDatabase, property, targetDatabase);
				return typeof value === 'function' ? value.bind(targetDatabase) : value;
			}
		});
		expect(await backfillContactNoteReferences(database, ownerId, source.id, 2)).toEqual({ status: 'stale' });
		expect((await env.AUTH_DB.prepare('SELECT * FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).all()).results).toEqual([]);
		expect(await env.AUTH_DB.prepare('SELECT contact_id FROM contact_retired_ids WHERE list_id = ? AND contact_id = ?').bind(list.id, source.id).first()).toEqual({ contact_id: source.id });
	});

	it('indexes references across standalone notes and advances contact revisions', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const target = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Target', 0);
		const source = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Source', 1);
		const foreign = await createNameOnlyContact(env.AUTH_DB, otherId, 'Foreign', 0);
		if (!target.id || !source.id || !foreign.id) throw new Error('Missing fixture');
		const token = (id: string) => `[ref](#contact-${id})`;
		expect(await createContactPopoverNote(env.AUTH_DB, ownerId, source.id, { body: token(foreign.id), isPrivate: false }, 2)).toEqual({ status: 'invalid' });
		const first = await createContactPopoverNote(env.AUTH_DB, ownerId, source.id, { body: token(target.id), isPrivate: true }, 2);
		const second = await createContactPopoverNote(env.AUTH_DB, ownerId, source.id, { body: token(target.id), isPrivate: false }, 3);
		if (first.status !== 'created' || second.status !== 'created') throw new Error('Missing notes');
		expect(await env.AUTH_DB.prepare('SELECT to_contact_id FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).all()).toMatchObject({ results: [{ to_contact_id: target.id }] });
		expect((await updateContactPopoverNote(env.AUTH_DB, ownerId, first.id, { body: 'changed', isPrivate: false }, 4)).status).toBe('updated');
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(1);
		expect((await deleteContactPopoverNote(env.AUTH_DB, ownerId, second.id, 5)).status).toBe('deleted');
		expect((await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_note_refs WHERE from_contact_id = ?').bind(source.id).first<{ count: number }>())?.count).toBe(0);
		expect(await env.AUTH_DB.prepare('SELECT revision FROM contacts WHERE id = ?').bind(source.id).first()).toEqual({ revision: 4 });
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, source.id, 'stale-editor');
		if (lease.status !== 'acquired') throw new Error('Missing lease');
		expect(await updateContact(env.AUTH_DB, ownerId, source.id, { 'contact.unique-name': 'Source' }, 0, lease.leaseId, 'stale-editor', [])).toEqual({ status: 'stale' });
	});

	it('creates, lists, updates, and deletes separate owner popover notes', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const createdContact = await workerFetch('/api/my/contacts/contact', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 0, fields: { 'contact.unique-name': 'Alice' } })
		});
		const contact = await createdContact.json() as { id: string };
		const createNote = (cookie: string, body: string, isPrivate: boolean, baseRevision = 1) => workerFetch('/api/my/contacts/notes', {
			method: 'POST', headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, targetContactId: contact.id, body, isPrivate })
		});

		const added = await createNote(owner.cookie, 'First line\nSecond line', true);
		expect(added.status).toBe(201);
		expect(added.headers.get('cache-control')).toContain('no-store');
		const note = await added.json() as { id: string; targetContactId: string; body: string; isPrivate: boolean; listRevision: number };
		expect(note).toMatchObject({ targetContactId: contact.id, body: 'First line\nSecond line', isPrivate: true, listRevision: 2 });
		const privatePage = await workerFetch('/my/contacts/', { headers: { cookie: owner.cookie } });
		expect(privatePage.status).toBe(200);
		expect(await privatePage.text()).toContain('"isPrivate":true');
		const list = await workerFetch('/api/my/contacts/notes', { headers: { cookie: owner.cookie } });
		expect(await list.json()).toMatchObject({ byTarget: { [contact.id]: [{ id: note.id, body: note.body, isPrivate: true }] } });
		expect((await workerFetch('/api/my/contacts/notes', { headers: { cookie: other.cookie } })).status).toBe(404);
		expect((await createNote(owner.cookie, 'x'.repeat(20001), false, 2)).status).toBe(400);
		const longNote = '😀'.repeat(20000);
		const update = await workerFetch(`/api/my/contacts/notes/${note.id}`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 2, body: longNote, isPrivate: false })
		});
		expect(update.status).toBe(200);
		expect(await update.json()).toMatchObject({ body: longNote, isPrivate: false, listRevision: 3 });
		await env.AUTH_DB.prepare("DELETE FROM auth_user_roles WHERE user_id = ? AND role = 'ambassador'").bind(ownerId).run();
		const deleted = await workerFetch(`/api/my/contacts/notes/${note.id}`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 3 })
		});
		expect(deleted.status).toBe(200);
		expect(await deleted.json()).toEqual({ deleted: true, listRevision: 4 });
	});

	it('rejects popover note writes during another tab contact reservation', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const migration = contactsMigration as string;
		await env.AUTH_DB.batch(migration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Reserved contact', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const reservation = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'POST', headers, body: JSON.stringify({ tabId: 'editor-tab' })
		});
		expect(reservation.status).toBe(200);
		const lease = await reservation.json() as { leaseId: string; revision: number };
		const added = await workerFetch('/api/my/contacts/notes', {
			method: 'POST', headers,
			body: JSON.stringify({ targetContactId: contact.id, baseRevision: 1, body: 'Concurrent note', isPrivate: true })
		});
		expect(added.status).toBe(409);
		expect(await added.json()).toMatchObject({ error: { code: 'RESERVED_SAME_USER' } });
		const saved = await workerFetch(`/api/my/contacts/contact/${contact.id}`, {
			method: 'PUT', headers,
			body: JSON.stringify({ baseRevision: lease.revision, leaseId: lease.leaseId, tabId: 'editor-tab', fields: { 'contact.unique-name': 'Reserved contact' } })
		});
		expect(saved.status).toBe(200);
		const notes = await workerFetch('/api/my/contacts/notes', { headers: { cookie: owner.cookie } });
		expect(await notes.json()).toEqual({ byTarget: {} });
	});

	it('blocks popover note create, update, and delete until the target reservation is released', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Reserved', 0);
		const other = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Unreserved', 1);
		if (!contact.id || !other.id) throw new Error('Could not create fixtures');
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const create = (targetContactId: string, baseRevision: number) => workerFetch('/api/my/contacts/notes', {
			method: 'POST', headers, body: JSON.stringify({ targetContactId, baseRevision, body: 'Original', isPrivate: true })
		});
		const initial = await create(contact.id, 2);
		expect(initial.status).toBe(201);
		const note = await initial.json() as { id: string };
		const update = (baseRevision: number) => workerFetch(`/api/my/contacts/notes/${note.id}`, {
			method: 'PUT', headers, body: JSON.stringify({ baseRevision, body: 'Updated', isPrivate: false })
		});
		const remove = (baseRevision: number) => workerFetch(`/api/my/contacts/notes/${note.id}`, {
			method: 'DELETE', headers, body: JSON.stringify({ baseRevision })
		});
		const reservation = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'POST', headers, body: JSON.stringify({ tabId: 'editor-tab' })
		});
		expect(reservation.status).toBe(200);
		const lease = await reservation.json() as { leaseId: string };
		for (const response of [await create(contact.id, 3), await update(3), await remove(3)]) {
			expect(response.status).toBe(409);
			expect(await response.json()).toMatchObject({ error: { code: 'RESERVED_SAME_USER' } });
		}
		expect(await env.AUTH_DB.prepare('SELECT body, is_private FROM contact_popover_notes WHERE id = ?').bind(note.id).first()).toEqual({ body: 'Original', is_private: 1 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 3 });
		const unrelated = await create(other.id, 3);
		expect(unrelated.status).toBe(201);
		const released = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'DELETE', headers, body: JSON.stringify({ tabId: 'editor-tab', leaseId: lease.leaseId })
		});
		expect(released.status).toBe(200);
		expect((await create(contact.id, 4)).status).toBe(201);
		expect((await update(5)).status).toBe(200);
		expect((await remove(6)).status).toBe(200);
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 7 });
	});

	it('guards popover note writes when a reservation arrives after the initial lookup', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Race target', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const initial = await createContactPopoverNote(env.AUTH_DB, ownerId, contact.id, { body: 'Original', isPrivate: true }, 1);
		if (initial.status !== 'created') throw new Error('Could not create note');
		const database = new Proxy(env.AUTH_DB, {
			get(target, property) {
				if (property === 'batch') return async (statements: D1PreparedStatement[]) => {
					const reservation = await acquireContactReservation(target, ownerId, contact.id!, 'race-tab');
					expect(reservation.status).toBe('acquired');
					return target.batch(statements);
				};
				const value = Reflect.get(target, property, target);
				return typeof value === 'function' ? value.bind(target) : value;
			}
		});
		const operations = [
			() => createContactPopoverNote(database, ownerId, contact.id!, { body: 'New', isPrivate: true }, 2),
			() => updateContactPopoverNote(database, ownerId, initial.id, { body: 'Changed', isPrivate: false }, 2),
			() => deleteContactPopoverNote(database, ownerId, initial.id, 2)
		];
		for (const operation of operations) {
			expect(await operation()).toEqual({ status: 'reserved' });
			await env.AUTH_DB.prepare('DELETE FROM contact_reservations WHERE list_id = ? AND contact_id = ?').bind(list.id, contact.id).run();
		}
		expect(await env.AUTH_DB.prepare('SELECT body, is_private FROM contact_popover_notes WHERE id = ?').bind(initial.id).first()).toEqual({ body: 'Original', is_private: 1 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_popover_notes WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 2 });
	});

	it('allows popover note writes after a reservation expires', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch((contactsMigration as string).split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Expired reservation', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, contact.id, 'editor-tab');
		if (lease.status !== 'acquired') throw new Error('Could not reserve contact');
		await env.AUTH_DB.prepare('UPDATE contact_reservations SET lease_until = ? WHERE lease_id = ?').bind(Date.now() - 1000, lease.leaseId).run();
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const created = await workerFetch('/api/my/contacts/notes', {
			method: 'POST', headers, body: JSON.stringify({ targetContactId: contact.id, baseRevision: 1, body: 'Original', isPrivate: true })
		});
		expect(created.status).toBe(201);
		const note = await created.json() as { id: string };
		expect((await workerFetch(`/api/my/contacts/notes/${note.id}`, {
			method: 'PUT', headers, body: JSON.stringify({ baseRevision: 2, body: 'Updated', isPrivate: false })
		})).status).toBe(200);
		expect((await workerFetch(`/api/my/contacts/notes/${note.id}`, {
			method: 'DELETE', headers, body: JSON.stringify({ baseRevision: 3 })
		})).status).toBe(200);
	});

	it('does not move a contact to Trash while another tab holds its lease', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const reserved = await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'editor-tab' })
		});
		const lease = await reserved.json() as { leaseId: string };
		const remove = () => workerFetch(`/api/my/contacts/contact/${contact.id}`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 1 })
		});
		const blocked = await remove();
		expect(blocked.status).toBe(409);
		expect(await blocked.json()).toMatchObject({ error: { code: 'RESERVED_SAME_USER' } });
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect(await snapshot.json()).toMatchObject({ listRevision: 1, contacts: [{ id: contact.id, uniqueName: 'Alice' }] });
		await workerFetch(`/api/my/contacts/contact/${contact.id}/reservation`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId: 'editor-tab', leaseId: lease.leaseId })
		});
		expect((await remove()).status).toBe(200);
	});

	it('guards Trash against a changed target even with the current list revision', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const contact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		if (!contact.id) throw new Error('Could not create fixture');
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const lease = await acquireContactReservation(env.AUTH_DB, ownerId, contact.id, 'old-tab');
		if (lease.status !== 'acquired') throw new Error('Could not reserve contact');
		await env.AUTH_DB.prepare('UPDATE contact_reservations SET lease_until = ? WHERE lease_id = ?').bind(Date.now() - 1, lease.leaseId).run();
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare('UPDATE contacts SET unique_name = ?, revision = revision + 1 WHERE id = ?').bind('Changed Alice', contact.id),
			env.AUTH_DB.prepare('UPDATE contact_lists SET list_revision = list_revision + 1 WHERE id = ?').bind(list.id)
		]);
		const remove = (expectedContactRevision: unknown) => workerFetch(`/api/my/contacts/contact/${contact.id}`, {
			method: 'DELETE', headers, body: JSON.stringify({ baseRevision: 2, expectedContactRevision })
		});
		const stale = await remove(lease.revision);
		expect(stale.status).toBe(409);
		expect(await stale.json()).toMatchObject({ error: { code: 'STALE_REVISION' } });
		expect((await remove(null)).status).toBe(400);
		expect(await env.AUTH_DB.prepare('SELECT unique_name, deleted_at FROM contacts WHERE id = ?').bind(contact.id).first()).toEqual({ unique_name: 'Changed Alice', deleted_at: null });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_trash WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 0 });
	});

	it('allows a guarded Trash retry after an unrelated list change only for the owner', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const other = await signInTestUser();
		const otherId = await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		await initializeContactsList(env.AUTH_DB, otherId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		await createNameOnlyContact(env.AUTH_DB, ownerId, 'Unrelated', 1);
		if (!alice.id) throw new Error('Could not create fixture');
		const remove = (cookie: string, baseRevision: number) => workerFetch(`/api/my/contacts/contact/${alice.id}`, {
			method: 'DELETE', headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, expectedContactRevision: 0 })
		});
		expect((await remove(owner.cookie, 1)).status).toBe(409);
		expect((await remove(other.cookie, 2)).status).toBe(404);
		expect((await remove(owner.cookie, 2)).status).toBe(200);
	});

	it('guards the atomic Trash batch if the target changes after its lookup', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const alice = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice', 0);
		const bob = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Bob', 1);
		if (!alice.id || !bob.id) throw new Error('Could not create fixtures');
		await env.AUTH_DB.batch([
			env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1)').bind('race-group', list.id, 'Group', 'group'),
			env.AUTH_DB.prepare('INSERT INTO contact_group_members (list_id, group_id, contact_id) VALUES (?, ?, ?)').bind(list.id, 'race-group', alice.id),
			env.AUTH_DB.prepare('INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id) VALUES (?, MIN(?, ?), MAX(?, ?))').bind(list.id, alice.id, bob.id, alice.id, bob.id)
		]);
		const database = new Proxy(env.AUTH_DB, { get(target, property) {
			if (property === 'batch') return async (statements: D1PreparedStatement[]) => {
				await target.prepare('UPDATE contacts SET revision = revision + 1 WHERE id = ?').bind(alice.id).run();
				return target.batch(statements);
			};
			const value = Reflect.get(target, property, target);
			return typeof value === 'function' ? value.bind(target) : value;
		} });
		expect(await trashContact(database, ownerId, alice.id, 2, 0)).toEqual({ status: 'stale' });
		expect(await env.AUTH_DB.prepare('SELECT deleted_at, revision FROM contacts WHERE id = ?').bind(alice.id).first()).toEqual({ deleted_at: null, revision: 1 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_group_members WHERE contact_id = ?').bind(alice.id).first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT COUNT(*) AS count FROM contact_friends WHERE list_id = ?').bind(list.id).first()).toEqual({ count: 1 });
		expect(await env.AUTH_DB.prepare('SELECT list_revision FROM contact_lists WHERE id = ?').bind(list.id).first()).toEqual({ list_revision: 2 });
	});

	it('moves contacts to Trash, releases names, restores safely, and purges after one year', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const create = (name: string, baseRevision: number) => workerFetch('/api/my/contacts/contact', {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision, fields: { 'contact.unique-name': name, 'contact.other-notes': 'Retained personal notes' } })
		});
		const originalResponse = await create('Reusable Name', 0);
		const original = await originalResponse.json() as { id: string };
		const deleted = await workerFetch(`/api/my/contacts/contact/${original.id}`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 1 })
		});
		expect(deleted.status).toBe(200);
		expect(await deleted.json()).toMatchObject({ deleted: true, listRevision: 2 });
		const snapshot = await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } });
		expect((await snapshot.json() as { contacts: unknown[] }).contacts).toEqual([]);
		const trash = await workerFetch('/api/my/contacts/trash', { headers: { cookie: owner.cookie } });
		expect(await trash.json()).toMatchObject({ contacts: [{ id: original.id, uniqueName: 'Reusable Name', otherNotes: 'Retained personal notes' }] });
		const replacementResponse = await create('Reusable Name', 2);
		const replacement = await replacementResponse.json() as { id: string };
		expect(replacement.id).not.toBe(original.id);
		const collision = await workerFetch(`/api/my/contacts/trash/${original.id}/restore`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ baseRevision: 3 })
		});
		expect(collision.status).toBe(409);
		const restored = await workerFetch(`/api/my/contacts/trash/${original.id}/restore`, {
			method: 'POST', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ baseRevision: 3, uniqueName: 'Reusable Name Old' })
		});
		expect(restored.status).toBe(200);
		expect(await restored.json()).toMatchObject({ id: original.id, uniqueName: 'Reusable Name Old', listRevision: 4 });
		await env.AUTH_DB.prepare('UPDATE contacts SET deleted_at = ? WHERE id = ?').bind(Date.now() - 366 * 24 * 60 * 60 * 1000, replacement.id).run();
		await env.AUTH_DB.prepare('INSERT INTO contact_trash (list_id, contact_id, deleted_at, group_ids_json, friend_ids_json) SELECT list_id, id, deleted_at, "[]", "[]" FROM contacts WHERE id = ?').bind(replacement.id).run();
		await env.AUTH_DB.prepare('UPDATE contact_lists SET list_revision = 5 WHERE owner_user_id = ?').bind(ownerId).run();
		const { purgeExpiredContactTrash } = await import('../src/contacts/trash');
		await purgeExpiredContactTrash(env.AUTH_DB);
		expect(await env.AUTH_DB.prepare('SELECT id FROM contacts WHERE id = ?').bind(replacement.id).first()).toBeNull();
		expect(await env.AUTH_DB.prepare('SELECT contact_id FROM contact_retired_ids WHERE contact_id = ?').bind(replacement.id).first()).toEqual({ contact_id: replacement.id });
	});

	it('does not initialize Contacts for a signed-in non-Ambassador', async () => {
		const user = await signInTestUser();
		const response = await workerFetch('/api/my/contacts', { method: 'POST', headers: { cookie: user.cookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: '{}' });
		expect(response.status).toBe(403);
	});

	it('lets moderators invite Ambassadors by magic link and grants the role only after consumption', async () => {
		const moderator = await signInTestUser();
		const ordinaryUser = await signInTestUser();
		const moderatorId = await grantRole(moderator.cookie, 'moderator');
		const requestInvite = (cookie: string, origin: string | undefined, email: string, grantAmbassador = true) => workerFetch('/api/moderation/ambassador-invitations', {
			method: 'POST',
			headers: { cookie, ...(origin ? { origin } : {}), 'content-type': 'application/json' },
			body: JSON.stringify({ email, grantAmbassador })
		});

		expect((await requestInvite(ordinaryUser.cookie, 'http://localhost', 'invitee@example.com')).status).toBe(403);
		expect((await requestInvite(moderator.cookie, undefined, 'invitee@example.com')).status).toBe(403);
		const invited = await requestInvite(moderator.cookie, 'http://localhost', 'invitee@example.com');
		expect(invited.status).toBe(200);
		expect(invited.headers.get('cache-control')).toContain('no-store');
		const { dev_magic_link } = await invited.json() as { dev_magic_link: string };
		expect(dev_magic_link).toContain('/auth/verify');
		const userBeforeConsume = await env.AUTH_DB.prepare('SELECT id FROM auth_users WHERE email = ?').bind('invitee@example.com').first();
		expect(userBeforeConsume).toBeNull();
		const token = new URL(dev_magic_link).searchParams.get('token');
		const consumed = await workerFetch('/api/auth/consume', jsonRequest({ token }));
		expect(consumed.status).toBe(200);
		const invitee = await workerFetch('/api/auth/me', { headers: { cookie: consumed.headers.get('set-cookie') || '' } });
		expect(await invitee.json()).toMatchObject({ authenticated: true, roles: ['ambassador'] });
		const inviteeCookie = consumed.headers.get('set-cookie') || '';
		const notifications = await workerFetch('/api/my/notifications', { headers: { cookie: inviteeCookie } });
		expect(notifications.status).toBe(200);
		expect(notifications.headers.get('cache-control')).toContain('no-store');
		const notificationData = await notifications.json() as { notifications: { id: string; message: string }[] };
		expect(notificationData.notifications).toHaveLength(1);
		expect(notificationData.notifications[0].message).toContain('early access to Contacts');
		const dismissed = await workerFetch(`/api/my/notifications/${notificationData.notifications[0].id}`, {
			method: 'DELETE', headers: { cookie: inviteeCookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: '{}'
		});
		expect(dismissed.status).toBe(200);
		expect(await (await workerFetch('/api/my/notifications', { headers: { cookie: inviteeCookie } })).json()).toEqual({ notifications: [], count: 0 });
		expect(await env.AUTH_DB.prepare('SELECT id FROM auth_users WHERE id = ?').bind(moderatorId).first()).not.toBeNull();
	});

	it('lets a signed-in non-Ambassador request Contacts access once through the private API', async () => {
		const applicant = await signInTestUser();
		const requestAccess = (origin?: string) => workerFetch('/api/my/ambassador-requests', {
			method: 'POST', headers: { cookie: applicant.cookie, ...(origin ? { origin } : {}), 'content-type': 'application/json' }, body: '{}' }
		);
		expect((await requestAccess()).status).toBe(403);
		const first = await requestAccess('http://localhost');
		expect(first.status).toBe(200);
		expect(first.headers.get('cache-control')).toContain('no-store');
		expect(await first.json()).toMatchObject({ success: true });
		expect((await requestAccess('http://localhost')).status).toBe(409);
		const me = await workerFetch('/api/auth/me', { headers: { cookie: applicant.cookie } });
		expect((await me.json() as { roles: string[] }).roles).not.toContain('ambassador');
	});

	it('shows pending Ambassador requests to moderators and lets them grant or decline', async () => {
		const moderator = await signInTestUser();
		await grantRole(moderator.cookie, 'moderator');
		const applicant = await signInTestUser();
		const other = await signInTestUser();
		for (const person of [applicant, other]) {
			const sent = await workerFetch('/api/my/ambassador-requests', {
				method: 'POST', headers: { cookie: person.cookie, origin: 'http://localhost', 'content-type': 'application/json' }, body: '{}'
			});
			expect(sent.status).toBe(200);
		}
		expect((await workerFetch('/api/moderation/ambassador-requests', { headers: { cookie: applicant.cookie } })).status).toBe(403);
		const listed = await workerFetch('/api/moderation/ambassador-requests', { headers: { cookie: moderator.cookie } });
		expect(listed.status).toBe(200);
		expect(listed.headers.get('cache-control')).toContain('no-store');
		const { requests } = await listed.json() as { requests: { id: string; email: string; createdAt: number }[] };
		const applicantRequest = requests.find(item => item.email === applicant.email);
		const otherRequest = requests.find(item => item.email === other.email);
		expect(applicantRequest).toBeTruthy();
		expect(otherRequest).toBeTruthy();
		const decide = (cookie: string, id: string, action: string, origin: string | null = 'http://localhost') => workerFetch(`/api/moderation/ambassador-requests/${id}`, {
			method: 'POST', headers: { cookie, ...(origin ? { origin } : {}), 'content-type': 'application/json' }, body: JSON.stringify({ action })
		});
		expect((await decide(applicant.cookie, applicantRequest!.id, 'grant')).status).toBe(403);
		expect((await decide(moderator.cookie, applicantRequest!.id, 'grant', null)).status).toBe(403);
		expect((await decide(moderator.cookie, applicantRequest!.id, 'promote')).status).toBe(400);
		expect((await decide(moderator.cookie, 'missing-request', 'grant')).status).toBe(404);
		const granted = await decide(moderator.cookie, applicantRequest!.id, 'grant');
		expect(granted.status).toBe(200);
		const me = await workerFetch('/api/auth/me', { headers: { cookie: applicant.cookie } });
		expect((await me.json() as { roles: string[] }).roles).toContain('ambassador');
		const notifications = await (await workerFetch('/api/my/notifications', { headers: { cookie: applicant.cookie } })).json() as { notifications: { message: string }[] };
		expect(notifications.notifications.map(item => item.message).join(' ')).toContain('early access to Contacts');
		expect((await decide(moderator.cookie, applicantRequest!.id, 'grant')).status).toBe(404);
		expect((await decide(moderator.cookie, otherRequest!.id, 'decline')).status).toBe(200);
		const otherMe = await workerFetch('/api/auth/me', { headers: { cookie: other.cookie } });
		expect((await otherMe.json() as { roles: string[] }).roles).not.toContain('ambassador');
		const after = await (await workerFetch('/api/moderation/ambassador-requests', { headers: { cookie: moderator.cookie } })).json() as { requests: { email: string }[] };
		expect(after.requests.map(item => item.email)).not.toContain(applicant.email);
		expect(after.requests.map(item => item.email)).not.toContain(other.email);
	});

	it('grants Ambassador access immediately when a moderator invites an existing registrant', async () => {
		const moderator = await signInTestUser();
		await grantRole(moderator.cookie, 'moderator');
		const existing = await signInTestUser();
		const invited = await workerFetch('/api/moderation/ambassador-invitations', {
			method: 'POST', headers: { cookie: moderator.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ email: existing.email, grantAmbassador: true })
		});
		expect(invited.status).toBe(200);
		const me = await workerFetch('/api/auth/me', { headers: { cookie: existing.cookie } });
		expect((await me.json() as { roles: string[] }).roles).toContain('ambassador');
		const notifications = await (await workerFetch('/api/my/notifications', { headers: { cookie: existing.cookie } })).json() as { notifications: unknown[] };
		expect(notifications.notifications).toHaveLength(1);
	});

	it('keeps private API requests non-cacheable and requires authentication', async () => {
		const response = await workerFetch('/api/my/contacts');
		expect(response.status).toBe(401);
		expect(response.headers.get('content-type')).toContain('application/json');
		expect(response.headers.get('cache-control')).toContain('no-store');
		expect(await response.json()).toEqual({ error: { code: 'UNAUTHENTICATED', message: 'Sign-in required' } });
	});

	it('does not expose unimplemented private resources after authentication', async () => {
		const { cookie } = await signInTestUser();
		const index = await workerFetch('/my/', { headers: { cookie } });
		expect(index.status).toBe(200);
		expect(index.headers.get('cache-control')).toContain('no-store');
		const indexHtml = await index.text();
		expect(indexHtml).not.toContain('href="/my/contacts/"');
		expect(indexHtml).toContain('id="request-ambassador"');
		expect(indexHtml).toContain('id="account-notifications"');
		const response = await workerFetch('/my/contacts/', { headers: { cookie } });
		expect(response.status).toBe(404);
		expect(response.headers.get('cache-control')).toContain('no-store');
	});

	it('serves the Contacts shell to an Ambassador and lists it on My pages', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const index = await workerFetch('/my/', { headers: { cookie: owner.cookie } });
		expect(await index.text()).toContain('href="/my/contacts/"');
		const page = await workerFetch('/my/contacts/', { headers: { cookie: owner.cookie } });
		expect(page.status).toBe(200);
		expect(page.headers.get('cache-control')).toContain('no-store');
		const html = await page.text();
		expect(html).toContain('<title>Contacts | ServeWell.Net</title>');
		expect(html).toContain('id="contact-create-form"');
		expect(html).toContain('href="/my/contact-groups/"');
		expect(html).toContain('href="/my/contacts/trash/"');
		expect(html).toContain('/api/my/contacts');
		const groups = await workerFetch('/my/contact-groups/', { headers: { cookie: owner.cookie } });
		expect(groups.status).toBe(200);
		expect(await groups.text()).toContain('<title>Contact groups | ServeWell.Net</title>');
		const trash = await workerFetch('/my/contacts/trash/', { headers: { cookie: owner.cookie } });
		expect(trash.status).toBe(200);
		expect(await trash.text()).toContain('<title>Contacts Trash | ServeWell.Net</title>');
		const fields = await workerFetch('/my/contacts/_fields', { headers: { cookie: owner.cookie } });
		expect(fields.status).toBe(200);
		expect(await fields.text()).toContain('/form-templates/contact/v1');
		expect(await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first()).toBeNull();
	});

	it('serves an authenticated synthetic Contacts preview without initializing or exposing real data', async () => {
		const user = await signInTestUser();
		const preview = await workerFetch('/my/contacts/preview/', { headers: { cookie: user.cookie } });
		expect(preview.status).toBe(200);
		expect(preview.headers.get('cache-control')).toContain('no-store');
		const html = await preview.text();
		expect(html).toContain('<title>Contacts sample | ServeWell.Net</title>');
		expect(html).toContain('Sample data only. Editing, importing, and deletion are disabled.');
		expect(html).toContain('Alice Morgan');
		expect(html).toContain('Choir');
		expect(html).toContain('contact-sample-snapshot');
		expect(html).not.toContain('id="contact-create-form"');
		expect(html).toContain('const sampleMode = true');
		expect(html).toContain('if (sampleMode) {');
		const empty = await workerFetch('/my/contacts/preview/?state=empty', { headers: { cookie: user.cookie } });
		expect(empty.status).toBe(200);
		const emptyHtml = await empty.text();
		expect(emptyHtml).toContain('"contacts":[]');
		expect(emptyHtml).toContain('"groups":[]');
		expect(emptyHtml).not.toContain('Alice Morgan');
		expect(emptyHtml).not.toContain('id="contact-create-form"');
		const editor = await workerFetch('/my/contacts/preview/?state=editor', { headers: { cookie: user.cookie } });
		expect(editor.status).toBe(200);
		const editorHtml = await editor.text();
		expect(editorHtml).toContain('const sampleEditor = true');
		expect(editorHtml).toContain('Sample edits are not saved');
		expect(editorHtml).not.toContain('id="contact-create-form"');
	});

	it('does not expose the group registry to signed-in users without Contacts access', async () => {
		const { cookie } = await signInTestUser();
		expect((await workerFetch('/my/contact-groups/', { headers: { cookie } })).status).toBe(404);
	});

	it('returns to an authorized private destination after magic-link sign-in', async () => {
		const destination = '/my/contacts/?view=all#contact-example';
		const requestLink = await workerFetch('/api/auth/request-link', jsonRequest({ email: `return-${crypto.randomUUID()}@example.com`, returnTo: destination }));
		expect(requestLink.status).toBe(200);
		const { dev_magic_link } = await requestLink.json() as { dev_magic_link: string };
		const link = new URL(dev_magic_link);
		expect(link.searchParams.get('returnTo')).toBe(destination);
		const verify = await workerFetch(`${link.pathname}${link.search}`);
		expect(verify.headers.get('cache-control')).toContain('no-store');
		expect(verify.headers.get('referrer-policy')).toBe('no-referrer');
		expect(await verify.text()).toContain('name="returnTo"');
		const body = new URLSearchParams({ token: link.searchParams.get('token') || '', returnTo: destination });
		const consume = await workerFetch('/api/auth/consume', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
		expect(consume.status).toBe(302);
		expect(consume.headers.get('location')).toBe(destination);
		const result = await workerFetch('/my/contacts/', { headers: { cookie: consume.headers.get('set-cookie') || '' } });
		expect(result.status).toBe(404);
	});

	it('rejects unsafe sign-in return destinations', async () => {
		for (const returnTo of ['https://evil.example/', '//evil.example/', '/\\evil.example/', '/my/../other', '/my/%2e%2e/other']) {
			const response = await workerFetch('/api/auth/request-link', jsonRequest({ email: 'return-test@example.com', returnTo }));
			expect(response.status, returnTo).toBe(400);
		}
	});

	it('rejects tampered return destinations without consuming the magic link', async () => {
		const requestLink = await workerFetch('/api/auth/request-link', jsonRequest({ email: `tampered-${crypto.randomUUID()}@example.com` }));
		const { dev_magic_link } = await requestLink.json() as { dev_magic_link: string };
		const link = new URL(dev_magic_link);
		const token = link.searchParams.get('token') || '';
		const unsafe = '//evil.example/';
		const verify = await workerFetch(`/auth/verify?token=${encodeURIComponent(token)}&returnTo=${encodeURIComponent(unsafe)}`);
		expect(verify.status).toBe(400);
		const body = new URLSearchParams({ token, returnTo: unsafe });
		const consume = await workerFetch('/api/auth/consume', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
		expect(consume.status).toBe(400);
		const valid = await workerFetch('/api/auth/consume', jsonRequest({ token }));
		expect(valid.status).toBe(200);
	});

	it('returns vote totals as JSON', async () => {
		const response = await workerFetch('/api/votes');

		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('application/json');
		expect(await response.json()).toEqual(expect.any(Object));
	});

	it('records anonymous votes as unverified', async () => {
		const featureId = `test-${crypto.randomUUID()}`;
		const response = await workerFetch(`/api/vote/${featureId}/up`, {
			method: 'POST',
			headers: { 'cf-connecting-ip': '203.0.113.10' }
		});

		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toMatchObject({
			success: true,
			featureId,
			vote_scope: 'unverified',
			votes: {
				main: 0,
				unverified: 1,
				breakdown: {
					verified_up: 0,
					verified_down: 0,
					unverified_up: 1,
					unverified_down: 0
				}
			}
		});
	});

	it('rejects duplicate vote in same direction for same feature and IP', async () => {
		const featureId = `dup-${crypto.randomUUID()}`;

		const first = await workerFetch(`/api/vote/${featureId}/up`, {
			method: 'POST',
			headers: { 'cf-connecting-ip': '203.0.113.11' }
		});
		expect(first.status).toBe(200);

		const second = await workerFetch(`/api/vote/${featureId}/up`, {
			method: 'POST',
			headers: { 'cf-connecting-ip': '203.0.113.11' }
		});
		expect(second.status).toBe(400);
		await expect(second.json()).resolves.toMatchObject({
			error: expect.stringContaining('already voted')
		});
	});

	it('removes a vote when neutral is submitted', async () => {
		const featureId = `neutral-${crypto.randomUUID()}`;
		const headers = { 'cf-connecting-ip': '203.0.113.12' };

		const first = await workerFetch(`/api/vote/${featureId}/up`, { method: 'POST', headers });
		expect(first.status).toBe(200);

		const neutral = await workerFetch(`/api/vote/${featureId}/neutral`, { method: 'POST', headers });
		expect(neutral.status).toBe(200);

		await expect(neutral.json()).resolves.toMatchObject({
			success: true,
			featureId,
			direction: 'neutral',
			votes: {
				unverified: 0,
				breakdown: {
					unverified_up: 0,
					unverified_down: 0
				}
			}
		});
	});

	it('records downvotes in unverified_down bucket', async () => {
		const featureId = `down-${crypto.randomUUID()}`;
		const response = await workerFetch(`/api/vote/${featureId}/down`, {
			method: 'POST',
			headers: { 'cf-connecting-ip': '203.0.113.13' }
		});

		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toMatchObject({
			featureId,
			votes: {
				unverified: -1,
				breakdown: {
					unverified_up: 0,
					unverified_down: 1
				}
			}
		});
	});

	it('rejects invalid vote direction', async () => {
		const response = await workerFetch('/api/vote/need-test/sideways', {
			method: 'POST',
			headers: { 'cf-connecting-ip': '203.0.113.14' }
		});

		expect(response.status).toBe(400);
		await expect(response.json()).resolves.toMatchObject({
			error: expect.stringContaining('Direction must')
		});
	});

	it('returns 404 for unknown routes', async () => {
		const response = await workerFetch('/api/this-route-does-not-exist');
		expect(response.status).toBe(404);
	});

	it('reports signed-out auth state when auth is not configured', async () => {
		const response = await SELF.fetch('http://example.com/api/auth/me');

		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toEqual({ authenticated: false });
	});

	it('rejects invalid email in request-link endpoint', async () => {
		const response = await workerFetch('/api/auth/request-link', jsonRequest({ email: 'not-an-email' }));
		expect(response.status).toBe(400);
		await expect(response.json()).resolves.toMatchObject({
			error: expect.stringContaining('valid email')
		});
	});

	it('provides dev magic link locally and authenticates session', async () => {
		const { email, cookie } = await signInTestUser();

		const me = await workerFetch('/api/auth/me', {
			headers: { cookie }
		});
		expect(me.status).toBe(200);
		await expect(me.json()).resolves.toMatchObject({
			authenticated: true,
			email,
			roles: expect.any(Array)
		});
	});

	it('rejects developer time endpoints for non-developer users', async () => {
		const needsResponse = await workerFetch('/api/dev/time/needs');
		expect(needsResponse.status).toBe(403);

		const eventResponse = await workerFetch('/api/dev/time/event', jsonRequest({
			trackerSessionId: crypto.randomUUID(),
			eventType: 'start',
			workType: 'dev',
			needId: 'need-search-all',
			eventAt: Date.now()
		}));
		expect(eventResponse.status).toBe(403);
	});

	it('returns an error when consume token is missing', async () => {
		const response = await workerFetch('/api/auth/consume', jsonRequest({}));
		expect(response.status).toBe(400);
		await expect(response.json()).resolves.toMatchObject({
			error: expect.stringContaining('Missing sign-in token')
		});
	});

	it('saves pending verse commentary for the author and hides it from public reads', async () => {
		const { cookie } = await signInTestUser();
		const verse = `v-${crypto.randomUUID().slice(0, 8)}`;

		const saveResponse = await workerFetch('/api/verse-commentary', {
			...jsonRequest({
				book: 'GEN',
				chapter: '1',
				verse,
				entry: {
					godAndPlan: 'God begins creation.',
					examplesOfSuccess: 'Trust the Creator.',
					memoryHelps: 'Beginnings matter.',
					relatedTexts: 'John 1:1'
				}
			}),
			headers: {
				'content-type': 'application/json',
				cookie
			}
		});

		expect(saveResponse.status).toBe(200);
		await expect(saveResponse.json()).resolves.toMatchObject({
			success: true,
			status: 'pending'
		});

		const mineResponse = await workerFetch(`/api/verse-commentary?book=GEN&chapter=1&verse=${encodeURIComponent(verse)}`, {
			headers: { cookie }
		});
		expect(mineResponse.status).toBe(200);
		await expect(mineResponse.json()).resolves.toMatchObject({
			approved: null,
			mine: {
				status: 'pending',
				entry: {
					godAndPlan: 'God begins creation.',
					examplesOfSuccess: 'Trust the Creator.',
					memoryHelps: 'Beginnings matter.',
					relatedTexts: 'John 1:1'
				}
			},
			canEdit: true
		});

		const publicResponse = await workerFetch(`/api/verse-commentary?book=GEN&chapter=1&verse=${encodeURIComponent(verse)}`);
		expect(publicResponse.status).toBe(200);
		await expect(publicResponse.json()).resolves.toMatchObject({
			approved: null,
			mine: null,
			canEdit: false
		});
	});

	it('returns approved chapter markers publicly and pending markers only to the author', async () => {
		const { cookie } = await signInTestUser();
		const verse = `v-${crypto.randomUUID().slice(0, 8)}`;

		const saveResponse = await workerFetch('/api/verse-commentary', {
			...jsonRequest({
				book: 'EXO',
				chapter: '2',
				verse,
				entry: {
					godAndPlan: 'Deliverance begins.',
					examplesOfSuccess: '',
					memoryHelps: '',
					relatedTexts: ''
				}
			}),
			headers: {
				'content-type': 'application/json',
				cookie
			}
		});
		expect(saveResponse.status).toBe(200);

		const authorMarkers = await workerFetch(`/api/verse-commentary/chapter?book=EXO&chapter=2`, {
			headers: { cookie }
		});
		expect(authorMarkers.status).toBe(200);
		await expect(authorMarkers.json()).resolves.toMatchObject({
			approvedVerses: [],
			mineVerses: [verse]
		});

		const publicBeforeApproval = await workerFetch(`/api/verse-commentary/chapter?book=EXO&chapter=2`);
		expect(publicBeforeApproval.status).toBe(200);
		await expect(publicBeforeApproval.json()).resolves.toMatchObject({
			approvedVerses: [],
			mineVerses: []
		});

		await env.AUTH_DB.prepare(
			`UPDATE verse_commentary_submissions
			 SET status = 'approved', approved_at = ?, updated_at = ?
			 WHERE book = ? AND chapter = ? AND verse = ?`
		)
			.bind(Date.now(), Date.now(), 'EXO', '2', verse)
			.run();

		const publicAfterApproval = await workerFetch(`/api/verse-commentary/chapter?book=EXO&chapter=2`);
		expect(publicAfterApproval.status).toBe(200);
		await expect(publicAfterApproval.json()).resolves.toMatchObject({
			approvedVerses: [verse],
			mineVerses: []
		});
	});

	it('rejects moderation endpoints for non-moderators', async () => {
		const response = await workerFetch('/api/moderation/verse-commentary/queue');
		expect(response.status).toBe(403);
		await expect(response.json()).resolves.toMatchObject({
			error: expect.stringContaining('Moderator role required')
		});
	});

	it('lets moderators list, load, and publish pending commentary', async () => {
		const author = await signInTestUser();
		const moderator = await signInTestUser();
		await grantRole(moderator.cookie, 'moderator');
		const verse = `v-${crypto.randomUUID().slice(0, 8)}`;

		const saveResponse = await workerFetch('/api/verse-commentary', {
			...jsonRequest({
				book: 'MAT',
				chapter: '5',
				verse,
				entry: {
					godAndPlan: 'Blessed are the poor in spirit.',
					examplesOfSuccess: 'Receive God with humility.',
					memoryHelps: 'Kingdom values reverse pride.',
					relatedTexts: 'Isaiah 57:15'
				}
			}),
			headers: {
				'content-type': 'application/json',
				cookie: author.cookie
			}
		});
		expect(saveResponse.status).toBe(200);

		const queueResponse = await workerFetch('/api/moderation/verse-commentary/queue', {
			headers: { cookie: moderator.cookie }
		});
		expect(queueResponse.status).toBe(200);
		const queueJson = await queueResponse.json() as { count: number; items: Array<{ id: string; book: string; chapter: string; verse: string }> };
		expect(queueJson.count).toBeGreaterThan(0);
		const queueItem = queueJson.items.find((item) => item.book === 'MAT' && item.chapter === '5' && item.verse === verse);
		expect(queueItem).toBeTruthy();

		const itemResponse = await workerFetch(`/api/moderation/verse-commentary/item?id=${encodeURIComponent(queueItem!.id)}`, {
			headers: { cookie: moderator.cookie }
		});
		expect(itemResponse.status).toBe(200);
		await expect(itemResponse.json()).resolves.toMatchObject({
			item: {
				id: queueItem!.id,
				book: 'MAT',
				chapter: '5',
				verse,
				entry: {
					godAndPlan: 'Blessed are the poor in spirit.',
					examplesOfSuccess: 'Receive God with humility.',
					memoryHelps: 'Kingdom values reverse pride.',
					relatedTexts: 'Isaiah 57:15'
				}
			}
		});

		const publishResponse = await workerFetch('/api/moderation/verse-commentary/publish', {
			...jsonRequest({
				id: queueItem!.id,
				moderationNotes: 'Looks good. Published after light edit.',
				entry: {
					godAndPlan: 'Blessed are the poor in spirit because the kingdom begins with humble dependence.',
					examplesOfSuccess: 'Receive God with humility.',
					memoryHelps: 'Kingdom values reverse pride.',
					relatedTexts: 'Isaiah 57:15'
				}
			}),
			headers: {
				'content-type': 'application/json',
				cookie: moderator.cookie
			}
		});
		expect(publishResponse.status).toBe(200);
		await expect(publishResponse.json()).resolves.toMatchObject({
			success: true,
			item: {
				id: queueItem!.id,
				status: 'approved'
			}
		});

		const publicResponse = await workerFetch(`/api/verse-commentary?book=MAT&chapter=5&verse=${encodeURIComponent(verse)}`);
		expect(publicResponse.status).toBe(200);
		await expect(publicResponse.json()).resolves.toMatchObject({
			approved: {
				status: 'approved',
				entry: {
					godAndPlan: 'Blessed are the poor in spirit because the kingdom begins with humble dependence.',
					examplesOfSuccess: 'Receive God with humility.',
					memoryHelps: 'Kingdom values reverse pride.',
					relatedTexts: 'Isaiah 57:15'
				}
			}
		});

		const queueAfterPublish = await workerFetch('/api/moderation/verse-commentary/queue', {
			headers: { cookie: moderator.cookie }
		});
		expect(queueAfterPublish.status).toBe(200);
		const queueAfterPublishJson = await queueAfterPublish.json() as { items: Array<{ id: string }> };
		expect(queueAfterPublishJson.items.some((item) => item.id === queueItem!.id)).toBe(false);

		const moderationRow = await env.AUTH_DB.prepare(
			`SELECT moderation_notes FROM verse_commentary_submissions WHERE id = ? LIMIT 1`
		)
			.bind(queueItem!.id)
			.first<{ moderation_notes: string | null }>();
		expect(moderationRow?.moderation_notes || '').toBe('Looks good. Published after light edit.');
	});

	it('lets moderators reject pending commentary with notes', async () => {
		const author = await signInTestUser();
		const moderator = await signInTestUser();
		await grantRole(moderator.cookie, 'moderator');
		const verse = `v-${crypto.randomUUID().slice(0, 8)}`;

		const saveResponse = await workerFetch('/api/verse-commentary', {
			...jsonRequest({
				book: 'LUK',
				chapter: '6',
				verse,
				entry: {
					godAndPlan: 'Love your enemies.',
					examplesOfSuccess: '',
					memoryHelps: '',
					relatedTexts: ''
				}
			}),
			headers: {
				'content-type': 'application/json',
				cookie: author.cookie
			}
		});
		expect(saveResponse.status).toBe(200);

		const queueResponse = await workerFetch('/api/moderation/verse-commentary/queue', {
			headers: { cookie: moderator.cookie }
		});
		expect(queueResponse.status).toBe(200);
		const queueJson = await queueResponse.json() as { items: Array<{ id: string; book: string; chapter: string; verse: string }> };
		const queueItem = queueJson.items.find((item) => item.book === 'LUK' && item.chapter === '6' && item.verse === verse);
		expect(queueItem).toBeTruthy();

		const rejectResponse = await workerFetch('/api/moderation/verse-commentary/reject', {
			...jsonRequest({
				id: queueItem!.id,
				moderationNotes: 'Needs clearer examples before publication.'
			}),
			headers: {
				'content-type': 'application/json',
				cookie: moderator.cookie
			}
		});
		expect(rejectResponse.status).toBe(200);
		await expect(rejectResponse.json()).resolves.toMatchObject({
			success: true,
			item: { id: queueItem!.id, status: 'rejected' }
		});

		const queueAfterReject = await workerFetch('/api/moderation/verse-commentary/queue', {
			headers: { cookie: moderator.cookie }
		});
		expect(queueAfterReject.status).toBe(200);
		const queueAfterRejectJson = await queueAfterReject.json() as { items: Array<{ id: string }> };
		expect(queueAfterRejectJson.items.some((item) => item.id === queueItem!.id)).toBe(false);

		const row = await env.AUTH_DB.prepare(
			`SELECT status, moderation_notes FROM verse_commentary_submissions WHERE id = ? LIMIT 1`
		)
			.bind(queueItem!.id)
			.first<{ status: string; moderation_notes: string | null }>();
		expect(row?.status).toBe('rejected');
		expect(row?.moderation_notes || '').toBe('Needs clearer examples before publication.');

		const rejectedList = await workerFetch('/api/moderation/verse-commentary/rejected', {
			headers: { cookie: moderator.cookie }
		});
		expect(rejectedList.status).toBe(200);
		const rejectedJson = await rejectedList.json() as { items: Array<{ id: string; moderationNotes: string }> };
		const rejectedItem = rejectedJson.items.find((item) => item.id === queueItem!.id);
		expect(rejectedItem).toBeTruthy();
		expect(rejectedItem?.moderationNotes || '').toBe('Needs clearer examples before publication.');
	});

	it('logout is idempotent', async () => {
		const response = await workerFetch('/api/auth/logout', { method: 'POST' });
		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toEqual({ success: true });
	});

	it('rejects suggestion submission when not signed in', async () => {
		const response = await workerFetch('/api/suggestions', jsonRequest({
			title: 'A great idea',
			description: 'Here is why.',
			categories: ['content']
		}));
		expect(response.status).toBe(401);
	});

	it('rejects suggestion when no category is provided', async () => {
		const { cookie } = await signInTestUser();
		const response = await workerFetch('/api/suggestions', {
			...jsonRequest({ title: 'A great idea', description: 'Here is why.', categories: [] }),
			headers: { 'content-type': 'application/json', cookie }
		});
		expect(response.status).toBe(400);
		await expect(response.json()).resolves.toMatchObject({
			error: expect.stringContaining('category')
		});
	});

	it('accepts a valid suggestion and returns an id', async () => {
		const { cookie } = await signInTestUser();
		const response = await workerFetch('/api/suggestions', {
			...jsonRequest({ title: 'Translation comparison', description: 'Allow side-by-side translations.', categories: ['content'] }),
			headers: { 'content-type': 'application/json', cookie }
		});
		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toMatchObject({
			success: true,
			id: expect.any(String)
		});
	});

	it('rejects suggestions queue for unauthenticated users', async () => {
		const response = await workerFetch('/api/moderation/suggestions/queue');
		expect(response.status).toBe(401);
	});

	it('rejects suggestions queue for users without moderator or developer role', async () => {
		const { cookie } = await signInTestUser();
		const response = await workerFetch('/api/moderation/suggestions/queue', {
			headers: { cookie }
		});
		expect(response.status).toBe(403);
	});

	it('lets moderators view the suggestions queue', async () => {
		const author = await signInTestUser();
		const moderator = await signInTestUser();
		await grantRole(moderator.cookie, 'moderator');

		const submitResponse = await workerFetch('/api/suggestions', {
			...jsonRequest({ title: 'Moderator test suggestion', description: 'Content suggestion for moderation test.', categories: ['content'] }),
			headers: { 'content-type': 'application/json', cookie: author.cookie }
		});
		expect(submitResponse.status).toBe(200);
		const { id } = await submitResponse.json() as { id: string };

		const queueResponse = await workerFetch('/api/moderation/suggestions/queue', {
			headers: { cookie: moderator.cookie }
		});
		expect(queueResponse.status).toBe(200);
		const queueJson = await queueResponse.json() as { items: Array<{ id: string; title: string; categories: string[]; authorEmail: string }> };
		const item = queueJson.items.find((i) => i.id === id);
		expect(item).toBeTruthy();
		expect(item?.title).toBe('Moderator test suggestion');
		expect(item?.categories).toContain('content');
		expect(item?.authorEmail).toBe(author.email);
	});

	it('lets developers view the suggestions queue', async () => {
		const developer = await signInTestUser();
		await grantRole(developer.cookie, 'developer');

		const submitResponse = await workerFetch('/api/suggestions', {
			...jsonRequest({ title: 'Developer test suggestion', description: 'Code suggestion for developer test.', categories: ['code'] }),
			headers: { 'content-type': 'application/json', cookie: developer.cookie }
		});
		expect(submitResponse.status).toBe(200);

		const queueResponse = await workerFetch('/api/moderation/suggestions/queue', {
			headers: { cookie: developer.cookie }
		});
		expect(queueResponse.status).toBe(200);
		const queueJson = await queueResponse.json() as { items: Array<{ id: string }> };
		expect(Array.isArray(queueJson.items)).toBe(true);
	});

	it('returns notification preferences defaulting to opted-in', async () => {
		const { cookie } = await signInTestUser();
		const response = await workerFetch('/api/notification-preferences', {
			headers: { cookie }
		});
		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toMatchObject({
			notifySuggestions: true
		});
	});

	it('saves and retrieves updated notification preference', async () => {
		const { cookie } = await signInTestUser();

		const saveResponse = await workerFetch('/api/notification-preferences', {
			...jsonRequest({ notifySuggestions: false }),
			headers: { 'content-type': 'application/json', cookie }
		});
		expect(saveResponse.status).toBe(200);
		await expect(saveResponse.json()).resolves.toMatchObject({
			success: true,
			notifySuggestions: false
		});

		const getResponse = await workerFetch('/api/notification-preferences', {
			headers: { cookie }
		});
		expect(getResponse.status).toBe(200);
		await expect(getResponse.json()).resolves.toMatchObject({
			notifySuggestions: false
		});
	});

	it('exports active and trashed owner Contacts as private CSV', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const active = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Alice, "A"', 0);
		if (active.status !== 'created') throw new Error('Could not create reservation fixture');
		const trashed = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Former', 1);
		if (trashed.status !== 'created') throw new Error('Could not create Trash fixture');
		const list = await env.AUTH_DB.prepare('SELECT id FROM contact_lists WHERE owner_user_id = ?').bind(ownerId).first<{ id: string }>();
		if (!list) throw new Error('Could not find Contacts list');
		await env.AUTH_DB.prepare('INSERT INTO contact_groups (id, list_id, group_name, normalized_group_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
			.bind('export-group', list.id, 'Export Group', 'export group', 1, 1).run();
		await env.AUTH_DB.prepare('INSERT INTO contact_group_members (list_id, group_id, contact_id) VALUES (?, ?, ?)')
			.bind(list.id, 'export-group', trashed.id).run();
		const [lowId, highId] = [active.id, trashed.id].sort();
		await env.AUTH_DB.prepare('INSERT INTO contact_friends (list_id, contact_low_id, contact_high_id) VALUES (?, ?, ?)')
			.bind(list.id, lowId, highId).run();
		await env.AUTH_DB.prepare("UPDATE contacts SET other_notes = 'private\r\nline', casual_name = 'Al', birthdate = '2000-02-29' WHERE id = ?").bind(active.id).run();
		await env.AUTH_DB.prepare("INSERT INTO contact_popover_notes (id, list_id, target_contact_id, author_user_id, body, is_private, created_at, updated_at) SELECT 'export-private-note', id, ?, owner_user_id, 'Only owner sees this', 1, 1, 1 FROM contact_lists WHERE owner_user_id = ?").bind(active.id, ownerId).run();
		const deleted = await workerFetch(`/api/my/contacts/contact/${trashed.id}`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ baseRevision: 2 })
		});
		expect(deleted.status).toBe(200);

		const exported = await workerFetch('/api/my/contacts/export.csv', { headers: { cookie: owner.cookie, 'x-contacts-owner': ownerId, 'x-contacts-list': list.id } });
		expect(exported.status).toBe(200);
		expect(exported.headers.get('cache-control')).toContain('no-store');
		expect(exported.headers.get('content-type')).toContain('text/csv');
		expect(exported.headers.get('content-disposition')).toContain('attachment');
		const csv = await exported.text();
		expect(csv).toContain('Unique Name,Casual Name,Birthdate,Groups,Other Notes,Status,Friends,Popover Notes');
		expect(csv).toContain('Alice, ""A""');
		expect(csv).toContain('Only owner sees this');
		expect(csv).toContain('Former');
		expect(csv).toContain('Trashed');
		expect(csv).toContain('Former,,,Export Group,,Trashed,"Alice, ""A"""');

		expect((await workerFetch('/api/my/contacts/export.csv')).status).toBe(401);
		const ownerless = await signInTestUser();
		const ownerlessAuth = await workerFetch('/api/auth/me', { headers: { cookie: ownerless.cookie } });
		const ownerlessId = (await ownerlessAuth.json() as { userId: string }).userId;
		expect((await workerFetch('/api/my/contacts/export.csv', { headers: { cookie: ownerless.cookie, 'x-contacts-owner': ownerlessId, 'x-contacts-list': 'missing-list' } })).status).toBe(404);
		await env.AUTH_DB.prepare("DELETE FROM auth_user_roles WHERE user_id = ? AND role = 'ambassador'").bind(ownerId).run();
		const formerExport = await workerFetch('/api/my/contacts/export.csv', { headers: { cookie: owner.cookie, 'x-contacts-owner': ownerId, 'x-contacts-list': list.id } });
		expect(formerExport.status).toBe(200);
		expect(await formerExport.text()).toBe(csv);
	});

	it('allows former ambassadors to release their own reservation and delete contacts', async () => {
		const owner = await signInTestUser();
		const other = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		await grantRole(other.cookie, 'ambassador');
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		const list = await initializeContactsList(env.AUTH_DB, ownerId);
		const reservedContact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Reserved Contact', 0);
		const otherContact = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Other Contact', 1);
		if (reservedContact.status !== 'created' || otherContact.status !== 'created') throw new Error('Could not create reservation fixtures');
		const reservationUrl = `/api/my/contacts/contact/${reservedContact.id}/reservation`;
		const headers = { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' };
		const reserved = await workerFetch(reservationUrl, { method: 'POST', headers, body: JSON.stringify({ tabId: 'owner-tab' }) });
		expect(reserved.status).toBe(200);
		const lease = await reserved.json() as { leaseId: string; leaseUntil: number };
		await env.AUTH_DB.prepare("DELETE FROM auth_user_roles WHERE user_id = ? AND role = 'ambassador'").bind(ownerId).run();

		const reservation = (method: string, cookie: string, tabId: string, leaseId: string, origin?: string) => workerFetch(reservationUrl, {
			method, headers: { cookie, ...(origin ? { origin } : {}), 'content-type': 'application/json' }, body: JSON.stringify({ tabId, leaseId })
		});
		const remove = (contactId: string, baseRevision: number) => workerFetch(`/api/my/contacts/contact/${contactId}`, {
			method: 'DELETE', headers, body: JSON.stringify({ baseRevision })
		});
		expect((await workerFetch('/api/my/contacts', { headers: { cookie: owner.cookie } })).status).toBe(200);
		const exported = await workerFetch('/api/my/contacts/export.csv', { headers: { cookie: owner.cookie, 'x-contacts-owner': ownerId, 'x-contacts-list': list.id } });
		expect(exported.status).toBe(200);
		expect(await exported.text()).toContain('Reserved Contact');
		expect((await reservation('POST', owner.cookie, 'owner-tab', lease.leaseId, 'http://localhost')).status).toBe(403);
		expect((await reservation('PUT', owner.cookie, 'owner-tab', lease.leaseId, 'http://localhost')).status).toBe(403);
		expect((await remove(reservedContact.id, 2)).status).toBe(409);
		expect((await reservation('DELETE', owner.cookie, 'owner-tab', lease.leaseId)).status).toBe(403);
		expect((await reservation('DELETE', owner.cookie, 'owner-tab', lease.leaseId, 'https://evil.example')).status).toBe(403);
		expect((await reservation('DELETE', other.cookie, 'owner-tab', lease.leaseId, 'http://localhost')).status).toBe(404);
		expect((await reservation('DELETE', owner.cookie, 'wrong-tab', lease.leaseId, 'http://localhost')).status).toBe(404);
		expect((await reservation('DELETE', owner.cookie, 'owner-tab', 'wrong-lease', 'http://localhost')).status).toBe(404);
		expect((await remove(reservedContact.id, 2)).status).toBe(409);
		expect(lease.leaseUntil).toBeGreaterThan(Date.now());
		const released = await reservation('DELETE', owner.cookie, 'owner-tab', lease.leaseId, 'http://localhost');
		expect(released.status).toBe(200);
		expect(await released.json()).toEqual({ status: 'released' });
		expect((await remove(reservedContact.id, 2)).status).toBe(200);
		expect((await remove(otherContact.id, 3)).status).toBe(200);
		const trash = await workerFetch('/api/my/contacts/trash', { headers: { cookie: owner.cookie } });
		expect(await trash.json()).toMatchObject({ contacts: expect.arrayContaining([expect.objectContaining({ id: reservedContact.id }), expect.objectContaining({ id: otherContact.id })]) });
	});

	it('enforces owner-scoped five-minute contact reservations', async () => {
		const owner = await signInTestUser();
		const ownerId = await grantRole(owner.cookie, 'ambassador');
		const other = await signInTestUser();
		await env.AUTH_DB.batch(contactsMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
		await initializeContactsList(env.AUTH_DB, ownerId);
		const created = await createNameOnlyContact(env.AUTH_DB, ownerId, 'Reserved Contact', 0);
		if (created.status !== 'created') throw new Error('Could not create reservation fixture');

		const acquire = (cookie: string, tabId: string) => workerFetch(`/api/my/contacts/contact/${created.id}/reservation`, {
			method: 'POST', headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ tabId })
		});
		const first = await acquire(owner.cookie, 'tab-a');
		expect(first.status).toBe(200);
		const lease = await first.json() as { leaseId: string; leaseUntil: number; serverNow: number };
		expect(lease.leaseId).toBeTruthy();
		expect(lease.leaseUntil).toBeGreaterThan(Date.now());
		expect(lease.leaseUntil - lease.serverNow).toBe(300000);
		const legacyRetry = await acquire(owner.cookie, 'tab-a');
		const retried = await legacyRetry.json() as typeof lease;
		expect(retried.leaseId).toBe(lease.leaseId);
		expect(retried.leaseUntil).toBe(lease.leaseUntil);
		expect(retried.serverNow).toBeGreaterThanOrEqual(lease.serverNow);

		const sameOwnerSecondTab = await acquire(owner.cookie, 'tab-b');
		expect(sameOwnerSecondTab.status).toBe(409);
		expect(await sameOwnerSecondTab.json()).toMatchObject({ error: { code: 'RESERVED_SAME_USER' } });

		const heartbeat = await workerFetch(`/api/my/contacts/contact/${created.id}/reservation`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ leaseId: lease.leaseId, tabId: 'tab-a' })
		});
		expect(heartbeat.status).toBe(200);
		expect(await heartbeat.json()).toMatchObject({ leaseId: lease.leaseId, leaseUntil: expect.any(Number), serverNow: expect.any(Number) });

		await env.AUTH_DB.prepare('UPDATE contact_reservations SET lease_until = ? WHERE tab_id = ?').bind(Date.now() - 1, 'tab-a').run();
		const expired = await workerFetch(`/api/my/contacts/contact/${created.id}/reservation`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ leaseId: lease.leaseId, tabId: 'tab-a' })
		});
		expect(expired.status).toBe(409);
		expect(await expired.json()).toMatchObject({ error: { code: 'LEASE_EXPIRED' } });

		const released = await workerFetch(`/api/my/contacts/contact/${created.id}/reservation`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ leaseId: lease.leaseId, tabId: 'tab-a' })
		});
		expect(released.status).toBe(200);
		expect((await acquire(other.cookie, 'tab-c')).status).toBe(404);
		const contenders = await Promise.all([acquire(owner.cookie, 'tab-b'), acquire(owner.cookie, 'tab-c')]);
		expect(contenders.map(response => response.status).sort()).toEqual([200, 409]);
		const winnerIndex = contenders.findIndex(response => response.status === 200);
		const winner = await contenders[winnerIndex].json() as { leaseId: string };
		const staleRelease = await workerFetch(`/api/my/contacts/contact/${created.id}/reservation`, {
			method: 'DELETE', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ leaseId: lease.leaseId, tabId: 'tab-a' })
		});
		expect(staleRelease.status).toBe(404);
		const winnerHeartbeat = await workerFetch(`/api/my/contacts/contact/${created.id}/reservation`, {
			method: 'PUT', headers: { cookie: owner.cookie, origin: 'http://localhost', 'content-type': 'application/json' },
			body: JSON.stringify({ leaseId: winner.leaseId, tabId: winnerIndex === 0 ? 'tab-b' : 'tab-c' })
		});
		expect(winnerHeartbeat.status).toBe(200);
	});
});
