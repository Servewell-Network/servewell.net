import { pageOfWord } from '../../notes/noteContext';
import type { AppModule } from './createModuleRegistry';
import { refreshInterlinear } from './createInterlinearModules';
import { createNoteForm, unsavedCopy, type NoteFormValues } from './noteForm';
import { addTo, draftHref, el, loadPublished, noteHref, notesRequest, tagText, type NoteDetail, type OwnNote, type OwnNotes, type PublishedEntry } from './notesClient';
import { ensureNotesStyle } from './notesStyle';
import { siteHref } from './siteLinks';

// Notes on words, on chapter pages and on the pages of notes: a stripe under each word that has notes, their number,
// links to them when the word is tapped, and a panel for adding one. See docs/notes.md.

const WORD = '.word-token[data-w], .note-word[data-w], .note-word[data-id]';
const PANEL_ID = 'note-panel';
const OWN_POPOVER_ID = 'note-word-popover';
/** What is typed in the note panel, kept until it is saved or the panel is closed (see unsavedCopy). */
const unsaved = unsavedCopy<{ path: string; editing?: string; words: string[]; values: NoteFormValues }>('');

type Own = { href: string; linkText: string; state: string; live: boolean };

const STATE_TEXT: Record<string, string> = {
  draft: 'Draft', proposed: 'Submitted to publish', scheduled: 'Will be published automatically', rejected: 'Not accepted', published: 'Published'
};

