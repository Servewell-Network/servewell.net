import type { Delegator } from './createDelegator';
import type { AppModule } from './createModuleRegistry';

const STYLE_ID = 'verse-number-popover-style';
const POPOVER_ID = 'verse-number-popover';
const COPIED_POPOVER_ID = 'verse-link-copied-popover';
const CSS = `
#verse-number-popover,
#verse-link-copied-popover {
  position: fixed;
  margin: 0;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--panel);
  color: var(--fg);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.18);
}

#verse-number-popover {
  width: min(36rem, calc(100vw - 1.5rem));
  min-width: min(18rem, calc(100vw - 1.5rem));
  min-height: 12rem;
  max-width: calc(100vw - 1.5rem);
  max-height: calc(100vh - 1.5rem);
  padding: 0.8rem 1rem 0.9rem 0.9rem;
  resize: both;
  overflow: auto;
  z-index: 75;
}

#verse-number-popover:not(:popover-open),
#verse-link-copied-popover:not(:popover-open) {
  display: none;
}

.verse-number-popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.65rem;
  cursor: move;
  user-select: none;
}

.verse-number-popover-title {
  font-size: 0.98rem;
  font-weight: 700;
}

.verse-number-popover-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.65rem;
}

.verse-number-popover-link-btn {
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--bar);
  color: var(--fg);
  padding: 0.35rem 0.72rem;
  cursor: pointer;
}

.verse-number-popover-link-btn:hover {
  background: var(--bg);
}

.verse-number-popover-body {
  margin: 0;
  color: var(--muted);
  font-size: 0.92rem;
  line-height: 1.45;
}

.verse-number-popover-content {
  max-height: min(64vh, 34rem);
  overflow-y: auto;
  overflow-x: hidden;
  padding-right: 0.45rem;
}

#verse-link-copied-popover {
  padding: 0.35rem 0.6rem;
  border-radius: 999px;
  font-size: 0.82rem;
  font-weight: 600;
  z-index: 76;
}
`;

function qs<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector(selector) as T | null;
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

type VerseContext = {
  verse: string;
  book: string;
  chapter: string;
  title: string;
  link: string;
};

