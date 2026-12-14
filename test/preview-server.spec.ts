// @vitest-environment node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { stopPreviewServer } from '../scripts/preview-server.mjs';

describe('preview server cleanup', () => {
  it.skipIf(process.platform === 'win32')('stops the entire preview process group', async () => {
    const child = spawn(process.execPath, ['-e', `
      const { spawn } = require('node:child_process');
      const descendant = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      console.log(descendant.pid);
      setInterval(() => {}, 1000);
    `], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      const [output] = await once(child.stdout, 'data');
      const descendantPid = Number(output.toString().trim());
      expect(descendantPid).toBeGreaterThan(0);
      await stopPreviewServer(child);
      expect(() => process.kill(descendantPid, 0)).toThrow();
    } finally {
      try { process.kill(-child.pid!, 'SIGKILL'); } catch {}
    }
  }, 15000);

  it.skipIf(process.platform === 'win32')('stops descendants after their wrapper has exited', async () => {
    const child = spawn(process.execPath, ['-e', `
      const { spawn } = require('node:child_process');
      const descendant = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      descendant.unref();
      console.log(descendant.pid);
    `], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
    const closed = once(child, 'close');
    try {
      const [output] = await once(child.stdout, 'data');
      const descendantPid = Number(output.toString().trim());
      await closed;
      expect(descendantPid).toBeGreaterThan(0);
      await stopPreviewServer(child);
      expect(() => process.kill(descendantPid, 0)).toThrow();
    } finally {
      try { process.kill(-child.pid!, 'SIGKILL'); } catch {}
    }
  }, 15000);
});