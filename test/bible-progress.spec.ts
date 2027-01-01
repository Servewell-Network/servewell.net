import { beforeEach, describe, expect, it } from 'vitest';
import { workerFetch } from './helpers';

const API = '/api/my/bible-progress';
const PAGE = '/my/Bible-progress';

async function signIn(): Promise<string> {
	const post = (path: string, body: unknown) => workerFetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	const link = await (await post('/api/auth/request-link', { email: `reader-${crypto.randomUUID()}@example.com` })).json() as { dev_magic_link: string };
	const consumed = await post('/api/auth/consume', { token: new URL(link.dev_magic_link).searchParams.get('token') });
	return consumed.headers.get('set-cookie')!.split(';')[0];
}

const change = (method: string, path: string, cookie: string, body?: unknown, origin = 'http://localhost') =>
	workerFetch(path, { method, headers: { cookie, origin, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const chapters = async (cookie: string) => (await (await workerFetch(API, { headers: { cookie } })).json() as { chapters: string[] }).chapters.sort();

describe('Bible progress', () => {
	let reader: string;
	beforeEach(async () => { reader = await signIn(); });

	it('is only for people who are signed in', async () => {
		expect((await workerFetch(API)).status).toBe(401);
		expect((await change('PUT', `${API}/Mat2`, '', { completed: true })).status).toBe(401);
		const page = await (await workerFetch(PAGE)).text();
		expect(page).toContain('Private area');
		expect(page).not.toContain('data-progress-chapter');
	});

	it('marks and unmarks chapters, for that person alone', async () => {
		const other = await signIn();
		for (const chapter of ['Mat2', 'Mat2', 'Gen50', '3Jn1']) expect((await change('PUT', `${API}/${chapter}`, reader, { completed: true })).status).toBe(200);
		expect(await chapters(reader)).toEqual(['3Jn1', 'Gen50', 'Mat2']);
		expect(await chapters(other)).toEqual([]);
		await change('PUT', `${API}/Gen50`, other, { completed: false });
		await change('PUT', `${API}/3Jn1`, reader, { completed: false });
		expect(await chapters(reader)).toEqual(['Gen50', 'Mat2']);
	});

	it('clears everything of that person alone', async () => {
		const other = await signIn();
		for (const cookie of [reader, other]) await change('PUT', `${API}/Mat2`, cookie, { completed: true });
		expect((await change('DELETE', API, reader)).status).toBe(200);
		expect(await chapters(reader)).toEqual([]);
		expect(await chapters(other)).toEqual(['Mat2']);
	});

	it('refuses other sites, unknown chapters and unclear requests', async () => {
		expect((await change('PUT', `${API}/Mat2`, reader, { completed: true }, 'https://example.com')).status).toBe(403);
		expect((await change('DELETE', API, reader, undefined, 'https://example.com')).status).toBe(403);
		for (const chapter of ['Mat29', 'Mat0', 'Abc1', 'mat2']) expect((await change('PUT', `${API}/${chapter}`, reader, { completed: true })).status).toBe(404);
		for (const body of [{}, { completed: 'yes' }, null]) expect((await change('PUT', `${API}/Mat2`, reader, body)).status).toBe(400);
		expect(await chapters(reader)).toEqual([]);
	});

	it('shows the saved chapters on the page, which is linked from /my/', async () => {
		await change('PUT', `${API}/Mat2`, reader, { completed: true });
		const response = await workerFetch(PAGE, { headers: { cookie: reader } });
		expect(response.headers.get('cache-control')).toBe('private, no-store');
		const page = await response.text();
		expect(page.match(/data-progress-chapter=/g)).toHaveLength(1189);
		expect(page.match(/ checked>/g)).toHaveLength(1);
		expect(page).toMatch(/data-progress-chapter="Mat2"[^>]* checked><a href="\/-\/Matthew\/2"/);
		expect(await (await workerFetch('/my/', { headers: { cookie: reader } })).text()).toContain('<a href="/my/Bible-progress">Bible Progress Tracker</a>');
		expect((await workerFetch('/my/bible-progress/', { headers: { cookie: reader }, redirect: 'manual' })).headers.get('location')).toBe(PAGE);
	});
});