export function createVerseNumberPopoverModule(delegator: Delegator): AppModule {
  let activeVerseLink = '';
  let activeVerseButton: HTMLElement | null = null;
  let manualPopoverPosition: { left: number; top: number } | null = null;
  let copyToastTimer = 0;
  const disposers: Array<() => void> = [];

  function injectOnce() {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    if (!qs(`#${POPOVER_ID}`)) {
      const popover = document.createElement('div');
      popover.id = POPOVER_ID;
      popover.setAttribute('popover', 'auto');
      document.body.appendChild(popover);
    }

    if (!qs(`#${COPIED_POPOVER_ID}`)) {
      const copiedPopover = document.createElement('div');
      copiedPopover.id = COPIED_POPOVER_ID;
      copiedPopover.setAttribute('popover', 'manual');
      copiedPopover.textContent = 'link copied';
      document.body.appendChild(copiedPopover);
    }
  }

  function getVerseContext(button: HTMLElement): VerseContext | null {
    const row = button.closest<HTMLElement>('.snippet-row');
    const main = qs<HTMLElement>('main.chapter-page');
    let verse = row?.id || button.textContent?.trim() || '';
    const book = main?.dataset.book || '';
    let chapter = main?.dataset.chapter || '';
    if (!verse) return null;

    const url = new URL(window.location.href);
    // A verse shown from the chapter before or after (id "prev-27" or "next-1"): its own chapter, and a link there.
    const nearby = /^(prev|next)-/.exec(verse);
    const place = /(\d+):(\d+)$/.exec(row?.dataset.verse ?? '');
    if (nearby && place) {
      [, chapter, verse] = place;
      const chapterLink = qs<HTMLAnchorElement>(`a.chapter-nav-${nearby[1]}-link`);
      if (chapterLink) url.href = chapterLink.href;
    }
    url.hash = verse;

    return {
      verse,
      book,
      chapter,
      title: book && chapter ? `${book} ${chapter}:${verse}` : `Verse ${verse}`,
      link: url.toString(),
    };
  }

  function positionPopover(popover: HTMLElement, anchor: HTMLElement, preferAbove = false) {
    const margin = 12;
    const rect = anchor.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    let left = preferAbove ? rect.left + rect.width / 2 - popRect.width / 2 : rect.left;
    if (left + popRect.width > window.innerWidth - margin) {
      left = window.innerWidth - popRect.width - margin;
    }
    if (left < margin) left = margin;

    let top = preferAbove ? rect.top - popRect.height - 8 : rect.bottom + 8;
    if (!preferAbove && top + popRect.height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - popRect.height - 8);
    }
    if (preferAbove && top < margin) {
      top = Math.min(window.innerHeight - popRect.height - margin, rect.bottom + 8);
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  function positionVersePopover(popover: HTMLElement, anchor: HTMLElement) {
    if (manualPopoverPosition) {
      popover.style.left = `${Math.round(manualPopoverPosition.left)}px`;
      popover.style.top = `${Math.round(manualPopoverPosition.top)}px`;
      return;
    }
    positionPopover(popover, anchor);
  }

  function hideCopyToast() {
    window.clearTimeout(copyToastTimer);
    const copiedPopover = qs<HTMLElement>(`#${COPIED_POPOVER_ID}`);
    if (copiedPopover?.matches(':popover-open')) {
      copiedPopover.hidePopover();
    }
  }

  async function copyText(text: string) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch {
      }
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const copied = document.execCommand('copy');
    textarea.remove();
    if (!copied) throw new Error('Copy failed');
  }

  function showCopyToast(anchor: HTMLElement, message = 'link copied') {
    const copiedPopover = qs<HTMLElement>(`#${COPIED_POPOVER_ID}`);
    if (!copiedPopover) return;

    copiedPopover.textContent = message;
    if (copiedPopover.matches(':popover-open')) {
      copiedPopover.hidePopover();
    }
    copiedPopover.showPopover();
    positionPopover(copiedPopover, anchor, true);

    window.clearTimeout(copyToastTimer);
    copyToastTimer = window.setTimeout(() => {
      if (copiedPopover.matches(':popover-open')) {
        copiedPopover.hidePopover();
      }
    }, 1200);
  }

  function renderVersePopover(button: HTMLElement) {
    const popover = qs<HTMLElement>(`#${POPOVER_ID}`);
    if (!popover) return;

    const context = getVerseContext(button);
    if (!context) return;

    if (popover.matches(':popover-open') && activeVerseLink === context.link) {
      popover.hidePopover();
      activeVerseButton = null;
      return;
    }

    activeVerseLink = context.link;
    activeVerseButton = button;

    popover.innerHTML = `<div class="verse-number-popover-header"><div class="verse-number-popover-title">${escHtml(context.title)}</div></div><div class="verse-number-popover-actions"><button type="button" class="verse-number-popover-link-btn" data-verse-copy-link="${escHtml(context.link)}">Link</button></div>`;
    if (popover.matches(':popover-open')) {
      popover.hidePopover();
    }
    popover.showPopover();
    positionVersePopover(popover, button);
  }

  return {
    id: 'verse-number-popover',
    label: 'Verse Number Popover',
    active: false,
    includeInMenu: false,
    activate() {
      if (this.active) return;
      this.active = true;
      injectOnce();

      disposers.push(
        delegator.registerSublistener({
          eventName: 'mousedown',
          tagName: 'DIV',
          selector: '.verse-number-popover-header',
          handle(header, event) {
            const mouseEvent = event as MouseEvent;
            const popover = header.closest<HTMLElement>(`#${POPOVER_ID}`);
            if (!popover || !popover.matches(':popover-open')) return;
            const rect = popover.getBoundingClientRect();
            const offsetX = mouseEvent.clientX - rect.left;
            const offsetY = mouseEvent.clientY - rect.top;

            mouseEvent.preventDefault();

            const onMove = (moveEvent: MouseEvent) => {
              const margin = 10;
              const maxLeft = Math.max(margin, window.innerWidth - popover.offsetWidth - margin);
              const maxTop = Math.max(margin, window.innerHeight - popover.offsetHeight - margin);
              const left = Math.min(maxLeft, Math.max(margin, moveEvent.clientX - offsetX));
              const top = Math.min(maxTop, Math.max(margin, moveEvent.clientY - offsetY));
              manualPopoverPosition = { left, top };
              popover.style.left = `${Math.round(left)}px`;
              popover.style.top = `${Math.round(top)}px`;
            };

            const onUp = () => {
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
            };

            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          },
        })
      );

      disposers.push(
        delegator.registerSublistener({
          eventName: 'click',
          tagName: 'BUTTON',
          selector: 'button.verse-num',
          handle(button, event) {
            event.preventDefault();
            manualPopoverPosition = null;
            renderVersePopover(button);
          },
        })
      );

      disposers.push(
        delegator.registerSublistener({
          eventName: 'click',
          tagName: 'BUTTON',
          selector: 'button[data-verse-copy-link]',
          handle(button, event) {
            event.preventDefault();
            const link = button.dataset.verseCopyLink || '';
            if (!link) return;
            copyText(link)
              .then(() => showCopyToast(button, 'link copied'))
              .catch(() => showCopyToast(button, 'copy failed'));
          },
        })
      );

    },
    deactivate() {
      this.active = false;
      while (disposers.length) {
        const dispose = disposers.pop();
        dispose?.();
      }
      hideCopyToast();
      const popover = qs<HTMLElement>(`#${POPOVER_ID}`);
      if (popover?.matches(':popover-open')) {
        popover.hidePopover();
      }
      activeVerseLink = '';
      activeVerseButton = null;
      manualPopoverPosition = null;
    },
  };
}
