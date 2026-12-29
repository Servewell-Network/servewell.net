// Display preferences shared between servewell.net and words.servewell.net.
//
// localStorage belongs to one origin, so a choice made on servewell.net is invisible on
// words.servewell.net (and the other way round). For the preferences listed here, every save
// also writes a cookie on the parent domain, which both sites can read. When reading, the
// cookie wins (it holds the latest choice from either site); localStorage is the fallback,
// which also carries over choices saved before the cookie existed.
//
// The page head reads the same cookies before the page is drawn (see makeHtmlBase), so keep
// SHARED_PREF_COOKIES and that script in step.

export const SHARED_PREF_COOKIES: Record<string, string> = {
  'servewell-theme': 'sw-theme',
  'servewell-module-reverent-capitals': 'sw-reverent-capitals',
  'servewell-nt-text': 'sw-nt-text',
  // The chapter read last ("Jhn 3"), for the Bible picker on word and note pages. Not needed before drawing.
  'servewell-nav-last': 'sw-nav-last',
  // The Bible picker's bookmarks ("Jhn 3|Gen 1") and order of books, so word and note pages show them too.
  'servewell-nav-bookmarks': 'sw-nav-bookmarks',
  'servewell-nav-alphabetical': 'sw-nav-alphabetical'
};

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const SHARED_DOMAIN = 'servewell.net';

function readCookie(name: string): string | null {
  try {
    const match = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function writeCookie(name: string, value: string) {
  try {
    const host = location.hostname;
    const onSharedDomain = host === SHARED_DOMAIN || host.endsWith('.' + SHARED_DOMAIN);
    const parts = [
      `${name}=${encodeURIComponent(value)}`,
      'Path=/',
      `Max-Age=${ONE_YEAR_SECONDS}`,
      'SameSite=Lax'
    ];
    if (onSharedDomain) parts.push(`Domain=${SHARED_DOMAIN}`);
    if (location.protocol === 'https:') parts.push('Secure');
    document.cookie = parts.join('; ');
  } catch {}
}

export function readPref(storageKey: string): string {
  const cookieName = SHARED_PREF_COOKIES[storageKey];
  if (cookieName) {
    const fromCookie = readCookie(cookieName);
    if (fromCookie !== null) return fromCookie;
  }
  try {
    return localStorage.getItem(storageKey) ?? '';
  } catch {
    return '';
  }
}

export function writePref(storageKey: string, value: string) {
  try {
    localStorage.setItem(storageKey, value);
  } catch {}
  const cookieName = SHARED_PREF_COOKIES[storageKey];
  if (cookieName) writeCookie(cookieName, value);
}
