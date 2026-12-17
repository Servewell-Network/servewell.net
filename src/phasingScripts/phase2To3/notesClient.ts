// Requests for notes on words, for the notes modules. See docs/notes.md.
import type { NoteTag } from '../../notes/noteText';
import { siteHref } from './siteLinks';

export type PublishedEntry = { slug: string; linkText: string; tags: NoteTag[]; correction?: true; agreement?: true; words: string[] };
export type OwnNote = {
  id: string; slug: string; linkText: string; tags: NoteTag[]; correction: boolean; agreement: boolean;
  status: 'draft' | 'proposed' | 'scheduled' | 'published' | 'rejected'; publishAfter: number | null; live: boolean; revision: number;
  moderationNotes: string | null; words: string[]; imported: boolean;
};
export type NoteDetail = OwnNote & { body: string; attribution: string | null; html: string; publishedHtml?: string; publishedLinkText?: string };
export type OwnLink = { id: string; slug: string; linkText: string; page: string; words: string[]; status: string };
export type OwnNotes = { moderator: boolean; notes: OwnNote[]; links: OwnLink[] };

const isLocal = () => ['localhost', '127.0.0.1'].includes(location.hostname);

/** The published page of a note, or another file of notes.servewell.net. */
export const noteHref = (path: string) => `${isLocal() ? '/notes-preview' : 'https://notes.servewell.net'}/${path}`;
export const draftHref = (slug: string) => siteHref(`/my/drafts/${slug}`);

export class NotesRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function notesRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(siteHref(path), {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }) },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) })
    });
  } catch {
    throw new NotesRequestError('No connection. Your note has not been saved yet.', 0);
  }
  const data = await response.json().catch(() => ({})) as T & { error?: { message?: string } };
  if (!response.ok) throw new NotesRequestError(response.status === 401 ? 'Sign in to add notes.' : data.error?.message ?? 'Something went wrong. Please try again.', response.status);
  return data;
}

export async function loadPublished(page: string): Promise<PublishedEntry[]> {
  try {
    const response = await fetch(noteHref(`_index/${page}.json`));
    if (!response.ok) return []; // most pages have no notes yet
    const data = await response.json() as { notes?: PublishedEntry[] };
    return Array.isArray(data.notes) ? data.notes : [];
  } catch {
    return [];
  }
}

/** Like parent.append(…). The Worker's types, which this project also loads, describe another append. */
export function addTo(parent: Node, ...children: (Node | string)[]) {
  for (const child of children) parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  addTo(element, ...children);
  return element;
}

export const tagText = (note: Pick<OwnNote, 'tags'> & { correction?: boolean; agreement?: boolean }) =>
  [...note.tags, ...(note.correction ? ['Correction'] : []), ...(note.agreement ? ['Agreement'] : [])].join(' · ');
