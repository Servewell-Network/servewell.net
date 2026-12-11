import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const script = readFileSync(new URL('../scripts/backfill-contact-note-references.js', import.meta.url), 'utf8');

describe('owner reference backfill workflow', () => {
	it('restarts on a concurrent change, retries rate limits and finishes at a stable revision', async () => {
		let revision = 1;
		let attempts = 0;
		const posts: { contactId: string; baseRevision: number }[] = [];
		const fetch = vi.fn(async (path: string, options: { method?: string; body?: string; headers?: Record<string, string> }) => {
			if (path === '/api/auth/me') return Response.json({ authenticated: true, userId: 'owner' });
			expect(options.headers?.['X-Contacts-Owner']).toBe('owner');
			if (path === '/api/my/contacts' && !options.headers?.['X-Contacts-List']) return Response.json({ id: 'list', listRevision: revision, contacts: [{ id: 'active' }] });
			expect(options.headers?.['X-Contacts-List']).toBe('list');
			if (path === '/api/my/contacts') return Response.json({ id: 'list', listRevision: revision, contacts: [{ id: 'active' }] });
			if (path === '/api/my/contacts/trash') return Response.json({ listRevision: revision, contacts: [{ id: 'trashed' }] });
			if (path === '/api/my/contacts/revision') return Response.json({ id: 'list', listRevision: revision });
			posts.push(JSON.parse(options.body!));
			attempts += 1;
			if (attempts === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '1' } });
			if (attempts === 2) { revision = 2; return new Response(null, { status: 409 }); }
			return Response.json({ repaired: true });
		});
		const log = vi.fn();
		await runInNewContext(script, { fetch, console: { log }, setTimeout: (callback: () => void) => callback() });
		expect(posts).toEqual([
			{ contactId: 'active', baseRevision: 1 }, { contactId: 'active', baseRevision: 1 },
			{ contactId: 'active', baseRevision: 2 }, { contactId: 'trashed', baseRevision: 2 }
		]);
		expect(log).toHaveBeenCalledWith('Contact reference index checked for 2 contacts.');
	});

	it('stops on an identity conflict instead of restarting under another account', async () => {
		const log = vi.fn();
		const fetch = vi.fn(async (path: string) => {
			if (path === '/api/auth/me') return Response.json({ authenticated: true, userId: 'owner' });
			if (path === '/api/my/contacts') return Response.json({ id: 'list', listRevision: 1, contacts: [{ id: 'active' }] });
			if (path === '/api/my/contacts/trash') return Response.json({ listRevision: 1, contacts: [] });
			return Response.json({ error: { code: 'IDENTITY_CHANGED' } }, { status: 409 });
		});
		await expect(runInNewContext(script, { fetch, console: { log }, setTimeout })).rejects.toThrow(/identity|account|list/i);
		expect(fetch.mock.calls.filter(([path]) => path === '/api/my/contacts/note-references/backfill')).toHaveLength(1);
		expect(log).not.toHaveBeenCalled();
	});

	it('requires an authenticated owner before accessing Contacts', async () => {
		const fetch = vi.fn(async () => Response.json({ authenticated: false }));
		await expect(runInNewContext(script, { fetch, console: { log: vi.fn() }, setTimeout })).rejects.toThrow(/sign in|owner/i);
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it.each([
		{ switchAt: '/api/my/contacts', owner: 'other', list: 'other-list', status: 409 },
		{ switchAt: '/api/my/contacts/trash', owner: 'other', list: 'other-list', status: 409 },
		{ switchAt: '/api/my/contacts/note-references/backfill', owner: 'other', list: 'other-list', status: 409 },
		{ switchAt: '/api/my/contacts/revision', owner: 'other', list: 'other-list', status: 409 },
		{ switchAt: '/api/my/contacts/trash', owner: 'owner', list: 'replacement-list', status: 409 },
		{ switchAt: '/api/my/contacts/trash', owner: 'owner', list: '', status: 404 }
	])('aborts when identity changes at $switchAt', async ({ switchAt, owner, list, status }) => {
		const writes: string[] = [];
		const log = vi.fn();
		let currentOwner = 'owner';
		let currentList = 'list';
		const fetch = vi.fn(async (path: string, options: { headers: Record<string, string> }) => {
			if (path === '/api/auth/me') return Response.json({ authenticated: true, userId: currentOwner });
			if (path === switchAt) { currentOwner = owner; currentList = list; }
			if (options.headers['X-Contacts-Owner'] !== currentOwner || (options.headers['X-Contacts-List'] && options.headers['X-Contacts-List'] !== currentList)) {
				return Response.json({ error: { code: 'IDENTITY_CHANGED' } }, { status });
			}
			if (path === '/api/my/contacts') return Response.json({ id: currentList, listRevision: 1, contacts: [{ id: 'active' }] });
			if (path === '/api/my/contacts/trash') return Response.json({ listRevision: 1, contacts: [] });
			if (path === '/api/my/contacts/revision') return Response.json({ id: currentList, listRevision: 1 });
			writes.push(currentOwner);
			return Response.json({ repaired: true });
		});
		await expect(runInNewContext(script, { fetch, console: { log }, setTimeout })).rejects.toThrow(/identity/i);
		expect(writes).not.toContain('other');
		expect(log).not.toHaveBeenCalled();
	});

	it('accepts a refreshed session for the same owner, including a rate-limit retry', async () => {
		let session = 'original';
		let postAttempts = 0;
		const writes: string[] = [];
		const fetch = vi.fn(async (path: string, options: { headers: Record<string, string> }) => {
			if (path === '/api/auth/me') return Response.json({ authenticated: true, userId: 'owner' });
			expect(options.headers['X-Contacts-Owner']).toBe('owner');
			if (path === '/api/my/contacts') return Response.json({ id: 'list', listRevision: 1, contacts: [{ id: 'active' }] });
			expect(options.headers['X-Contacts-List']).toBe('list');
			if (path === '/api/my/contacts/trash') return Response.json({ listRevision: 1, contacts: [] });
			if (path === '/api/my/contacts/revision') return Response.json({ id: 'list', listRevision: 1 });
			postAttempts += 1;
			if (postAttempts === 1) { session = 'refreshed'; return new Response(null, { status: 429, headers: { 'Retry-After': '1' } }); }
			writes.push(session);
			return Response.json({ repaired: true });
		});
		const log = vi.fn();
		await runInNewContext(script, { fetch, console: { log }, setTimeout: (callback: () => void) => callback() });
		expect(writes).toEqual(['refreshed']);
		expect(log).toHaveBeenCalledWith('Contact reference index checked for 1 contacts.');
	});

	it('does not write to a different account after a rate-limit wait', async () => {
		let currentOwner = 'owner';
		let postAttempts = 0;
		const writes: string[] = [];
		const fetch = vi.fn(async (path: string, options: { headers: Record<string, string> }) => {
			if (path === '/api/auth/me') return Response.json({ authenticated: true, userId: 'owner' });
			if (options.headers['X-Contacts-Owner'] !== currentOwner) return Response.json({ error: { code: 'IDENTITY_CHANGED' } }, { status: 409 });
			if (path === '/api/my/contacts') return Response.json({ id: 'list', listRevision: 1, contacts: [{ id: 'active' }] });
			if (path === '/api/my/contacts/trash') return Response.json({ listRevision: 1, contacts: [] });
			postAttempts += 1;
			if (postAttempts === 1) { currentOwner = 'other'; return new Response(null, { status: 429, headers: { 'Retry-After': '1' } }); }
			writes.push(currentOwner);
			return Response.json({ repaired: true });
		});
		const log = vi.fn();
		await expect(runInNewContext(script, { fetch, console: { log }, setTimeout: (callback: () => void) => callback() })).rejects.toThrow(/identity/i);
		expect(writes).toEqual([]);
		expect(log).not.toHaveBeenCalled();
	});

	it('rejects a changed list ID even when its revision matches', async () => {
		const log = vi.fn();
		const fetch = vi.fn(async (path: string) => {
			if (path === '/api/auth/me') return Response.json({ authenticated: true, userId: 'owner' });
			if (path === '/api/my/contacts') return Response.json({ id: 'list', listRevision: 1, contacts: [] });
			if (path === '/api/my/contacts/trash') return Response.json({ listRevision: 1, contacts: [] });
			return Response.json({ id: 'other-list', listRevision: 1 });
		});
		await expect(runInNewContext(script, { fetch, console: { log }, setTimeout })).rejects.toThrow(/identity/i);
		expect(log).not.toHaveBeenCalled();
	});

	it('reports errors without claiming completion', async () => {
		const log = vi.fn();
		const fetch = vi.fn(async () => new Response(null, { status: 401 }));
		await expect(runInNewContext(script, { fetch, console: { log }, setTimeout })).rejects.toThrow('Could not read Contacts (401).');
		expect(log).not.toHaveBeenCalled();
	});
});