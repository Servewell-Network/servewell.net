// What a note is about: words of a chapter or of another note, kept by their permanent ids. The quotation is always
// built from the page's own words, so a note can't misquote the Bible, and follows later corrections to the text.
import { escapeHtml } from './noteText';

/** A chapter ("Jhn3") or a published note ("n-…"). A chapter also has the words of its Literal text. */
export type PageWords = { page: string; label: string; url: string; words: PageWord[]; literal?: PageWord[] };
/** majority: only the Majority Text has the word, so it is quoted only if the note is about it. */
export type PageWord = { id: string; text: string; verse?: number; reverent?: true; majority?: true };
export type Passage = {
	page: string;
	/** Words of the Literal text rather than the Traditional text. */
	literal?: true;
	/** The verses the note is about, which can be more than the words it quotes. */
	firstVerse?: number;
	lastVerse?: number;
	/** The quoted words: [first id, last id] of each piece. What is between the pieces is shown as "…". */
	spans: [string, string][];
	/** The words that link to the note. */
	significant: string[];
};
export type NoteContext = { passages: Passage[] };

export const MAX_PASSAGES = 12;
export const MAX_SIGNIFICANT = 60;
const MAX_QUOTED_WORDS = 250;
const WORDS_AROUND = 6;
const SMALLEST_GAP = 4;

export const isNotePage = (page: string) => page.startsWith('n-');
/** A word of the Literal text is an original word, by its morpheme id ("Jhn3:16.05"); other words have a letter ("Jhn3:16.t4"). */
export const isLiteralWord = (id: string) => /\.\d+$/.test(id);
const wordsOf = (source: PageWords, passage: Pick<Passage, 'literal'>) => passage.literal ? source.literal ?? [] : source.words;
export const pageOfWord = (id: string) => {
	const name = id.slice(0, id.lastIndexOf('.'));
	return isNotePage(name) ? name : name.split(':')[0];
};

type FileWord = [id: string, text: string, marks?: string];
type ChapterFile = { book: string; chapter: number; url: string; verses: Record<string, FileWord[]>; literal?: Record<string, FileWord[]> };

const fileWords = (verses: Record<string, FileWord[]>): PageWord[] => Object.entries(verses).flatMap(([verse, words]) =>
	words.map(([id, text, marks = '']) => ({
		id, text, verse: Number.parseInt(verse.split(':')[1], 10),
		...(marks.includes('r') ? { reverent: true as const } : {}), ...(marks.includes('m') ? { majority: true as const } : {}),
	})));

export function chapterPageWords(page: string, file: ChapterFile): PageWords {
	return {
		page,
		label: `${file.book === 'Psalms' ? 'Psalm' : file.book} ${file.chapter}`,
		url: file.url,
		words: fileWords(file.verses),
		...(file.literal ? { literal: fileWords(file.literal) } : {}),
	};
}

/** The quotation for words chosen on a page: those words, a few around each, and their verses as the address. */
export function passageAround(source: PageWords, chosen: string[], literal = false): Passage | null {
	const wanted = new Set(chosen);
	const list = wordsOf(source, { literal: literal || undefined });
	const at = list.flatMap((word, index) => wanted.has(word.id) ? [index] : []);
	if (!at.length) return null;
	const pieces: [number, number][] = [];
	for (const index of at) {
		let from = index;
		let to = index;
		// Stay within the verse, so that the quotation never shows words outside of the address.
		while (index - from < WORDS_AROUND && from > 0 && list[from - 1].verse === list[index].verse) from -= 1;
		while (to - index < WORDS_AROUND && to < list.length - 1 && list[to + 1].verse === list[index].verse) to += 1;
		const last = pieces[pieces.length - 1];
		if (last && from - last[1] <= SMALLEST_GAP) last[1] = Math.max(last[1], to);
		else pieces.push([from, to]);
	}
	const verses = at.map(index => list[index].verse).filter(verse => verse !== undefined);
	return {
		page: source.page,
		...(literal ? { literal: true as const } : {}),
		...(verses.length ? { firstVerse: Math.min(...verses), lastVerse: Math.max(...verses) } : {}),
		spans: pieces.map(([from, to]) => [list[from].id, list[to].id]),
		significant: at.map(index => list[index].id),
	};
}

