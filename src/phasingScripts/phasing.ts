import { tsImport } from 'tsx/esm/api';
import { fileURLToPath } from 'url';
import path from 'path';
import { execSync } from 'child_process';

// - phase1FromCanonical builds json-Phase2 files from the canonical Bible source in bible/
//   (STEP/BSB ingestion via phase1aTo2/phase1bTo2 is now only used by the upstream-update tooling)
// - phase2To3 renders static chapter HTML pages
// - generateWordStudyJson generates per-word JSON files from Phase 2 data
// - generateSimilarWords writes the words that search suggests ("Try also")
// - generateWordStudyHtml renders per-word HTML pages
// - build:phase2to3-client bundles browser JS (servewell-app-shell.js, servewell-word-page.js)

async function runNeighborScripts() {
  const phase1FromCanonical = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './phase1FromCanonical.ts');
  const phase2To3 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './phase2To3.ts');
  const generateWordStudyJson = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './generateWordStudyJson.ts');
  const generateSimilarWords = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './generateSimilarWords.ts');
  const generateWordStudyHtml = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './generateWordStudyHtml.ts');
  try {
    await tsImport(phase1FromCanonical, import.meta.url);
    await tsImport(generateWordStudyJson, import.meta.url);
    await tsImport(generateSimilarWords, import.meta.url);
    await tsImport(phase2To3, import.meta.url);
    await tsImport(generateWordStudyHtml, import.meta.url);
    console.info('Building browser JS bundles...');
    execSync('npm run build:phase2to3-client', { stdio: 'inherit' });
  } catch (err) {
    console.error('Neighbor script failed:', err);
    process.exitCode = 1; // let callers such as scripts/pre-deploy.mjs stop on failure
  }
}

await runNeighborScripts();
