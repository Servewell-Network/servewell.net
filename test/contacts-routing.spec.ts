// @vitest-environment node

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ts from 'typescript';
import { unstable_dev } from 'wrangler';

describe('Contacts asset routing baseline', () => {
  let temporaryDirectory: string;
  let baselineWorker: Awaited<ReturnType<typeof unstable_dev>>;
  let candidateWorker: Awaited<ReturnType<typeof unstable_dev>>;
  let routingRules: unknown;
  let aboutHtml: string;

  beforeAll(async () => {
    temporaryDirectory = await mkdtemp(path.join(tmpdir(), 'servewell-routing-'));
    const assetsDirectory = path.join(temporaryDirectory, 'public');
    await mkdir(assetsDirectory, { recursive: true });
    aboutHtml = await readFile(path.resolve('public/about.html'), 'utf8');
    await writeFile(path.join(assetsDirectory, 'about.html'), aboutHtml);
    await mkdir(path.join(assetsDirectory, 'my', 'contacts'), { recursive: true });
    await writeFile(path.join(assetsDirectory, 'my', 'contacts', 'index.html'), 'SYNTHETIC PRIVATE ASSET');
    await mkdir(path.join(assetsDirectory, '-', 'Test'), { recursive: true });
    await writeFile(path.join(assetsDirectory, '-', 'Test', '1.html'), 'Synthetic public chapter');
    await mkdir(path.join(assetsDirectory, 'js'), { recursive: true });
    await writeFile(path.join(assetsDirectory, 'js', 'routing-test.js'), 'export const routingTest = true;');

    const configText = await readFile(path.resolve('wrangler.jsonc'), 'utf8');
    const parsed = ts.parseConfigFileTextToJson('wrangler.jsonc', configText);
    if (parsed.error) throw new Error(ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n'));
    const config = parsed.config;
    routingRules = config.assets.run_worker_first;
    config.assets.directory = assetsDirectory;
    const baselineConfigPath = path.join(temporaryDirectory, 'wrangler-baseline.json');
    const candidateConfigPath = path.join(temporaryDirectory, 'wrangler-candidate.json');
    const wrapperPath = path.join(temporaryDirectory, 'worker.ts');
    const baselineConfig = structuredClone(config);
    delete baselineConfig.assets.run_worker_first;
    await writeFile(baselineConfigPath, JSON.stringify(baselineConfig));
    await writeFile(candidateConfigPath, JSON.stringify(config));
    await writeFile(wrapperPath, `import worker from ${JSON.stringify(path.resolve('src/index.ts'))};
export default {
  async fetch(request, env, ctx) {
    const response = await worker.fetch(request, env, ctx);
    const headers = new Headers(response.headers);
    headers.set('X-Test-Worker-Invoked', '1');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};\n`);
    const options = {
      ip: '127.0.0.1',
      port: 0,
      local: true,
      persist: false,
      logLevel: 'error' as const,
      experimental: { disableExperimentalWarning: true, disableDevRegistry: true }
    };
    baselineWorker = await unstable_dev(wrapperPath, { ...options, config: baselineConfigPath });
    candidateWorker = await unstable_dev(wrapperPath, { ...options, config: candidateConfigPath });
  }, 60_000);

  afterAll(async () => {
    if (candidateWorker) await candidateWorker.stop();
    if (baselineWorker) await baselineWorker.stop();
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
  });

  it('serves a public asset without invoking the Worker and marks dynamic requests', async () => {
    const baseUrl = `http://127.0.0.1:${baselineWorker.port}`;
    const asset = await fetch(`${baseUrl}/about`, { redirect: 'manual' });
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe(aboutHtml);
    expect(asset.headers.get('X-Test-Worker-Invoked')).toBeNull();

    for (const [pathname, content] of [
      ['/-/Test/1', 'Synthetic public chapter'],
      ['/js/routing-test.js', 'export const routingTest = true;']
    ]) {
      const response = await fetch(`${baseUrl}${pathname}`, { redirect: 'manual' });
      expect(response.status, pathname).toBe(200);
      expect(await response.text(), pathname).toBe(content);
      expect(response.headers.get('X-Test-Worker-Invoked'), pathname).toBeNull();
    }

    const dynamic = await fetch(`${baseUrl}/api/auth/me`, { redirect: 'manual' });
    expect(dynamic.headers.get('X-Test-Worker-Invoked')).toBe('1');
  }, 30_000);

  it('demonstrates that an existing private-path asset bypasses the Worker before routing changes', async () => {
    const baselineUrl = `http://127.0.0.1:${baselineWorker.port}`;
    const response = await fetch(`${baselineUrl}/my/contacts/`, { redirect: 'manual' });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('SYNTHETIC PRIVATE ASSET');
    expect(response.headers.get('X-Test-Worker-Invoked')).toBeNull();
  }, 30_000);

  it('preserves public asset delivery while protecting the private namespace', async () => {
    expect(routingRules).toEqual(['/my', '/my/*']);
    const baseline = `http://127.0.0.1:${baselineWorker.port}`;
    const candidate = `http://127.0.0.1:${candidateWorker.port}`;
    for (const pathname of ['/about', '/-/Test/1', '/js/routing-test.js']) {
      const before = await fetch(`${baseline}${pathname}`, { redirect: 'manual' });
      const after = await fetch(`${candidate}${pathname}`, { redirect: 'manual' });
      expect(after.status, pathname).toBe(before.status);
      expect(await after.text(), pathname).toBe(await before.text());
      expect(after.headers.get('X-Test-Worker-Invoked'), pathname).toBeNull();
    }
    const dynamic = await fetch(`${candidate}/api/auth/me`);
    expect(dynamic.headers.get('X-Test-Worker-Invoked')).toBe('1');
    const root = await fetch(`${candidate}/my`, { redirect: 'manual' });
    expect(root.headers.get('X-Test-Worker-Invoked')).toBe('1');
    expect(root.status).toBe(302);
    expect(root.headers.get('location')).toBe('/my/');
    for (const pathname of ['/my/', '/my/contacts/', '/my/unknown/']) {
      const response = await fetch(`${candidate}${pathname}`, { redirect: 'manual' });
      const body = await response.text();
      expect(response.status, pathname).toBe(200);
      expect(response.headers.get('X-Test-Worker-Invoked'), pathname).toBe('1');
      expect(response.headers.get('cache-control'), pathname).toContain('no-store');
      expect(body, pathname).toContain('This is a private area.');
      expect(body, pathname).not.toContain('SYNTHETIC PRIVATE ASSET');
    }
  }, 30_000);
});