// Quarterly upstream update: download the latest STEPBible-Data files, BSB and MSB tables, and UBS dictionaries, compare them with the
// last import (bible/upstream/last-import.json), and merge upstream changes into bible/ as described in
// upstreamMerge.ts. Writes a Markdown report and, when needed, a review file for anything that needs a decision.
//
// Usage: npm run upstream:update -- [--dry-run] [--force] [--from-dir <dir>] [--work-dir <dir>] [--report <file>]
//   --dry-run   merge into a copy of bible/ in the work directory; the repository is not modified
//   --force     run the merge even when upstream files are unchanged
//   --from-dir  use already-downloaded files (the ten STEP file names plus bsb_tables.tsv
//               and msb_nt_tables.tsv, ubs-hebrew.json, and ubs-greek.json) instead of downloading
// Exit code 0 means the update ran (with or without changes); 1 means it failed. In GitHub Actions it also
// writes `changed`, `report`, and `review_items` to $GITHUB_OUTPUT.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateDefinitions } from './importDefinitions';
import { importToCanonical } from './importToCanonical';
import { MSB_TABLE, compareWithMsb, describeRows, loadMajority, mergeMajority, saveMajority, versesInOrder } from './majorityText';
import { AppliedChange, ReviewItem, appendRetired, loadTables, mergeUpstream, readIdMap, readRetired, writeIdMap } from './upstreamMerge';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stepDir = path.join(repoRoot, 'src/step-Phase1a');
const bsbPath = path.join(repoRoot, 'src/phasingScripts/phase1To2/bsb_tables.tsv');
const msbPath = path.join(repoRoot, MSB_TABLE);
const bibleDir = path.join(repoRoot, 'bible');
const upstreamDir = path.join(bibleDir, 'upstream');
const lastImportPath = path.join(upstreamDir, 'last-import.json');
const STEP_REPO = 'STEPBible/STEPBible-Data';
const BSB_URL = 'https://bereanbible.com/bsb_tables.tsv';
const BSB_NAME = 'bsb_tables.tsv';
const MSB_URL = 'https://majoritybible.com/msb_nt_tables.tsv';
const MSB_NAME = 'msb_nt_tables.tsv';
const UBS_REPO = 'ubsicap/ubs-open-license';
// Their file names carry the version, e.g. dictionaries/hebrew/JSON/UBSHebrewDic-v0.9.4-en.JSON.
const UBS_FILES = {
  'ubs-hebrew.json': /^dictionaries\/hebrew\/JSON\/UBSHebrewDic-v[\d.]+-en\.json$/i,
  'ubs-greek.json': /^dictionaries\/greek\/JSON\/UBSGreekNTDic-v[\d.]+-en\.json$/i,
};
const UBS_NAMES = Object.keys(UBS_FILES) as (keyof typeof UBS_FILES)[];

interface LastImport {
  note: string;
  step: { repository: string; commit: string; commitDate: string; files: Record<string, string> };
  bsb: { url: string; fetched: string; sha256: string };
  msb: { url: string; fetched: string; sha256: string };
  ubs: { repository: string; fetched: string; files: Record<string, string> };
  imported: string;
}

const sha256 = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const today = () => new Date().toISOString().slice(0, 10);

function parseArgs(argv: string[]) {
  const value = (flag: string) => { const index = argv.indexOf(flag); return index >= 0 ? argv[index + 1] : undefined; };
  return {
    dryRun: argv.includes('--dry-run'),
    force: argv.includes('--force'),
    fromDir: value('--from-dir'),
    workDir: value('--work-dir') ?? fs.mkdtempSync(path.join(os.tmpdir(), 'servewell-upstream-')),
    report: value('--report'),
  };
}

async function fetchOk(url: string): Promise<Response> {
  const headers: Record<string, string> = { 'User-Agent': 'servewell-upstream-update' };
  if (process.env.GITHUB_TOKEN && url.startsWith('https://api.github.com/')) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  return response;
}

