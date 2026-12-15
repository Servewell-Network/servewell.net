// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { readPref, writePref } from '../src/phasingScripts/phase2To3/sharedPrefs';

/** A browser-like cookie jar: the setter stores one cookie and remembers its attributes. */
function fakeBrowser(hostname: string, protocol = 'https:') {
  const jar = new Map<string, string>();
  const attributes = new Map<string, string>();
  const storage = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.location = { hostname, protocol };
  g.document = {
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(text: string) {
      const [pair, ...rest] = text.split('; ');
      const [name, value] = pair.split('=');
      jar.set(name, value);
      attributes.set(name, rest.join('; '));
    }
  };
  g.localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v); }
  };
  return { jar, attributes, storage };
}

describe('shared display preferences', () => {
  const saved = { ...globalThis } as Record<string, unknown>;
  afterEach(() => {
    const g = globalThis as Record<string, unknown>;
    for (const key of ['location', 'document', 'localStorage']) {
      if (key in saved) g[key] = saved[key]; else delete g[key];
    }
  });

  it('saves the theme in localStorage and in a cookie for the whole servewell.net domain', () => {
    const b = fakeBrowser('servewell.net');
    writePref('servewell-theme', 'dark');
    expect(b.storage.get('servewell-theme')).toBe('dark');
    expect(b.jar.get('sw-theme')).toBe('dark');
    expect(b.attributes.get('sw-theme')).toContain('Domain=servewell.net');
    expect(b.attributes.get('sw-theme')).toContain('Secure');
  });

  it('shares reverential capitalization from words.servewell.net too', () => {
    const b = fakeBrowser('words.servewell.net');
    writePref('servewell-module-reverent-capitals', '1');
    expect(b.jar.get('sw-reverent-capitals')).toBe('1');
    expect(b.attributes.get('sw-reverent-capitals')).toContain('Domain=servewell.net');
  });

  it('prefers the cookie (the latest choice on either site) over localStorage', () => {
    const b = fakeBrowser('words.servewell.net');
    b.storage.set('servewell-theme', 'light');
    b.jar.set('sw-theme', 'dark');
    expect(readPref('servewell-theme')).toBe('dark');
  });

  it('falls back to localStorage when there is no cookie yet', () => {
    const b = fakeBrowser('servewell.net');
    b.storage.set('servewell-module-reverent-capitals', '1');
    expect(readPref('servewell-module-reverent-capitals')).toBe('1');
    expect(readPref('servewell-module-unknown')).toBe('');
  });

  it('leaves other module choices out of the cookie', () => {
    const b = fakeBrowser('servewell.net');
    writePref('servewell-module-transliteration', '1');
    expect(b.storage.get('servewell-module-transliteration')).toBe('1');
    expect(b.jar.size).toBe(0);
  });

  it('sets no domain on localhost, where Domain=servewell.net would be refused', () => {
    const b = fakeBrowser('localhost', 'http:');
    writePref('servewell-theme', 'dark');
    expect(b.attributes.get('sw-theme')).not.toContain('Domain=');
    expect(b.attributes.get('sw-theme')).not.toContain('Secure');
  });
});
