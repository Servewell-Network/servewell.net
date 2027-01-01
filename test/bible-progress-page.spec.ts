import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BIBLE_BOOKS, CHAPTER_KEYS } from '../src/shared/bibleBooks';

const chapterPage = (path: string) => fs.readFileSync(`public/-/${path}.html`, 'utf8');

describe('Bible progress on chapter pages', () => {
  it('has the same books and numbers of chapters as the chapter pages', () => {
    const data = /id="bible-nav-data" type="application\/json">(.*?)<\/script>/.exec(chapterPage('Genesis/1'))![1];
    const books = (JSON.parse(data) as { books: typeof BIBLE_BOOKS }).books;
    expect(BIBLE_BOOKS).toEqual(books.map(({ abbr, name, url, chapters }) => ({ abbr, name, url, chapters })));
  });

  it('has a box for the chapter just before the link to the next one', () => {
    const html = chapterPage('Matthew/2');
    expect(html).toMatch(/data-progress-chapter="Mat2"[^>]*> I completed Matthew 2<\/label>\s*<a href="\/-\/Matthew\/3" class="chapter-nav-next-link">/);
    for (const book of BIBLE_BOOKS) {
      const [, key] = /data-progress-chapter="([^"]*)"/.exec(chapterPage(`${book.url}/${book.chapters}`))!;
      expect(key).toBe(`${book.abbr}${book.chapters}`);
      expect(CHAPTER_KEYS.has(key)).toBe(true);
    }
  });

  it('has a box in the last chapter of the Bible, which has no next one', () => {
    const html = chapterPage('Revelation/22');
    expect(html).toContain('I completed Revelation 22</label>');
    expect(html).not.toContain('class="chapter-nav-next-link"');
  });
});
