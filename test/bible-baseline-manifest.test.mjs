import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/bible-baseline-manifest.mjs', import.meta.url));

test('creates a non-overwriting manifest and detects changed, added, and missing entries', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bible-baseline-test-'));
  const root = path.join(directory, 'snapshot');
  const manifest = path.join(directory, 'manifest.json');
  const run = mode => execFileSync(process.execPath, [script, mode, root, manifest], { stdio: 'pipe' });
  try {
    await mkdir(root);
    await writeFile(path.join(root, 'verse.txt'), 'original');
    await symlink('verse.txt', path.join(root, 'link'));
    run('create');
    const saved = await readFile(manifest, 'utf8');
    assert.throws(() => run('create'));
    assert.equal(await readFile(manifest, 'utf8'), saved);
    run('verify');
    await writeFile(path.join(root, 'verse.txt'), 'modified');
    assert.throws(() => run('verify'));
    await writeFile(path.join(root, 'verse.txt'), 'original');
    await writeFile(path.join(root, 'extra.txt'), 'extra');
    assert.throws(() => run('verify'));
    await rm(path.join(root, 'extra.txt'));
    await rm(path.join(root, 'link'));
    assert.throws(() => run('verify'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});