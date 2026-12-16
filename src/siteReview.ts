// Numbers for the quarterly retrospective (docs/quarterly-review.md). Once a day the Worker saves the site's daily totals,
// because Cloudflare keeps most of them for only 31 days. GET /api/site-review returns them, with counts of accounts and
// charges, to whoever has the SITE_REVIEW_KEY. Only totals are stored or returned, nothing about a person.

export type SiteReviewEnv = {
	RECOVERY_LOG: KVNamespace;
	AUTH_DB?: D1Database;
	/** Cloudflare API token: Zone Read, Zone Analytics Read, Account Analytics Read, Billing Read. */
	SITE_REVIEW_CF_TOKEN?: string;
	SITE_REVIEW_KEY?: string;
};

export type SiteDay = {
	requests?: number;
	pageViews?: number;
	visitors?: number;
	bytes?: number;
	threats?: number;
	notFound?: number;
	serverErrors?: number;
	workerRequests?: number;
	workerErrors?: number;
	cpuMsMedian?: number;
	cpuMsP99?: number;
	r2Bytes?: number;
	r2Requests?: number;
	d1Bytes?: number;
	d1RowsRead?: number;
	kvBytes?: number;
	/** Page views in each part of the site. */
	sections?: Record<string, number>;
};

export type SiteHistory = { days: Record<string, SiteDay>; updatedAt?: string; problems?: string[] };

const HISTORY_KEY = 'site-history';
const ZONE_NAME = 'servewell.net';
const WORKER_NAME = 'servewellnet';
const API = 'https://api.cloudflare.com/client/v4';
const DAY_MS = 24 * 60 * 60 * 1000;
const LOOKBACK_DAYS = 30;

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

export function sectionOf(host: string, pathname: string): string {
	if (host.startsWith('words.')) return 'Word studies';
	if (pathname.startsWith('/-/')) return 'Bible chapters';
	if (pathname === '/') return 'Home';
	if (pathname.startsWith('/my')) return 'Contacts and other private pages';
	if (pathname.startsWith('/memorize')) return 'Bible facts';
	if (/^\/(features|whats-next|about|recent-changes)(\.html)?\/?$/.test(pathname)) return 'Features, What’s Next, About, Recent Changes';
	return 'Other';
}

async function cloudflare<T>(token: string, path: string, body?: unknown): Promise<T> {
	const response = await fetch(`${API}${path}`, {
		method: body ? 'POST' : 'GET',
		headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
		...(body ? { body: JSON.stringify(body) } : {}),
	});
	const json = await response.json() as { errors?: Array<{ message?: string }> | null };
	if (!response.ok || json.errors?.length) throw new Error(json.errors?.[0]?.message || `HTTP ${response.status}`);
	return json as T;
}

async function findZone(token: string): Promise<{ id: string; accountId: string }> {
	const found = await cloudflare<{ result: Array<{ id: string; account: { id: string } }> }>(token, `/zones?name=${ZONE_NAME}`);
	if (!found.result[0]) throw new Error(`The token cannot see the zone ${ZONE_NAME}`);
	return { id: found.result[0].id, accountId: found.result[0].account.id };
}

type Group = {
	count?: number;
	dimensions: { date: string; clientRequestHTTPHost?: string; clientRequestPath?: string };
	sum?: Record<string, number> & { responseStatusMap?: Array<{ edgeResponseStatus: number; requests: number }> };
	uniq?: { uniques: number };
	max?: Record<string, number>;
	quantiles?: Record<string, number>;
};

