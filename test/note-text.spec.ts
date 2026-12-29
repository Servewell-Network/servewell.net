import { describe, expect, it } from 'vitest';
import { assignWordIds, bodyWords, renderNoteBody, slugify, type Word } from '../src/notes/noteText';
import { passageAddress, passageAround, passageProblem, quotedPieces, type PageWords } from '../src/notes/noteContext';

const ids = (words: Word[]) => words.map(([id, text]) => `${id.split('.')[1]}=${text}`).join(' ');
const source: PageWords = {
	page: 'Act2', label: 'Acts 2', url: '/-/Acts/2',
	words: [38, 39, 40].flatMap(verse => Array.from({ length: 20 }, (_, index) => ({ id: `Act2:${verse}.t${index + 1}`, text: `${verse}-${index + 1}`, verse }))),
};
const shown = (passage: Parameters<typeof quotedPieces>[1]) => quotedPieces(source, passage).map(piece => piece === '…' ? piece : piece.text).join(' ');

describe('the text of a note', () => {
	it('shows its small part of Markdown and nothing else', () => {
		const body = 'See **this** and [a *page*](https://example.com/?a=1&b=2).\n\n> quoted\n> text\n\n- one\n- <script>alert(1)</script>\n\n[x](javascript:alert(1))';
		const { words } = assignWordIds('n-a', [], bodyWords(body), 1);
		const html = renderNoteBody(body, words);
		expect(html).not.toContain('<script');
		expect(html).not.toContain('href="javascript');
		expect(html).toContain('<strong><span class="note-word" data-w="w2">this</span></strong>');
		expect(html).toContain('href="https://example.com/?a=1&amp;b=2"');
		expect(html).toContain('<blockquote><p>');
		expect(html.match(/<li>/g)).toHaveLength(2);
		expect(html.match(/data-w=/g)).toHaveLength(words.length);
	});

	it('keeps the ids of words that stay when the text changes, and never reuses one', () => {
		const first = assignWordIds('n-a', [], 'a b c d'.split(' '), 1);
		const second = assignWordIds('n-a', first.words, 'a x c d e'.split(' '), first.nextWord);
		expect(ids(second.words)).toBe('w1=a w5=x w3=c w4=d w6=e');
		const third = assignWordIds('n-a', second.words, 'b a c d'.split(' '), second.nextWord);
		expect(ids(third.words)).toBe('w7=b w1=a w3=c w4=d');
	});

	it('makes an address of the link text', () => {
		expect(slugify('God’s Gift: to Whom?')).toBe('Gods-Gift-to-Whom');
		expect(slugify('❤️')).toBe('note');
	});
});

describe('the quotation of a note', () => {
	it('shows a few words around the chosen ones, with the address of their verses', () => {
		const passage = passageAround(source, ['Act2:38.t1', 'Act2:40.t10'])!;
		expect(shown(passage)).toBe('38-1 38-2 38-3 38-4 38-5 38-6 38-7 … 40-4 40-5 40-6 40-7 40-8 40-9 40-10 40-11 40-12 40-13 40-14 40-15 40-16 …');
		expect(passageAddress(source, passage)).toEqual({ label: 'Acts 2:38-40', url: '/-/Acts/2#38-40' });
		expect(passageProblem(source, passage)).toBeNull();
	});

	it('leaves out words that only the Majority Text has, unless the note is about one', () => {
		const words: PageWords['words'] = ['a', 'b', 'c'].map((text, index) => ({ id: `Mat5:44.${text === 'b' ? 'm' : 't'}${index}`, text, verse: 44, ...(text === 'b' ? { majority: true as const } : {}) }));
		const page: PageWords = { page: 'Mat5', label: 'Matthew 5', url: '/-/Matthew/5', words };
		const texts = (id: string) => quotedPieces(page, passageAround(page, [id])!).map(piece => piece === '…' ? piece : piece.text).join(' ');
		expect(texts('Mat5:44.t0')).toBe('a c');
		expect(texts('Mat5:44.m1')).toBe('a b c');
	});

	it('quotes Literal words from the Literal text, with "(Literal)" in the address', () => {
		const page: PageWords = {
			page: 'Jhn16', label: 'John 16', url: '/-/John/16',
			words: [{ id: 'Jhn16:23.t9', text: 'no', verse: 23 }],
			literal: ['NOT', 'YOU WILL ASK', 'NO [THING].'].map((text, index) => ({ id: `Jhn16:23.0${index + 7}`, text, verse: 23 })),
		};
		const passage = passageAround(page, ['Jhn16:23.07'], true)!;
		expect(passage.literal).toBe(true);
		expect(quotedPieces(page, passage).map(piece => piece === '…' ? piece : piece.text).join(' ')).toBe('NOT YOU WILL ASK NO [THING].');
		expect(passageAddress(page, passage)).toEqual({ label: 'John 16:23 (Literal)', url: '/-/John/16#23' });
		expect(passageProblem(page, passage)).toBeNull();
		expect(passageAround(page, ['Jhn16:23.07'])).toBeNull();
	});

	it('refuses a passage that does not fit the page', () => {
		const passage = passageAround(source, ['Act2:38.t1'])!;
		expect(passageProblem(source, { ...passage, spans: [['Act2:38.t1', 'Act2:39.t2']] })).toContain('outside of the address');
		expect(passageProblem(source, { ...passage, significant: ['Act2:38.t20'] })).toContain('not quoted');
		expect(passageProblem(source, { ...passage, spans: [['Act2:38.t99', 'Act2:38.t99']] })).toContain('not a word');
	});
});