export function createNotesModule(): AppModule {
  const published = new Map<string, PublishedEntry[]>();
  const own = new Map<string, Own[]>();
  let moderator = false;
  let signedIn = false;
  /** selecting: words tapped while the panel is open are added to the note or left out (until it is saved). */
  let panel: { close: () => void; toggle: (id: string) => void; selecting: boolean } | null = null;
  const disposers: (() => void)[] = [];

  const notePage = () => document.querySelector<HTMLElement>('main[data-note-page]');
  const chapterPage = () => document.querySelector<HTMLElement>('main.chapter-page');

  /** The permanent id of a word on the page, such as "Jhn3:16.t4" or "n-abc.w12". */
  function wordId(word: HTMLElement): string | null {
    if (word.dataset.id) return word.dataset.id;
    const owner = word.closest<HTMLElement>('[data-verse]')?.dataset.verse ?? word.closest<HTMLElement>('[data-note-page]')?.dataset.notePage;
    return owner && word.dataset.w ? `${owner}.${word.dataset.w}` : null;
  }
  const wordElements = () => [...document.querySelectorAll<HTMLElement>(WORD)];

  function add<T>(map: Map<string, T[]>, words: string[], value: T) {
    for (const word of words) map.set(word, [...(map.get(word) ?? []), value]);
  }

  /** "2", or "0 + 1" with one of the reader's own that isn't published. */
  function countsOf(id: string | null): { shown: number; mine: number } {
    return { shown: (id && published.get(id)?.length) || 0, mine: (id && own.get(id)?.length) || 0 };
  }

  function decorate() {
    for (const word of wordElements()) {
      const { shown, mine } = countsOf(wordId(word));
      word.classList.toggle('has-notes', shown > 0);
      word.classList.toggle('has-own-notes', shown === 0 && mine > 0);
      if (shown || mine) word.dataset.notes = mine ? `${shown}+${mine}` : `${shown}`;
      else delete word.dataset.notes;
    }
    // Chapter pages show the number in the line under the word; note pages always show it (notesStyle).
    if (chapterPage()) refreshInterlinear();
  }

  async function loadPublic() {
    const page = notePage()?.dataset.notePage;
    const pages = page
      ? [page, ...new Set([...document.querySelectorAll<HTMLElement>('.note-context [data-id]')].map(word => pageOfWord(word.dataset.id!)))]
      : [document.querySelector<HTMLElement>('main.chapter-page [data-verse]')?.dataset.verse?.split(':')[0] ?? ''];
    const lists = await Promise.all(pages.filter(Boolean).map(loadPublished));
    published.clear();
    for (const entry of lists.flat()) add(published, entry.words, entry);
    decorate();
  }

  async function loadOwn() {
    own.clear();
    signedIn = false;
    try {
      const mine = await notesRequest<OwnNotes>('/api/my/notes');
      signedIn = true;
      moderator = mine.moderator;
      for (const note of mine.notes) {
        if (note.status !== 'published') add(own, note.words, { href: draftHref(note.slug), linkText: note.linkText, state: STATE_TEXT[note.status], live: note.live });
      }
      for (const link of mine.links) add(own, link.words, { href: noteHref(link.slug), linkText: link.linkText, state: STATE_TEXT[link.status] ?? '', live: false });
    } catch {
      // Signed out, or notes are unavailable: only the published ones are shown.
    }
    decorate();
  }

  // ---- the popover of a word ----

  function notesSection(id: string): HTMLElement {
    const entries = published.get(id) ?? [];
    const mine = own.get(id) ?? [];
    const item = (href: string, text: string, tags: string) => el('li', {}, el('a', { href }, text), ...(tags ? [el('span', { className: 'note-link-tags' }, ` ${tags}`)] : []));
    const section = el('div', { className: 'note-popover-section' });
    if (entries.length || mine.length) {
      const details = el('details', { open: true }, el('summary', {}, `Notes (${entries.length}${mine.length ? ` + ${mine.length}` : ''})`));
      if (entries.length) addTo(details, el('ul', {}, ...entries.map(entry => item(noteHref(entry.slug), entry.linkText, tagText(entry)))));
      if (mine.length) addTo(details, el('p', { className: 'note-own-heading' }, 'Visible only to you'), el('ul', {}, ...mine.map(each => item(each.href, each.linkText, each.state))));
      addTo(section, details);
    }
    const button = el('button', { type: 'button', className: 'note-add' }, 'Add Note');
    button.addEventListener('click', () => {
      section.closest<HTMLElement>('[popover]')?.hidePopover();
      openPanel([id]);
    });
    addTo(section, button);
    return section;
  }

  function ownPopover(): HTMLElement {
    const found = document.getElementById(OWN_POPOVER_ID);
    if (found) return found;
    const popover = el('div', { id: OWN_POPOVER_ID, className: 'note-word-popover' });
    popover.setAttribute('popover', 'auto');
    addTo(document.body, popover);
    disposers.push(() => popover.remove());
    return popover;
  }

  // Capture on window, ahead of the chapter page's own listener, so that choosing words doesn't open their popovers.
  function onClick(event: MouseEvent) {
    const target = event.target instanceof Element ? event.target : null;
    // A tap on the line under a word counts as a tap on the word.
    const word = target?.closest<HTMLElement>(WORD) ?? target?.closest('.word-wrap')?.querySelector<HTMLElement>(WORD) ?? null;
    if (!word) return;
    const id = wordId(word);
    if (!id) return;
    if (panel?.selecting) {
      event.preventDefault();
      event.stopImmediatePropagation();
      panel.toggle(id);
      return;
    }
    if (word.matches('.word-token')) {
      const popover = document.getElementById('word-popover-shared');
      popover?.querySelector('.note-popover-section')?.remove();
      if (popover) addTo(popover, notesSection(id));
      return;
    }
    if (target?.closest('a')) return;
    const popover = ownPopover();
    popover.replaceChildren(el('strong', {}, word.textContent ?? ''), notesSection(id));
    popover.showPopover();
  }

  // ---- adding a note ----

  function openPanel(firstWords: string[], editing?: NoteDetail, restored?: Partial<NoteFormValues>) {
    panel?.close();
    const chosen = new Set(firstWords);
    let read: (() => NoteFormValues) | null = null;
    const remember = () => { if (read) unsaved.save({ path: location.pathname, ...(editing ? { editing: editing.id } : {}), words: [...chosen], values: read() }); };
    const forget = () => unsaved.forget();
    const words = el('p', { className: 'note-chosen' });
    const content = el('div', { className: 'note-panel-content' });
    const closeButton = el('button', { type: 'button', className: 'note-panel-close' }, 'Close');
    closeButton.setAttribute('aria-label', 'Close the note form');
    const hint = el('p', { className: 'note-panel-hint' }, 'Tap more words to include them, or a highlighted word to leave it out.');
    const aside = el('aside', { id: PANEL_ID, className: 'note-panel' },
      el('div', { className: 'note-panel-head' }, el('strong', {}, editing ? 'Change Note' : 'Add Note'), closeButton), words, hint, content);
    aside.setAttribute('aria-label', 'Add a note');

    const mark = () => {
      let shown = '';
      let last = -2;
      // A word can be on the page more than once, such as with the punctuation of another text: only the visible ones.
      const visible = wordElements().filter(word => wordId(word) !== null && word.offsetParent !== null);
      for (const word of wordElements()) word.classList.toggle('note-chosen-word', chosen.has(wordId(word) ?? ''));
      visible.forEach((word, index) => {
        if (!chosen.has(wordId(word)!)) return;
        // Words next to each other are joined by a space; a gap between them is shown with "…".
        shown += (shown ? (index === last + 1 ? ' ' : ' … ') : '') + (word.textContent ?? '');
        last = index;
      });
      words.textContent = shown ? `On: ${shown}` : 'Tap the words that the note is about.';
    };
    const close = () => {
      forget();
      aside.remove();
      document.documentElement.classList.remove('note-panel-open');
      document.querySelectorAll('.note-chosen-word').forEach(word => word.classList.remove('note-chosen-word'));
      panel = null;
    };
    panel = { close, selecting: true, toggle(id) { if (!chosen.delete(id)) chosen.add(id); mark(); remember(); } };
    closeButton.addEventListener('click', close);

    const save = async (values: NoteFormValues) => {
      if (!chosen.size) throw new Error('Tap at least one word for the note.');
      remember();
      const payload = { ...values, words: [...chosen], consent: values.submit };
      let done: [text: string, href: string];
      if (values.existing !== undefined) {
        await notesRequest('/api/my/notes/links', 'POST', { note: values.existing, words: [...chosen], autoApproveHours: values.autoApproveHours });
        done = ['The link was submitted to a moderator.', ''];
      } else {
        const { note } = editing
          ? await notesRequest<{ note: OwnNote }>(`/api/my/notes/${editing.id}`, 'PUT', { ...payload, revision: editing.revision })
          : await notesRequest<{ note: OwnNote }>('/api/my/notes', 'POST', payload);
        done = [`${STATE_TEXT[note.status]}: `, note.status === 'published' ? noteHref(note.slug) : draftHref(note.slug)];
        content.replaceChildren(el('p', {}, done[0], el('a', { href: done[1] }, note.linkText)));
      }
      if (!done[1]) content.replaceChildren(el('p', {}, done[0]));
      forget();
      read = null;
      // Saved: taps on words open their popovers again, and the panel only says what became of the note.
      if (panel) panel.selecting = false;
      hint.hidden = true;
      words.hidden = true;
      document.querySelectorAll('.note-chosen-word').forEach(word => word.classList.remove('note-chosen-word'));
      await Promise.all([loadOwn(), loadPublic()]);
    };

    if (signedIn) {
      const created = createNoteForm({ allowExisting: !editing, moderator, initial: restored ?? (editing && { ...editing }), onSubmit: save });
      read = created.read;
      created.form.addEventListener('input', remember);
      created.form.addEventListener('change', remember);
      addTo(content, created.form);
    } else {
      addTo(content, el('p', {}, el('a', { href: siteHref('/my/') }, 'Sign in'), ' to add a note.'));
    }
    addTo(document.body, aside);
    document.documentElement.classList.add('note-panel-open');
    mark();
    // The panel covers the bottom of a phone's screen, where the word may be.
    wordElements().find(word => chosen.has(wordId(word) ?? ''))?.scrollIntoView({ block: 'center' });
  }

  /** Opens the panel again with what was typed in it before the page was reloaded. */
  async function restoreUnsaved() {
    if (!signedIn || panel) return;
    const kept = unsaved.load();
    if (!kept || kept.path !== location.pathname) return;
    try {
      const editing = kept.editing
        ? (await notesRequest<{ note: NoteDetail }>(`/api/my/notes/${encodeURIComponent(kept.editing)}`)).note : undefined;
      openPanel(kept.words, editing, kept.values);
    } catch (error) {
      console.warn('Could not bring back the unsaved note', error);
    }
  }

  /** /-/John/3?edit-note=n-… opens a note of one's own, to choose other words for it. */
  async function openRequestedNote() {
    const id = new URLSearchParams(location.search).get('edit-note');
    if (!id || !signedIn) return;
    try {
      const { note } = await notesRequest<{ note: NoteDetail }>(`/api/my/notes/${encodeURIComponent(id)}`);
      openPanel(note.words, note);
    } catch (error) {
      console.warn('Could not open the note', error);
    }
  }

  return {
    id: 'notes',
    label: 'Notes',
    active: false,
    includeInMenu: false,
    activate() {
      if (this.active || (!chapterPage() && !notePage())) return;
      this.active = true;
      ensureNotesStyle();
      document.querySelectorAll<HTMLElement>('[data-note-hint]').forEach(hint => { hint.hidden = false; });
      // A note's page: a suggestion is a note on the words of this one that corrects them.
      const legal = notePage()?.querySelector<HTMLElement>('.note-legal');
      if (legal) {
        const suggest = el('button', { type: 'button', className: 'note-suggest' }, 'Suggest an improvement');
        suggest.addEventListener('click', () => openPanel([], undefined, { correction: true }));
        legal.insertAdjacentElement('afterend', suggest);
        disposers.push(() => suggest.remove());
      }
      void loadPublic();

      let user: string | null = null;
      const refresh = () => loadOwn().then(openRequestedNote).then(restoreUnsaved);
      const onAuth = (event: Event) => {
        const detail = (event as CustomEvent).detail;
        const next = detail?.authenticated ? String(detail.userId) : null;
        if (detail?.status === 'pending' || next === user) return;
        user = next;
        if (next) void refresh();
        else { own.clear(); signedIn = false; moderator = false; panel?.close(); decorate(); }
      };
      // The page shell only knows who is signed in on servewell.net itself.
      if (location.hostname === 'notes.servewell.net') void refresh();
      else {
        window.addEventListener('servewell-auth-changed', onAuth);
        disposers.push(() => window.removeEventListener('servewell-auth-changed', onAuth));
      }
      window.addEventListener('click', onClick, { capture: true });
      disposers.push(() => window.removeEventListener('click', onClick, { capture: true }));
    },
    deactivate() {
      panel?.close();
      disposers.splice(0).forEach(dispose => dispose());
      published.clear();
      own.clear();
      if (this.active) decorate();
      this.active = false;
    }
  };
}
