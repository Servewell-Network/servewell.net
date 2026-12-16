// @vitest-environment node

import * as fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The Berean tables put some punctuation, headings, and footnotes in rows without English words. An earlier import
// dropped them. These checks read bible/ directly, so they need no build.
const textDir = path.join(process.cwd(), 'bible/text');

function rowsOf(file: string): string[][] {
  return fs.readFileSync(path.join(textDir, file), 'utf8').trimEnd().split('\n').slice(1).map(line => line.split('\t'));
}

function verseText(file: string, verse: string): string {
  return rowsOf(file).filter(row => row[0] === verse && row[2] === 'word').map(row => row[3]).join(' ');
}

describe('traditional text from rows without English words', () => {
  it('keeps closing punctuation and quotation marks', () => {
    expect(verseText('01-Gen/Gen001.traditional.tsv', 'Gen1:11')).toContain('according to its kind.” And it was so.');
    expect(verseText('02-Exo/Exo016.traditional.tsv', 'Exo16:36')).toBe('(Now an omer is a tenth of an ephah.)');
  });

  it('keeps opening marks', () => {
    expect(verseText('24-Jer/Jer005.traditional.tsv', 'Jer5:9')).toContain('declares the LORD. “Should I not avenge');
  });

  it('keeps headings, in plain text, with all their lines', () => {
    const heading = (file: string, verse: string) => rowsOf(file).find(row => row[0] === verse && row[2] === 'Heading')?.[3];
    expect(heading('12-2Ki/2Ki025.traditional.tsv', '2Ki25:25')).toBe('The Murder of Gedaliah');
    expect(heading('19-Psa/Psa119.traditional.tsv', 'Psa119:9')).toBe('ב BETH');
    expect(heading('19-Psa/Psa042.traditional.tsv', 'Psa42:0')).toBe('BOOK II\\nPsalms 42–72\\nAs the Deer Pants for the Water');
  });

  it('has the closing blessing of 2 Corinthians, whose Greek is in 13:13 of our source', () => {
    expect(verseText('47-2Co/2Co013.traditional.tsv', '2Co13:13')).toBe('All the saints send you greetings. The grace of the Lord Jesus Christ, and the love of God, and the fellowship of the Holy Spirit [be] with all of you.');
  });

  it('closes every bracket and parenthesis it opens', () => {
    const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
    const offenders: string[] = [];
    for (const book of fs.readdirSync(textDir)) {
      for (const name of fs.readdirSync(path.join(textDir, book)).filter(file => file.endsWith('.traditional.tsv'))) {
        const open: string[] = [];
        for (const [, id, kind, text] of rowsOf(path.join(book, name))) {
          if (!['word', 'End Text', 'Space'].includes(kind)) continue;
          for (const mark of text.replace(/<[^>]*>/g, '')) {
            if (pairs[mark]) open.push(mark);
            else if (Object.values(pairs).includes(mark) && pairs[open.pop() ?? ''] !== mark) offenders.push(id);
          }
        }
        if (open.length) offenders.push(`${name}: ${open.join('')}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
