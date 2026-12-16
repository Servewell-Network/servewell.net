// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { privateContactsPage } from '../src/privateArea';

const TAG = '<script src="/js/early-theme.js"></script>';
const script = fs.readFileSync('public/js/early-theme.js', 'utf8');

// Leaves out generated chapter pages and local word page samples, which set the theme inline.
function pagesWithAppShell(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return ['-', 'test-r2'].includes(entry.name) ? [] : pagesWithAppShell(file);
    if (!entry.name.endsWith('.html')) return [];
    return fs.readFileSync(file, 'utf8').includes('/js/servewell-app-shell.js') ? [file] : [];
  });
}

function run(cookie: string, stored: string | null) {
  const dataset: Record<string, string> = {};
  const styles: { textContent: string }[] = [];
  vm.runInNewContext(script, {
    document: {
      cookie,
      documentElement: { dataset },
      head: { appendChild: (style: { textContent: string }) => styles.push(style) },
      createElement: () => ({ textContent: '' })
    },
    localStorage: { getItem: () => stored }
  });
  return { theme: dataset.theme, css: styles.map((style) => style.textContent).join('\n') };
}

describe('theme applied before a page is drawn', () => {
  it('is loaded in the head of every standalone page', () => {
    const pages = pagesWithAppShell('public');
    expect(pages.length).toBeGreaterThan(10);
    const missing = pages.filter((file) => !fs.readFileSync(file, 'utf8').split('</head>')[0].includes(TAG));
    expect(missing).toEqual([]);
  });

  it('is kept when What’s New and Recent Changes are regenerated', () => {
    for (const file of ['scripts/generate-whats-new.mjs', 'scripts/generate-recent-changes.mjs']) {
      expect(fs.readFileSync(file, 'utf8')).toContain(TAG);
    }
  });

  it('is loaded in the head of private pages', () => {
    const html = privateContactsPage(false, { byTarget: {} }, false, false, {
      id: 'sample', listRevision: 0, templateVersion: 1, schemaId: 'sample-schema', contacts: [], groups: []
    }, true);
    expect(html.split('</head>')[0]).toContain(TAG);
  });

  it('uses the shared cookie first, then the choice saved in this browser', () => {
    expect(run('a=1; sw-theme=dark', 'light').theme).toBe('dark');
    expect(run('sw-theme=light', 'dark').theme).toBe('light');
    expect(run('', 'dark').theme).toBe('dark');
    expect(run('', null).theme).toBeUndefined();
    expect(run('sw-theme=other', null).theme).toBeUndefined();
  });

  it('uses the same dark colors as the app shell', () => {
    const shell = fs.readFileSync('src/phasingScripts/phase2To3/createShell.ts', 'utf8');
    const darkBlock = shell.match(/:root\[data-theme="dark"\] \{([^}]*)\}/)![1];
    const colors = darkBlock.match(/--[a-z]+: #[0-9a-f]{6};/g)!;
    expect(colors.length).toBeGreaterThan(5);
    const { css } = run('sw-theme=dark', null);
    for (const color of colors) expect(css).toContain(color);
  });
});
