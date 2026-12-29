import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/index';
import notesMigration from '../migrations/0002_notes.sql?raw';
import { workerFetch } from './helpers';
import { runNotesSchedule, writeQueuedFiles } from '../src/notes/notesPublish';

const words = (verse: string, text: string) => text.split(' ').map((word, index) => [`${verse}.t${index + 1}`, word]);
const JOHN_3 = {
	book: 'John', chapter: 3, url: '/-/John/3', verses: {
		'Jhn3:16': words('Jhn3:16', 'For God so loved the world that He gave His one and only Son, that everyone who believes in Him shall not perish but have eternal life.'),
		'Jhn3:17': words('Jhn3:17', 'For God did not send His Son into the world to condemn the world, but to save the world through Him.'),
	},
	literal: { 'Jhn3:16': ['SO', 'FOR', 'LOVED', 'GOD', 'THE', 'WORLD,'].map((text, index) => [`Jhn3:16.0${index + 1}`, text]) },
};
const testEnv = { ...env, ASSETS: { fetch: async (input: string) => input.endsWith('/-/_words/Jhn3.json') ? Response.json(JOHN_3) : new Response('', { status: 404 }) } as unknown as Fetcher };

type Json = Record<string, any>;
async function call(method: string, path: string, cookie = '', body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: Json; response: Response }> {
	const response = await worker.fetch!(new Request(`http://localhost${path}`, {
		method, headers: { cookie, ...(body === undefined ? {} : { origin: 'http://localhost', 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
	}) as never, testEnv as never, {} as never);
	return { status: response.status, json: response.status === 204 ? {} : await response.clone().json() as Json, response };
}

async function signIn(email = `reader-${crypto.randomUUID()}@example.com`): Promise<string> {
	const post = (path: string, body: unknown) => workerFetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	const link = await (await post('/api/auth/request-link', { email })).json() as { dev_magic_link: string };
	const consumed = await post('/api/auth/consume', { token: new URL(link.dev_magic_link).searchParams.get('token') });
	return consumed.headers.get('set-cookie')!.split(';')[0];
}

const FIELDS = { linkText: 'God’s Gift', body: 'He *gave* his Son.\n\n- freely\n- for all', tags: ['Inspiration', 'Terminology', 'Nonsense'], words: ['Jhn3:16.t4', 'Jhn3:16.t9'] };
const index = async (page: string) => (await (await env.NOTES_BUCKET.get(`_index/${page}.json`))?.json() as Json | undefined)?.notes;

describe('notes', () => {
	let reader: string;
	let moderator: string;
	beforeEach(async () => {
		reader = await signIn();
		moderator = await signIn('moderator@example.com');
		await env.AUTH_DB.batch(notesMigration.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => env.AUTH_DB.prepare(statement)));
	});

	it('needs a signed-in person, our own page, words and consent', async () => {
		expect((await call('GET', '/api/my/notes')).status).toBe(401);
		expect((await call('POST', '/api/my/notes', reader, FIELDS, { origin: 'https://example.com' })).status).toBe(403);
		expect((await call('POST', '/api/my/notes', reader, { ...FIELDS, words: [] })).json.error.code).toBe('WORDS_REQUIRED');
		expect((await call('POST', '/api/my/notes', reader, { ...FIELDS, words: ['Jhn3:99.t1'] })).json.error.code).toBe('UNKNOWN_WORD');
		expect((await call('POST', '/api/my/notes', reader, { ...FIELDS, submit: true })).json.error.code).toBe('CONSENT_REQUIRED');
		expect((await call('GET', '/api/my/notes', reader)).json.notes).toEqual([]);
		expect((await call('GET', '/api/moderation/notes', reader)).status).toBe(403);
	});

	it('quotes the Traditional and the Literal words of a note separately', async () => {
		const { json: { note } } = await call('POST', '/api/my/notes', reader, { ...FIELDS, words: ['Jhn3:16.t4', 'Jhn3:16.06'] });
		expect(note.words).toEqual(['Jhn3:16.t4', 'Jhn3:16.06']);
		const { json: { note: detail } } = await call('GET', `/api/my/notes/${note.id}`, reader);
		expect(detail.html).toContain('John 3:16 (Literal)');
		expect(detail.html).toContain('data-id="Jhn3:16.06">WORLD,</span>');
	});

	it('goes from draft to moderator to published page', async () => {
		const { json: { note } } = await call('POST', '/api/my/notes', reader, FIELDS);
		expect(note).toMatchObject({ slug: 'Gods-Gift', status: 'draft', live: false, tags: ['Inspiration', 'Terminology'], words: ['Jhn3:16.t4', 'Jhn3:16.t9'] });
		// Nobody else can see a draft, moderators included.
		expect((await call('GET', `/api/my/notes/${note.id}`, moderator)).status).toBe(404);
		expect((await call('GET', `/api/moderation/notes/${note.id}`, moderator)).status).toBe(404);

		expect((await call('POST', `/api/my/notes/${note.id}/submit`, reader, { revision: 1, consent: true })).json.note.status).toBe('proposed');
		expect((await call('GET', '/api/moderation/notes', moderator)).json.notes).toHaveLength(1);
		expect(await index('Jhn3')).toBeUndefined();
		const decided = await call('POST', `/api/moderation/notes/${note.id}`, moderator, { revision: 1, decision: 'approve', linkText: 'God’s Great Gift' });
		expect(decided.json.note).toMatchObject({ status: 'published', live: true, slug: 'Gods-Great-Gift' });

		const page = await (await env.NOTES_BUCKET.get('Gods-Great-Gift'))!.text();
		expect(page).toContain('<h1>God’s Great Gift</h1>');
		expect(page).toContain('Context: <a href="https://servewell.net/-/John/3#16">John 3:16</a>');
		expect(page).toContain('<span class="note-word note-significant" data-id="Jhn3:16.t4">loved</span>');
		expect(page).toContain('…</blockquote>');
		expect(page).not.toContain('perish');
		expect(await index('Jhn3')).toEqual([{ slug: 'Gods-Great-Gift', linkText: 'God’s Great Gift', tags: ['Inspiration', 'Terminology'], words: ['Jhn3:16.t4', 'Jhn3:16.t9'] }]);
	});

	it('keeps the published copy until a change to it is approved', async () => {
		const { json: { note } } = await call('POST', '/api/my/notes', moderator, { ...FIELDS, submit: true, consent: true, autoApproveHours: 0 });
		expect(note.status).toBe('published');
		const changed = await call('PUT', `/api/my/notes/${note.id}`, moderator, { ...FIELDS, revision: 1, linkText: 'Another Heading', words: ['Jhn3:17.t5'] });
		expect(changed.json.note).toMatchObject({ status: 'draft', live: true, slug: 'Gods-Gift', revision: 2 });
		expect((await call('PUT', `/api/my/notes/${note.id}`, moderator, { ...FIELDS, revision: 1 })).status).toBe(409);
		await writeQueuedFiles(testEnv);
		expect((await index('Jhn3'))[0]).toMatchObject({ linkText: 'God’s Gift', words: ['Jhn3:16.t4', 'Jhn3:16.t9'] });
		await call('POST', `/api/my/notes/${note.id}/submit`, moderator, { revision: 2, consent: true, autoApproveHours: 0 });
		expect((await index('Jhn3'))[0]).toMatchObject({ slug: 'Gods-Gift', linkText: 'Another Heading', words: ['Jhn3:17.t5'] });
	});

	it('lets a moderator change anyone’s published note, and others suggest a change', async () => {
		const { json: { note } } = await call('POST', '/api/my/notes', reader, { ...FIELDS, submit: true, consent: true });
		await call('POST', `/api/moderation/notes/${note.id}`, moderator, { revision: 1, decision: 'approve' });
		const other = await signIn();
		const read = await call('GET', `/api/my/notes/${note.id}/published`, other);
		expect(read.json).toMatchObject({ note: { linkText: 'God’s Gift', body: FIELDS.body, tags: ['Inspiration', 'Terminology'] }, pending: false, mine: false, moderator: false });
		expect((await call('GET', `/api/my/notes/${note.id}/published`)).status).toBe(401);

		expect((await call('POST', `/api/my/notes/${note.id}/suggest`, other, { ...FIELDS, body: 'He gave.' })).json.error.code).toBe('CONSENT_REQUIRED');
		expect((await call('POST', `/api/my/notes/${note.id}/suggest`, other, { ...FIELDS, body: 'He gave.', consent: true, comment: 'A typo.' })).json).toEqual({ ok: true });
		const suggestion = await env.AUTH_DB.prepare(`SELECT title, description FROM general_suggestions WHERE status = 'pending'`).first<Json>();
		expect(suggestion!.title).toBe('Change to the note "God’s Gift"');
		expect(suggestion!.description).toContain('https://notes.servewell.net/Gods-Gift');
		expect(suggestion!.description).toContain('He gave.');
		expect(suggestion!.description).toContain('Comment for moderators: A typo.');
		expect((await call('GET', '/api/moderation/count', moderator)).json).toMatchObject({ count: 1, suggestions: 0, noteChanges: 1, notes: 0, imported: 0 });

		// Only a moderator changes it, and the change is published at once.
		expect((await call('POST', `/api/moderation/notes/${note.id}`, other, { revision: read.json.note.revision, decision: 'edit', body: 'x' })).status).toBe(403);
		const edited = await call('POST', `/api/moderation/notes/${note.id}`, moderator, { revision: read.json.note.revision, decision: 'edit', linkText: 'God’s Gift', body: 'He *gave* his only Son.', tags: ['Inspiration'], correction: false, agreement: false });
		expect(edited.json.note).toMatchObject({ status: 'published', slug: 'Gods-Gift', tags: ['Inspiration'] });
		expect(await (await env.NOTES_BUCKET.get('Gods-Gift'))!.text()).toContain('only');
	});

	it('keeps the capitals of the link text in the address, but never two addresses that differ only in them', async () => {
		const first = (await call('POST', '/api/my/notes', reader, FIELDS)).json.note;
		const second = (await call('POST', '/api/my/notes', reader, { ...FIELDS, linkText: 'gods gift' })).json.note;
		expect([first.slug, second.slug]).toEqual(['Gods-Gift', 'gods-gift-2']);
	});

	it('publishes by itself after the hours a moderator chose', async () => {
		const { json: { note } } = await call('POST', '/api/my/notes', moderator, { ...FIELDS, submit: true, consent: true });
		expect(note.status).toBe('scheduled');
		await runNotesSchedule(testEnv, Date.now() + 23 * 3600_000);
		expect(await index('Jhn3')).toBeUndefined();
		await runNotesSchedule(testEnv, Date.now() + 25 * 3600_000);
		expect(await index('Jhn3')).toHaveLength(1);
	});

	it('links notes to words of notes, ranks by corrections, and takes a note down', async () => {
		const publish = async (fields: Json) => (await call('POST', '/api/my/notes', moderator, { ...FIELDS, ...fields, submit: true, consent: true, autoApproveHours: 0 })).json.note;
		const first = await publish({ linkText: 'First' });
		await publish({ linkText: 'Second' });
		expect((await index('Jhn3')).map((each: Json) => each.linkText)).toEqual(['First', 'Second']);
		const correction = await publish({ linkText: 'Not quite', correction: true, words: [`${first.id}.w2`] });
		expect(correction.status).toBe('published');
		expect(await index(first.id)).toEqual([expect.objectContaining({ linkText: 'Not quite', correction: true, words: [`${first.id}.w2`] })]);
		expect((await index('Jhn3')).map((each: Json) => each.linkText)).toEqual(['Second', 'First']);

		expect((await call('POST', '/api/my/notes/links', reader, { note: 'https://notes.servewell.net/second', words: ['Jhn3:17.t2'] })).status).toBe(200);
		const [link] = (await call('GET', '/api/moderation/notes', moderator)).json.links;
		await call('POST', `/api/moderation/notes/links/${link.id}`, moderator, { decision: 'approve' });
		expect((await index('Jhn3'))[0].words).toContain('Jhn3:17.t2');

		await call('POST', `/api/moderation/notes/${first.id}`, moderator, { revision: 1, decision: 'take-down', reason: 'duplicate' });
		expect(await env.NOTES_BUCKET.get('first')).toBeNull();
		expect((await index('Jhn3')).map((each: Json) => each.linkText)).toEqual(['Second']);
	});

	it('lists imported notes apart, in their order, for a quick review', async () => {
		const made = [];
		for (const linkText of ['First', 'Second']) made.push((await call('POST', '/api/my/notes', reader, { ...FIELDS, linkText })).json.note);
		await env.AUTH_DB.prepare(`UPDATE notes SET author_user_id = NULL, status = 'proposed', attribution = 'Adapted from a commentary', created_at = 1`).run();
		const fromPerson = (await call('POST', '/api/my/notes', reader, { ...FIELDS, linkText: 'Mine', submit: true, consent: true })).json.note;
		expect((await call('GET', '/api/moderation/notes', moderator)).json).toMatchObject({ imported: 2, notes: [{ id: fromPerson.id }] });
		expect((await call('GET', '/api/moderation/notes/imported', reader)).status).toBe(403);
		const { json: { notes } } = await call('GET', '/api/moderation/notes/imported', moderator);
		expect(notes.map((note: Json) => [note.linkText, note.imported])).toEqual([['First', true], ['Second', true]]);
		await call('POST', `/api/moderation/notes/${made[0].id}`, moderator, { revision: notes[0].revision, decision: 'approve', hours: 0 });
		await call('POST', `/api/moderation/notes/${made[1].id}`, moderator, { revision: notes[1].revision, decision: 'reject' });
		expect((await call('GET', '/api/moderation/notes/imported', moderator)).json.notes).toEqual([]);
		expect(await index('Jhn3')).toEqual([expect.objectContaining({ linkText: 'First' })]);
	});

	it('lets pages of notes.servewell.net, and no other site, use the API', async () => {
		const preflight = (origin: string) => call('OPTIONS', '/api/my/notes', '', undefined, { origin });
		expect((await preflight('https://notes.servewell.net')).response.headers.get('access-control-allow-origin')).toBe('https://notes.servewell.net');
		expect((await preflight('https://example.com')).response.headers.get('access-control-allow-origin')).toBeNull();
	});
});
