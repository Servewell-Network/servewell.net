import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readFile, readdir, readlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

async function checksum(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function inventory(root) {
  const entries = [];
  async function visit(relative) {
    const absolute = path.join(root, relative);
    const info = await lstat(absolute);
    if (info.isDirectory()) {
      for (const name of (await readdir(absolute)).sort()) await visit(path.join(relative, name));
    } else if (info.isFile()) {
      entries.push({ path: relative.split(path.sep).join('/'), type: 'file', size: info.size, sha256: await checksum(absolute) });
    } else if (info.isSymbolicLink()) {
      entries.push({ path: relative.split(path.sep).join('/'), type: 'symlink', target: await readlink(absolute) });
    } else {
      throw new Error(`Unsupported filesystem entry: ${absolute}`);
    }
  }
  await visit('');
  return entries;
}

const [mode, rootArgument, manifestArgument] = process.argv.slice(2);
if (!['create', 'verify'].includes(mode) || !rootArgument || !manifestArgument) {
  console.error('Usage: node scripts/bible-baseline-manifest.mjs <create|verify> <snapshot-directory> <manifest-outside-snapshot>');
  process.exitCode = 2;
} else {
  try {
    const root = path.resolve(rootArgument);
    const manifestPath = path.resolve(manifestArgument);
    const relativeManifest = path.relative(root, manifestPath);
    if (!relativeManifest || (!relativeManifest.startsWith('..' + path.sep) && relativeManifest !== '..' && !path.isAbsolute(relativeManifest))) {
      throw new Error('Manifest must be outside the snapshot directory.');
    }
    const entries = await inventory(root);
    if (mode === 'create') {
      await writeFile(manifestPath, JSON.stringify({ version: 1, algorithm: 'sha256', entries }, null, 2) + '\n', { flag: 'wx' });
      console.log(`Recorded ${entries.length} entries in ${manifestPath}`);
    } else {
      const expected = JSON.parse(await readFile(manifestPath, 'utf8'));
      if (expected.version !== 1 || expected.algorithm !== 'sha256' || !Array.isArray(expected.entries)) throw new Error('Unsupported or invalid manifest.');
      const before = new Map(expected.entries.map(entry => [entry.path, JSON.stringify(entry)]));
      const after = new Map(entries.map(entry => [entry.path, JSON.stringify(entry)]));
      const differences = [...new Set([...before.keys(), ...after.keys()])].filter(key => before.get(key) !== after.get(key));
      if (differences.length) throw new Error(`${differences.length} changed, missing, or added entries:\n${differences.slice(0, 30).join('\n')}`);
      console.log(`Verified ${entries.length} entries against ${manifestPath}`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}