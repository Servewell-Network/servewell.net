import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const script = readFileSync(new URL('../scripts/backfill-contact-note-references.js', import.meta.url), 'utf8');

describe('owner reference backfill workflow', () => {
	it('restarts on a concurrent change, retries rate limits and finishes at a stable revision', async () => {
		let revision = 1;
		let attempts = 0;
		const posts: { contactId: string; baseRevision: number }[] = [];
		const fetch = vi.fn(async (path: string, options: { method?: string; body?: string }) => {
			if (path === '/api/my/contacts') return Response.json({ listRevision: revision, contacts: [{ id: 'active' }] });
			if (path === '/api/my/contacts/trash') return Response.json({ listRevision: revision, contacts: [{ id: 'trashed' }] });
			if (path === '/api/my/contacts/revision') return Response.json({ listRevision: revision });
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

	it('reports errors without claiming completion', async () => {
		const log = vi.fn();
		const fetch = vi.fn(async () => new Response(null, { status: 401 }));
		await expect(runInNewContext(script, { fetch, console: { log }, setTimeout })).rejects.toThrow('Could not read Contacts (401).');
		expect(log).not.toHaveBeenCalled();
	});
});