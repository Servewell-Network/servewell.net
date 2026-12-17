import type { AppModule } from './createModuleRegistry';
import { createNoteForm } from './noteForm';
import { draftHref, el, noteHref, notesRequest, tagText, type NoteDetail, type OwnLink, type OwnNote, type OwnNotes } from './notesClient';
import { ensureNotesStyle } from './notesStyle';

// The content of /my/drafts/, /my/drafts/link-text and /my/note-moderation/.

const when = (time: number) => new Date(time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

function stateText(note: OwnNote): string {
  const change = note.live ? 'Published; your changes are ' : '';
  const states: Record<OwnNote['status'], string> = {
    draft: note.live ? 'not submitted' : 'Draft, visible only to you',
    proposed: note.live ? 'waiting for a moderator' : 'Submitted to publish, waiting for a moderator',
    scheduled: `${note.live ? 'to' : 'To'} be published ${note.publishAfter ? when(note.publishAfter) : 'automatically'}`,
    rejected: `${note.live ? 'not' : 'Not'} accepted${note.moderationNotes ? `: ${note.moderationNotes}` : ''}`,
    published: 'Published'
  };
  return note.status === 'published' ? 'Published' : change + states[note.status];
}

function action(label: string, run: () => Promise<void>, status: HTMLElement, primary = false): HTMLButtonElement {
  const button = el('button', { type: 'button', className: primary ? 'note-primary' : '' }, label);
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Saving…';
    try {
      await run();
      status.textContent = '';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

/** A copy of a note as its page will show it. The server has already escaped everything in it. */
function article(html: string): HTMLElement {
  const element = el('div', { className: 'notes-review' });
  element.innerHTML = html;
  return element;
}

const statusLine = () => { const line = el('p', { className: 'note-form-status' }); line.setAttribute('role', 'status'); return line; };

function linkItem(link: OwnLink, ...actions: HTMLElement[]): HTMLLIElement {
  return el('li', {}, `${link.page}, ${link.words.length} ${link.words.length === 1 ? 'word' : 'words'} → `, el('a', { href: noteHref(link.slug) }, link.linkText), ...actions);
}

async function showDrafts(content: HTMLElement) {
  const { notes, links } = await notesRequest<OwnNotes>('/api/my/notes');
  const status = statusLine();
  content.replaceChildren(
    notes.length ? el('ul', { className: 'notes-list' }, ...notes.map(note => el('li', {},
      el('a', { href: note.status === 'published' ? noteHref(note.slug) : draftHref(note.slug) }, note.linkText),
      el('p', { className: 'notes-state' }, [stateText(note), tagText(note)].filter(Boolean).join(' · ')),
      ...(note.status === 'published' ? [el('a', { href: draftHref(note.slug) }, 'Change')] : []))))
      : el('p', {}, 'You have no notes yet. On any chapter, tap a word and choose Add Note.'),
    ...(links.length ? [el('h2', {}, 'Links waiting for a moderator'), el('ul', { className: 'notes-list' }, ...links.map(link => linkItem(link, el('div', { className: 'notes-actions' },
      action('Remove', async () => { await notesRequest(`/api/my/notes/links/${link.id}`, 'DELETE'); await showDrafts(content); }, status)))))] : []),
    status);
}

async function showDraft(content: HTMLElement, slug: string) {
  const list = await notesRequest<OwnNotes>('/api/my/notes');
  const found = list.notes.find(note => note.slug === slug);
  if (!found) throw new Error('There is no note of yours at this address.');
  const { note } = await notesRequest<{ note: NoteDetail }>(`/api/my/notes/${found.id}`);
  const heading = document.querySelector('main h1');
  if (heading) heading.textContent = note.linkText;
  document.title = `${note.linkText} | ServeWell.Net`;

  const path = `/api/my/notes/${note.id}`;
  const status = statusLine();
  const show = async (updated: OwnNote) => {
    if (updated.slug !== slug) history.replaceState(null, '', draftHref(updated.slug));
    await showDraft(content, updated.slug);
  };
  const waiting = note.status === 'proposed' || note.status === 'scheduled';
  const submitted = el('input', { type: 'checkbox', checked: waiting });
  submitted.addEventListener('change', async () => {
    submitted.disabled = true;
    try {
      await show((await notesRequest<{ note: OwnNote }>(`${path}/withdraw`, 'POST', { revision: note.revision })).note);
    } catch (error) {
      submitted.checked = true;
      submitted.disabled = false;
      status.textContent = error instanceof Error ? error.message : 'Something went wrong.';
    }
  });

  const { form } = createNoteForm({
    moderator: list.moderator, initial: { ...note }, onSubmit: async values => {
      await show((await notesRequest<{ note: OwnNote }>(path, 'PUT', { ...values, revision: note.revision, consent: values.submit })).note);
    }
  });
  const chapter = /<a href="([^"#]+)/.exec(note.html)?.[1];
  content.replaceChildren(
    el('p', { className: 'notes-state' }, stateText(note), ...(note.live ? [' · ', el('a', { href: noteHref(note.slug) }, 'See the published page')] : [])),
    // Submitting needs the agreement in the form, so this box only takes a note back.
    ...(waiting ? [el('label', { className: 'note-check' }, submitted, el('span', {}, 'Submitted to publish'))] : []),
    article(note.html),
    el('details', { open: !waiting && note.status !== 'published' }, el('summary', {}, 'Change this note'),
      ...(chapter ? [el('p', {}, el('a', { href: `${chapter}?edit-note=${note.id}` }, 'Choose other words'))] : []), form),
    el('div', { className: 'notes-actions' },
      ...(note.live && note.status === 'published' ? [] : [action(note.live ? 'Discard my changes' : 'Delete', async () => {
        if (!confirm(note.live ? 'Discard your changes to this note?' : 'Delete this note?')) return;
        await notesRequest(path, 'DELETE', { revision: note.revision });
        location.href = draftHref('');
      }, status)])),
    status);
}

async function showModeration(content: HTMLElement) {
  const id = new URLSearchParams(location.search).get('note');
  const status = statusLine();
  if (id) {
    const { note } = await notesRequest<{ note: NoteDetail }>(`/api/moderation/notes/${encodeURIComponent(id)}`);
    const { form, read } = createNoteForm({ review: true, initial: { ...note }, onSubmit: async () => {} });
    const hours = el('input', { type: 'number', min: '0', max: '720', value: '24' });
    const reason = el('input', { type: 'text', placeholder: 'Reason, shown to the author' });
    reason.style.width = '16rem';
    const decide = (body: Record<string, unknown>) => async () => {
      const { linkText, body: text, tags, correction, agreement } = read();
      const edited = linkText !== note.linkText || text !== note.body || correction !== note.correction || agreement !== note.agreement || tags.join() !== note.tags.join();
      await notesRequest(`/api/moderation/notes/${note.id}`, 'POST', {
        ...body, revision: note.revision, ...(body.decision === 'approve' && edited ? { linkText, body: text, tags, correction, agreement } : {})
      });
      history.replaceState(null, '', location.pathname);
      await showModeration(content);
    };
    content.replaceChildren(
      el('p', {}, el('a', { href: location.pathname }, '← All notes to review')),
      el('h2', {}, note.linkText), el('p', { className: 'notes-state' }, note.imported ? 'Imported' : stateText(note)), article(note.html),
      ...(note.publishedHtml ? [el('details', {}, el('summary', {}, 'Published now'), el('h2', {}, note.publishedLinkText ?? ''), article(note.publishedHtml))] : []),
      el('details', {}, el('summary', {}, 'Change before approving'), form),
      el('div', { className: 'notes-actions' }, action('Approve now', decide({ decision: 'approve', hours: 0 }), status, true),
        action('Approve in', () => decide({ decision: 'approve', hours: hours.value })(), status), hours, 'hours'),
      el('div', { className: 'notes-actions' }, action('Reject', () => decide({ decision: 'reject', reason: reason.value })(), status), reason),
      status);
    return;
  }
  const { notes, links } = await notesRequest<{ notes: OwnNote[]; links: OwnLink[] }>('/api/moderation/notes');
  content.replaceChildren(
    notes.length ? el('ul', { className: 'notes-list' }, ...notes.map(note => el('li', {}, el('a', { href: `?note=${note.id}` }, note.linkText),
      el('p', { className: 'notes-state' }, [note.imported ? 'Imported' : stateText(note), tagText(note)].filter(Boolean).join(' · ')))))
      : el('p', {}, 'No notes are waiting.'),
    ...(links.length ? [el('h2', {}, 'Links to existing notes'), el('ul', { className: 'notes-list' }, ...links.map(link => {
      const decide = (decision: string) => async () => { await notesRequest(`/api/moderation/notes/links/${link.id}`, 'POST', { decision }); await showModeration(content); };
      return linkItem(link, el('div', { className: 'notes-actions' }, action('Approve', decide('approve'), status, true), action('Reject', decide('reject'), status)));
    }))] : []),
    status);
}

export function createNotesPagesModule(): AppModule {
  return {
    id: 'notes-pages',
    label: 'Notes pages',
    active: false,
    includeInMenu: false,
    activate() {
      const main = document.querySelector<HTMLElement>('main[data-notes-page]');
      const content = main?.querySelector<HTMLElement>('[data-notes-content]');
      if (this.active || !main || !content) return;
      this.active = true;
      ensureNotesStyle();
      const slug = location.pathname.replace(/^\/my\/drafts\//, '').replace(/\/$/, '');
      const shown = main.dataset.notesPage === 'moderation' ? showModeration(content) : slug ? showDraft(content, slug) : showDrafts(content);
      shown.catch(error => content.replaceChildren(el('p', {}, error instanceof Error ? error.message : 'The notes could not be loaded.')));
    },
    deactivate() { this.active = false; }
  };
}
