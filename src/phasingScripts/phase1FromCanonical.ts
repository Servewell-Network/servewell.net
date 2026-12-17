// Phase 1 (default build): regenerate Phase 2 chapter JSON from the canonical Bible source in bible/.
// bible/ is the source of truth. STEP and BSB files are only read by the upstream-update tooling
// (p1a-2, p1b-2, npm run upstream:update), never by the normal build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalToPhase2 } from './canonical/canonicalToPhase2';

const here = path.dirname(fileURLToPath(import.meta.url));
const canonicalDir = path.join(here, '../../bible');
const phase2Dir = path.join(here, '../json-Phase2');

console.info('phase1FromCanonical: building json-Phase2 from bible/');
await fs.promises.rm(phase2Dir, { recursive: true, force: true });
await fs.promises.mkdir(phase2Dir, { recursive: true });
const result = canonicalToPhase2(canonicalDir, path.join(phase2Dir, 'docs'), { wordIds: true });
console.info(`Wrote ${result.chapters} chapter files to json-Phase2/docs`);
