// The form for adding or changing a note, used beside a page, on a draft's page, and by moderators.
import { MAX_BODY, MAX_LINK_TEXT, NOTE_TAGS, type NoteTag } from '../../notes/noteText';
import { addTo, el } from './notesClient';

// Unchecked at first: giving up copyright and asking to publish is a deliberate choice.
const SUBMIT_CHECKED_AT_FIRST = false;

export type NoteFormValues = {
  existing?: string;
  linkText: string;
  body: string;
  tags: NoteTag[];
  correction: boolean;
  agreement: boolean;
  submit: boolean;
  autoApproveHours?: string;
  /** Seen only by moderators, with a suggested change. */
  comment?: string;
};
type Options = {
  initial?: Partial<NoteFormValues>;
  allowExisting?: boolean;
  moderator?: boolean;
  /** A moderator's review has its own buttons, and no question about submitting. */
  review?: boolean;
  /** Changing a published note: the button always says this, and the public-domain box must be checked. */
  submitLabel?: string;
  /** The first value of the moderator's "Auto-approve in … hours" (24 unless given). */
  hours?: string;
  /** A box for a comment that only moderators see (with a suggested change). */
  commentForModerators?: boolean;
  /** Whether to ask if the note corrects or agrees with the words it is on: for comments on a note page, not for notes
   * on the Bible's words. Hidden, the choice keeps its first value. */
  stance?: boolean;
  onSubmit: (values: NoteFormValues) => Promise<void>;
};

/**
 * A copy of what is typed in a note form, kept in the browser until it is saved or given up, so that a tab that the
 * browser unloads to save memory (and loads again when the reader comes back) doesn't lose it. Kept 30 days.
 */
export function unsavedCopy<T>(key: string): { load: () => T | null; save: (value: T) => void; forget: () => void } {
  const name = `servewell-note-unsaved${key ? `-${key}` : ''}`;
  return {
    load() {
      try {
        const stored = JSON.parse(localStorage.getItem(name) ?? 'null') as { value: T; at: number } | null;
        if (stored && Date.now() - stored.at < 30 * 86_400_000) return stored.value;
        localStorage.removeItem(name);
      } catch { /* blocked, or not ours */ }
      return null;
    },
    save(value) { try { localStorage.setItem(name, JSON.stringify({ value, at: Date.now() })); } catch { /* full or blocked */ } },
    forget() { try { localStorage.removeItem(name); } catch { /* blocked */ } }
  };
}

let hints = 0;
/** A labelled control, with its hint outside of the label, so that the hint isn't read as part of the name. */
function field(label: string, control: HTMLElement, hint = ''): HTMLDivElement {
  const row = el('div', { className: 'note-field' }, el('label', { className: 'note-field' }, el('span', { className: 'note-field-label' }, label), control));
  if (hint) {
    const note = el('small', { id: `note-hint-${++hints}` }, hint);
    control.setAttribute('aria-describedby', note.id);
    addTo(row, note);
  }
  return row;
}

function checkbox(label: string, name: string, checked = false): { row: HTMLLabelElement; input: HTMLInputElement } {
  const input = el('input', { type: 'checkbox', name, checked });
  return { row: el('label', { className: 'note-check' }, input, el('span', {}, label)), input };
}

/** Whether a note is on the words of a note page ("n-abc.w12"), rather than on the Bible's words ("Jhn3:16.t4"). */
export const onNotePageWords = (words: string[] = []) => words.some(word => word.startsWith('n-'));

