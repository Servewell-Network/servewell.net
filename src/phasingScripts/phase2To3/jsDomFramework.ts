import { createDelegator } from './createDelegator';
import { createShell } from './createShell';
import { createTheme } from './createTheme';
import { createModuleRegistry } from './createModuleRegistry';
import { registerShellListeners } from './registerShellListeners';
import { createDemoModule } from './createDemoModule';
import { createBibleNavModule } from './createBibleNavModule';
import { createBibleProgressModule } from './createBibleProgressModule';
import { createVerseNumberPopoverModule } from './createVerseNumberPopoverModule';
import { createDeveloperRoleModule } from './createDeveloperRoleModule';
import { createModeratorRoleModule } from './createModeratorRoleModule';
import { createDevTimeModule } from './createDevTimeModule';
import { createAlternateWordsModule, createTransliterationModule } from './createInterlinearModules';
import { createReverentCapitalsModule } from './createReverentCapitalsModule';
import { createSelectionControlModule } from './createSelectionControlModule';
import { restoreNtText } from './createNtTextSetting';
import { createWordSearchModule } from './createWordSearchModule';
import { createNotesModule } from './createNotesModule';
import { createNotesPagesModule } from './createNotesPagesModule';

function isDemoRoute(pathname: string): boolean {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  return normalizedPath === '/-/hey' || normalizedPath === '/-/hey.html';
}

export function jsDomFramework() {
  if (typeof document === 'undefined') return;

  if (!document.body) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => jsDomFramework(), { once: true });
    }
    return;
  }

  if (document.documentElement.dataset.appBootstrapped === '1') return;
  document.documentElement.dataset.appBootstrapped = '1';

  // Remove scroll-snap-type from <html> after the initial scroll-snap has
  // positioned the page. Use 'scrollend' if available, otherwise fall back to
  // a short timeout. This lets the snap guide the initial landing position
  // without interfering with subsequent free scrolling.
  {
    const removeScrollSnap = () => { document.documentElement.style.scrollSnapType = 'none'; };
    if ('onscrollend' in window) {
      let fallbackTimer: ReturnType<typeof setTimeout>;
      const onScrollEnd = () => { clearTimeout(fallbackTimer); removeScrollSnap(); };
      window.addEventListener('scrollend', onScrollEnd, { once: true });
      // Safety fallback in case scroll-snap never fires scrollend (e.g. no snap target).
      fallbackTimer = setTimeout(() => {
        window.removeEventListener('scrollend', onScrollEnd);
        removeScrollSnap();
      }, 1000);
    } else {
      setTimeout(removeScrollSnap, 100);
    }
  }

  const delegator = createDelegator();
  const shell = createShell();
  const theme = createTheme(shell);
  const modules = createModuleRegistry(shell);
  const moderatorRoleModule = createModeratorRoleModule();
  const developerRoleModule = createDeveloperRoleModule();
  const devTimeModule = createDevTimeModule();
  const onDemoPage = typeof window !== 'undefined' && isDemoRoute(window.location.pathname);

  // Register modules
  if (onDemoPage) {
    modules.register(createDemoModule(delegator, shell));
  }
  modules.register(moderatorRoleModule);
  modules.register(developerRoleModule);
  modules.register(devTimeModule);
  modules.register(createBibleNavModule(delegator));
  modules.register(createVerseNumberPopoverModule(delegator));
  modules.register(createAlternateWordsModule());
  modules.register(createTransliterationModule());
  modules.register(createReverentCapitalsModule());
  modules.register(createSelectionControlModule());
  modules.register(createWordSearchModule());
  modules.register(createNotesModule());
  modules.register(createNotesPagesModule());
  modules.register(createBibleProgressModule(delegator));

  registerShellListeners(delegator, shell, theme, modules);

  theme.restore();
  restoreNtText();
  modules.render();
  modules.restoreFromStorage();

  // Word search is always-on (no menu checkbox); activate unconditionally.
  modules.activate('word-search');

  function applyRoleAvailability(detail: unknown) {
    const roles = Array.isArray((detail as { roles?: unknown[] })?.roles)
      ? (detail as { roles?: unknown[] }).roles!.filter((role): role is string => typeof role === 'string')
      : [];
    const hasModerator = roles.includes('moderator');
    const hasDeveloper = roles.includes('developer');

    moderatorRoleModule.available = hasModerator;
    if (!hasModerator && modules.isActive('moderator-role')) {
      modules.deactivate('moderator-role', { persist: false });
    }

    developerRoleModule.available = hasDeveloper;
    if (!hasDeveloper) {
      if (modules.isActive('dev-time')) modules.deactivate('dev-time', { persist: false });
      if (modules.isActive('developer-role')) modules.deactivate('developer-role', { persist: false });
      devTimeModule.available = false;
    }
    modules.render();
    if (hasModerator || hasDeveloper) {
      modules.restoreFromStorage();
    }
  }

  window.addEventListener('servewell-auth-changed', (event) => {
    const customEvent = event as CustomEvent;
    applyRoleAvailability(customEvent.detail);
  });

  window.addEventListener('servewell-developer-mode-changed', (event) => {
    const enabled = Boolean((event as CustomEvent).detail?.enabled);
    devTimeModule.available = enabled;
    if (enabled) {
      modules.activate('dev-time');
    } else if (modules.isActive('dev-time')) {
      modules.deactivate('dev-time');
    }
    modules.render();
  });

  if (onDemoPage) {
    modules.activate('demo');
    shell.appendDemoLine('Framework booted');
  }
  modules.activate('bible-nav');
  // Each of these does something only on its own pages.
  modules.activate('notes');
  modules.activate('notes-pages');
  modules.activate('bible-progress');
  if (document.querySelector('main.chapter-page')) {
    modules.activate('verse-number-popover');
    modules.activate('selection-control');
    activateVerseHashHighlight();
  }
}

