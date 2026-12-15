// The app shell also runs on words.servewell.net (word study pages), where a link such as
// "/features" would open words.servewell.net/features, which does not exist. On a servewell.net
// subdomain, site links are made absolute so they open the main site.

export const MAIN_SITE = 'https://servewell.net';

function onSubdomain(): boolean {
  if (typeof location === 'undefined') return false;
  return location.hostname.endsWith('.servewell.net');
}

/** A root-relative site link ("/features"), made absolute on a subdomain. Other links are unchanged. */
export function siteHref(href: string): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  return onSubdomain() ? `${MAIN_SITE}${href}` : href;
}

/** Make every root-relative link inside an element point at the main site, when on a subdomain. */
export function absolutizeSiteLinks(root: HTMLElement) {
  if (!onSubdomain()) return;
  root.querySelectorAll<HTMLAnchorElement>('a[href^="/"]').forEach((link) => {
    link.setAttribute('href', siteHref(link.getAttribute('href') || ''));
  });
}
