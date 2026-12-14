import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareChapters } from '../scripts/compare-bible-baselines.mjs';

test('reports chapter field, segmentation, additions and removals without changing inputs', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bible-compare-test-'));
  const before = path.join(directory, 'before');
  const after = path.join(directory, 'after');
  try {
    await mkdir(path.join(before, 'Gen'), { recursive: true });
    await mkdir(path.join(after, 'Gen'), { recursive: true });
    await writeFile(path.join(before, 'Gen', '1.json'), JSON.stringify({ ChapterId: 'Gen1', verses: [{ id: 'Gen1:1', words: ['a'] }] }));
    await writeFile(path.join(after, 'Gen', '1.json'), JSON.stringify({ ChapterId: 'Gen1', verses: [{ id: 'Gen1:1', words: ['b', 'c'] }] }));
    await writeFile(path.join(before, 'Gen', '2.json'), '{}');
    await writeFile(path.join(after, 'Gen', '3.json'), '{}');
    const report = await compareChapters(before, after);
    assert.deepEqual(report.chapters.map(chapter => chapter.path), ['Gen/1.json', 'Gen/2.json', 'Gen/3.json']);
    assert.deepEqual(report.chapters[0].changes[0], { location: 'verses[0].words', before: ['a'], after: ['b', 'c'] });
    assert.equal(report.chapters[1].status, 'removed');
    assert.equal(report.chapters[2].status, 'added');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('flags reordered morphemes rather than attributing changes by position', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'bible-compare-order-'));
  const before = path.join(directory, 'before', 'Gen');
  const after = path.join(directory, 'after', 'Gen');
  try {
    await mkdir(before, { recursive: true });
    await mkdir(after, { recursive: true });
    const verse = morphemes => ({ ChapterId: 'Gen1', SnippetsAndExplanations: [{ SnippetId: 'Gen1:1', OriginalMorphemes: morphemes }] });
    const first = { MorphemeId: 'Gen1:1.1', value: 'a' };
    const second = { MorphemeId: 'Gen1:1.2', value: 'b' };
    await writeFile(path.join(before, '1.json'), JSON.stringify(verse([first, second])));
    await writeFile(path.join(after, '1.json'), JSON.stringify(verse([second, first])));
    const report = await compareChapters(path.dirname(before), path.dirname(after));
    assert.equal(report.chapters[0].changes[0].reason, 'changed MorphemeId sequence');
    assert.equal(report.chapters[0].changes[0].snippetIdBefore, 'Gen1:1');
    assert.equal(report.chapters[0].changes[0].snippetIdAfter, 'Gen1:1');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});