/** Adds the last 30 full days to the saved history. Each kind of number is fetched separately, so one failure loses only that kind. */
export async function recordSiteHistory(env: SiteReviewEnv, now = Date.now()): Promise<void> {
	const token = (env.SITE_REVIEW_CF_TOKEN || '').trim();
	if (!token) return;
	const history = await env.RECOVERY_LOG.get<SiteHistory>(HISTORY_KEY, 'json') || { days: {} };
	const zone = await findZone(token);
	const from = isoDay(now - LOOKBACK_DAYS * DAY_MS);
	const to = isoDay(now - DAY_MS);
	const problems: string[] = [];
	const day = (date: string) => (history.days[date] ||= {});

	const read = async (scope: 'zones' | 'accounts', dataset: string, filter: string, fields: string, use: (groups: Group[]) => void, extra = '') => {
		try {
			const tag = scope === 'zones' ? `zoneTag: "${zone.id}"` : `accountTag: "${zone.accountId}"`;
			const query = `{ viewer { ${scope}(filter: { ${tag} }) { data: ${dataset}(limit: 1000, filter: { ${filter} }${extra}) { ${fields} } } } }`;
			const result = await cloudflare<{ data: { viewer: Record<string, Array<{ data: Group[] }>> } }>(token, '/graphql', { query });
			use(result.data.viewer[scope][0]?.data || []);
		} catch (error) {
			problems.push(`${dataset}: ${error instanceof Error ? error.message : String(error)}`);
		}
	};
	// Storage and activity come once per bucket, database, or namespace: add those up for each day.
	const total = (field: keyof SiteDay, value: (group: Group) => number) => (groups: Group[]) => {
		const totals = new Map<string, number>();
		for (const group of groups) totals.set(group.dimensions.date, (totals.get(group.dimensions.date) || 0) + value(group));
		for (const [date, sum] of totals) Object.assign(day(date), { [field]: sum });
	};
	const dates = `date_geq: "${from}", date_leq: "${to}"`;

	await read('zones', 'httpRequests1dGroups', dates,
		'dimensions { date } sum { requests bytes pageViews threats responseStatusMap { edgeResponseStatus requests } } uniq { uniques }', groups => {
			for (const { dimensions, sum, uniq } of groups) {
				const statuses = sum?.responseStatusMap || [];
				const count = (matches: (status: number) => boolean) => statuses.filter(item => matches(item.edgeResponseStatus)).reduce((all, item) => all + item.requests, 0);
				Object.assign(day(dimensions.date), {
					requests: sum?.requests, bytes: sum?.bytes, pageViews: sum?.pageViews, threats: sum?.threats, visitors: uniq?.uniques,
					notFound: count(status => status === 404), serverErrors: count(status => status >= 500),
				});
			}
		});
	await read('accounts', 'workersInvocationsAdaptive', `scriptName: "${WORKER_NAME}", datetime_geq: "${from}T00:00:00Z", datetime_leq: "${to}T23:59:59Z"`,
		'dimensions { date } sum { requests errors } quantiles { cpuTimeP50 cpuTimeP99 }', groups => {
			for (const { dimensions, sum, quantiles } of groups) {
				Object.assign(day(dimensions.date), {
					workerRequests: sum?.requests, workerErrors: sum?.errors,
					cpuMsMedian: (quantiles?.cpuTimeP50 || 0) / 1000, cpuMsP99: (quantiles?.cpuTimeP99 || 0) / 1000,
				});
			}
		});
	await read('accounts', 'r2StorageAdaptiveGroups', dates, 'dimensions { date bucketName storageClass } max { payloadSize metadataSize }',
		total('r2Bytes', group => (group.max?.payloadSize || 0) + (group.max?.metadataSize || 0)));
	await read('accounts', 'r2OperationsAdaptiveGroups', dates, 'dimensions { date } sum { requests }', total('r2Requests', group => group.sum?.requests || 0));
	await read('accounts', 'd1StorageAdaptiveGroups', dates, 'dimensions { date databaseId } max { databaseSizeBytes }', total('d1Bytes', group => group.max?.databaseSizeBytes || 0));
	await read('accounts', 'd1AnalyticsAdaptiveGroups', dates, 'dimensions { date } sum { rowsRead }', total('d1RowsRead', group => group.sum?.rowsRead || 0));
	await read('accounts', 'kvStorageAdaptiveGroups', dates, 'dimensions { date namespaceId } max { byteCount }', total('kvBytes', group => group.max?.byteCount || 0));
	// Which pages were read can be asked for only a day at a time.
	await read('zones', 'httpRequestsAdaptiveGroups',
		`datetime_geq: "${to}T00:00:00Z", datetime_leq: "${to}T23:59:59Z", edgeResponseStatus: 200, edgeResponseContentTypeName: "html", requestSource: "eyeball"`,
		'count dimensions { clientRequestHTTPHost clientRequestPath }', groups => {
			const sections: Record<string, number> = {};
			for (const { count, dimensions } of groups) {
				const section = sectionOf(dimensions.clientRequestHTTPHost || '', dimensions.clientRequestPath || '');
				sections[section] = (sections[section] || 0) + (count || 0);
			}
			day(to).sections = sections;
		}, ', orderBy: [count_DESC]');

	await env.RECOVERY_LOG.put(HISTORY_KEY, JSON.stringify({ days: history.days, updatedAt: new Date(now).toISOString(), problems } satisfies SiteHistory));
}

