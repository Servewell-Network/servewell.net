import type { Delegator } from './createDelegator';
import type { AppModule } from './createModuleRegistry';
import { el } from './notesClient';

// "I completed Matthew 2" at the bottom of a chapter, and the boxes of /my/Bible-progress. Both are
// input[data-progress-chapter], saved one at a time for the person who is signed in (src/bibleProgress.ts).

const API = '/api/my/bible-progress';
const TRACKER = '/my/Bible-progress';
const BOX = 'input[data-progress-chapter]';

class SignedOutError extends Error {}

async function request(path: string, method: string, body?: unknown): Promise<{ chapters?: string[] }> {
  const response = await fetch(path, {
    method,
    cache: 'no-store',
    // A box may be checked just before going on to the next chapter.
    keepalive: method !== 'GET',
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  if (response.status === 401) throw new SignedOutError();
  if (!response.ok) throw new Error(`Error code ${response.status}`);
  return await response.json() as { chapters?: string[] };
}

export function createBibleProgressModule(delegator: Delegator): AppModule {
  const disposers: (() => void)[] = [];
  const boxes = new Map<string, HTMLInputElement>();
  let saved = new Set<string>(); // what the server has
  let tracker: HTMLElement | null = null;
  let userId: string | null = null;
  let changes = 0; // a list asked for before a change is out of date
  const saving = new Map<string, Promise<void>>(); // the latest save of each chapter
  let clearing: Promise<void> = Promise.resolve();

  function say(...message: (Node | string)[]) {
    const status = document.querySelector('[data-progress-status]');
    status?.replaceChildren(...message as Node[]);
  }

  function showCount() {
    if (!tracker) return;
    const count = Array.from(boxes.values()).filter(box => box.checked).length;
    const text = tracker.querySelector('[data-progress-count]');
    if (text) text.textContent = String(count);
    const button = tracker.querySelector<HTMLButtonElement>('[data-action="progress-clear"]');
    if (button) button.disabled = count === 0;
  }

  /** Show what the server has, except in boxes that are still being saved. */
  function showSaved() {
    boxes.forEach((box, chapter) => { if (!saving.has(chapter)) box.checked = saved.has(chapter); });
    showCount();
  }

  function explain(error: unknown) {
    if (!(error instanceof SignedOutError)) say('Your change could not be saved. Please try again.');
    else if (tracker) location.reload(); // the server asks to sign in
    else say(el('a', { href: TRACKER }, 'Sign in'), ' to keep track of the chapters you complete.');
  }

  function save(box: HTMLInputElement) {
    const chapter = box.dataset.progressChapter!;
    const completed = box.checked;
    changes += 1;
    say();
    showCount();
    const current: Promise<void> = (saving.get(chapter) ?? clearing).then(async () => {
      try {
        await request(`${API}/${chapter}`, 'PUT', { completed });
        if (completed) saved.add(chapter);
        else saved.delete(chapter);
      } catch (error) {
        explain(error);
      }
      if (saving.get(chapter) !== current) return; // changed again in the meantime
      saving.delete(chapter);
      showSaved();
    });
    saving.set(chapter, current);
  }

  async function load() {
    const before = changes;
    try {
      const { chapters } = await request(API, 'GET');
      if (before !== changes || saving.size) return;
      saved = new Set(chapters);
      showSaved();
    } catch (error) {
      // Without a connection the page stays as it is. Saving a change says so.
      if (error instanceof SignedOutError && tracker) location.reload();
    }
  }

  /** The same kind of dialog as "Move to Trash" in Contacts. */
  function confirmClear(): Promise<boolean> {
    return new Promise(resolve => {
      const cancel = el('button', { type: 'button' }, 'Cancel');
      const confirm = el('button', { type: 'button' }, 'Clear all');
      const dialog = el('dialog', {}, el('p', {}, 'Clear all of your completed chapters? This can’t be undone.'), cancel, confirm);
      dialog.setAttribute('aria-label', 'Clear all completed chapters');
      let confirmed = false;
      cancel.addEventListener('click', () => dialog.close());
      confirm.addEventListener('click', () => { confirmed = true; dialog.close(); });
      dialog.addEventListener('close', () => { dialog.remove(); resolve(confirmed); }, { once: true });
      tracker!.appendChild(dialog);
      dialog.showModal();
      cancel.focus();
    });
  }

  async function clearAll() {
    if (!await confirmClear()) return;
    changes += 1;
    say('Clearing…');
    const earlier = Array.from(saving.values());
    saving.clear();
    boxes.forEach(box => { box.checked = false; });
    showCount();
    clearing = Promise.all([clearing, ...earlier]).then(async () => {
      try {
        await request(API, 'DELETE');
        saved.clear();
        say('All chapters cleared.');
      } catch (error) {
        explain(error);
      }
      showSaved();
    });
  }

  function onAuth(event: Event) {
    const detail = (event as CustomEvent).detail as { authenticated?: boolean; userId?: string; status?: string } | undefined;
    if (detail?.status !== 'confirmed') return;
    const next = detail.authenticated && detail.userId ? detail.userId : null;
    if (tracker) {
      if (next !== userId) location.reload(); // signed out, or someone else signed in
      return;
    }
    if (next === userId) return;
    userId = next;
    changes += 1;
    saved.clear();
    showSaved();
    if (userId) void load();
  }

  // The same account may have changed something in another tab or on another device.
  const onReturn = () => { if (userId && document.visibilityState === 'visible') void load(); };

  const module: AppModule = {
    id: 'bible-progress',
    label: 'Bible progress',
    includeInMenu: false,
    active: false,
    activate() {
      if (module.active) return;
      module.active = true;
      document.querySelectorAll<HTMLInputElement>(BOX).forEach(box => boxes.set(box.dataset.progressChapter!, box));
      if (!boxes.size) return;
      tracker = document.querySelector<HTMLElement>('main[data-bible-progress]');
      userId = tracker?.dataset.owner ?? null;
      boxes.forEach((box, chapter) => { if (box.defaultChecked) saved.add(chapter); });

      disposers.push(
        delegator.registerSublistener({ eventName: 'change', tagName: 'INPUT', selector: BOX, handle: box => save(box as HTMLInputElement) }),
        delegator.registerSublistener({ eventName: 'click', tagName: 'BUTTON', selector: 'button[data-action="progress-clear"]', handle: () => void clearAll() })
      );
      window.addEventListener('servewell-auth-changed', onAuth);
      window.addEventListener('pageshow', onReturn);
      document.addEventListener('visibilitychange', onReturn);
      disposers.push(() => {
        window.removeEventListener('servewell-auth-changed', onAuth);
        window.removeEventListener('pageshow', onReturn);
        document.removeEventListener('visibilitychange', onReturn);
      });
    },
    deactivate() {
      disposers.splice(0).forEach(dispose => dispose());
      boxes.clear();
      module.active = false;
    }
  };
  return module;
}