/** What is wrong with a passage, or null. Used for passages that did not come from passageAround. */
export function passageProblem(source: PageWords, passage: Passage): string | null {
	const list = wordsOf(source, passage);
	const index = new Map(list.map((word, at) => [word.id, at]));
	let previous = -1;
	let quoted = 0;
	const inQuote = new Set<string>();
	if (!passage.spans.length) return `${source.label}: nothing is quoted`;
	for (const [from, to] of passage.spans) {
		const start = index.get(from);
		const end = index.get(to);
		if (start === undefined || end === undefined) return `${source.label}: ${start === undefined ? from : to} is not a word on the page`;
		if (start <= previous || end < start) return `${source.label}: the quoted pieces are out of order`;
		for (let at = start; at <= end; at += 1) {
			const { id, verse } = list[at];
			if (verse !== undefined && (passage.firstVerse === undefined || passage.lastVerse === undefined || verse < passage.firstVerse || verse > passage.lastVerse)) {
				return `${source.label}: ${id} is outside of the address`;
			}
			inQuote.add(id);
		}
		quoted += end - start + 1;
		previous = end;
	}
	if (quoted > MAX_QUOTED_WORDS) return `${source.label}: more than ${MAX_QUOTED_WORDS} words are quoted`;
	if (!passage.significant.length) return `${source.label}: no word links to the note`;
	const outside = passage.significant.find(id => !inQuote.has(id));
	return outside ? `${source.label}: ${outside} links to the note but is not quoted` : null;
}

export function passageAddress(source: PageWords, passage: Passage): { label: string; url: string } {
	const { firstVerse: first, lastVerse: last } = passage;
	const side = passage.literal ? ' (Literal)' : '';
	if (first === undefined) return { label: source.label + side, url: source.url };
	const verses = last === undefined || last === first ? `${first}` : `${first}-${last}`;
	return { label: `${source.label}:${verses}${side}`, url: `${source.url}#${verses}` };
}

/** The quoted words, with "…" wherever words of the address are left out. */
export function quotedPieces(source: PageWords, passage: Passage): (PageWord & { significant: boolean } | '…')[] {
	const list = wordsOf(source, passage);
	const index = new Map(list.map((word, at) => [word.id, at]));
	const significant = new Set(passage.significant);
	const inAddress = (word: PageWord | undefined) => word !== undefined
		&& (passage.firstVerse === undefined || (word.verse! >= passage.firstVerse && word.verse! <= passage.lastVerse!));
	const result: ReturnType<typeof quotedPieces> = [];
	let previous: number | undefined;
	for (const [from, to] of passage.spans) {
		const start = index.get(from);
		const end = index.get(to);
		if (start === undefined || end === undefined) continue; // the words have been removed from the text since
		if (previous === undefined ? inAddress(list[start - 1]) : start > previous + 1) result.push('…');
		for (const word of list.slice(start, end + 1)) {
			if (!word.majority || significant.has(word.id)) result.push({ ...word, significant: significant.has(word.id) });
		}
		previous = end;
	}
	if (previous !== undefined && inAddress(list[previous + 1])) result.push('…');
	return result;
}

export function renderPassage(source: PageWords, passage: Passage, origin = ''): string {
	const address = passageAddress(source, passage);
	const url = address.url.startsWith('/') ? origin + address.url : address.url;
	const words = quotedPieces(source, passage).map(piece => piece === '…' ? '…'
		: `<span class="note-word${piece.significant ? ' note-significant' : ''}${piece.reverent ? ' reverent-capital' : ''}" data-id="${escapeHtml(piece.id)}">${escapeHtml(piece.text)}</span>`);
	return `<section class="note-context"><h2>Context: <a href="${escapeHtml(url)}">${escapeHtml(address.label)}</a></h2>\n<blockquote>${words.join(' ')}</blockquote></section>`;
}
