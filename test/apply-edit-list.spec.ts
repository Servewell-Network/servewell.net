import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdits, locateId, parseEditList } from '../src/phasingScripts/canonical/applyEditList';
import { loadChapterRows, loadTables } from '../src/phasingScripts/canonical/upstreamMerge';

const repo = path.resolve(__dirname, '..');

function copyRuth() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edit-list-'));
  for (const name of ['chapters.tsv', 'lexicon.tsv', 'grammar.tsv']) fs.copyFileSync(path.join(repo, 'bible', name), path.join(dir, name));
  fs.mkdirSync(path.join(dir, 'text', '08-Rut'), { recursive: true });
  for (const kind of ['original', 'traditional']) fs.copyFileSync(path.join(repo, 'bible', 'text', '08-Rut', `Rut001.${kind}.tsv`), path.join(dir, 'text', '08-Rut', `Rut001.${kind}.tsv`));
  return dir;
}

const LIST = (rows: string[]) => ['id\tfield\tcurrent\tnew\tnote', ...rows].join('\n') + '\n';

describe('edit lists', () => {
  it('locates ids', () => {
    expect(locateId('Gen1:1.3')).toEqual({ chapterId: 'Gen1', kind: 'original' });
    expect(locateId('1Sa25:40.t12')).toEqual({ chapterId: '1Sa25', kind: 'traditional' });
    expect(locateId('Jhn1:1.01')).toEqual({ chapterId: 'Jhn1', kind: 'original' });
    expect(locateId('Gen1:1')).toBeUndefined();
  });

  it('applies matching edits, skips stale and invalid ones, and touches nothing else', () => {
    const dir = copyRuth();
    const before = fs.readFileSync(path.join(dir, 'text/08-Rut/Rut001.traditional.tsv'), 'utf8');
    const tables = loadTables(dir);
    const edits = parseEditList(LIST([
      'Rut1:1.t14\ttext\tfamine\tfamine!\ttest',
      'Rut1:1.14\tenglish\tHE WENT\tHE WALKED\t',
      'Rut1:1.t4\ttext\tWrong\tX\t',
      'Rut1:1.t4\tverse\tRut1:1\tX\t',
      'Rut1:1.999\tenglish\tA\tB\t',
    ]));
    const outcomes = applyEdits(tables, edits);
    expect(outcomes.map(outcome => outcome.status)).toEqual(['applied', 'applied', 'stale', 'invalid', 'invalid']);

    const traditional = loadChapterRows(loadTables(dir), '08-Rut/Rut001', 'traditional')!;
    expect(traditional.find(row => row.id === 'Rut1:1.t14')!.text).toBe('famine!');
    const original = loadChapterRows(loadTables(dir), '08-Rut/Rut001', 'original')!;
    expect(original.find(row => row.id === 'Rut1:1.14')!.english).toBe('HE WALKED');
    const after = fs.readFileSync(path.join(dir, 'text/08-Rut/Rut001.traditional.tsv'), 'utf8');
    const changed = before.split('\n').filter((line, index) => line !== after.split('\n')[index]);
    expect(changed).toHaveLength(1);

    // Re-applying is harmless.
    expect(applyEdits(loadTables(dir), edits.slice(0, 2)).map(outcome => outcome.status)).toEqual(['unchanged', 'unchanged']);
  });

  it('writes nothing on a dry run', () => {
    const dir = copyRuth();
    const before = fs.readFileSync(path.join(dir, 'text/08-Rut/Rut001.traditional.tsv'), 'utf8');
    applyEdits(loadTables(dir), parseEditList(LIST(['Rut1:1.t14\ttext\tfamine\tX\t'])), { dryRun: true });
    expect(fs.readFileSync(path.join(dir, 'text/08-Rut/Rut001.traditional.tsv'), 'utf8')).toBe(before);
  });
});
