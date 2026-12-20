// Turn a list of prepared notes into SQL for the database: npm run notes:import -- <notes.jsonl> <out.sql> [--status proposed]
//
// Each line of the list is one note, with the words it quotes by their permanent ids:
//   {"key":"mhc:Jhn3:16:1","linkText":"…","body":"…","tags":["Law of Love","Inspiration"],"attribution":"Matthew Henry, …","attributionUrl":"https://…",
//    "passages":[{"page":"Jhn3","firstVerse":16,"lastVerse":18,"spans":[["Jhn3:16.t1","Jhn3:16.t9"]],"significant":["Jhn3:16.t4"]}]}
// "key" makes the import repeatable: a note that is already there is left as it is. See docs/notes.md.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { chapterPageWords, passageProblem, type PageWords, type Passage } from '../src/notes/noteContext';
import { assignWordIds, bodyWords, cleanTags, MAX_BODY, MAX_LINK_TEXT, slugify } from '../src/notes/noteText';

const [input, output, ...options] = process.argv.slice(2);
const statusAt = options.indexOf('--status');
const status = statusAt < 0 ? 'proposed' : options[statusAt + 1];
if (!input || !output || !['draft', 'proposed'].includes(status)) {
	console.error('Usage: npm run notes:import -- <notes.jsonl> <out.sql> [--status proposed|draft]');
	process.exit(2);
}

type Line = { key: string; linkText: string; body: string; tags?: string[]; attribution?: string; attributionUrl?: string; passages: Passage[] };
const pages = new Map<string, PageWords | null>();
function readPage(page: string): PageWords | null {
	if (!pages.has(page)) {
		const file = `public/-/_words/${page}.json`;
		pages.set(page, /^[1-3A-Za-z]+\d+$/.test(page) && fs.existsSync(file) ? chapterPageWords(page, JSON.parse(fs.readFileSync(file, 'utf8'))) : null);
	}
	return pages.get(page)!;
}

function problemOf(note: Line): string | null {
	if (!note.key) return 'no key';
	if (!note.linkText?.trim() || note.linkText.length > MAX_LINK_TEXT) return `link text must have 1 to ${MAX_LINK_TEXT} characters`;
	if (!note.body?.trim() || note.body.length > MAX_BODY || !bodyWords(note.body).length) return `the note must have 1 to ${MAX_BODY} characters`;
	if (note.attributionUrl && !/^https?:\/\//.test(note.attributionUrl)) return 'the attribution link is not a web address';
	if (!note.passages?.length) return 'nothing is quoted';
	if (new Set(note.passages.map(passage => passage.page)).size < note.passages.length) return 'a page is quoted twice';
	for (const passage of note.passages) {
		const page = readPage(passage.page);
		const problem = page ? passageProblem(page, passage) : `${passage.page} is not a chapter (run npm run phasing first)`;
		if (problem) return problem;
	}
	return null;
}

const quote = (value: string | null | undefined) => value == null ? 'NULL' : `'${value.replace(/'/g, "''")}'`;
const now = Date.now();
const keys = new Set<string>();
const slugs = new Set<string>();
const statements: string[] = [];
let refused = 0;
for (const [index, line] of fs.readFileSync(input, 'utf8').split('\n').entries()) {
	if (!line.trim()) continue;
	const note = JSON.parse(line) as Line;
	const problem = keys.has(note.key) ? `the key ${note.key} is used twice` : problemOf(note);
	if (problem) {
		refused += 1;
		console.warn(`line ${index + 1}: ${problem}`);
		continue;
	}
	keys.add(note.key);
	const hash = createHash('sha256').update(note.key).digest('hex');
	const id = `n-${hash.slice(0, 12)}`;
	const { words, nextWord } = assignWordIds(id, [], bodyWords(note.body), 1);
	const wanted = slugify(note.linkText);
	const other = `${wanted}-${note.passages[0].page.toLowerCase()}-${hash.slice(0, 4)}`;
	// Another note may already have this address, here or in the database.
	const slug = slugs.has(wanted) ? quote(other) : `CASE WHEN EXISTS (SELECT 1 FROM notes WHERE slug = ${quote(wanted)}) THEN ${quote(other)} ELSE ${quote(wanted)} END`;
	slugs.add(wanted);
	const values = [quote(id), slug, quote(note.linkText.trim()), quote(note.body.trim()), quote(JSON.stringify(words)), nextWord, quote(JSON.stringify({ passages: note.passages })),
		quote(JSON.stringify(cleanTags(note.tags))), quote(note.attribution), quote(note.attributionUrl), quote(status), quote(note.key), now, now];
	statements.push(`INSERT INTO notes (id, slug, link_text, body, words_json, next_word, context_json, tags_json, attribution, attribution_url, status, import_key, created_at, updated_at)
SELECT ${values.join(', ')} WHERE NOT EXISTS (SELECT 1 FROM notes WHERE import_key = ${quote(note.key)});`);
}
fs.writeFileSync(output, `${statements.join('\n')}\n`);
console.log(`${statements.length} notes written to ${output}${refused ? `; ${refused} refused` : ''}. Status: ${status}.`);
if (refused) process.exitCode = 1;
