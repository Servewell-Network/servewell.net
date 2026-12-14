import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

async function chapterPaths(root) {
  const paths = [];
  for (const book of (await readdir(root, { withFileTypes: true })).sort((left, right) => left.name.localeCompare(right.name))) {
    if (!book.isDirectory()) continue;
    for (const file of (await readdir(path.join(root, book.name))).sort()) {
      if (file.endsWith('.json')) paths.push(`${book.name}/${file}`);
    }
  }
  return paths;
}

function compareValue(before, after, location, changes) {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
    const identityField = ['SnippetId', 'MorphemeId'].find(field => before.length > 0 && before.every(item => item && typeof item === 'object' && typeof item[field] === 'string') && after.every(item => item && typeof item === 'object' && typeof item[field] === 'string'));
    if (identityField && before.some((item, index) => item[identityField] !== after[index][identityField])) {
      changes.push({ location, reason: `changed ${identityField} sequence`, before, after });
      return;
    }
    for (let index = 0; index < before.length; index += 1) compareValue(before[index], after[index], `${location}[${index}]`, changes);
  } else if (before && after && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after)) {
    for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) compareValue(before[key], after[key], location ? `${location}.${key}` : key, changes);
  } else {
    changes.push({ location, before: before === undefined ? { missing: true } : before, after: after === undefined ? { missing: true } : after });
  }
}

export async function compareChapters(beforeRoot, afterRoot) {
  const beforePaths = new Set(await chapterPaths(beforeRoot));
  const afterPaths = new Set(await chapterPaths(afterRoot));
  const chapters = [];
  for (const relative of [...new Set([...beforePaths, ...afterPaths])].sort()) {
    if (!beforePaths.has(relative) || !afterPaths.has(relative)) {
      chapters.push({ path: relative, status: beforePaths.has(relative) ? 'removed' : 'added' });
      continue;
    }
    const [beforeText, afterText] = await Promise.all([readFile(path.join(beforeRoot, relative), 'utf8'), readFile(path.join(afterRoot, relative), 'utf8')]);
    if (beforeText === afterText) continue;
    const before = JSON.parse(beforeText);
    const after = JSON.parse(afterText);
    const changes = [];
    compareValue(before, after, '', changes);
    for (const change of changes) {
      const match = /^SnippetsAndExplanations\[(\d+)\]/.exec(change.location);
      if (match) {
        const index = Number(match[1]);
        change.snippetIdBefore = before.SnippetsAndExplanations?.[index]?.SnippetId ?? null;
        change.snippetIdAfter = after.SnippetsAndExplanations?.[index]?.SnippetId ?? null;
      }
    }
    if (changes.length) chapters.push({ path: relative, chapterIdBefore: before.ChapterId, chapterIdAfter: after.ChapterId, changes });
  }
  return { version: 1, note: 'Array indices identify locations only, not stable identities; changed-length arrays are shown as whole values for review.', chapters };
}

if (process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href) {
  const [before, after, output] = process.argv.slice(2);
  if (!before || !after || !output) {
    console.error('Usage: node scripts/compare-bible-baselines.mjs <before-docs> <after-docs> <new-report.json>');
    process.exitCode = 2;
  } else {
    try {
      const report = await compareChapters(path.resolve(before), path.resolve(after));
      await writeFile(path.resolve(output), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
      console.log(`${report.chapters.length} changed, added, or removed chapters; report: ${path.resolve(output)}`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}