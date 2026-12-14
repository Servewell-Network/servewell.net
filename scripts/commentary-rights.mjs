// Applies copyright rules to the local commentary SQLite database (tmpSources/free/…sqlite).
//
// 1. Deletes rows whose text is known to be under copyright (modern authors, modern translations,
//    Sefaria "merged" English commentaries built from copyrighted translations).
// 2. Labels every remaining row in `commentary_rights` as 'public-domain' (source class verified)
//    or 'unverified' (not yet cleared; must not be published).
//
// Idempotent: safe to re-run after re-downloading or re-importing the database.
// Usage: node scripts/commentary-rights.mjs [path-to-sqlite] [--dry-run]

import path from 'node:path';

// Rows matching any of these are deleted. Each rule says why.
export const RESTRICTED_RULES = [
  { reason: 'Sefaria English text without a recorded Public Domain or CC0 edition (e.g., "merged" files mixing CC-BY, CC-BY-NC, and unknown licenses)',
    where: "source_url LIKE '%sefaria.org%' AND source_title NOT LIKE '%(Public Domain)' AND source_title NOT LIKE '%(CC0)'" },
  { reason: 'Modern author; original works under US copyright',
    where: "father_name IN ('CS Lewis', 'JRR Tolkien', 'Douglas Wilson')" },
  { reason: 'Google Books editions are modern scholarly translations (e.g., Fathers of the Church, Ward 2003, Brill 2009)',
    where: "source_url LIKE '%books.google.%' OR source_url LIKE '%google.com/books%'" },
];

// Chesterton collections published by 1925 (US public domain: published 1930 or earlier).
const CHESTERTON_PD_WORKS = ['Heretics', 'Orthodoxy', 'All Things Considered', 'Tremendous Trifles', 'Alarms and Discursions',
  'A Miscellany of Men', "What's Wrong with the World", 'The Superstition of Divorce', 'The Everlasting Man',
  'The Catholic Church and Conversion', 'Introduction to the Book of Job', 'Oxford From Without'];

// Rows matching any of these are labelled public-domain; everything else is 'unverified'.
export const PUBLIC_DOMAIN_RULES = [
  { reason: 'Schaff ANF/NPNF translations (1885-1900) via New Advent', where: "source_url LIKE '%newadvent.org/fathers/%'" },
  { reason: 'Schaff ANF/NPNF translations (1885-1900) via CCEL', where: "source_url LIKE '%ccel.org/fathers2/%'" },
  { reason: 'Wesley, Explanatory Notes (1755/1765) via CCEL', where: "source_url LIKE '%ccel.org/ccel/wesley/notes%'" },
  { reason: 'Yonge translation of Philo (1854)', where: "source_url LIKE '%earlychristianwritings.com/yonge/%'" },
  { reason: 'Sefaria edition marked Public Domain', where: "source_url LIKE '%sefaria.org%' AND source_title LIKE '%(Public Domain)'" },
  { reason: 'Sefaria edition dedicated CC0 (no conditions)', where: "source_url LIKE '%sefaria.org%' AND source_title LIKE '%(CC0)'" },
  { reason: 'Catena Aurea, Newman translation (1841)', where: "source_title = 'Catena Aurea by Aquinas'" },
  { reason: 'Chesterton work published by 1930',
    where: `father_name = 'GK Chesterton' AND (${CHESTERTON_PD_WORKS.map(work => `source_title LIKE '%${work.replace(/'/g, "''")}%'`).join(' OR ')})` },
];

export function applyCommentaryRights(db, { dryRun = false } = {}) {
  const deleted = RESTRICTED_RULES.map(rule => ({
    reason: rule.reason,
    rows: db.prepare(`SELECT COUNT(*) AS n FROM commentary WHERE ${rule.where}`).get().n,
  }));
  if (dryRun) return { deleted, labels: null };

  db.transaction(() => {
    for (const rule of RESTRICTED_RULES) db.prepare(`DELETE FROM commentary WHERE ${rule.where}`).run();
    db.exec(`CREATE TABLE IF NOT EXISTS commentary_rights (id VARCHAR PRIMARY KEY, status TEXT NOT NULL, reason TEXT NOT NULL);
             DELETE FROM commentary_rights;`);
    db.prepare(`INSERT INTO commentary_rights (id, status, reason) SELECT id, 'unverified', 'Underlying translation not yet identified' FROM commentary`).run();
    for (const rule of PUBLIC_DOMAIN_RULES) {
      db.prepare(`UPDATE commentary_rights SET status = 'public-domain', reason = ? WHERE id IN (SELECT id FROM commentary WHERE ${rule.where})`).run(rule.reason);
    }
  })();
  const labels = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM commentary_rights GROUP BY status').all().map(row => [row.status, row.n]));
  return { deleted, labels };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const dbPath = path.resolve(args.find(arg => !arg.startsWith('--')) ?? 'tmpSources/free/historicalChristianFaithcommentaries.sqlite');
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(dbPath);
  const result = applyCommentaryRights(db, { dryRun });
  if (!dryRun) db.exec('VACUUM');
  db.close();
  for (const item of result.deleted) console.log(`${dryRun ? 'would delete' : 'deleted'} ${item.rows}: ${item.reason}`);
  if (result.labels) console.log('remaining rows by status:', result.labels);
}
