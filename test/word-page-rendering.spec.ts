// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { renderByDocument, renderByTranslation, renderFooter, renderSameNumberLine, renderSlotsSection, translationCore, translationPageWords } from '../src/phasingScripts/phase2To3/wordPageEntry';

type Instance = { ref: string; lit: string; trad: string; litTargetOccurrence?: number };

type Slot = {
  grammarFull: string;
  grammarFn: string;
  totalInstances: number;
  totalTranslations: number;
  translations: Record<string, { totalInstances: number; instances: Instance[] }>;
};

const instance = (ref: string): Instance => ({ ref, lit: `literal ${ref}`, trad: `traditional ${ref}` });

const slots: Record<string, Slot> = {
  first: {
    grammarFull: 'Noun',
    grammarFn: 'Noun',
    totalInstances: 3,
    totalTranslations: 1,
    translations: {
      JUDGMENT: {
        totalInstances: 3,
        instances: [instance('Zep2:3.11'), instance('Zep3:5.13'), instance('Zep3:8.17')],
      },
    },
  },
  second: {
    grammarFull: 'Noun',
    grammarFn: 'Noun',
    totalInstances: 1,
    totalTranslations: 1,
    translations: {
      JUDGMENT: {
        totalInstances: 1,
        instances: [instance('Zep3:15.3')],
      },
    },
  },
};

describe('word study document rendering', () => {
  it('does not duplicate instances after grammar rendering merges slots', () => {
    renderSlotsSection(slots, 4);
    const html = renderByDocument(slots);
    expect((html.match(/class="ws-instance"/g) ?? []).length).toBe(4);
  });

  it('highlights only the selected repeated literal occurrence', () => {
    const repeatedLiteral = 'THE THRESHOLD OF THE GATE AND THE THRESHOLD ONE';
    const html = renderByDocument({
      noun: {
        grammarFull: 'Noun',
        grammarFn: 'Noun',
        totalInstances: 2,
        totalTranslations: 2,
        translations: {
          'THRESHOLD OF': {
            totalInstances: 1,
            instances: [{ ref: 'Ezk40:6.23', lit: repeatedLiteral, trad: 'threshold of the gate' }],
          },
          THRESHOLD: {
            totalInstances: 1,
            instances: [{ ref: 'Ezk40:6.31', lit: repeatedLiteral, trad: 'threshold one', litTargetOccurrence: 2 }],
          },
        },
      },
    });

    const secondInstance = html.split('<div class="ws-instance">').slice(1)[1];
    const secondLiteral = secondInstance.match(/<p class="ws-lit">(.*?)<\/p>/)?.[1] ?? '';
    expect((secondLiteral.match(/class="ws-target"/g) ?? []).length).toBe(1);
    expect(secondLiteral).toContain('AND THE <mark class="ws-target">THRESHOLD</mark> ONE');
  });
});

describe("pages for the same Strong's number", () => {
  const page = (fileName: string, rootTranslation: string, totalInstances: number) =>
    ({ fileName, wordKey: fileName, strongsId: 'H5945', lang: 'Hebrew', lemma: 'עֶלְיוֹן', rootTranslation, translit: 'el.yon', totalInstances });
  const sameNumber = { number: 'H5945', totalInstances: 1053, pages: [page('most', 'Most High', 1030), page('upper_2', 'Upper', 3)] };
  const meta = { wordKey: 'high', fileNumber: 2, strongsId: 'H5945', lang: 'Hebrew', lemma: 'עֶלְיוֹן', totalInstances: 20, totalSlots: 4 };

  it('says how many there are in all and links the other pages', () => {
    const html = renderSameNumberLine(sameNumber);
    expect(html.replace(/<[^>]+>/g, '')).toBe('H5945 has 1,053 in all. See also: Most High (1,030), Upper (3)');
    expect(html).toContain('href="https://words.servewell.net/upper_2"');
    expect(renderSameNumberLine(undefined)).toBe('');
  });

  it('lists each page once at the bottom', () => {
    const html = renderFooter(undefined, undefined, [page('most', 'Most High', 1030), page('great_11', 'great', 5)], meta, sameNumber);
    expect(html).toContain('ws-related-anchor');
    expect(html).toContain('Same Strong’s Number');
    expect(html.match(/\/most"/g)).toHaveLength(1);
    expect(html).toContain('/great_11"');
    expect(renderFooter(undefined, [page('most', 'Most High', 1030), page('upper_2', 'Upper', 3)], undefined, meta, sameNumber)).not.toContain('Same Strong’s Number');
  });
});

describe('translation view', () => {
  it('groups translations by their main word', () => {
    expect(translationCore('OF PEOPLE.’')).toEqual({ core: 'PEOPLE', form: 'of' });
    expect(translationCore('PEOPLE —')).toEqual({ core: 'PEOPLE', form: '' });
    expect(translationCore('OF A PERSON')).toEqual({ core: 'PERSON', form: 'of a' });
    expect(translationCore('A PERSON’S')).toEqual({ core: 'PERSON', form: 'a …’s' });
    expect(translationCore('<THE> HUMANKIND')).toEqual({ core: 'HUMANKIND', form: 'the' });
    expect(translationCore('HE LOVED')).toEqual({ core: 'LOVED', form: '' });
  });

  it('keeps a translation that is only small words', () => {
    expect(translationCore('OF')).toEqual({ core: 'OF', form: '' });
    expect(translationCore('TO THE')).toEqual({ core: 'TO THE', form: '' });
  });

  it('shows one heading per main word with the forms in small print', () => {
    const html = renderByTranslation({
      noun: {
        grammarFull: 'Noun', grammarFn: 'Noun', totalInstances: 6, totalTranslations: 3,
        translations: {
          PEOPLE: { totalInstances: 3, instances: [instance('Mat5:16.4')] },
          'OF PEOPLE': { totalInstances: 2, instances: [instance('Mat4:19.9')] },
          'TO PEOPLE.’': { totalInstances: 1, instances: [instance('Mat6:5.20')] },
        },
      },
    }, 6);
    expect(html.match(/class="ws-rendering"/g)).toHaveLength(1);
    expect(html).toContain('PEOPLE <span class="ws-count">(6 instances: of 2, to 1)</span>');
    expect(html.indexOf('Matthew 4:19')).toBeLessThan(html.indexOf('Matthew 5:16'));
  });
});

describe('translation view on small-word pages', () => {
  it('keeps phrases whole on the page for a small word', () => {
    expect(translationCore('AND YET', new Set(['AND']))).toEqual({ core: 'AND YET', form: '' });
    expect(translationCore('IN FRONT OF', new Set(['BEFORE']))).toEqual({ core: 'IN FRONT OF', form: '' });
    expect(translationCore('IN FRONT OF', new Set(['FOR', 'NOTHING']))).toEqual({ core: 'IN FRONT OF', form: '' });
  });

  it('folds a trailing "of" into the forms', () => {
    expect(translationCore('AN ASSEMBLY OF')).toEqual({ core: 'ASSEMBLY', form: 'an … of' });
  });
});

describe('translation view page words', () => {
  it('groups on a page whose own translation starts with "a"', () => {
    const words = translationPageWords('a human');
    expect([...words]).toEqual(['HUMAN']);
    expect(translationCore('OF A PERSON', words)).toEqual({ core: 'PERSON', form: 'of a' });
    expect(translationCore('AND YET', translationPageWords('and'))).toEqual({ core: 'AND YET', form: '' });
    expect(translationCore('TO BRING LOW', translationPageWords('to abase'))).toEqual({ core: 'BRING LOW', form: 'to' });
  });
});