export function createNoteForm({ initial = {}, allowExisting = false, moderator = false, review = false, submitLabel, hours: firstHours = '24', commentForModerators = false, stance: askStance = true, onSubmit }: Options): { form: HTMLFormElement; read: () => NoteFormValues } {
  const existing = checkbox('Use existing note page', 'useExisting');
  const existingLink = el('input', { type: 'text', name: 'existing', placeholder: 'https://notes.servewell.net/…', autocomplete: 'off' });
  const existingField = field('Link to the note page', existingLink);
  const body = el('textarea', { name: 'body', rows: 8, maxLength: MAX_BODY, value: initial.body ?? '' });
  const linkText = el('input', { type: 'text', name: 'linkText', maxLength: MAX_LINK_TEXT, value: initial.linkText ?? '', autocomplete: 'off' });
  const tags = NOTE_TAGS.map(tag => ({ tag, ...checkbox(tag, `tag-${tag}`, initial.tags?.includes(tag)) }));
  // One choice of three: correcting and agreeing at once would cancel out, and "Neither" lets a choice be undone.
  const stance = (label: string, value: string, checked: boolean) => {
    const input = el('input', { type: 'radio', name: 'stance', value, checked });
    return { row: el('label', { className: 'note-check' }, input, el('span', {}, label)), input };
  };
  const correction = stance('This corrects the words it is on', 'correction', initial.correction === true);
  const agreement = stance('This agrees with the words it is on', 'agreement', initial.agreement === true && initial.correction !== true);
  const neither = stance('Neither', 'neither', !correction.input.checked && !agreement.input.checked);
  const stances = el('fieldset', { className: 'note-stance-choices' }, neither.row, correction.row, agreement.row);
  stances.setAttribute('aria-label', 'Correction or agreement');
  stances.hidden = !askStance;
  const submit = checkbox('', 'submit', initial.submit ?? SUBMIT_CHECKED_AT_FIRST);
  // "public domain" links to the definition we use: Creative Commons CC0.
  submit.row.querySelector('span')!.replaceChildren('I contribute this content to the ',
    el('a', { href: 'https://creativecommons.org/publicdomain/zero/1.0/', target: '_blank', rel: 'noopener' }, 'public domain'),
    ' (waiving copyright) and submit for moderation to publish and possibly modify it');
  const comment = el('textarea', { name: 'comment', rows: 3, maxLength: 2000, value: initial.comment ?? '' });
  const hours = el('input', { type: 'number', name: 'autoApproveHours', min: '0', max: '720', step: '1', value: firstHours });
  const hoursRow = el('label', { className: 'note-check' }, el('span', {}, 'Auto-approve in '), hours, el('span', {}, ' hours (0 = now)'));
  const status = el('p', { className: 'note-form-status' });
  status.setAttribute('role', 'status');
  const button = el('button', { type: 'submit', className: 'note-primary' });

  const newNote = el('div', { className: 'note-new-fields' },
    field('Note', body, 'Leave an empty line between paragraphs. Start a line with "- " for a list or "> " for a quotation. **Bold**, *italic*, [link text](https://…).'),
    field('Link Text', linkText, 'The heading of the note’s page, and the text of links to it. Suggestion: Capitalize the first letter of each word.'),
    el('fieldset', { className: 'note-tag-choices' }, el('legend', {}, 'Tags'), ...tags.map(({ row }) => row)),
    stances);
  const form = el('form', { className: 'note-form', noValidate: true });
  if (allowExisting) addTo(form, existing.row, existingField);
  addTo(form, newNote);
  if (commentForModerators) addTo(form, field('Comment for moderators only', comment));
  if (!review) addTo(form, submit.row, ...(moderator ? [hoursRow] : []), button);
  addTo(form, status);

  const sync = () => {
    existingField.hidden = !existing.input.checked;
    newNote.hidden = existing.input.checked;
    submit.row.hidden = existing.input.checked;
    hoursRow.hidden = !existing.input.checked && !submit.input.checked;
    button.textContent = submitLabel ?? (existing.input.checked || submit.input.checked ? 'Submit' : 'Save draft');
    // Changing a published note can only be submitted, so its button appears once the box is checked.
    if (submitLabel) button.hidden = !submit.input.checked;
  };
  existing.input.addEventListener('change', sync);
  submit.input.addEventListener('change', sync);
  sync();

  const read = (): NoteFormValues => ({
    ...(existing.input.checked ? { existing: existingLink.value.trim() } : {}),
    linkText: linkText.value.trim(), body: body.value.trim(), tags: tags.filter(({ input }) => input.checked).map(({ tag }) => tag),
    correction: correction.input.checked, agreement: agreement.input.checked, submit: submit.input.checked,
    ...(moderator ? { autoApproveHours: hours.value } : {}),
    ...(commentForModerators ? { comment: comment.value.trim() } : {})
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const values = read();
    const missing = values.existing !== undefined ? (values.existing ? null : existingLink) : !values.body ? body : !values.linkText ? linkText : null;
    if (!missing && submitLabel && !values.submit) {
      status.textContent = 'Check the box to contribute your text to the public domain.';
      submit.input.focus();
      return;
    }
    if (missing) {
      status.textContent = missing === existingLink ? 'Enter the link to the note page.' : missing === body ? 'Write the note first.' : 'Link text is required.';
      missing.focus();
      return;
    }
    button.disabled = true;
    status.textContent = 'Saving…';
    try {
      await onSubmit(values);
      status.textContent = '';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
    } finally {
      button.disabled = false;
    }
  });
  return { form, read };
}
