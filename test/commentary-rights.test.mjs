import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { applyCommentaryRights } from '../scripts/commentary-rights.mjs';

function makeDb(rows) {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE commentary (id VARCHAR, father_name VARCHAR, source_url VARCHAR, source_title VARCHAR)');
  const insert = db.prepare('INSERT INTO commentary VALUES (?, ?, ?, ?)');
  for (const row of rows) insert.run(...row);
  return db;
}

test('deletes restricted rows and labels the rest', () => {
  const db = makeDb([
    ['1', 'Rashi', 'https://www.sefaria.org/texts/Tanakh/Rishonim/Rashi', 'Rashi'],
    ['2', 'CS Lewis', 'https://gutenberg.ca/ebooks/lewiscs', 'A Grief Observed'],
    ['3', 'Origen of Alexandria', 'https://www.google.com/books/edition/Homilies_on_Numbers/x', 'Homilies'],
    ['4', 'Augustine of Hippo', 'https://www.newadvent.org/fathers/1701.htm', 'Exposition on the Psalms'],
    ['5', 'GK Chesterton', '', 'Orthodoxy, Ch. 2: The Maniac (1908)'],
    ['7', 'Rashi', 'https://www.sefaria.org/texts/Tanakh/Rishonim/Rashi', "Rashi: Pentateuch with Rashi's commentary by M. Rosenbaum and A.M. Silbermann, 1929-1934 (Public Domain)"],
    ['6', 'Bede', 'https://historicalchristian.faith/by_father.php?x', 'Commentary on Acts'],
  ]);
  const result = applyCommentaryRights(db);
  assert.deepEqual(db.prepare('SELECT id FROM commentary ORDER BY id').all().map(r => r.id), ['4', '5', '6', '7']);
  assert.deepEqual(result.labels, { 'public-domain': 3, unverified: 1 });
  assert.equal(db.prepare("SELECT status FROM commentary_rights WHERE id = '6'").get().status, 'unverified');
  // Idempotent
  assert.deepEqual(applyCommentaryRights(db).labels, { 'public-domain': 3, unverified: 1 });
});

test('dry run changes nothing', () => {
  const db = makeDb([['1', 'Rashi', 'https://www.sefaria.org/x', 'Rashi']]);
  const result = applyCommentaryRights(db, { dryRun: true });
  assert.equal(result.deleted[0].rows, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM commentary').get().n, 1);
});
