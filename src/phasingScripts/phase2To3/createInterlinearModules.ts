import type { AppModule } from './createModuleRegistry';

// The line under each word: how another translation puts it, its transliteration, or both ("oven | tan.nur"), in one
// colored area. The colors depend only on the original words, never on what is chosen, because they show by themselves
// how the two translations map to each other. So a word with nothing to show keeps its area, left blank.

// 10 perceptually-distinct semi-transparent colors.
// Same morpheme ID in both panes ➔ same color, so cross-pane matching is visual.
const INTERLINEAR_COLORS = [
  'rgba(220,  60,  60, 0.28)',  // red
  'rgba(225, 140,  30, 0.30)',  // orange
  'rgba(195, 175,  10, 0.38)',  // yellow
  'rgba( 40, 170,  70, 0.28)',  // green
  'rgba( 20, 180, 165, 0.28)',  // teal
  'rgba( 55, 130, 240, 0.30)',  // blue
  'rgba(145,  65, 240, 0.28)',  // purple
  'rgba(225,  50, 175, 0.28)',  // pink
  'rgba(155,  95,  35, 0.32)',  // brown
  'rgba(120, 185,  20, 0.32)',  // lime
];

const shown = { transliteration: false, alternates: false };

const STYLE_ID = 'interlinear-style';

function decodePart(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function parseDataM(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const pair of raw.split('&')) {
    if (!pair) continue;
    const sep = pair.indexOf('=');
    if (sep < 0) continue;
    result[decodePart(pair.slice(0, sep))] = decodePart(pair.slice(sep + 1));
  }
  return result;
}

function removeInterlinear(): void {
  document.querySelectorAll('.word-interlinear').forEach((el) => el.remove());
}

/** Draw the lines again, after something they show has changed. */
export function refreshInterlinear(): void {
  if (shown.transliteration || shown.alternates) applyInterlinear();
}

function applyInterlinear(): void {
  // Clear first, so that applying again (a second choice, or focus/pageshow/visibility resume) does not stack areas.
  removeInterlinear();
  document.documentElement.classList.toggle('show-interlinear', shown.transliteration || shown.alternates);
  if (!shown.transliteration && !shown.alternates) return;
  ensureStyle();

  document.querySelectorAll<HTMLElement>('.snippet-row').forEach((snippetRow) => {
    // Assign color indices in literal-pane morpheme order so that the same
    // morpheme ID always resolves to the same color in both panes.
    const colorMap = new Map<string, string>();
    snippetRow.querySelectorAll<HTMLButtonElement>('.literal-pane .word-token').forEach((btn) => {
      const mid = parseDataM(btn.dataset.m ?? '')['mid'];
      if (mid && !colorMap.has(mid)) colorMap.set(mid, INTERLINEAR_COLORS[colorMap.size % INTERLINEAR_COLORS.length]);
    });

    snippetRow.querySelectorAll<HTMLButtonElement>('.word-token').forEach((btn) => {
      const wrap = btn.parentElement;
      if (!wrap) return;
      const meta = parseDataM(btn.dataset.m ?? '');
      const color = colorMap.get(meta['mid'] ?? '');

      // Only the Traditional text has alternates. The Literal text shows its transliteration whichever is chosen.
      const isLiteral = btn.closest('.literal-pane') !== null;
      const parts: [className: string, text: string | undefined][] = [
        ['word-alternate', shown.alternates && !isLiteral ? btn.dataset.alt : undefined],
        ['word-translit', shown.transliteration || isLiteral ? meta['tr'] : undefined]
      ];
      const texts = parts.filter(([, text]) => text);
      const notes = btn.dataset.notes;
      if (!color && !texts.length && !notes) return;

      const area = document.createElement('span');
      area.className = 'word-interlinear';
      if (color) area.style.background = color;
      if (!texts.length && !notes) area.textContent = '\u00a0'; // keeps a blank area as tall as the others
      if (notes) {
        // The number of notes comes first: "2 | oven", or "0 + 1" with one that only its author sees.
        const [published, own] = notes.split('+');
        const count = document.createElement('span');
        count.className = 'word-note-count';
        count.textContent = published;
        if (own) {
          const mine = document.createElement('span');
          mine.className = 'own';
          mine.textContent = ` + ${own}`;
          count.appendChild(mine);
        }
        area.appendChild(count);
      }
      for (const [className, text] of texts) {
        if (area.childNodes.length) area.append(' | ');
        const part = document.createElement('span');
        part.className = className;
        part.textContent = text!;
        area.appendChild(part);
      }
      area.addEventListener('click', () => btn.click());
      wrap.appendChild(area);
    });
  });
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
/* Transliteration and Alternate words interlinear */
.show-interlinear .word-wrap {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  vertical-align: top;
  gap: 2px;
}
.word-interlinear {
  font-size: 0.65em;
  color: var(--muted);
  border-radius: 3px;
  padding: 0 4px 1px;
  line-height: 1.4;
  white-space: nowrap;
  display: block;
  min-width: 1.5em;
  text-align: center;
  cursor: pointer;
  user-select: none;
}
.word-alternate {
  font-style: italic;
}
`;
  document.head.appendChild(style);
}

// Both are on until turned off, and in the menu on every page, so the choice can be made (and is remembered) before
// opening a chapter.
function interlinearModule(part: keyof typeof shown, module: Pick<AppModule, 'id' | 'label' | 'infoHref'>): AppModule {
  return {
    ...module,
    active: false,
    defaultActive: true,
    includeInMenu: true,
    activate() {
      this.active = shown[part] = true;
      applyInterlinear();
    },
    deactivate() {
      this.active = shown[part] = false;
      applyInterlinear();
    }
  };
}

export function createTransliterationModule(): AppModule {
  return interlinearModule('transliteration', { id: 'transliteration', label: 'Transliteration interlinear', infoHref: '/features#need-interlinear' });
}

export function createAlternateWordsModule(): AppModule {
  return interlinearModule('alternates', { id: 'alternate-words', label: 'Alternate words interlinear', infoHref: '/features#need-alternate-words' });
}
