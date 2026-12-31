import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builtKeys, findStale } from '../scripts/clean-stale-words-r2.mjs';

const manyBuilt = names => builtKeys([...names, ...Array.from({ length: 10_000 }, (_, i) => `page_${i}.html`)]);

test('finds the stored pages the build no longer makes', () => {
  const built = manyBuilt(['human.html', 'person.html']);
  const { stale, refusal } = findStale(['human', 'person', 'man_7', 'adam_3', 'page_1'], built, { synced: true });
  assert.deepEqual(stale, ['adam_3', 'man_7']);
  assert.equal(refusal, '');
});

test('refuses to delete before R2 has this build, or when the build looks incomplete', () => {
  assert.match(findStale(['old'], manyBuilt([]), { synced: false }).refusal, /deploy:words-r2/);
  assert.match(findStale(['old'], builtKeys(['human.html']), { synced: true }).refusal, /incomplete/);
});

test('refuses unusually many stale pages unless forced', () => {
  const built = manyBuilt([]);
  const stored = Array.from({ length: 600 }, (_, i) => `old_${i}`);
  assert.match(findStale(stored, built, { synced: true }).refusal, /--force/);
  assert.equal(findStale(stored, built, { synced: true, force: true }).refusal, '');
});
