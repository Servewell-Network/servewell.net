// Reads bible/definitions/ for word study pages. Those files have their own license; see the README there.
import fs from 'node:fs';
import path from 'node:path';
import { readTsv, unescapeCell } from './canonical/canonicalFormat';

export const DEFINITION_COLUMNS = ['id', 'strongs', 'lemma', 'glosses', 'definition'];
export const VERSE_COLUMNS = ['id', 'refs'];
export const BOOK_CODES = ('Gen Exo Lev Num Deu Jos Jdg Rut 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Neh Est Job Psa Pro Ecc Sol Isa Jer Lam Eze Dan Hos Joe Amo Oba '
  + 'Jon Mic Nah Hab Zep Hag Zec Mal Mat Mrk Luk Jhn Act Rom 1Co 2Co Gal Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jn 2Jn 3Jn Jud Rev').split(' ');

/** One meaning as embedded in a word page. */
export interface WordMeaning { id: string; glosses: string[]; definition: string; refs: string[] }

const list = (cell: string, separator: string) => unescapeCell(cell).split(separator).filter(Boolean);

/** Strong's number → meanings, most frequent first. */
export function meaningsByStrongs(rows: Record<string, string>[]): Map<string, WordMeaning[]> {
  const result = new Map<string, WordMeaning[]>();
  for (const row of rows) {
    const meaning = { id: row.id, glosses: list(row.glosses, '; '), definition: unescapeCell(row.definition), refs: list(row.refs, ' ') };
    for (const number of row.strongs.split('+')) result.set(number, [...(result.get(number) ?? []), meaning]);
  }
  for (const meanings of result.values()) meanings.sort((a, b) => b.refs.length - a.refs.length);
  return result;
}

export function loadMeanings(dir: string): Map<string, WordMeaning[]> {
  const read = (name: string, columns: string[]) => readTsv(fs.readFileSync(path.join(dir, name), 'utf8'), columns, name);
  const refs = new Map(read('verses.tsv', VERSE_COLUMNS).map((row) => [row.id, row.refs]));
  return meaningsByStrongs(read('definitions.tsv', DEFINITION_COLUMNS).map((row) => ({ ...row, refs: refs.get(row.id) ?? '' })));
}
