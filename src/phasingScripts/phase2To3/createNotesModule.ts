import { pageOfWord } from '../../notes/noteContext';
import type { AppModule } from './createModuleRegistry';
import { parseDataM, refreshInterlinear } from './createInterlinearModules';
import { createNoteForm, unsavedCopy, type NoteFormValues } from './noteForm';
import { addTo, draftHref, el, loadPublished, noteHref, notesRequest, tagText, type NoteDetail, type OwnNote, type OwnNotes, type PublishedEntry } from './notesClient';
import { ensureNotesStyle } from './notesStyle';
import { siteHref } from './siteLinks';

// Notes on words, on chapter pages and on the pages of notes: a stripe under each word that has notes, their number,
// links to them when the word is tapped, and a panel for adding one. See docs/notes.md.

const WORD = '.word-token[data-w], .note-word[data-w], .note-word[data-id]';
/** Words of the Literal text. Each is an original word, by its morpheme id (its "mid"); a note can be on these words,
 * on Traditional words, or both. A word also shows the notes of its partners: the words of the other text that translate
 * the same original word, as the interlinear colors pair them. */
const LITERAL = '.literal-pane .word-token';
const PANEL_ID = 'note-panel';
const OWN_POPOVER_ID = 'note-word-popover';
/** What is typed in the note panel, kept until it is saved or the panel is closed (see unsavedCopy). */
const unsaved = unsavedCopy<{ path: string; editing?: string; words: string[]; values: NoteFormValues }>('');

type Own = { href: string; linkText: string; state: string; live: boolean };

const STATE_TEXT: Record<string, string> = {
  draft: 'Draft', proposed: 'Submitted to publish', scheduled: 'Pending approval', rejected: 'Not accepted', published: 'Published'
};

