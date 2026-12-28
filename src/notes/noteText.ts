// The text of a note: a small, safe part of Markdown. Used by the Worker and by the pages.
//   blank line = new paragraph, "- " = list, "> " = quotation, **bold**, *italic*, [text](https://…)
// Everything else is shown as it was typed.

export const NOTE_TAGS = ['Distress', 'Examples', 'Law of Love', 'Inspiration', 'History', 'Terminology', 'Structure'] as const;
export type NoteTag = typeof NOTE_TAGS[number];
export const MAX_LINK_TEXT = 120;
export const MAX_BODY = 12_000;

/** [permanent id, text] */
export type Word = [id: string, text: string];
export type Inline = { text: string; bold?: true; italic?: true; href?: string };
export type Block = { kind: 'p' | 'quote' | 'list'; lines: Inline[][] };

const INLINE = /\*\*(.+?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

function parseInline(text: string): Inline[] {
	const parts: Inline[] = [];
	let at = 0;
	for (const match of text.matchAll(INLINE)) {
		if (match.index > at) parts.push({ text: text.slice(at, match.index) });
		if (match[1] !== undefined) parts.push({ text: match[1], bold: true });
		else if (match[2] !== undefined) parts.push({ text: match[2], italic: true });
		else parts.push({ text: match[3], href: match[4] });
		at = match.index + match[0].length;
	}
	if (at < text.length) parts.push({ text: text.slice(at) });
	return parts;
}

export function parseNoteBody(body: string): Block[] {
	const blocks: Block[] = [];
	for (const chunk of body.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)) {
		let open: Block | undefined;
		for (const line of chunk.split('\n').map(each => each.trim()).filter(Boolean)) {
			const marker = /^(-|\*|>)\s+/.exec(line);
			const kind = !marker ? 'p' : marker[1] === '>' ? 'quote' : 'list';
			if (open?.kind !== kind) blocks.push(open = { kind, lines: [] });
			const content = parseInline(marker ? line.slice(marker[0].length) : line);
			// Lines of a paragraph or quotation flow together, as in Markdown.
			if (kind !== 'list' && open.lines.length) open.lines[0].push({ text: ' ' }, ...content);
			else open.lines.push(content);
		}
	}
	return blocks;
}

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean);

export function bodyWords(body: string): string[] {
	return parseNoteBody(body).flatMap(block => block.lines.flatMap(line => line.flatMap(part => wordsIn(part.text))));
}

/**
 * Give each word of a note an id. Words that were already there keep theirs, so that notes on them stay attached;
 * ids of removed words are never used again.
 */
export function assignWordIds(noteId: string, before: Word[], texts: string[], nextWord: number): { words: Word[]; nextWord: number } {
	let start = 0;
	while (start < before.length && start < texts.length && before[start][1] === texts[start]) start += 1;
	let end = 0;
	while (end < before.length - start && end < texts.length - start && before[before.length - 1 - end][1] === texts[texts.length - 1 - end]) end += 1;

	const old = before.slice(start, before.length - end);
	const fresh = texts.slice(start, texts.length - end);
	const kept = new Map<number, string>();
	if (old.length * fresh.length <= 1_000_000) {
		// Longest common subsequence of the part that changed.
		const width = fresh.length + 1;
		const lengths = new Uint16Array((old.length + 1) * width);
		for (let i = old.length - 1; i >= 0; i -= 1) {
			for (let j = fresh.length - 1; j >= 0; j -= 1) {
				lengths[i * width + j] = old[i][1] === fresh[j]
					? lengths[(i + 1) * width + j + 1] + 1
					: Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
			}
		}
		for (let i = 0, j = 0; i < old.length && j < fresh.length;) {
			if (old[i][1] === fresh[j]) kept.set(j++, old[i++][0]);
			else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) i += 1;
			else j += 1;
		}
	}
	const words: Word[] = texts.map((text, index) => {
		if (index < start) return before[index];
		if (index >= texts.length - end) return before[before.length - (texts.length - index)];
		return [kept.get(index - start) ?? `${noteId}.w${nextWord++}`, text];
	});
	return { words, nextWord };
}

export function escapeHtml(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** The body as HTML, with each word in an element that notes can be attached to. */
export function renderNoteBody(body: string, words: Word[]): string {
	let at = 0;
	const renderPart = (part: Inline) => {
		const html = part.text.split(/(\s+)/).map(piece => {
			if (!piece) return '';
			if (/^\s+$/.test(piece)) return ' ';
			const id = words[at++]?.[0];
			return `<span class="note-word"${id ? ` data-w="${escapeHtml(id.slice(id.lastIndexOf('.') + 1))}"` : ''}>${escapeHtml(piece)}</span>`;
		}).join('');
		if (part.href) return `<a href="${escapeHtml(part.href)}" rel="nofollow ugc noopener">${html}</a>`;
		return part.bold ? `<strong>${html}</strong>` : part.italic ? `<em>${html}</em>` : html;
	};
	const renderLine = (line: Inline[]) => line.map(renderPart).join('');
	return parseNoteBody(body).map(({ kind, lines }) => {
		if (kind === 'list') return `<ul>${lines.map(line => `<li>${renderLine(line)}</li>`).join('')}</ul>`;
		const html = `<p>${lines.map(renderLine).join(' ')}</p>`;
		return kind === 'quote' ? `<blockquote>${html}</blockquote>` : html;
	}).join('\n');
}

/** "God's Gift: to Whom?" → "gods-gift-to-whom" */
/** The address of a note, from its link text, with the capitals it was written with: "More-About-Magi". */
export function slugify(linkText: string): string {
	return linkText.normalize('NFKD').replace(/[̀-ͯ'’‘]/g, '')
		.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '') || 'note';
}

export function cleanTags(value: unknown): NoteTag[] {
	return Array.isArray(value) ? NOTE_TAGS.filter(tag => value.includes(tag)) : [];
}
