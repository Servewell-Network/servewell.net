// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { siteHref } from '../src/phasingScripts/phase2To3/siteLinks';

function at(hostname: string) {
  (globalThis as Record<string, unknown>).location = { hostname };
}

describe('site links from word study pages', () => {
  afterEach(() => { delete (globalThis as Record<string, unknown>).location; });

  it('opens the main site from words.servewell.net', () => {
    at('words.servewell.net');
    expect(siteHref('/whats-next')).toBe('https://servewell.net/whats-next');
    expect(siteHref('/features#need-reverent-capitals')).toBe('https://servewell.net/features#need-reverent-capitals');
    expect(siteHref('/')).toBe('https://servewell.net/');
  });

  it('leaves links alone on servewell.net and in local testing', () => {
    at('servewell.net');
    expect(siteHref('/whats-next')).toBe('/whats-next');
    at('localhost');
    expect(siteHref('/about')).toBe('/about');
  });

  it('leaves full and protocol-relative links alone', () => {
    at('words.servewell.net');
    expect(siteHref('https://words.servewell.net/grass')).toBe('https://words.servewell.net/grass');
    expect(siteHref('//example.com/x')).toBe('//example.com/x');
  });
});
