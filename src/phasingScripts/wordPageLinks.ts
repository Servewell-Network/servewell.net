/**
 * The map of which word study pages link to which, checked in as word-pages/links.tsv so that `git diff` shows when
 * a change to glosses or page names loses a link (as when adam left the "man" pages and stopped reaching enosh).
 *
 * Pages are keyed by Strong's number, not by page name, so a renamed page keeps its key and its links still match.
 * Where one number has several pages (H0120 once had "man" and "Adam"), the key adds the lettered numbers it covers.
 */

export interface PageLinks {
  /** Strong's number, or "H0120/H0120G+H0120H" where one number has several pages, or "G2532/G2532/and". */
  key: string;
  /** The page name, the address on words.servewell.net. */
  page: string;
  /** Keys of the pages it links to: closely related, loosely related, and other pages of the same number. */
  links: string[];
}

export interface PageForKey { fileName: string; strongsId: string; dStrongIds: string[]; wordKey?: string; }

/**
 * A key for each page: its Strong's number, with its lettered numbers when the number has other pages too, and with
 * its English word as well when that still matches another page (G2532 is "and", "that" and "there").
 */
export function pageKeys(pages: readonly PageForKey[]): Map<string, string> {
  const perNumber = new Map<string, number>();
  for (const page of pages) perNumber.set(page.strongsId, (perNumber.get(page.strongsId) ?? 0) + 1);
  const keys = new Map<string, string>();
  for (const page of pages) {
    const shared = (perNumber.get(page.strongsId) ?? 0) > 1;
    keys.set(page.fileName, shared ? `${page.strongsId}/${[...page.dStrongIds].sort().join('+')}` : page.strongsId);
  }
  const perKey = new Map<string, number>();
  for (const key of keys.values()) perKey.set(key, (perKey.get(key) ?? 0) + 1);
  for (const page of pages) {
    const key = keys.get(page.fileName)!;
    if (perKey.get(key)! > 1) keys.set(page.fileName, `${key}/${page.wordKey ?? page.fileName}`);
  }
  return keys;
}

export const LINK_MAP_HEADER = 'key\tpage\tlinks';

export function formatLinkMap(entries: readonly PageLinks[]): string {
  const lines = [...entries]
    .sort((a, b) => a.key.localeCompare(b.key) || a.page.localeCompare(b.page))
    .map(entry => `${entry.key}\t${entry.page}\t${[...new Set(entry.links)].sort().join(' ')}`);
  return `${LINK_MAP_HEADER}\n${lines.join('\n')}\n`;
}

export function parseLinkMap(text: string): Map<string, { page: string; links: Set<string> }> {
  const map = new Map<string, { page: string; links: Set<string> }>();
  for (const line of text.split('\n').slice(1)) {
    if (!line.trim()) continue;
    const [key, page = '', links = ''] = line.split('\t');
    map.set(key, { page, links: new Set(links.split(' ').filter(Boolean)) });
  }
  return map;
}

export interface LinkChanges {
  /** Pages that no longer link to a page they used to link to, where both pages still exist. */
  lost: { key: string; page: string; lost: { key: string; page: string }[] }[];
  /** Pages that are gone (their links went with them). */
  gone: { key: string; page: string }[];
  /** Pages whose address changed. */
  renamed: { key: string; from: string; to: string }[];
}

/**
 * What changed between two link maps that someone should look at: lost links, pages gone, and renamed pages. A key
 * that is gone but whose Strong's number still has a page (two pages of H0120 merged into one) counts as that page.
 */
export function compareLinkMaps(before: ReturnType<typeof parseLinkMap>, after: ReturnType<typeof parseLinkMap>): LinkChanges {
  const resolve = (key: string) => (after.has(key) ? key : after.has(key.split('/')[0]) ? key.split('/')[0] : undefined);
  const changes: LinkChanges = { lost: [], gone: [], renamed: [] };
  const lostByKey = new Map<string, Map<string, string>>();
  for (const [oldKey, old] of before) {
    const key = resolve(oldKey);
    if (!key) { changes.gone.push({ key: oldKey, page: old.page }); continue; }
    const now = after.get(key)!;
    if (now.page !== old.page) changes.renamed.push({ key: oldKey, from: old.page, to: now.page });
    for (const link of old.links) {
      const target = resolve(link);
      if (!target || target === key || now.links.has(target)) continue;
      const lost = lostByKey.get(key) ?? new Map<string, string>();
      lost.set(target, after.get(target)!.page);
      lostByKey.set(key, lost);
    }
  }
  for (const [key, lost] of lostByKey) {
    changes.lost.push({ key, page: after.get(key)!.page, lost: [...lost].map(([linkKey, page]) => ({ key: linkKey, page })) });
  }
  return changes;
}

/** A short report of the changes for the build log; empty when nothing needs a look. */
export function describeLinkChanges(changes: LinkChanges, limit = 30): string {
  const parts: string[] = [];
  const list = <T>(items: T[], line: (item: T) => string) =>
    items.slice(0, limit).map(item => `  ${line(item)}`).concat(items.length > limit ? [`  ... and ${items.length - limit} more`] : []);
  if (changes.lost.length) {
    parts.push(`Word pages that lost related links (${changes.lost.length}):`,
      ...list(changes.lost, entry => `${entry.page} (${entry.key}) no longer links to ${entry.lost.map(link => `${link.page} (${link.key})`).join(', ')}`));
  }
  if (changes.renamed.length) {
    parts.push(`Word pages renamed (${changes.renamed.length}):`, ...list(changes.renamed, entry => `${entry.from} → ${entry.to} (${entry.key})`));
  }
  if (changes.gone.length) {
    parts.push(`Word pages gone (${changes.gone.length}):`, ...list(changes.gone, entry => `${entry.page} (${entry.key})`));
  }
  return parts.join('\n');
}

/** Links that go only one way: "human links to person, but person does not link back", or to a page that is not there. */
export function findOneWayLinks(map: Map<string, { page: string; links: Set<string> }>): string[] {
  const problems: string[] = [];
  for (const [key, { page, links }] of map) {
    for (const target of links) {
      const other = map.get(target);
      if (!other) problems.push(`${page} (${key}) links to ${target}, which has no page`);
      else if (!other.links.has(key)) problems.push(`${page} (${key}) links to ${other.page} (${target}), which does not link back`);
    }
  }
  return problems.sort();
}