/** Counts of accounts and activity from `start` up to, not including, `end`. A count that fails is null. */
async function countPeople(db: D1Database, start: number, end: number): Promise<Record<string, number | null>> {
	const count = async (sql: string, ...values: number[]) => {
		try {
			return (await db.prepare(sql).bind(...values).first<{ c: number }>())?.c ?? null;
		} catch {
			return null;
		}
	};
	return {
		accounts: await count('SELECT COUNT(*) AS c FROM auth_users WHERE created_at < ?', end),
		newAccounts: await count('SELECT COUNT(*) AS c FROM auth_users WHERE created_at >= ? AND created_at < ?', start, end),
		activeAccounts: await count('SELECT COUNT(DISTINCT user_id) AS c FROM auth_sessions WHERE last_seen_at >= ? AND created_at < ?', start, end),
		contactLists: await count('SELECT COUNT(*) AS c FROM contact_lists WHERE created_at < ?', end),
		signInEmails: await count('SELECT COUNT(*) AS c FROM auth_magic_links WHERE created_at >= ? AND created_at < ?', start, end),
		suggestions: await count('SELECT COUNT(*) AS c FROM general_suggestions WHERE created_at >= ? AND created_at < ?', start, end),
		comments: await count('SELECT COUNT(*) AS c FROM verse_commentary_submissions WHERE submitted_at >= ? AND submitted_at < ?', start, end),
	};
}

async function readCharges(token: string, since: number): Promise<Array<{ date: string; amount: number; currency: string; type: string; description: string }>> {
	const zone = await findZone(token);
	const history = await cloudflare<{ result: Array<{ occurred_at: string; amount: number; currency: string; type: string; description: string }> | null }>(token, `/accounts/${zone.accountId}/billing/history?per_page=50`);
	return (history.result || [])
		.filter(item => Date.parse(item.occurred_at) >= since)
		.map(item => ({ date: item.occurred_at.slice(0, 10), amount: item.amount, currency: item.currency, type: item.type, description: item.description }));
}

async function sameKey(given: string, expected: string): Promise<boolean> {
	const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
	const [a, b] = await Promise.all([digest(given), digest(expected)]);
	return a.reduce((difference, byte, index) => difference | (byte ^ b[index]), 0) === 0;
}

/** GET /api/site-review?start=&end=&previousStart=&previousEnd= (dates; each end is not included). */
export async function handleSiteReview(request: Request, env: SiteReviewEnv, url: URL): Promise<Response> {
	const key = (env.SITE_REVIEW_KEY || '').trim();
	const given = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
	// Without the key the address looks as if it does not exist.
	if (!key || !await sameKey(given, key)) return new Response('Not found', { status: 404 });
	const headers = { 'Cache-Control': 'private, no-store' };
	const [start, end, previousStart, previousEnd] = ['start', 'end', 'previousStart', 'previousEnd']
		.map(name => url.searchParams.get(name) || '')
		.map(value => /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN);
	if ([start, end, previousStart, previousEnd].some(Number.isNaN)) return Response.json({ error: 'Dates needed' }, { status: 400, headers });

	const token = (env.SITE_REVIEW_CF_TOKEN || '').trim();
	let charges: Awaited<ReturnType<typeof readCharges>> | null = null;
	let chargesProblem = token ? '' : 'SITE_REVIEW_CF_TOKEN is not set';
	if (token) {
		try {
			charges = await readCharges(token, previousStart);
		} catch (error) {
			chargesProblem = error instanceof Error ? error.message : String(error);
		}
	}
	return Response.json({
		people: env.AUTH_DB ? { current: await countPeople(env.AUTH_DB, start, end), previous: await countPeople(env.AUTH_DB, previousStart, previousEnd) } : null,
		history: await env.RECOVERY_LOG.get<SiteHistory>(HISTORY_KEY, 'json'),
		charges,
		chargesProblem,
	}, { headers });
}
