// @vitest-environment node

import * as fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function readUtf8(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8');
}

function assertClearsBeforeAdding(source: string): void {
  const start = source.indexOf('function applyInterlinear()');
  expect(start).toBeGreaterThanOrEqual(0);
  const clear = source.indexOf('removeInterlinear()', start);
  const append = source.indexOf('wrap.appendChild(area)', start);
  // Re-apply paths (focus/pageshow/visibility return) must clear before append.
  expect(clear).toBeGreaterThanOrEqual(0);
  expect(append).toBeGreaterThan(clear);
}

describe('interlinear regressions', () => {
  const root = process.cwd();

  it('clears the colored areas before adding them, in the source and in the built app shell', () => {
    assertClearsBeforeAdding(readUtf8(path.join(root, 'src/phasingScripts/phase2To3/createInterlinearModules.ts')));
    assertClearsBeforeAdding(readUtf8(path.join(root, 'public/js/servewell-app-shell.js')));
  });
});