/** Downloads the ten STEP files used by the pipeline (skipping "Older Formats/"), the BSB and MSB tables, and the UBS dictionaries. */
async function download(targetDir: string, stepFileNames: string[]) {
  fs.mkdirSync(targetDir, { recursive: true });
  const commit = await (await fetchOk(`https://api.github.com/repos/${STEP_REPO}/commits/master`)).json() as { sha: string; commit: { committer: { date: string } } };
  const tree = await (await fetchOk(`https://api.github.com/repos/${STEP_REPO}/git/trees/${commit.sha}?recursive=1`)).json() as { tree: { path: string; type: string }[]; truncated: boolean };
  if (tree.truncated) throw new Error('STEP repository listing was truncated; cannot locate files reliably');
  for (const name of stepFileNames) {
    const matches = tree.tree.filter(entry => entry.type === 'blob' && path.posix.basename(entry.path) === name && !entry.path.startsWith('Older Formats/'));
    if (matches.length !== 1) throw new Error(`Expected exactly one upstream file named "${name}", found ${matches.length}. STEP may have renamed or moved it; update the pipeline.`);
    const url = `https://raw.githubusercontent.com/${STEP_REPO}/${commit.sha}/${matches[0].path.split('/').map(encodeURIComponent).join('/')}`;
    fs.writeFileSync(path.join(targetDir, name), Buffer.from(await (await fetchOk(url)).arrayBuffer()));
  }
  fs.writeFileSync(path.join(targetDir, BSB_NAME), Buffer.from(await (await fetchOk(BSB_URL)).arrayBuffer()));
  const bsbSize = fs.statSync(path.join(targetDir, BSB_NAME)).size;
  if (bsbSize < 10_000_000) throw new Error(`Downloaded BSB tables are only ${bsbSize} bytes; expected a full table`);
  fs.writeFileSync(path.join(targetDir, MSB_NAME), Buffer.from(await (await fetchOk(MSB_URL)).arrayBuffer()));
  const msbSize = fs.statSync(path.join(targetDir, MSB_NAME)).size;
  if (msbSize < 5_000_000) throw new Error(`Downloaded MSB tables are only ${msbSize} bytes; expected a full table`);
  const ubs = await (await fetchOk(`https://api.github.com/repos/${UBS_REPO}/git/trees/HEAD?recursive=1`)).json() as { sha: string; tree: { path: string; type: string }[]; truncated: boolean };
  if (ubs.truncated) throw new Error('UBS repository listing was truncated; cannot locate files reliably');
  for (const name of UBS_NAMES) {
    const matches = ubs.tree.filter(entry => entry.type === 'blob' && UBS_FILES[name].test(entry.path));
    if (matches.length !== 1) throw new Error(`Expected exactly one UBS dictionary for ${name}, found ${matches.length}. UBS may have renamed or moved it; update the pipeline.`);
    const url = `https://raw.githubusercontent.com/${UBS_REPO}/HEAD/${matches[0].path.split('/').map(encodeURIComponent).join('/')}`;
    fs.writeFileSync(path.join(targetDir, name), Buffer.from(await (await fetchOk(url)).arrayBuffer()));
  }
  return { commit: commit.sha, commitDate: commit.commit.committer.date };
}

function run(command: string, args: string[], cwd: string, logFile: string) {
  try {
    const output = execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024, env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=8192' } });
    fs.appendFileSync(logFile, output);
    return output;
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; message: string };
    fs.appendFileSync(logFile, `${failure.stdout ?? ''}${failure.stderr ?? ''}`);
    throw new Error(`${command} ${args.join(' ')} failed in ${cwd}; see ${logFile}`);
  }
}

/** Runs STEP/BSB ingestion (p1a-2 + p1b-2) in the worktree on the given inputs and imports the result. */
function buildCanonicalFrom(worktree: string, inputs: { stepFiles: Record<string, string>; bsb: string }, outDir: string, logFile: string): string[] {
  for (const [name, file] of Object.entries(inputs.stepFiles)) fs.copyFileSync(file, path.join(worktree, 'src/step-Phase1a', name));
  fs.copyFileSync(inputs.bsb, path.join(worktree, 'src/phasingScripts/phase1To2/bsb_tables.tsv'));
  const output = run('npm', ['run', 'p1a-2'], worktree, logFile) + run('npm', ['run', 'p1b-2'], worktree, logFile);
  importToCanonical(path.join(worktree, 'src/json-Phase2/docs'), outDir);
  return output.split('\n').filter(line => /Unused BSB supplement keys|Root gloss correction|^Warning/i.test(line)).map(line => line.replace(/^\.+/, '').slice(0, 500));
}