export function createNotesModule(): AppModule {
  const published = new Map<string, PublishedEntry[]>();
  const own = new Map<string, Own[]>();
  let moderator = false;
  let signedIn = false;
  /** selecting: words tapped while the panel is open are added to the note or left out (until it is saved). */
  let panel: { close: () => void; toggle: (ids: string[]) => void; selecting: boolean } | null = null;
  const disposers: (() => void)[] = [];

  const notePage = () => document.querySelector<HTMLElement>('main[data-note-page]');
  const chapterPage = () => document.querySelector<HTMLElement>('main.chapter-page');

  /** The permanent id of a word on the page, such as "Jhn3:16.t4", "Jhn3:16.05" (Literal) or "n-abc.w12". */
  function wordId(word: HTMLElement): string | null {
    if (word.dataset.id) return word.dataset.id;
    if (word.matches(LITERAL)) return parseDataM(word.dataset.m ?? '').mid || null;
    const owner = word.closest<HTMLElement>('[data-verse]')?.dataset.verse ?? word.closest<HTMLElement>('[data-note-page]')?.dataset.notePage;
    return owner && word.dataset.w ? `${owner}.${word.dataset.w}` : null;
  }
  const wordElements = () => [...document.querySelectorAll<HTMLElement>(WORD)];
  const literalElements = () => [...document.querySelectorAll<HTMLElement>(LITERAL)];

  /** The original words a Traditional word translates: its first, then any others, as "cannot" is "BE ABLE" and "NOT". */
  function linkedMids(word: HTMLElement): string[] {
    const meta = parseDataM(word.dataset.m ?? '');
    return [meta.mid, ...(meta.amid ?? '').split(' ')].filter(Boolean);
  }

  /** The ids whose notes a word shows: its own, and those of its partners in the other text. */
  function idsOf(word: HTMLElement): string[] {
    const own = wordId(word);
    if (!own) return [];
    if (!word.matches('.snippet-row .word-token')) return [own];
    const mid = parseDataM(word.dataset.m ?? '').mid;
    if (!mid) return [own];
    const partners = word.matches(LITERAL)
      ? [...(word.closest('.snippet-row')?.querySelectorAll<HTMLElement>('.traditional-pane .word-token[data-w]') ?? [])]
        .filter(each => linkedMids(each).includes(mid)).map(each => wordId(each)!).filter(Boolean)
      : linkedMids(word);
    return [...new Set([own, ...partners])];
  }

  /** A word as the reader sees it: a capital of reverence is lowercase unless they turned those capitals on. */
  function shownText(word: HTMLElement): string {
    const text = word.textContent ?? '';
    const lower = word.classList.contains('reverent-capital') && !document.documentElement.classList.contains('reverent-capitals');
    return lower ? text.charAt(0).toLowerCase() + text.slice(1) : text;
  }

  /** The notes on any of these words, each once. */
  function notesOn(ids: string[]): { entries: PublishedEntry[]; mine: Own[] } {
    const entries = new Map<string, PublishedEntry>();
    const mine = new Map<string, Own>();
    for (const id of ids) {
      for (const entry of published.get(id) ?? []) entries.set(entry.slug, entry);
      for (const each of own.get(id) ?? []) mine.set(each.href, each);
    }
    return { entries: [...entries.values()], mine: [...mine.values()] };
  }

  function add<T>(map: Map<string, T[]>, words: string[], value: T) {
    for (const word of words) map.set(word, [...(map.get(word) ?? []), value]);
  }

  function decorate() {
    for (const word of [...wordElements(), ...literalElements()]) {
      const { entries, mine: mineNotes } = notesOn(idsOf(word));
      const shown = entries.length;
      const mine = mineNotes.length;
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

  /** The notes on these words, and a button that starts a note on the word itself (first). */
  function notesSection(ids: string[], first: string[]): HTMLElement {
    const { entries, mine } = notesOn(ids);
    const item = (href: string, text: string, tags: string) => el('li', {}, el('a', { href }, text), ...(tags ? [el('span', { className: 'note-link-tags' }, ` ${tags}`)] : []));
    const section = el('div', { className: 'note-popover-section' });
    if (entries.length || mine.length) {
      const details = el('details', { open: true }, el('summary', {}, `Notes (${entries.length}${mine.length ? ` + ${mine.length}` : ''})`));
      if (entries.length) addTo(details, el('ul', {}, ...entries.map(entry => item(noteHref(entry.slug), entry.linkText, tagText(entry)))));
      if (mine.length) addTo(details, el('p', { className: 'note-own-heading' }, 'Notes visible only to you'), el('ul', {}, ...mine.map(each => item(each.href, each.linkText, each.state))));
      addTo(section, details);
    }
    const button = el('button', { type: 'button', className: 'note-add' }, 'Add Note');
    button.addEventListener('click', () => {
      section.closest<HTMLElement>('[popover]')?.hidePopover();
      openPanel(first);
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
    const selector = `${WORD}, ${LITERAL}`;
    const word = target?.closest<HTMLElement>(selector) ?? target?.closest('.word-wrap')?.querySelector<HTMLElement>(selector) ?? null;
    if (!word) return;
    const ids = idsOf(word);
    const own = wordId(word);
    if (word.matches('.word-token')) {
      // The shared popover keeps what the last word put in it, so take that out first.
      document.getElementById('word-popover-shared')?.querySelector('.note-popover-section')?.remove();
    }
    if (!ids.length) return;
    if (panel?.selecting) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (own) panel.toggle([own]);
      return;
    }
    if (word.matches('.word-token')) {
      const popover = document.getElementById('word-popover-shared');
      if (popover) addTo(popover, notesSection(ids, own ? [own] : []));
      return;
    }
    if (target?.closest('a')) return;
    const popover = ownPopover();
    popover.replaceChildren(el('strong', {}, shownText(word)), notesSection(ids, own ? [own] : []));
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
      for (const word of [...wordElements(), ...literalElements()]) word.classList.toggle('note-chosen-word', chosen.has(wordId(word) ?? ''));
      // The Traditional words, then the Literal ones. A word can be on the page more than once, such as with the
      // punctuation of another text: only the visible ones.
      for (const side of [wordElements(), literalElements()]) {
        const visible = side.filter(word => wordId(word) !== null && word.offsetParent !== null);
        let piece = '';
        visible.forEach((word, index) => {
          if (!chosen.has(wordId(word)!)) return;
          // Words next to each other are joined by a space; a gap between them is shown with "…".
          piece += (piece ? (index === last + 1 ? ' ' : ' … ') : '') + shownText(word);
          last = index;
        });
        if (piece) shown += (shown ? ' · ' : '') + piece;
        last = -2;
      }
      words.textContent = shown ? `On: ${shown}` : 'Tap the words that the note is about.';
    };
    const close = () => {
      forget();
      aside.remove();
      document.documentElement.classList.remove('note-panel-open');
      document.querySelectorAll('.note-chosen-word').forEach(word => word.classList.remove('note-chosen-word'));
      panel = null;
    };
    panel = {
      close, selecting: true,
      toggle(ids) {
        if (ids.every(id => chosen.has(id))) ids.forEach(id => chosen.delete(id));
        else ids.forEach(id => chosen.add(id));
        mark(); remember();
      }
    };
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
      const created = createNoteForm({ allowExisting: !editing, moderator, stance: notePage() !== null, initial: restored ?? (editing && { ...editing }), onSubmit: save });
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
    [...wordElements(), ...literalElements()].find(word => chosen.has(wordId(word) ?? ''))?.scrollIntoView({ block: 'center' });
  }

  // ---- changing a published note, from its page ----

  let changeButton: HTMLButtonElement | null = null;
  type Published = { note: Pick<NoteDetail, 'id' | 'slug' | 'revision' | 'linkText' | 'body' | 'tags' | 'correction' | 'agreement'>; pending: boolean; mine: boolean; moderator: boolean };
  const readPublished = () => notesRequest<Published>(`/api/my/notes/${encodeURIComponent(notePage()!.dataset.notePage!)}/published`);

  async function changePublished() {
    if (!signedIn) { openPanel([]); return; } // it asks to sign in
    let published: Published;
    try { published = await readPublished(); } catch (error) { alert(error instanceof Error ? error.message : 'Could not load the note.'); return; }
    const { note, pending, mine, moderator: canChange } = published;
    // An author changes a note on its draft page, where the change waits for a moderator (or, for a moderator, publishes).
    if (mine && !canChange) { location.href = draftHref(note.slug); return; }
    panel?.close();
    const unsaved = unsavedCopy<NoteFormValues>(`published-${note.id}`);
    const content = el('div', { className: 'note-panel-content' });
    const closeButton = el('button', { type: 'button', className: 'note-panel-close' }, 'Close');
    closeButton.setAttribute('aria-label', 'Close the note form');
    const title = canChange ? 'Change Note' : 'Suggest an Improvement';
    const aside = el('aside', { id: PANEL_ID, className: 'note-panel' }, el('div', { className: 'note-panel-head' }, el('strong', {}, title), closeButton), content);
    aside.setAttribute('aria-label', title);
    const close = () => { unsaved.forget(); aside.remove(); document.documentElement.classList.remove('note-panel-open'); panel = null; };
    panel = { close, selecting: false, toggle() {} };
    closeButton.addEventListener('click', close);

    if (canChange && pending) {
      addTo(content, el('p', {}, 'This note has changes that are waiting for a moderator. ',
        el('a', { href: siteHref(`/my/note-moderation/?note=${encodeURIComponent(note.id)}`) }, 'Review them first'), '.'));
    } else {
      addTo(content, el('p', { className: 'note-panel-hint' }, canChange
        ? 'Your change is published right away, or after the hours you choose.'
        : 'A moderator reads your suggestion and may change the note to match it.'));
      const { form, read } = createNoteForm({
        moderator: canChange, initial: unsaved.load() ?? note, submitLabel: canChange ? 'Publish changes' : 'Send suggestion', hours: '0', commentForModerators: !canChange,
        onSubmit: async values => {
          if (canChange) {
            await notesRequest(`/api/moderation/notes/${encodeURIComponent(note.id)}`, 'POST', {
              decision: 'edit', revision: note.revision, linkText: values.linkText, body: values.body, tags: values.tags,
              correction: values.correction, agreement: values.agreement, hours: values.autoApproveHours
            });
          } else {
            await notesRequest(`/api/my/notes/${encodeURIComponent(note.id)}/suggest`, 'POST', { ...values, consent: values.submit });
          }
          unsaved.forget();
          content.replaceChildren(el('p', {}, canChange
            ? (values.autoApproveHours === '0' ? 'Published. Reload the page to see it.' : 'The change will be published automatically.')
            : 'Thank you. Your suggestion was sent to the moderators.'));
        }
      });
      const remember = () => unsaved.save(read());
      form.addEventListener('input', remember);
      form.addEventListener('change', remember);
      addTo(content, form);
    }
    addTo(document.body, aside);
    document.documentElement.classList.add('note-panel-open');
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
      // A note's page: its author or a moderator changes it; anyone else signed in suggests a change.
      const legal = notePage()?.querySelector<HTMLElement>('.note-legal');
      if (legal) {
        changeButton = el('button', { type: 'button', className: 'note-suggest' }, 'Suggest an improvement');
        changeButton.addEventListener('click', () => void changePublished());
        legal.insertAdjacentElement('afterend', changeButton);
        disposers.push(() => { changeButton?.remove(); changeButton = null; });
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
