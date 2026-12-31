#!/usr/bin/env node
/**
 * clean-stale-words-r2.mjs
 *
 * Lists the word pages in the R2 bucket behind words.servewell.net that the last build no longer makes (renamed or
 * merged pages, old redirect stubs), and deletes them when asked. `deploy:words-r2` only uploads, so without this an
 * old address keeps serving an old page.
 *
 *   npm run clean:words-r2                 list only
 *   npm run clean:words-r2 -- --delete     delete them
 *   npm run clean:words-r2 -- --delete --force   delete even when there are unusually many
 *
 * It refuses to delete unless R2 has this build (dist/.words-r2-synced matches dist/.words-render-fingerprint), so a
 * partial or older build can't remove pages that are still wanted; and, without --force, when the stale pages are
 * more than MAX_SHARE of the built ones.
 *
 * Needs the same .env values as deploy:words-r2: CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
 * and optionally R2_BUCKET_NAME.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_SHARE = 0.05;
export const MIN_BUILT = 10_000;

/** R2 keys of the built pages: dist/words/aaron.html is "aaron". */
export function builtKeys(files) {
  return new Set(files.map(file => (file.endsWith('.html') ? file.slice(0, -5) : file)));
}

/**
 * The stored keys the build no longer makes, and why deleting them should be refused, if it should.
 * synced: whether R2 has this build. force: allow unusually many.
 */
export function findStale(storedKeys, built, { synced, force = false } = {}) {
  const stale = storedKeys.filter(key => !built.has(key)).sort();
  let refusal = '';
  if (!synced) refusal = 'R2 does not have this build yet: run `npm run deploy:words-r2` first.';
  else if (built.size < MIN_BUILT) refusal = `Only ${built.size} pages are built; the build looks incomplete.`;
  else if (!force && stale.length > built.size * MAX_SHARE) {
    refusal = `${stale.length} stale pages is more than ${MAX_SHARE * 100}% of the ${built.size} built; check the list, then add --force.`;
  }
  return { stale, refusal };
}

async function main() {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const envFile = join(ROOT, '.env');
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (key && val && !process.env[key]) process.env[key] = val;
    }
  }
  const { CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!CLOUDFLARE_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    console.error('Missing CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID or R2_SECRET_ACCESS_KEY (see scripts/sync-words-to-r2.mjs).');
    process.exit(1);
  }
  const Bucket = process.env.R2_BUCKET_NAME ?? 'servewell-words';
  const del = process.argv.includes('--delete');
  const force = process.argv.includes('--force');

  const wordsDir = join(ROOT, 'dist/words');
  if (!existsSync(wordsDir)) { console.error('No dist/words: build the word pages first.'); process.exit(1); }
  const built = builtKeys(readdirSync(wordsDir));
  const read = file => (existsSync(join(ROOT, 'dist', file)) ? readFileSync(join(ROOT, 'dist', file), 'utf8').trim() : '');
  const synced = !!read('.words-render-fingerprint') && read('.words-render-fingerprint') === read('.words-r2-synced');

  const { S3Client, ListObjectsV2Command, DeleteObjectsCommand } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({
    region: 'auto',
    endpoint: `https://${CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
  });
  const stored = [];
  let ContinuationToken;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket, ContinuationToken }));
    stored.push(...(page.Contents ?? []).map(object => object.Key));
    ContinuationToken = page.NextContinuationToken;
  } while (ContinuationToken);

  const { stale, refusal } = findStale(stored, built, { synced, force });
  console.log(`R2 "${Bucket}": ${stored.length} stored, ${built.size} built, ${stale.length} no longer built.`);
  if (stale.length === 0) return;
  const shown = stale.slice(0, 60);
  console.log(`  ${shown.join(' ')}${stale.length > shown.length ? ` ... and ${stale.length - shown.length} more` : ''}`);
  if (!del) { console.log('List only. To delete them: npm run clean:words-r2 -- --delete'); return; }
  if (refusal) { console.error(`Not deleting. ${refusal}`); process.exit(1); }

  let deleted = 0;
  for (let i = 0; i < stale.length; i += 1000) {
    const Objects = stale.slice(i, i + 1000).map(Key => ({ Key }));
    const result = await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects, Quiet: true } }));
    if (result.Errors?.length) {
      console.error(`  ${result.Errors.length} failed, e.g. ${result.Errors[0].Key}: ${result.Errors[0].Message}`);
      process.exitCode = 1;
    }
    deleted += Objects.length - (result.Errors?.length ?? 0);
  }
  console.log(`Deleted ${deleted} stale pages. Cached copies can show for up to an hour.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
