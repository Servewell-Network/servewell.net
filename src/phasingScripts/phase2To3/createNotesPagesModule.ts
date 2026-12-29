import type { AppModule } from './createModuleRegistry';
import { createNoteForm, onNotePageWords, unsavedCopy, type NoteFormValues } from './noteForm';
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
  const found = list.notes.find(note => note.slug.toLowerCase() === slug.toLowerCase());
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

  // What is typed in "Change this note" is kept until it is saved or the note is deleted (see unsavedCopy).
  const unsaved = unsavedCopy<NoteFormValues>(`draft-${note.id}`);
  const kept = unsaved.load();
  const { form, read } = createNoteForm({
    moderator: list.moderator, stance: onNotePageWords(note.words), initial: kept ?? { ...note }, onSubmit: async values => {
      const saved = (await notesRequest<{ note: OwnNote }>(path, 'PUT', { ...values, revision: note.revision, consent: values.submit })).note;
      unsaved.forget();
      await show(saved);
    }
  });
  const remember = () => unsaved.save(read());
  form.addEventListener('input', remember);
  form.addEventListener('change', remember);
  const chapter = /<a href="([^"#]+)/.exec(note.html)?.[1];
  content.replaceChildren(
    el('p', { className: 'notes-state' }, stateText(note), ...(note.live ? [' · ', el('a', { href: noteHref(note.slug) }, 'See the published page')] : [])),
    // Submitting needs the agreement in the form, so this box only takes a note back.
    ...(waiting ? [el('label', { className: 'note-check' }, submitted, el('span', {}, 'Submitted to publish'))] : []),
    article(note.html),
    el('details', { open: Boolean(kept) || (!waiting && note.status !== 'published') }, el('summary', {}, 'Change this note'),
      ...(chapter ? [el('p', {}, el('a', { href: `${chapter}?edit-note=${note.id}` }, 'Choose other words'))] : []), form),
    el('div', { className: 'notes-actions' },
      ...(note.live && note.status === 'published' ? [] : [action(note.live ? 'Discard my changes' : 'Delete', async () => {
        if (!confirm(note.live ? 'Discard your changes to this note?' : 'Delete this note?')) return;
        await notesRequest(path, 'DELETE', { revision: note.revision });
        unsaved.forget();
        location.href = draftHref('');
      }, status)])),
    status);
}

/** Imported notes, one at a time, decided with a button or a key: A approves, R rejects, S skips. */
async function showImported(content: HTMLElement) {
  const { notes } = await notesRequest<{ notes: OwnNote[] }>('/api/moderation/notes/imported');
  const details = new Map<string, Promise<NoteDetail>>();
  const load = (id: string) => {
    if (!details.has(id)) details.set(id, notesRequest<{ note: NoteDetail }>(`/api/moderation/notes/${encodeURIComponent(id)}`).then(answer => answer.note));
    return details.get(id)!;
  };
  const done = { approved: 0, rejected: 0, skipped: 0 };
  const status = statusLine();
  const back = () => el('p', {}, el('a', { href: location.pathname }, '← All notes to review'));
  let index = 0;
  let busy = false;
  let current: NoteDetail | undefined;
  const buttons: HTMLButtonElement[] = [];

  async function decide(decision: 'approve' | 'reject' | 'skip') {
    if (busy || !current) return;
    busy = true;
    buttons.forEach(button => { button.disabled = true; });
    try {
      if (decision !== 'skip') {
        status.textContent = 'Saving…';
        await notesRequest(`/api/moderation/notes/${current.id}`, 'POST', { revision: current.revision, decision, hours: 0, reason: decision === 'reject' ? 'Not chosen in the review of imported notes' : undefined });
      }
      done[decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'skipped']++;
      index++;
      await show();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
    } finally {
      busy = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  async function show() {
    const tally = `${done.approved} approved, ${done.rejected} rejected, ${done.skipped} skipped`;
    if (index >= notes.length) {
      current = undefined;
      content.replaceChildren(back(), el('p', {}, notes.length ? `That was all of them: ${tally}.` : 'No imported notes are waiting.'), el('p', {}, el('a', { href: '?imported' }, 'Start again with the skipped ones')));
      return;
    }
    current = await load(notes[index].id);
    if (notes[index + 1]) load(notes[index + 1].id).catch(() => {});
    buttons.length = 0;
    const button = (label: string, decision: 'approve' | 'reject' | 'skip', primary = false) => {
      const made = el('button', { type: 'button', className: primary ? 'note-primary' : '' }, label);
      made.addEventListener('click', () => { void decide(decision); });
      buttons.push(made);
      return made;
    };
    content.replaceChildren(
      back(),
      el('p', { className: 'notes-state' }, `Imported note ${index + 1} of ${notes.length} · ${tally}`),
      el('h2', {}, current.linkText),
      el('p', { className: 'notes-state' }, tagText(current)),
      article(current.html),
      el('div', { className: 'notes-actions' }, button('Approve (A)', 'approve', true), button('Reject (R)', 'reject'), button('Skip (S)', 'skip'),
        el('a', { href: `?note=${current.id}`, target: '_blank' }, 'Change before approving')),
      el('p', { className: 'notes-state' }, 'Approving publishes the note at once.'),
      status);
    buttons[0].focus();
  }

  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement | null)?.closest('input, textarea, select')) return;
    const decision = ({ a: 'approve', r: 'reject', s: 'skip' } as const)[event.key.toLowerCase() as 'a' | 'r' | 's'];
    if (!decision || !current) return;
    event.preventDefault();
    void decide(decision);
  });
  await show();
}

async function showModeration(content: HTMLElement) {
  if (new URLSearchParams(location.search).has('imported')) return showImported(content);
  const id = new URLSearchParams(location.search).get('note');
  const status = statusLine();
  if (id) {
    const { note } = await notesRequest<{ note: NoteDetail }>(`/api/moderation/notes/${encodeURIComponent(id)}`);
    const { form, read } = createNoteForm({ review: true, stance: onNotePageWords(note.words), initial: { ...note }, onSubmit: async () => {} });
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
  const { notes, links, imported } = await notesRequest<{ notes: OwnNote[]; links: OwnLink[]; imported: number }>('/api/moderation/notes');
  content.replaceChildren(
    el('p', {}, el('a', { href: '/moderator-page' }, '← Moderator Page')),
    ...(imported ? [el('p', {}, el('a', { href: '?imported' }, `Review the ${imported} imported ${imported === 1 ? 'note' : 'notes'} one at a time`))] : []),
    notes.length ? el('ul', { className: 'notes-list' }, ...notes.map(note => el('li', {}, el('a', { href: `?note=${note.id}` }, note.linkText),
      el('p', { className: 'notes-state' }, [note.imported ? 'Imported' : stateText(note), tagText(note)].filter(Boolean).join(' · ')))))
      : el('p', {}, 'No notes from people are waiting.'),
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
