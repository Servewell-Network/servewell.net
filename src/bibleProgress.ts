// /my/Bible-progress: the chapters that the signed-in person has marked as completed, here or on the chapter pages.
// In the browser: createBibleProgressModule.ts. The table is made with the account tables (TABLES_SQL in index.ts).
import { privateHead } from './privateArea';
import { BIBLE_BOOKS, CHAPTER_COUNT, CHAPTER_KEYS } from './shared/bibleBooks';

export const BIBLE_PROGRESS_PAGE = '/my/Bible-progress';
export const BIBLE_PROGRESS_API = '/api/my/bible-progress';

export const isBibleProgressApi = (pathname: string) => pathname === BIBLE_PROGRESS_API || pathname.startsWith(`${BIBLE_PROGRESS_API}/`);

export async function readBibleProgress(db: D1Database, userId: string): Promise<string[]> {
	const { results } = await db.prepare('SELECT chapter FROM bible_progress WHERE user_id = ?').bind(userId).all<{ chapter: string }>();
	return results.map(row => row.chapter);
}

const answer = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const refuse = (status: number, code: string, message: string) => answer({ error: { code, message } }, status);

/**
 * GET /api/my/bible-progress lists the completed chapters, and DELETE clears them all.
 * PUT /api/my/bible-progress/Jhn3 with { completed: true | false } sets one.
 */
export async function handleBibleProgressApi(request: Request, url: URL, db: D1Database, userId: string): Promise<Response> {
	const { method } = request;
	const chapter = url.pathname.slice(BIBLE_PROGRESS_API.length + 1);
	if (method === 'GET' && !chapter) return answer({ chapters: await readBibleProgress(db, userId) });

	const clearing = method === 'DELETE' && !chapter;
	if (!clearing && !(method === 'PUT' && CHAPTER_KEYS.has(chapter))) return refuse(404, 'NOT_FOUND', 'Not found');
	// Only our own pages may change it. A browser always sends Origin with these requests.
	if (request.headers.get('Origin') !== url.origin) return refuse(403, 'FORBIDDEN', 'Request origin not allowed');
	if (clearing) {
		await db.prepare('DELETE FROM bible_progress WHERE user_id = ?').bind(userId).run();
		return answer({ ok: true });
	}

	const body = await request.json().catch(() => null) as { completed?: unknown } | null;
	if (typeof body?.completed !== 'boolean') return refuse(400, 'INVALID_REQUEST', 'Expected completed to be true or false');
	await (body.completed
		? db.prepare('INSERT OR IGNORE INTO bible_progress (user_id, chapter, completed_at) VALUES (?, ?, ?)').bind(userId, chapter, Date.now())
		: db.prepare('DELETE FROM bible_progress WHERE user_id = ? AND chapter = ?').bind(userId, chapter)
	).run();
	return answer({ ok: true });
}

export function bibleProgressPage(ownerId: string, completed: string[]): string {
	const done = new Set(completed);
	const books = BIBLE_BOOKS.map(book => `<section><h2>${book.name}</h2><ul>${Array.from({ length: book.chapters }, (_, index) => {
		const chapter = index + 1;
		const key = `${book.abbr}${chapter}`;
		return `<li><input type="checkbox" data-progress-chapter="${key}" aria-label="Completed ${book.name} ${chapter}" autocomplete="off"${done.has(key) ? ' checked' : ''}><a href="/-/${book.url}/${chapter}" aria-label="${book.name} ${chapter}">${chapter}</a></li>`;
	}).join('')}</ul></section>`).join('\n');
	return `<!doctype html><html lang="en"><head>${privateHead}<title>Bible Progress Tracker | ServeWell.Net</title>
<style>
main { max-width: 48rem; }
h2 { font-size: 1.15rem; margin: 1.5rem 0 .4rem; }
ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(4.25rem, 1fr)); gap: .15rem .5rem; margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; gap: .35rem; }
input[type="checkbox"] { flex: 0 0 auto; width: 1.25rem; height: 1.25rem; margin: 0; cursor: pointer; }
li a { flex: 1 1 auto; padding: .35rem 0; }
.progress-summary { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem 1rem; }
.progress-summary p { margin: 0; }
:root[data-theme="dark"] input[type="checkbox"] { color-scheme: dark; }
button:disabled { opacity: .55; cursor: default; }
dialog { box-sizing: border-box; max-width: min(24rem, calc(100vw - 2rem)); padding: 1rem; border: 1px solid var(--border, #aeb8c2); border-radius: .35rem; background: var(--panel, #fff); color: var(--fg, #24292f); }
dialog::backdrop { background: rgba(0,0,0,.35); }
dialog p { margin: 0 0 1rem; }
dialog button + button { margin-left: .5rem; }
</style></head><body><main data-bible-progress data-owner="${ownerId}"><h1>Bible Progress Tracker</h1>
<p><a href="/my/">Account</a></p>
<div class="progress-summary"><p><span data-progress-count>${done.size}</span> of ${CHAPTER_COUNT} chapters completed</p><button type="button" data-action="progress-clear"${done.size ? '' : ' disabled'}>Clear all</button></div>
<p data-progress-status role="status" aria-live="polite"></p>
${books}
</main><script src="/js/servewell-app-shell.js"></script></body></html>`;
}