function activateVerseHashHighlight() {
  // Inject keyframe animation CSS once
  const styleId = 'verse-highlight-style';
  if (!document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = [
      '@keyframes verseHighlight {',
      '  0%   { outline: 3px solid rgba(253, 224, 71, 0.9); background-color: rgba(254, 249, 195, 0.6); }',
      '  60%  { outline: 3px solid rgba(253, 224, 71, 0.9); background-color: rgba(254, 249, 195, 0.6); }',
      '  100% { outline: 3px solid rgba(253, 224, 71, 0); background-color: rgba(254, 249, 195, 0); }',
      '}',
      '@keyframes verseHighlightDark {',
      '  0%   { outline: 3px solid rgba(251, 191, 36, 0.6); background-color: rgba(251, 191, 36, 0.18); }',
      '  60%  { outline: 3px solid rgba(251, 191, 36, 0.6); background-color: rgba(251, 191, 36, 0.18); }',
      '  100% { outline: 3px solid rgba(251, 191, 36, 0); background-color: rgba(251, 191, 36, 0); }',
      '}',
      '.verse-highlight {',
      '  animation: verseHighlight 2.2s ease-out forwards;',
      '  border-radius: 4px;',
      '}',
      '[data-theme="dark"] .verse-highlight {',
      '  animation-name: verseHighlightDark;',
      '}',
    ].join('\n');
    document.head.appendChild(style);
  }

  function highlight() {
    const hash = window.location.hash;
    if (!hash) return;
    const verseRef = hash.slice(1); // e.g. "15" or "15-16"
    const match = /^(\d+)(?:-(\d+))?$/.exec(verseRef);
    if (!match) return;

    const start = parseInt(match[1], 10);
    const end = match[2] ? parseInt(match[2], 10) : start;
    const low = Math.min(start, end);
    const high = Math.max(start, end);

    // Keep the range bounded to avoid accidental very large highlights.
    if (high - low > 200) return;

    const targets: HTMLElement[] = [];
    for (let verse = low; verse <= high; verse += 1) {
      const el = document.getElementById(String(verse));
      if (el && el.classList.contains('snippet-row')) {
        targets.push(el as HTMLElement);
      }
    }
    if (targets.length === 0) return;

    targets[0].scrollIntoView({ block: 'start' });

    targets.forEach((target) => {
      target.classList.remove('verse-highlight');
      // Force reflow to restart animation if hash is clicked again
      void target.offsetWidth;
      target.classList.add('verse-highlight');
      target.addEventListener('animationend', () => {
        target.classList.remove('verse-highlight');
      }, { once: true });
    });
  }

  window.addEventListener('hashchange', highlight);
  highlight();
}