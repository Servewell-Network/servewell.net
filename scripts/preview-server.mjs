import { execFile, spawn } from 'node:child_process';

export function startPreviewServer(port) {
  return spawn('npx', ['wrangler', 'dev', '--port', String(port)], {
    stdio: ['ignore', 'inherit', 'inherit'],
    shell: process.platform === 'win32',
    detached: process.platform !== 'win32'
  });
}

export async function stopPreviewServer(child) {
  if (!child.pid) return;

  if (process.platform === 'win32') {
    if (child.exitCode !== null || child.signalCode !== null) return;
    await new Promise((resolve, reject) => {
      execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], (error) => {
        if (error && child.exitCode === null && child.signalCode === null) reject(error);
        else resolve();
      });
    });
    return;
  }

  const groupId = -child.pid;
  function signalGroup(signal) {
    try {
      process.kill(groupId, signal);
      return true;
    } catch (error) {
      if (error.code === 'ESRCH') return false;
      throw error;
    }
  }

  if (!signalGroup('SIGINT')) return;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 100));
    if (!signalGroup(0)) return;
  }
  signalGroup('SIGKILL');
  for (let attempt = 0; attempt < 50; attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 100));
    if (!signalGroup(0)) return;
  }
  throw new Error('Visual preview server did not stop.');
}