function summarize(applied: AppliedChange[], review: ReviewItem[]) {
  const count = <T,>(items: T[], key: (item: T) => string) => items.reduce((acc, item) => acc.set(key(item), (acc.get(key(item)) ?? 0) + 1), new Map<string, number>());
  const appliedByKind = count(applied, change => (change.category === 'field' ? `${change.file} ${change.column}` : change.category === 'definition' ? `definition ${change.column}` : change.category));
  const reviewByKind = count(review, item => item.category);
  return { appliedByKind, reviewByKind };
}

const fmt = (value: string | null | undefined) => (value === null || value === undefined ? '∅' : `\`${value.length > 80 ? value.slice(0, 77) + '…' : value}\``.replace(/\|/g, '\\|'));

function writeReport(file: string, data: {
  status: string; last: LastImport; stepCommit?: string; stepDate?: string; changedFiles: string[]; applied: AppliedChange[]; review: ReviewItem[];
  retired: number; warnings: string[]; validation: string[]; reviewFile?: string; dryRun: boolean; changedChapters?: number;
}) {
  const { appliedByKind, reviewByKind } = summarize(data.applied, data.review);
  const lines = [
    `# Bible upstream update ${today()}`, '',
    `**Status:** ${data.status}${data.dryRun ? ' (dry run: repository not modified)' : ''}`, '',
    `- STEP: last imported \`${data.last.step.commit.slice(0, 8)}\` (${data.last.step.commitDate.slice(0, 10)})${data.stepCommit ? `; latest \`${data.stepCommit.slice(0, 8)}\` (${data.stepDate?.slice(0, 10)})` : ''}`,
    `- Changed upstream files: ${data.changedFiles.length ? data.changedFiles.map(name => name.split(' - ')[0]).join(', ') : 'none'}`,
  ];
  if (data.applied.length || data.review.length || data.changedFiles.length) {
    lines.push(`- Applied automatically: **${data.applied.length}** changes in ${data.changedChapters ?? 0} chapters; IDs retired: ${data.retired}`,
      `- Needs review: **${data.review.length}** item(s)${data.reviewFile ? ` in \`${path.relative(repoRoot, data.reviewFile)}\`` : ''}`, '');
    if (appliedByKind.size) lines.push('## Applied automatically', '', '| Kind | Count |', '|---|---|', ...[...appliedByKind].map(([kind, n]) => `| ${kind} | ${n} |`), '');
    if (reviewByKind.size) lines.push('## Needs review', '', '| Category | Count |', '|---|---|', ...[...reviewByKind].map(([kind, n]) => `| ${kind} | ${n} |`), '',
      'Review instructions: `bible/upstream/REVIEWING.md`. In short: set each item\'s `decision` to `accept`, `reject`, or `edit` (with `value`), then run `npm run upstream:apply-review -- <review file>`.', '');
    if (data.review.length) {
      lines.push('### Review items (first 100)', '', '| Item | Base | Upstream now | Ours |', '|---|---|---|---|');
      for (const item of data.review.slice(0, 100)) lines.push(`| ${item.category}: ${item.rowId ?? item.verse ?? item.chapter}${item.column ? ` ${item.column}` : ''} | ${fmt(item.base)} | ${fmt(item.theirs)} | ${fmt(item.ours)} |`);
      lines.push('');
    }
    if (data.applied.length) {
      lines.push('### Automatic changes (first 150)', '', '| Where | Field | From | To |', '|---|---|---|---|');
      for (const change of data.applied.slice(0, 150)) lines.push(`| ${change.rowId ?? change.verse ?? change.chapter} | ${change.column ?? change.category} | ${fmt(change.from)} | ${fmt(change.to)} |`);
      lines.push('');
    }
  }
  if (data.warnings.length) lines.push('## Pipeline warnings', '', ...data.warnings.map(line => `- ${line}`), '');
  if (data.validation.length) lines.push('## Validation', '', ...data.validation.map(line => `- ${line}`), '');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n'));
}

function setOutput(values: Record<string, string>) {
  if (!process.env.GITHUB_OUTPUT) return;
  fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(''));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const last = JSON.parse(fs.readFileSync(lastImportPath, 'utf8')) as LastImport;
  const stepNames = Object.keys(last.step.files).sort();
  const reportFile = path.resolve(args.report ?? (args.dryRun ? path.join(args.workDir, 'report.md') : path.join(upstreamDir, 'reports', `${today()}.md`)));
  const logFile = path.join(args.workDir, 'pipeline.log');
  console.log(`Work directory: ${args.workDir}`);

  const downloadDir = args.fromDir ? path.resolve(args.fromDir) : path.join(args.workDir, 'download');
  const meta = args.fromDir ? { commit: process.env.STEP_COMMIT ?? 'local-files', commitDate: today() } : await download(downloadDir, stepNames);
  const changedFiles = [...stepNames.filter(name => sha256(path.join(downloadDir, name)) !== last.step.files[name]),
    ...(sha256(path.join(downloadDir, BSB_NAME)) !== last.bsb.sha256 ? [BSB_NAME] : []),
    ...(sha256(path.join(downloadDir, MSB_NAME)) !== last.msb.sha256 ? [MSB_NAME] : []),
    ...UBS_NAMES.filter(name => sha256(path.join(downloadDir, name)) !== last.ubs.files[name])];

  if (!changedFiles.length && !args.force) {
    writeReport(reportFile, { status: 'No upstream changes since the last import.', last, stepCommit: meta.commit, stepDate: meta.commitDate, changedFiles, applied: [], review: [], retired: 0, warnings: [], validation: [], dryRun: args.dryRun });
    setOutput({ changed: 'false', report: reportFile, review_items: '0' });
    console.log(`No upstream changes. Report: ${reportFile}`);
    return;
  }

  // Isolated worktree at HEAD: base = last-imported inputs (as committed), theirs = downloaded inputs.
  const worktree = path.join(args.workDir, 'worktree');
  execFileSync('git', ['worktree', 'add', '--detach', worktree, 'HEAD'], { cwd: repoRoot, stdio: 'ignore' });
  fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(worktree, 'node_modules'));
  let warnings: string[] = [];
  try {
    const lastInputs = { stepFiles: Object.fromEntries(stepNames.map(name => [name, path.join(stepDir, name)])), bsb: bsbPath };
    // Copy the committed inputs first so the worktree is unaffected by later changes to the repository.
    const lastCopyDir = path.join(args.workDir, 'last-import');
    fs.mkdirSync(lastCopyDir, { recursive: true });
    for (const [name, file] of Object.entries(lastInputs.stepFiles)) fs.copyFileSync(file, path.join(lastCopyDir, name));
    fs.copyFileSync(bsbPath, path.join(lastCopyDir, BSB_NAME));
    const fromDir = (dir: string) => ({ stepFiles: Object.fromEntries(stepNames.map(name => [name, path.join(dir, name)])), bsb: path.join(dir, BSB_NAME) });

    console.log('Building canonical data from the last-imported upstream files…');
    const baseDir = path.join(args.workDir, 'base');
    buildCanonicalFrom(worktree, fromDir(lastCopyDir), baseDir, logFile);
    console.log('Building canonical data from the new upstream files…');
    const theirsDir = path.join(args.workDir, 'theirs');
    warnings = buildCanonicalFrom(worktree, fromDir(downloadDir), theirsDir, logFile);

    const oursDir = args.dryRun ? path.join(args.workDir, 'ours') : bibleDir;
    if (args.dryRun) fs.cpSync(bibleDir, oursDir, { recursive: true });
    console.log('Merging…');
    const majorityBase = compareWithMsb(oursDir, msbPath); // our text before the merge, and the MSB as last imported
    const result = mergeUpstream({
      base: loadTables(baseDir), theirs: loadTables(theirsDir), ours: loadTables(oursDir),
      idMap: readIdMap(path.join(upstreamDir, 'id-map.tsv')),
      retiredIds: new Set(readRetired(path.join(upstreamDir, 'retired-ids.tsv')).map(row => row.id)),
    });

    // The Majority text follows the new MSB and the merged text, except in verses we edited.
    const majority = mergeMajority(majorityBase, compareWithMsb(oursDir, path.join(downloadDir, MSB_NAME)), loadMajority(oursDir), versesInOrder(oursDir),
      new Set(readRetired(path.join(upstreamDir, 'retired-ids.tsv')).map(row => row.id)));
    saveMajority(oursDir, majority.rows);
    const chapterOf = (verse: string) => verse.split(':')[0];
    result.applied.push(...majority.applied.map(change => ({ category: 'majority' as const, chapter: chapterOf(change.verse), ...change })));
    result.review.push(...majority.review.map(item => ({ id: `majority:${item.verse}`, category: 'majority' as const, chapter: chapterOf(item.verse), ...item,
      ours: describeRows(item.currentRows), theirs: describeRows(item.proposedRows), decision: 'pending' as const })));
    result.retired.push(...majority.retired.map(id => ({ id, reason: 'removed or replaced upstream (majority)' })));

    // Word definitions follow the new UBS dictionaries, except in cells we edited.
    const definitions = updateDefinitions({ bibleDir: oursDir, stepDir: downloadDir, hebrewFile: path.join(downloadDir, 'ubs-hebrew.json'), greekFile: path.join(downloadDir, 'ubs-greek.json') });
    result.applied.push(...definitions.applied);
    result.review.push(...definitions.review);

    const oursUpstream = path.join(oursDir, 'upstream');
    writeIdMap(path.join(oursUpstream, 'id-map.tsv'), result.idMap);
    appendRetired(path.join(oursUpstream, 'retired-ids.tsv'), result.retired, today());
    let reviewFile: string | undefined;
    if (result.review.length) {
      reviewFile = path.join(oursUpstream, 'review', `${today()}.json`);
      fs.mkdirSync(path.dirname(reviewFile), { recursive: true });
      fs.writeFileSync(reviewFile, JSON.stringify({ created: today(), stepCommit: meta.commit, items: result.review }, null, 2) + '\n');
    }
    const next: LastImport = {
      ...last,
      step: { ...last.step, commit: meta.commit, commitDate: meta.commitDate, files: Object.fromEntries(stepNames.map(name => [name, sha256(path.join(downloadDir, name))])) },
      bsb: { ...last.bsb, fetched: today(), sha256: sha256(path.join(downloadDir, BSB_NAME)) },
      msb: { ...last.msb, fetched: today(), sha256: sha256(path.join(downloadDir, MSB_NAME)) },
      ubs: { ...last.ubs, fetched: today(), files: Object.fromEntries(UBS_NAMES.map(name => [name, sha256(path.join(downloadDir, name))])) },
      imported: today(),
    };
    fs.writeFileSync(path.join(oursUpstream, 'last-import.json'), JSON.stringify(next, null, 2) + '\n');

    const validation: string[] = [];
    if (!args.dryRun) {
      for (const name of stepNames) fs.copyFileSync(path.join(downloadDir, name), path.join(stepDir, name));
      fs.copyFileSync(path.join(downloadDir, BSB_NAME), bsbPath);
      fs.copyFileSync(path.join(downloadDir, MSB_NAME), msbPath);
      for (const script of ['p1-canonical', 'test:phasing']) {
        try { run('npm', ['run', script], repoRoot, logFile); validation.push(`\`npm run ${script}\`: passed`); }
        catch { validation.push(`\`npm run ${script}\`: **failed** (see the workflow log)`); }
      }
    }
    const failed = validation.some(line => line.includes('failed'));
    writeReport(reportFile, {
      status: failed ? 'Merged, but validation failed. Do not merge the pull request until fixed.' : result.review.length ? 'Upstream changes merged; some need review.' : 'Upstream changes merged; nothing needs review.',
      last, stepCommit: meta.commit, stepDate: meta.commitDate, changedFiles, applied: result.applied, review: result.review, retired: result.retired.length,
      warnings, validation, reviewFile, dryRun: args.dryRun, changedChapters: result.changedChapters,
    });
    setOutput({ changed: 'true', report: reportFile, review_items: String(result.review.length) });
    console.log(`Applied ${result.applied.length} changes; ${result.review.length} review item(s). Report: ${reportFile}`);
    if (failed) process.exitCode = 1;
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', worktree], { cwd: repoRoot, stdio: 'ignore' });
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  setOutput({ changed: 'error' });
  process.exitCode = 1;
});
